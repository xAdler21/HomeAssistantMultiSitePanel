//! Zeitfenster in Ortszeit: je erlaubtem Starttag ein konkretes Fenster, daraus an/aus, nächster Wechsel und
//! Vorschau. Alle drei rechnen mit derselben Liste, damit sie nie voneinander abweichen.

use crate::{Env, Interval, TimePoint, TimeWindow};
use jiff::civil::{Date, DateTime, Time};
use jiff::tz::TimeZone;
use jiff::{Timestamp, ToSpan};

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

/// Start- oder Endpunkt am lokalen Datum `d`: Zeitpunkt (ms UTC) und Ortszeit (für den Vergleich „Ende ≤ Start“).
/// Ungültige Uhrzeiten gelten als fehlend (vorher `validate_window`).
fn resolve(point: &TimePoint, env: &Env, tz: &TimeZone, d: Date) -> Option<(i64, DateTime)> {
    match point {
        TimePoint::Time { time } => {
            let local = d.to_datetime(parse_hhmm(time)?);
            // to_timestamp: Lücke → nach vorn verschoben, doppelte Zeit → erstes Vorkommen (Compatible)
            Some((tz.to_timestamp(local).ok()?.as_millisecond(), local))
        }
        TimePoint::Sun { event, offset_min } => {
            let ms = crate::sun_event(env, d, *event)? + i64::from(*offset_min) * 60_000;
            Some((ms, tz.to_datetime(Timestamp::from_millisecond(ms).ok()?)))
        }
    }
}

/// Das Fenster, das am lokalen Datum `d` startet. Ob es über Mitternacht läuft, entscheidet die Ortszeit
/// (Ende ≤ Start); fällt es ganz in eine Sommerzeit-Lücke (z. B. 02:30–03:00 am Umstellungstag), gibt es keins.
fn occurrence(w: &TimeWindow, env: &Env, tz: &TimeZone, d: Date) -> Option<Interval> {
    if !w
        .weekdays
        .contains(&(d.weekday().to_monday_zero_offset() as u8))
    {
        return None;
    }
    let (on, on_local) = resolve(&w.start, env, tz, d)?;
    let next = d.tomorrow().ok()?;
    let midnight = tz
        .to_timestamp(next.to_datetime(Time::midnight()))
        .ok()?
        .as_millisecond();
    let off = match resolve(&w.end, env, tz, d) {
        Some((off, off_local)) if off_local > on_local => off,
        Some(_) => resolve(&w.end, env, tz, next).map_or(midnight, |(off, _)| off),
        None => midnight,
    };
    (off > on).then_some(Interval { on, off })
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
