//! Sonnenereignisse und Sonnenhöhe gegen astral 2.2, aufgerufen wie HA (`helpers/sun.py`):
//! `astral.sun.<event>(Observer(lat, lon, elevation), lokales_datum)`; Sonnenhöhe wie `sun.sun`
//! (`components/sun/entity.py`: `astral.sun.elevation(observer, utc_zeit)`, mit Refraktion).
//! Orte erfunden; Werte erzeugt mit der astral-Version aus der Test-venv.

use jiff::civil::date;
use msp_time::{Env, SunEvent, next_elevation_crossing, sun_elevation, sun_event};

fn place(name: &str) -> Env {
    let (time_zone, latitude, longitude, elevation) = match name {
        "munich" => ("Europe/Berlin", 48.1, 11.6, 500.0),
        "berlin" => ("Europe/Berlin", 52.5, 13.4, 0.0),
        "sydney" => ("Australia/Sydney", -33.9, 151.2, 50.0),
        "svalbard" => ("Arctic/Longyearbyen", 78.2, 15.6, 0.0),
        _ => unreachable!(),
    };
    Env {
        time_zone: time_zone.into(),
        latitude,
        longitude,
        elevation,
    }
}

/// (Ort, lokales Datum, Ereignis, astral in ms UTC oder `None` = gibt es an dem Tag nicht)
type Case = (&'static str, (i16, i8, i8), SunEvent, Option<i64>);

#[rustfmt::skip]
const EVENTS: &[Case] = &[
    ("munich", (2026, 1, 15), SunEvent::Sunrise, Some(1768460132906)),
    ("munich", (2026, 1, 15), SunEvent::Sunset, Some(1768492249119)),
    ("munich", (2026, 1, 15), SunEvent::Dawn, Some(1768457924661)),
    ("munich", (2026, 1, 15), SunEvent::Dusk, Some(1768494458353)),
    ("munich", (2026, 3, 29), SunEvent::Sunrise, Some(1774760122145)),
    ("munich", (2026, 3, 29), SunEvent::Sunset, Some(1774806133817)),
    ("munich", (2026, 3, 29), SunEvent::Dawn, Some(1774758138870)),
    ("munich", (2026, 3, 29), SunEvent::Dusk, Some(1774808124489)),
    ("munich", (2026, 6, 21), SunEvent::Sunrise, Some(1782011388211)),
    ("munich", (2026, 6, 21), SunEvent::Sunset, Some(1782069661678)),
    ("munich", (2026, 6, 21), SunEvent::Dawn, Some(1782008722048)),
    ("munich", (2026, 6, 21), SunEvent::Dusk, Some(1782072327768)),
    ("munich", (2026, 10, 25), SunEvent::Sunrise, Some(1792907082273)),
    ("munich", (2026, 10, 25), SunEvent::Sunset, Some(1792944592042)),
    ("munich", (2026, 10, 25), SunEvent::Dawn, Some(1792905064502)),
    ("munich", (2026, 10, 25), SunEvent::Dusk, Some(1792946606942)),
    ("munich", (2026, 12, 21), SunEvent::Sunrise, Some(1797836244071)),
    ("munich", (2026, 12, 21), SunEvent::Sunset, Some(1797866754786)),
    ("munich", (2026, 12, 21), SunEvent::Dawn, Some(1797833951226)),
    ("munich", (2026, 12, 21), SunEvent::Dusk, Some(1797869047617)),
    ("berlin", (2026, 1, 15), SunEvent::Sunrise, Some(1768461008805)),
    ("berlin", (2026, 1, 15), SunEvent::Sunset, Some(1768490511471)),
    ("berlin", (2026, 1, 15), SunEvent::Dawn, Some(1768458584940)),
    ("berlin", (2026, 1, 15), SunEvent::Dusk, Some(1768492937006)),
    ("berlin", (2026, 3, 29), SunEvent::Sunrise, Some(1774759701161)),
    ("berlin", (2026, 3, 29), SunEvent::Sunset, Some(1774805699771)),
    ("berlin", (2026, 3, 29), SunEvent::Dawn, Some(1774757595337)),
    ("berlin", (2026, 3, 29), SunEvent::Dusk, Some(1774807815176)),
    ("berlin", (2026, 6, 21), SunEvent::Sunrise, Some(1782009816964)),
    ("berlin", (2026, 6, 21), SunEvent::Sunset, Some(1782070368748)),
    ("berlin", (2026, 6, 21), SunEvent::Dawn, Some(1782006746308)),
    ("berlin", (2026, 6, 21), SunEvent::Dusk, Some(1782073439291)),
    ("berlin", (2026, 10, 25), SunEvent::Sunrise, Some(1792907394987)),
    ("berlin", (2026, 10, 25), SunEvent::Sunset, Some(1792943409993)),
    ("berlin", (2026, 10, 25), SunEvent::Dawn, Some(1792905235809)),
    ("berlin", (2026, 10, 25), SunEvent::Dusk, Some(1792945565176)),
    ("berlin", (2026, 12, 21), SunEvent::Sunrise, Some(1797837311698)),
    ("berlin", (2026, 12, 21), SunEvent::Sunset, Some(1797864822816)),
    ("berlin", (2026, 12, 21), SunEvent::Dawn, Some(1797834763866)),
    ("berlin", (2026, 12, 21), SunEvent::Dusk, Some(1797867370620)),
    ("sydney", (2026, 1, 15), SunEvent::Sunrise, Some(1768417096110)),
    ("sydney", (2026, 1, 15), SunEvent::Sunset, Some(1768468218189)),
    ("sydney", (2026, 1, 15), SunEvent::Dawn, Some(1768415371752)),
    ("sydney", (2026, 1, 15), SunEvent::Dusk, Some(1768469938406)),
    ("sydney", (2026, 3, 29), SunEvent::Sunrise, Some(1774728224811)),
    ("sydney", (2026, 3, 29), SunEvent::Sunset, Some(1774770951084)),
    ("sydney", (2026, 3, 29), SunEvent::Dawn, Some(1774726712134)),
    ("sydney", (2026, 3, 29), SunEvent::Dusk, Some(1774772461307)),
    ("sydney", (2026, 6, 21), SunEvent::Sunrise, Some(1781989132006)),
    ("sydney", (2026, 6, 21), SunEvent::Sunset, Some(1782024899826)),
    ("sydney", (2026, 6, 21), SunEvent::Dawn, Some(1781987451012)),
    ("sydney", (2026, 6, 21), SunEvent::Dusk, Some(1782026580817)),
    ("sydney", (2026, 10, 25), SunEvent::Sunrise, Some(1792868480182)),
    ("sydney", (2026, 10, 25), SunEvent::Sunset, Some(1792916266004)),
    ("sydney", (2026, 10, 25), SunEvent::Dawn, Some(1792866900818)),
    ("sydney", (2026, 10, 25), SunEvent::Dusk, Some(1792917850114)),
    ("sydney", (2026, 12, 21), SunEvent::Sunrise, Some(1797791962683)),
    ("sydney", (2026, 12, 21), SunEvent::Sunset, Some(1797844006263)),
    ("sydney", (2026, 12, 21), SunEvent::Dawn, Some(1797790187806)),
    ("sydney", (2026, 12, 21), SunEvent::Dusk, Some(1797845781301)),
    ("svalbard", (2026, 1, 15), SunEvent::Sunrise, None),
    ("svalbard", (2026, 1, 15), SunEvent::Sunset, None),
    ("svalbard", (2026, 1, 15), SunEvent::Dawn, None),
    ("svalbard", (2026, 1, 15), SunEvent::Dusk, None),
    ("svalbard", (2026, 3, 29), SunEvent::Sunrise, Some(1774755645159)),
    ("svalbard", (2026, 3, 29), SunEvent::Sunset, Some(1774808915865)),
    ("svalbard", (2026, 3, 29), SunEvent::Dawn, Some(1774747915787)),
    ("svalbard", (2026, 3, 29), SunEvent::Dusk, Some(1774816968296)),
    ("svalbard", (2026, 6, 21), SunEvent::Sunrise, None),
    ("svalbard", (2026, 6, 21), SunEvent::Sunset, None),
    ("svalbard", (2026, 6, 21), SunEvent::Dawn, None),
    ("svalbard", (2026, 6, 21), SunEvent::Dusk, None),
    ("svalbard", (2026, 10, 25), SunEvent::Sunrise, None),
    ("svalbard", (2026, 10, 25), SunEvent::Sunset, None),
    ("svalbard", (2026, 10, 25), SunEvent::Dawn, Some(1792910508650)),
    ("svalbard", (2026, 10, 25), SunEvent::Dusk, Some(1792939132023)),
    ("svalbard", (2026, 12, 21), SunEvent::Sunrise, None),
    ("svalbard", (2026, 12, 21), SunEvent::Sunset, None),
    ("svalbard", (2026, 12, 21), SunEvent::Dawn, None),
    ("svalbard", (2026, 12, 21), SunEvent::Dusk, None),
];

#[test]
fn sun_events_match_astral() {
    for &(name, (y, m, d), event, expected) in EVENTS {
        let got = sun_event(&place(name), date(y, m, d), event);
        match (got, expected) {
            (Some(g), Some(e)) => assert!(
                (g - e).abs() <= 60_000,
                "{name} {y}-{m}-{d} {event:?}: {g} statt {e}"
            ),
            (None, None) => {}
            _ => panic!("{name} {y}-{m}-{d} {event:?}: {got:?} statt {expected:?}"),
        }
    }
}

#[test]
fn sun_event_stays_on_the_local_date_far_from_the_zone_meridian() {
    // UTC+13/+14 bei rund 170° W: astral liefert für Tag d Zeiten am lokalen Tag d+1, darum hier astral(d−1).
    let env = |time_zone: &str, latitude, longitude| Env {
        time_zone: time_zone.into(),
        latitude,
        longitude,
        elevation: 0.0,
    };
    let apia = env("Pacific/Apia", -13.8, -171.8);
    let kiritimati = env("Pacific/Kiritimati", 1.9, -157.4);
    for (env, event, expected) in [
        (&apia, SunEvent::Sunrise, 1_781_459_296_888), // 2026-06-15 06:48 +13:00
        (&apia, SunEvent::Sunset, 1_781_500_015_108),  // 2026-06-15 18:06 +13:00
        (&kiritimati, SunEvent::Sunrise, 1_781_454_194_312), // 2026-06-15 06:23 +14:00
        (&kiritimati, SunEvent::Sunset, 1_781_498_206_304), // 2026-06-15 18:36 +14:00
    ] {
        let got = sun_event(env, date(2026, 6, 15), event).unwrap();
        assert!(
            (got - expected).abs() <= 60_000,
            "{} {event:?}: {got} statt {expected}",
            env.time_zone
        );
    }
}

/// (Ort, ms UTC, Sonnenhöhe mit Refraktion laut astral)
const ELEVATIONS: &[(&str, i64, f64)] = &[
    ("munich", 1781000000000, 62.206443),
    ("munich", 1790000000000, 27.767045),
    ("munich", 1798000000000, -24.679012),
    ("berlin", 1781000000000, 58.810657),
    ("berlin", 1790000000000, 24.317574),
    ("berlin", 1798000000000, -24.142644),
    ("sydney", 1781000000000, -40.743414),
    ("sydney", 1790000000000, -56.132580),
    ("sydney", 1798000000000, 55.173559),
    ("svalbard", 1781000000000, 34.537533),
    ("svalbard", 1790000000000, 8.098576),
    ("svalbard", 1798000000000, -24.418953),
    // München 2026-06-21 um den Sonnenaufgang: hier ist die Refraktion am größten (ohne: −3,87 … 3,03)
    ("munich", 1782010188211, -3.780718),
    ("munich", 1782011388211, -1.070959),
    ("munich", 1782011628211, -0.379631),
    ("munich", 1782011868211, 0.257902),
    ("munich", 1782012108211, 0.717088),
    ("munich", 1782013308211, 3.256016),
];

#[test]
fn elevation_matches_astral() {
    for &(name, t, expected) in ELEVATIONS {
        let got = sun_elevation(&place(name), t);
        assert!(
            (got - expected).abs() < 0.01,
            "{name} {t}: {got} statt {expected}"
        );
    }
}

const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;

#[test]
fn crossing_is_within_one_second_and_on_the_new_side() {
    let env = place("munich");
    let midnight = 1_782_000_000_000; // 2026-06-21T00:00Z
    let up = next_elevation_crossing(&env, midnight, 0.0, DAY).unwrap();
    assert!(sun_elevation(&env, up) > 0.0 && sun_elevation(&env, up - 1000) <= 0.0);
    // laut astral (mit Refraktion) −0,38° bzw. +0,26°, ohne Refraktion läge 0° erst nach dem zweiten Zeitpunkt
    assert!(1_782_011_628_211 < up && up < 1_782_011_868_211, "{up}");
    // Mitte der Sonne bei 0° (mit Refraktion) liegt wenige Minuten nach dem Sonnenaufgang (Oberrand, 500 m Höhe).
    let sunrise = sun_event(&env, date(2026, 6, 21), SunEvent::Sunrise).unwrap();
    assert!(up > sunrise && up - sunrise < 10 * 60_000, "{up} {sunrise}");

    // Abwärts durch −6°: kurz vor der Abenddämmerung (die zählt auch die 500 m Höhe mit).
    let down = next_elevation_crossing(&env, up, -6.0, DAY).unwrap();
    assert!(sun_elevation(&env, down) <= -6.0 && sun_elevation(&env, down - 1000) > -6.0);
    let dusk = sun_event(&env, date(2026, 6, 21), SunEvent::Dusk).unwrap();
    assert!(down < dusk && dusk - down < 10 * 60_000, "{down} {dusk}");

    // Echt nach t: von genau der gefundenen Stelle aus kommt das nächste Kreuzen.
    let next = next_elevation_crossing(&env, up, 0.0, DAY).unwrap();
    assert!(next > up + HOUR);
}

#[test]
fn crossing_respects_horizon_and_polar_day() {
    let env = place("munich");
    let midnight = 1_782_000_000_000;
    assert_eq!(next_elevation_crossing(&env, midnight, 0.0, HOUR), None);
    assert_eq!(
        next_elevation_crossing(&place("svalbard"), midnight, 0.0, DAY),
        None
    );
    assert!(next_elevation_crossing(&place("svalbard"), midnight, 20.0, DAY).is_some());
}
