//! Zeitfenster in Ortszeit: je erlaubtem Starttag ein konkretes Fenster, daraus an/aus, nächster Wechsel und
//! Vorschau. Alle drei rechnen mit derselben Liste, damit sie nie voneinander abweichen.

use crate::{Env, Interval, TimePoint, TimeWindow};
use jiff::civil::{Date, DateTime, Time};
use jiff::tz::TimeZone;
use jiff::{SignedDuration, Timestamp, ToSpan};

const DAY_MS: i64 = 86_400_000;

/// `HH:MM` (je zweistellig, 00:00 … 23:59) → Uhrzeit.
pub(crate) fn parse_hhmm(s: &str) -> Option<Time> {
    let (h, m) = s.split_once(':')?;
    let two_digits = |x: &str| x.len() == 2 && x.bytes().all(|c| c.is_ascii_digit());
    if !two_digits(h) || !two_digits(m) {
        return None;
    }
    Time::new(h.parse().ok()?, m.parse().ok()?, 0, 0).ok()
}

/// Start- oder Endpunkt am lokalen Datum `d`: Zeitpunkt (ms UTC) und Ortszeit (für „Ende ≤ Start“ und die
/// 24-h-Grenze; bei fester Uhrzeit die Uhrzeit selbst, auch in einer Sommerzeit-Lücke). Ungültige Uhrzeiten gelten
/// als fehlend (vorher `validate_window`).
fn resolve(point: &TimePoint, env: &Env, tz: &TimeZone, d: Date) -> Option<(i64, DateTime)> {
    match point {
        TimePoint::Time { time } => {
            let local = d.to_datetime(parse_hhmm(time)?);
            // to_timestamp: Lücke → nach vorn verschoben, doppelte Zeit → erstes Vorkommen (Compatible)
            Some((tz.to_timestamp(local).ok()?.as_millisecond(), local))
        }
        TimePoint::Sun { event, offset_min } => {
            let ms =
                crate::sun_event(env, d, *event)?.saturating_add(i64::from(*offset_min) * 60_000);
            Some((ms, tz.to_datetime(Timestamp::from_millisecond(ms).ok()?)))
        }
    }
}

/// Läuft das Fenster über Mitternacht? Einmal je Jahr festgelegt: Start und Ende am 20. März (Tagundnachtgleiche)
/// in Ortszeit verglichen, Ende ≤ Start ⇒ ja. So schaltet ein Sonnenereignis, das eine feste Zeit überholt, den Typ
/// nicht um. Fehlt dort ein Ereignis (nur jenseits von etwa 84° Breite), gilt „gleicher Tag“.
fn over_midnight(w: &TimeWindow, env: &Env, tz: &TimeZone, year: i16) -> bool {
    let Ok(equinox) = Date::new(year, 3, 20) else {
        return false;
    };
    match (
        resolve(&w.start, env, tz, equinox),
        resolve(&w.end, env, tz, equinox),
    ) {
        (Some((_, start)), Some((_, end))) => end <= start,
        _ => false,
    }
}

/// Das Fenster, das am lokalen Datum `d` startet, oder `None`. Gleicher Tag: Ende am selben Tag, kein Fenster,
/// wenn es fehlt oder nicht nach dem Start liegt (Sonnenereignis hat die feste Zeit überholt; ganz in einer
/// Sommerzeit-Lücke). Über Mitternacht: Ende am Folgetag (fehlt es, 24:00 des Starttags), kein Fenster, wenn es
/// nicht nach dem Start oder mehr als 24 h (Ortszeit) danach liegt.
fn occurrence(w: &TimeWindow, env: &Env, tz: &TimeZone, d: Date) -> Option<Interval> {
    if !w
        .weekdays
        .contains(&(d.weekday().to_monday_zero_offset() as u8))
    {
        return None;
    }
    let (on, on_local) = resolve(&w.start, env, tz, d)?;
    if !over_midnight(w, env, tz, d.year()) {
        let (off, _) = resolve(&w.end, env, tz, d)?;
        return (off > on).then_some(Interval { on, off });
    }
    let next = d.tomorrow().ok()?;
    let (off, off_local) = match resolve(&w.end, env, tz, next) {
        Some(end) => end,
        None => {
            let midnight = next.to_datetime(Time::midnight());
            (tz.to_timestamp(midnight).ok()?.as_millisecond(), midnight)
        }
    };
    let within_a_day = off_local.duration_since(on_local) <= SignedDuration::from_hours(24);
    (off > on && within_a_day).then_some(Interval { on, off })
}

/// Fenster der Starttage `Datum(t) + first ..= Datum(t) + last`, chronologisch. Ein neuer Start beendet das
/// vorige Fenster (es zählt der letzte Start), dadurch überschneiden sich die Fenster nie.
fn intervals(w: &TimeWindow, env: &Env, t: i64, first: i64, last: i64) -> Vec<Interval> {
    let (Ok(tz), Ok(ts)) = (
        TimeZone::get(&env.time_zone),
        Timestamp::from_millisecond(t),
    ) else {
        return Vec::new();
    };
    let base = tz.to_datetime(ts).date();
    let mut list: Vec<Interval> = (first..=last)
        .filter_map(|k| base.checked_add(k.days()).ok())
        .filter_map(|d| occurrence(w, env, &tz, d))
        .collect();
    list.sort_by_key(|i| i.on);
    let mut next_on = i64::MAX;
    for i in list.iter_mut().rev() {
        i.off = i.off.min(next_on);
        next_on = i.on;
    }
    list
}

fn contains(list: &[Interval], t: i64) -> bool {
    list.iter().any(|i| i.on <= t && t < i.off)
}

// Ränder der Datumsbereiche: Versatz ±720 min und Ende am Folgetag reichen höchstens 3 Tage zurück.
pub(crate) fn is_on(w: &TimeWindow, env: &Env, t: i64) -> bool {
    contains(&intervals(w, env, t, -3, 2), t)
}

pub(crate) fn next_change(w: &TimeWindow, env: &Env, t: i64) -> Option<i64> {
    let list = intervals(w, env, t, -3, 10);
    let now = contains(&list, t);
    let limit = t.saturating_add(8 * DAY_MS);
    // Die Liste ist überschneidungsfrei sortiert, also auch ihre Grenzen; aneinanderstoßende Fenster sind kein Wechsel.
    list.iter()
        .flat_map(|i| [i.on, i.off])
        .filter(|b| t < *b && *b <= limit)
        .find(|b| contains(&list, *b) != now)
}

pub(crate) fn preview(w: &TimeWindow, env: &Env, from: i64, days: u32) -> Vec<Interval> {
    let to = from.saturating_add(i64::from(days) * DAY_MS);
    let mut list = intervals(w, env, from, -3, i64::from(days) + 2);
    list.retain(|i| i.off > from && i.on < to);
    list
}
