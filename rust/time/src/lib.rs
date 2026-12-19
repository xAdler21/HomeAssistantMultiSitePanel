//! Zeit und Sonne für den Automaton: Sonnenereignisse, Sonnenhöhe und Zeitfenster in Ortszeit.
//!
//! Alle Zeitpunkte sind Millisekunden seit 1970 UTC (`i64`). Ortszeit nur über die IANA-Zeitzone aus
//! [`Env`] (jiff mit eingebauter Zeitzonen-Datenbank). Keine Uhr: „jetzt“ ist immer ein Parameter.
//!
//! Festlegungen (docs/architektur.md 2.3, Punkt 7):
//! - Wochentage: 0 = Montag … 6 = Sonntag. Der Wochentag eines Fensters ist der Tag seines Starts.
//! - Ob ein Fenster über Mitternacht läuft, steht je Konfiguration fest (nicht je Tag): Start und Ende werden
//!   am 20. März (Tagundnachtgleiche) des jeweiligen Jahres in Ortszeit verglichen, Sonnenereignisse am Ort
//!   aus [`Env`]. Ende ≤ Start ⇒ Typ „über Mitternacht“, sonst „gleicher Tag“. Fehlt dort ein Ereignis (nur
//!   jenseits von etwa 84° Breite), gilt „gleicher Tag“. Bei zwei festen Uhrzeiten ist das genau der
//!   Vergleich der Uhrzeiten.
//! - Gleicher Tag: Liegt das Ende an einem Tag nicht nach dem Start (ein Sonnenereignis hat die feste Zeit
//!   überholt, Juni: Sonnenuntergang 21:15, Ende 21:00) oder fehlt ein Ereignis (Polartag/-nacht), gibt es
//!   an dem Tag kein Fenster.
//! - Über Mitternacht: Ende am Folgetag; fehlt es dort, endet das Fenster um 24:00 Ortszeit des Starttags.
//!   Liegt das Ende nicht nach dem Start oder mehr als 24 h (Ortszeit) danach, gibt es an dem Tag kein
//!   Fenster. Fehlt der Start, gibt es an dem Tag ebenfalls keins.
//! - Bei Sonnenereignis ± Versatz ist der Tag des Starts der Tag des Sonnenereignisses; ein Versatz über
//!   Mitternacht ändert den Wochentag nicht.
//! - Sonnenereignisse wie astral 2.2 (NOAA), das HA nutzt. Ihr Tag ist der Sonnentag, dessen Mittag auf das
//!   lokale Datum fällt (Ereignisse kurz nach Mitternacht, etwa die Dämmerung im hohen Norden im Sommer,
//!   gehören zum Vortag).
//! - Sonnenhöhe mit Refraktion wie das Attribut `elevation` von `sun.sun` (astral `elevation`).
//! - Nicht existierende Ortszeiten (Sprung in die Sommerzeit) werden nach vorn verschoben, doppelte
//!   (Rücksprung) nehmen das erste Vorkommen (jiff `Disambiguation::Compatible`).

use serde::{Deserialize, Serialize};

pub mod api;
mod sun;
mod window;

/// Umgebung aus `hass.config`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Env {
    pub time_zone: String,
    pub latitude: f64,
    pub longitude: f64,
    #[serde(default)]
    pub elevation: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SunEvent {
    /// Sonnenaufgang (Oberrand am Horizont, mit Refraktion und Höhenkorrektur wie astral/HA)
    Sunrise,
    /// Sonnenuntergang
    Sunset,
    /// Bürgerliche Morgendämmerung (Sonne −6°)
    Dawn,
    /// Bürgerliche Abenddämmerung (Sonne −6°)
    Dusk,
}

/// Start oder Ende eines Zeitfensters.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum TimePoint {
    /// Feste Ortszeit `HH:MM`
    Time { time: String },
    /// Sonnenereignis ± Versatz in Minuten
    Sun {
        event: SunEvent,
        #[serde(default)]
        offset_min: i32,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimeWindow {
    pub start: TimePoint,
    pub end: TimePoint,
    /// 0 = Montag … 6 = Sonntag; Standard: alle Tage
    #[serde(default = "all_weekdays")]
    pub weekdays: Vec<u8>,
}

pub fn all_weekdays() -> Vec<u8> {
    (0..7).collect()
}

/// Ein konkretes Fenster: an von `on` bis `off` (ms UTC).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Interval {
    pub on: i64,
    pub off: i64,
}

/// Prüft eine Umgebung (Zeitzone bekannt, Koordinaten im Bereich). Fehlertext Deutsch.
pub fn validate_env(env: &Env) -> Result<(), String> {
    if jiff::tz::TimeZone::get(&env.time_zone).is_err() {
        return Err(format!("Unbekannte Zeitzone „{}“", env.time_zone));
    }
    if !(-90.0..=90.0).contains(&env.latitude) {
        return Err(format!(
            "Breitengrad {} liegt nicht zwischen −90 und 90",
            env.latitude
        ));
    }
    if !(-180.0..=180.0).contains(&env.longitude) {
        return Err(format!(
            "Längengrad {} liegt nicht zwischen −180 und 180",
            env.longitude
        ));
    }
    Ok(())
}

/// Prüft ein Zeitfenster (Uhrzeit-Format, Versatz in ±720 min, Wochentage 0..=6). Fehlertext Deutsch.
pub fn validate_window(window: &TimeWindow) -> Result<(), String> {
    for (name, point) in [("Start", &window.start), ("Ende", &window.end)] {
        match point {
            TimePoint::Time { time } if window::parse_hhmm(time).is_none() => {
                return Err(format!(
                    "{name}: Uhrzeit „{time}“ ist nicht im Format HH:MM"
                ));
            }
            TimePoint::Sun { offset_min, .. } if !(-720..=720).contains(offset_min) => {
                return Err(format!(
                    "{name}: Versatz {offset_min} min liegt nicht zwischen −720 und 720"
                ));
            }
            _ => {}
        }
    }
    if window.weekdays.is_empty() {
        return Err("Kein Wochentag ausgewählt".into());
    }
    if let Some(day) = window.weekdays.iter().find(|d| **d > 6) {
        return Err(format!(
            "Wochentag {day} gibt es nicht (0 = Montag … 6 = Sonntag)"
        ));
    }
    Ok(())
}

/// Zeitpunkt (ms UTC) eines Sonnenereignisses am lokalen Datum `date` oder `None`, wenn es ihn nicht gibt.
pub fn sun_event(env: &Env, date: jiff::civil::Date, event: SunEvent) -> Option<i64> {
    sun::event(env, date, event)
}

/// Sonnenhöhe in Grad zum Zeitpunkt `t`, mit Refraktion wie das Attribut `elevation` von `sun.sun`
/// (astral `elevation(observer, t)`).
pub fn sun_elevation(env: &Env, t: i64) -> f64 {
    sun::elevation(env, t)
}

/// Nächster Zeitpunkt nach `t` (höchstens `t + horizon_ms`), an dem die Sonnenhöhe (wie [`sun_elevation`])
/// `threshold_deg` kreuzt; Genauigkeit ≤ 1 s.
pub fn next_elevation_crossing(
    env: &Env,
    t: i64,
    threshold_deg: f64,
    horizon_ms: i64,
) -> Option<i64> {
    sun::next_crossing(env, t, threshold_deg, horizon_ms)
}

/// Ist das Fenster zum Zeitpunkt `t` an? (`on <= t < off`)
pub fn window_is_on(window: &TimeWindow, env: &Env, t: i64) -> bool {
    window::is_on(window, env, t)
}

/// Nächster Zeitpunkt echt nach `t`, an dem sich `window_is_on` ändert (höchstens 8 Tage voraus).
pub fn window_next_change(window: &TimeWindow, env: &Env, t: i64) -> Option<i64> {
    window::next_change(window, env, t)
}

/// Alle Fenster, die sich mit `[from, from + days Tage)` überschneiden, chronologisch (Wochenvorschau).
pub fn window_preview(window: &TimeWindow, env: &Env, from: i64, days: u32) -> Vec<Interval> {
    window::preview(window, env, from, days)
}
