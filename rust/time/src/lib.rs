//! Zeit und Sonne für den Automaton: Sonnenereignisse, Sonnenhöhe und Zeitfenster in Ortszeit.
//!
//! Alle Zeitpunkte sind Millisekunden seit 1970 UTC (`i64`). Ortszeit nur über die IANA-Zeitzone aus
//! [`Env`] (jiff mit eingebauter Zeitzonen-Datenbank). Keine Uhr: „jetzt“ ist immer ein Parameter.
//!
//! Festlegungen (docs/architektur.md 2.3, Punkt 7):
//! - Wochentage: 0 = Montag … 6 = Sonntag. Der Wochentag eines Fensters ist der Tag seines Starts.
//! - Ende ≤ Start (gleicher Tag) ⇒ das Fenster läuft über Mitternacht bis zum Ende am Folgetag.
//! - Nicht existierende Ortszeiten (Sprung in die Sommerzeit) werden nach vorn verschoben, doppelte
//!   (Rücksprung) nehmen das erste Vorkommen (jiff `Disambiguation::Compatible`).
//! - Gibt es ein Sonnenereignis an einem Tag nicht (Polartag/-nacht): fehlt der Start, gibt es an dem
//!   Tag kein Fenster; fehlt das Ende, endet das Fenster um 24:00 Ortszeit des Starttags.

use serde::{Deserialize, Serialize};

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
    let _ = env;
    todo!("msp_time::validate_env")
}

/// Prüft ein Zeitfenster (Uhrzeit-Format, Versatz in ±720 min, Wochentage 0..=6). Fehlertext Deutsch.
pub fn validate_window(window: &TimeWindow) -> Result<(), String> {
    let _ = window;
    todo!("msp_time::validate_window")
}

/// Zeitpunkt (ms UTC) eines Sonnenereignisses am lokalen Datum `date` oder `None`, wenn es ihn nicht gibt.
pub fn sun_event(env: &Env, date: jiff::civil::Date, event: SunEvent) -> Option<i64> {
    let _ = (env, date, event);
    todo!("msp_time::sun_event")
}

/// Sonnenhöhe in Grad (ohne Refraktion) zum Zeitpunkt `t`.
pub fn sun_elevation(env: &Env, t: i64) -> f64 {
    let _ = (env, t);
    todo!("msp_time::sun_elevation")
}

/// Nächster Zeitpunkt nach `t` (höchstens `t + horizon_ms`), an dem die Sonnenhöhe `threshold_deg`
/// kreuzt; Genauigkeit ≤ 1 s.
pub fn next_elevation_crossing(env: &Env, t: i64, threshold_deg: f64, horizon_ms: i64) -> Option<i64> {
    let _ = (env, t, threshold_deg, horizon_ms);
    todo!("msp_time::next_elevation_crossing")
}

/// Ist das Fenster zum Zeitpunkt `t` an? (`on <= t < off`)
pub fn window_is_on(window: &TimeWindow, env: &Env, t: i64) -> bool {
    let _ = (window, env, t);
    todo!("msp_time::window_is_on")
}

/// Nächster Zeitpunkt echt nach `t`, an dem sich `window_is_on` ändert (höchstens 8 Tage voraus).
pub fn window_next_change(window: &TimeWindow, env: &Env, t: i64) -> Option<i64> {
    let _ = (window, env, t);
    todo!("msp_time::window_next_change")
}

/// Alle Fenster, die sich mit `[from, from + days Tage)` überschneiden, chronologisch (Wochenvorschau).
pub fn window_preview(window: &TimeWindow, env: &Env, from: i64, days: u32) -> Vec<Interval> {
    let _ = (window, env, from, days);
    todo!("msp_time::window_preview")
}
