//! Sonnenstand nach NOAA, Schritt für Schritt wie astral 2.2 (`astral.sun`), das HA nutzt
//! (`homeassistant/helpers/sun.py`: `Observer(latitude, longitude, elevation)`, Datum ohne `tzinfo`).

use crate::{Env, SunEvent};
use jiff::Timestamp;
use jiff::civil::Date;
use jiff::tz::TimeZone;
use std::cmp::Ordering;

const DAY_MS: f64 = 86_400_000.0;
/// Julianischer Tag von 1970-01-01 00:00 UTC.
const JD_UNIX_EPOCH: f64 = 2_440_587.5;
/// Scheinbarer Sonnenradius (32 Bogenminuten Durchmesser), wie astral.
const SUN_APPARENT_RADIUS: f64 = 32.0 / (60.0 * 2.0);
/// Bürgerliche Dämmerung: Sonne 6° unter dem Horizont.
const CIVIL_DEPRESSION: f64 = 6.0;

fn julianday(date: Date) -> f64 {
    let (mut y, mut m, d) = (
        f64::from(date.year()),
        f64::from(date.month()),
        f64::from(date.day()),
    );
    if m <= 2.0 {
        y -= 1.0;
        m += 12.0;
    }
    let a = (y / 100.0).floor();
    let b = 2.0 - a + (a / 4.0).floor();
    (365.25 * (y + 4716.0)).floor() + (30.6001 * (m + 1.0)).floor() + d + b - 1524.5
}

fn jcentury(julianday: f64) -> f64 {
    (julianday - 2_451_545.0) / 36525.0
}

fn geom_mean_long_sun(jc: f64) -> f64 {
    (280.46646 + jc * (36000.76983 + 0.0003032 * jc)).rem_euclid(360.0)
}

fn geom_mean_anomaly_sun(jc: f64) -> f64 {
    357.52911 + jc * (35999.05029 - 0.0001537 * jc)
}

fn eccentric_location_earth_orbit(jc: f64) -> f64 {
    0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
}

fn sun_eq_of_center(jc: f64) -> f64 {
    let m = geom_mean_anomaly_sun(jc).to_radians();
    m.sin() * (1.914602 - jc * (0.004817 + 0.000014 * jc))
        + (2.0 * m).sin() * (0.019993 - 0.000101 * jc)
        + (3.0 * m).sin() * 0.000289
}

fn sun_apparent_long(jc: f64) -> f64 {
    let true_long = geom_mean_long_sun(jc) + sun_eq_of_center(jc);
    let omega = 125.04 - 1934.136 * jc;
    true_long - 0.00569 - 0.00478 * omega.to_radians().sin()
}

fn obliquity_correction(jc: f64) -> f64 {
    let seconds = 21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813));
    let e0 = 23.0 + (26.0 + seconds / 60.0) / 60.0;
    let omega = 125.04 - 1934.136 * jc;
    e0 + 0.00256 * omega.to_radians().cos()
}

fn sun_declination(jc: f64) -> f64 {
    let sint =
        obliquity_correction(jc).to_radians().sin() * sun_apparent_long(jc).to_radians().sin();
    sint.asin().to_degrees()
}

/// Zeitgleichung in Minuten.
fn eq_of_time(jc: f64) -> f64 {
    let l0 = geom_mean_long_sun(jc).to_radians();
    let e = eccentric_location_earth_orbit(jc);
    let m = geom_mean_anomaly_sun(jc).to_radians();
    let y = (obliquity_correction(jc).to_radians() / 2.0).tan().powi(2);
    let etime = y * (2.0 * l0).sin() - 2.0 * e * m.sin() + 4.0 * e * y * m.sin() * (2.0 * l0).cos()
        - 0.5 * y * y * (4.0 * l0).sin()
        - 1.25 * e * e * (2.0 * m).sin();
    etime.to_degrees() * 4.0
}

/// Stundenwinkel (Radiant) für den Zenitwinkel; `None`, wenn die Sonne ihn an dem Tag nicht erreicht.
fn hour_angle(latitude: f64, declination: f64, zenith: f64, rising: bool) -> Option<f64> {
    let (lat, dec) = (latitude.to_radians(), declination.to_radians());
    let h = (zenith.to_radians().cos() - lat.sin() * dec.sin()) / (lat.cos() * dec.cos());
    if !(-1.0..=1.0).contains(&h) {
        return None;
    }
    Some(if rising { h.acos() } else { -h.acos() })
}

/// Zusätzliche Grad Horizontabsenkung durch die Höhe des Beobachters (Meter).
fn adjust_to_horizon(elevation: f64) -> f64 {
    if elevation <= 0.0 {
        return 0.0;
    }
    let r = 6_356_900.0;
    (r / (r + elevation)).acos().to_degrees()
}

fn refraction_at_zenith(zenith: f64) -> f64 {
    let elevation = 90.0 - zenith;
    if elevation >= 85.0 {
        return 0.0;
    }
    let te = elevation.to_radians().tan();
    let arcsec = if elevation > 5.0 {
        58.1 / te - 0.07 / te.powi(3) + 0.000086 / te.powi(5)
    } else if elevation > -0.575 {
        1735.0
            + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)))
    } else {
        -20.774 / te
    };
    arcsec / 3600.0
}

fn clamped_latitude(env: &Env) -> f64 {
    env.latitude.clamp(-89.8, 89.8)
}

/// Zeitpunkt (ms UTC), an dem die Sonne am Datum `date` den Zenitwinkel durchläuft (astral `time_of_transit`).
fn time_of_transit(env: &Env, date: Date, zenith: f64, rising: bool) -> Option<i64> {
    let latitude = clamped_latitude(env);
    let adjust_elevation = adjust_to_horizon(env.elevation);
    let adjust_refraction = refraction_at_zenith(zenith + adjust_elevation);
    let jd = julianday(date);

    let t = jcentury(jd);
    let ha = hour_angle(
        latitude,
        sun_declination(t),
        zenith + adjust_elevation - adjust_refraction,
        rising,
    )?;
    let minutes = 720.0 + 4.0 * (-env.longitude - ha.to_degrees()) - eq_of_time(t);

    // Zweiter Durchgang mit der Deklination zum ungefähren Zeitpunkt (astral wechselt hier das Vorzeichen).
    let t = jcentury(jd + minutes / 1440.0);
    let ha = hour_angle(
        latitude,
        sun_declination(t),
        zenith + adjust_elevation + adjust_refraction,
        rising,
    )?;
    let minutes = 720.0 + 4.0 * (-env.longitude - ha.to_degrees()) - eq_of_time(t);

    Some(((jd - JD_UNIX_EPOCH) * DAY_MS + minutes * 60_000.0).round() as i64)
}

/// Tag für astral zum lokalen Datum: der Tag, dessen Sonnenmittag (12 Uhr mittlere Ortszeit) auf `date` fällt.
/// Fast immer `date`; weit weg vom Meridian der Zeitzone (Samoa, Kiribati: UTC+13/+14 bei rund 170° W) der
/// Nachbartag, sonst lägen dort alle Ereignisse einen Tag zu spät.
fn solar_date(env: &Env, date: Date) -> Date {
    let noon =
        (julianday(date) - JD_UNIX_EPOCH) * DAY_MS + (720.0 - 4.0 * env.longitude) * 60_000.0;
    let (Ok(tz), Ok(noon)) = (
        TimeZone::get(&env.time_zone),
        Timestamp::from_millisecond(noon as i64),
    ) else {
        return date;
    };
    match tz.to_datetime(noon).date().cmp(&date) {
        Ordering::Greater => date.yesterday().unwrap_or(date),
        Ordering::Less => date.tomorrow().unwrap_or(date),
        Ordering::Equal => date,
    }
}

pub(crate) fn event(env: &Env, date: Date, event: SunEvent) -> Option<i64> {
    let (zenith, rising) = match event {
        SunEvent::Sunrise => (90.0 + SUN_APPARENT_RADIUS, true),
        SunEvent::Sunset => (90.0 + SUN_APPARENT_RADIUS, false),
        SunEvent::Dawn => (90.0 + CIVIL_DEPRESSION, true),
        SunEvent::Dusk => (90.0 + CIVIL_DEPRESSION, false),
    };
    time_of_transit(env, solar_date(env, date), zenith, rising)
}

/// Sonnenhöhe mit Refraktion wie das Attribut `elevation` von `sun.sun` (astral `elevation(observer, t)`,
/// `with_refraction=True`; die Höhe des Beobachters zählt dort nicht).
pub(crate) fn elevation(env: &Env, t: i64) -> f64 {
    let jc = jcentury(t as f64 / DAY_MS + JD_UNIX_EPOCH);
    let utc_minutes = t.rem_euclid(86_400_000) as f64 / 60_000.0;
    let hour_angle =
        ((utc_minutes + eq_of_time(jc) + 4.0 * env.longitude) / 4.0 - 180.0).to_radians();
    let (lat, dec) = (
        clamped_latitude(env).to_radians(),
        sun_declination(jc).to_radians(),
    );
    let csz = (lat.sin() * dec.sin() + lat.cos() * dec.cos() * hour_angle.cos()).clamp(-1.0, 1.0);
    let zenith = csz.acos().to_degrees();
    90.0 - (zenith - refraction_at_zenith(zenith))
}

/// Abtastschritt für die Suche nach dem Kreuzen einer Sonnenhöhe.
const STEP_MS: i64 = 10 * 60_000;

/// Erster Zeitpunkt in `(t, t + horizon_ms]`, an dem `elevation > threshold` anders ist als bei `t`; höchstens
/// 1 s nach dem tatsächlichen Kreuzen (dort gilt der neue Zustand schon).
/// shortcut: Abtasten alle 10 min übersieht ein Berühren der Schwelle für kürzer als 10 min (nur nahe dem
/// Höchst-/Tiefststand der Sonne), bei Bedarf Extremwerte der Sonnenhöhe gezielt suchen.
pub(crate) fn next_crossing(env: &Env, t: i64, threshold: f64, horizon_ms: i64) -> Option<i64> {
    let above = |x: i64| elevation(env, x) > threshold;
    let start = above(t);
    let end = t.saturating_add(horizon_ms);
    let mut a = t;
    while a < end {
        let b = a.saturating_add(STEP_MS).min(end);
        if above(b) != start {
            let (mut lo, mut hi) = (a, b);
            while hi - lo > 1000 {
                let mid = lo + (hi - lo) / 2;
                if above(mid) == start {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            return Some(hi);
        }
        a = b;
    }
    None
}
