//! Engine mit Zeit: Zeitfenster (Mitternacht, Wochentag des Starts, Sommerzeit), Sonne, next_wakeup.

mod util;

use msp_automaton::engine::Engine;
use msp_time::{Env, SunEvent};
use serde_json::{Value, json};
use util::*;

const DAY: i64 = 24 * HOUR;

fn utc(s: &str) -> i64 {
    s.parse::<jiff::Timestamp>().unwrap().as_millisecond()
}

fn window(start: Value, end: Value, weekdays: Value) -> Value {
    circuit(
        "c",
        vec![
            node(
                "w",
                "time_window",
                json!({"start": start, "end": end, "weekdays": weekdays}),
            ),
            light("l"),
        ],
        vec![wire("w", "l")],
    )
}

fn at(time: &str) -> Value {
    json!({"kind": "time", "time": time})
}

#[test]
fn window_across_midnight_counts_for_the_day_of_its_start() {
    // nur freitags (4) 22:00 bis Samstag 06:00; 2026-12-18 ist ein Freitag
    let c = window(at("22:00"), at("06:00"), json!([4]));
    let (mut e, out) = start(c.clone(), states(&[]), local("2026-12-17T23:00"));
    assert!(!value(&e, "c", "w"), "Donnerstag 23:00 ist aus");
    assert_eq!(out.next_wakeup, Some(local("2026-12-18T22:00")));

    let out = e.advance(local("2026-12-18T22:00"));
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.next_wakeup, Some(local("2026-12-19T06:00")));
    let out = e.advance(local("2026-12-19T06:00"));
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert_eq!(
        out.next_wakeup,
        Some(local("2026-12-25T22:00")),
        "Samstagabend kein Fenster"
    );

    let (e, out) = start(c, states(&[]), local("2026-12-19T01:00"));
    assert!(
        value(&e, "c", "w"),
        "Samstag 01:00 gehört zum Fenster vom Freitag"
    );
    assert!(out.actions.is_empty(), "on_start none");
}

#[test]
fn early_advance_changes_nothing() {
    let (mut e, _) = start(
        window(at("08:00"), at("09:00"), json!([0, 1, 2, 3, 4, 5, 6])),
        states(&[]),
        local("2026-12-16T07:00"),
    );
    let out = e.advance(local("2026-12-16T07:59"));
    assert!(out.actions.is_empty() && out.dirty.is_empty());
    assert_eq!(out.next_wakeup, Some(local("2026-12-16T08:00")));
}

#[test]
fn window_over_spring_forward() {
    let all = json!([0, 1, 2, 3, 4, 5, 6]);
    // 2027-03-28: 02:00 MEZ → 03:00 MESZ. Täglich 07:00 Ortszeit: am Vortag 06:00 UTC, danach 05:00 UTC.
    let (mut e, out) = start(
        window(at("07:00"), at("08:00"), all.clone()),
        states(&[]),
        local("2027-03-27T12:00"),
    );
    assert_eq!(out.next_wakeup, Some(utc("2027-03-28T05:00:00Z")));
    assert_eq!(
        services(&e.advance(utc("2027-03-28T05:00:00Z"))),
        [("homeassistant.turn_on".to_string(), true)]
    );

    // 02:30 gibt es an dem Tag nicht: nach vorn verschoben auf 03:30 MESZ (01:30 UTC)
    let (mut e, out) = start(
        window(at("02:30"), at("04:00"), all),
        states(&[]),
        local("2027-03-28T01:00"),
    );
    assert_eq!(out.next_wakeup, Some(utc("2027-03-28T01:30:00Z")));
    let out = e.advance(utc("2027-03-28T01:30:00Z"));
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(
        out.next_wakeup,
        Some(utc("2027-03-28T02:00:00Z")),
        "Ende 04:00 MESZ"
    );
}

#[test]
fn window_over_fall_back() {
    // 2026-10-25: 03:00 MESZ → 02:00 MEZ; 02:30 gibt es doppelt, es gilt das erste Vorkommen (00:30 UTC)
    let (mut e, out) = start(
        window(at("02:30"), at("05:00"), json!([0, 1, 2, 3, 4, 5, 6])),
        states(&[]),
        utc("2026-10-25T00:00:00Z"),
    );
    assert!(!value(&e, "c", "w"));
    assert_eq!(out.next_wakeup, Some(utc("2026-10-25T00:30:00Z")));
    let out = e.advance(utc("2026-10-25T00:30:00Z"));
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(
        out.next_wakeup,
        Some(utc("2026-10-25T04:00:00Z")),
        "Ende 05:00 MEZ"
    );
    // die zweite 02:30 (01:30 UTC) schaltet nichts
    assert!(e.advance(utc("2026-10-25T01:30:00Z")).actions.is_empty());
    assert!(value(&e, "c", "w"));
}

#[test]
fn window_with_sun_start_and_offset() {
    let start_point = json!({"kind": "sun", "event": "sunset", "offset_min": 10});
    let (mut e, out) = start(
        window(start_point, at("23:00"), json!([0, 1, 2, 3, 4, 5, 6])),
        states(&[]),
        local("2026-12-16T12:00"),
    );
    let sunset =
        msp_time::sun_event(&env(), "2026-12-16".parse().unwrap(), SunEvent::Sunset).unwrap();
    assert_eq!(
        out.next_wakeup,
        Some(sunset + 10 * MIN),
        "Sonnenuntergang + 10 min"
    );
    assert!(local("2026-12-16T16:00") < sunset && sunset < local("2026-12-16T17:00"));
    assert_eq!(
        services(&e.advance(sunset + 10 * MIN)),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(e.next_wakeup(), Some(local("2026-12-16T23:00")));
}

#[test]
fn sun_elevation_above_and_below() {
    let c = circuit(
        "c",
        vec![
            node("hell", "sun", json!({"elevation": 0, "above": true})),
            node("dunkel", "sun", json!({"elevation": -6, "above": false})),
            light("l"),
        ],
        vec![wire("hell", "l")],
    );
    let (mut e, out) = start(c, states(&[]), local("2026-12-16T12:00"));
    assert!(value(&e, "c", "hell") && !value(&e, "c", "dunkel"));
    let down = out.next_wakeup.unwrap();
    assert!(
        local("2026-12-16T16:00") < down && down < local("2026-12-16T17:00"),
        "Sonne sinkt unter 0°"
    );
    assert!(
        msp_time::sun_elevation(&env(), down) <= 0.0
            && msp_time::sun_elevation(&env(), down - 1000) > 0.0
    );

    let out = e.advance(down);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    let dusk = out.next_wakeup.unwrap();
    assert!(
        dusk > down && dusk < down + HOUR,
        "als Nächstes −6° (Dämmerung)"
    );
    e.advance(dusk);
    assert!(value(&e, "c", "dunkel"));
    let morning = e.next_wakeup().unwrap();
    assert!(
        local("2026-12-17T07:00") < morning && morning < local("2026-12-17T08:00"),
        "morgens −6°"
    );
}

#[test]
fn polar_night_rechecks_later() {
    // Spitzbergen im Dezember: kein Sonnenuntergang, also kein Fenster; Sonne bleibt unter 0°
    let polar = Env {
        time_zone: "Arctic/Longyearbyen".into(),
        latitude: 78.2,
        longitude: 15.6,
        elevation: 0.0,
    };
    let start_point = json!({"kind": "sun", "event": "sunset", "offset_min": 0});
    let c = circuit(
        "c",
        vec![
            node(
                "w",
                "time_window",
                json!({"start": start_point, "end": at("23:00")}),
            ),
            node("s", "sun", json!({"elevation": 0})),
        ],
        vec![],
    );
    let now = utc("2026-12-16T12:00:00Z");
    let mut e = Engine::new(polar).unwrap();
    let out = e.load(vec![c], None, states(&[]), now);
    assert!(!value(&e, "c", "w") && !value(&e, "c", "s"));
    assert_eq!(
        out.next_wakeup,
        Some(now + 2 * DAY),
        "Sonne: nach 2 Tagen neu suchen"
    );
    e.advance(now + 2 * DAY);
    assert_eq!(e.next_wakeup(), Some(now + 4 * DAY));
    let out = e.advance(now + 8 * DAY);
    assert_eq!(
        out.next_wakeup,
        Some(now + 10 * DAY),
        "Zeitfenster neu prüfen nach 8 Tagen, Sonne nach 2"
    );
}

#[test]
fn next_wakeup_takes_the_earliest_of_window_timer_and_button() {
    let c = circuit(
        "c",
        vec![
            node(
                "w",
                "time_window",
                json!({"start": at("18:00"), "end": at("19:00")}),
            ),
            node("b", "button", json!({"duration_s": 5})),
            node("t", "timer", json!({"mode": "pulse", "duration_s": 60})),
            light("l"),
        ],
        vec![wire("b", "t"), wire("t", "l")],
    );
    let now = local("2026-12-16T17:58");
    let (mut e, out) = start(c, states(&[]), now);
    assert_eq!(out.next_wakeup, Some(local("2026-12-16T18:00")));
    assert_eq!(
        e.press("c", "b", now).unwrap().next_wakeup,
        Some(now + 5_000),
        "Impulsende zuerst"
    );
    assert_eq!(
        e.advance(now + 5_000).next_wakeup,
        Some(now + 60_000),
        "dann der Timer"
    );
    let out = e.advance(now + 60_000);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert_eq!(
        out.next_wakeup,
        Some(local("2026-12-16T18:00")),
        "dann der Start des Fensters"
    );
}

#[test]
fn sunset_after_the_fixed_end_leaves_the_outdoor_light_off() {
    // Juni: Sonnenuntergang 21:2x nach dem Ende 21:00 → an dem Tag kein Fenster (nicht fast 24 h an).
    let sunset = json!({"kind": "sun", "event": "sunset"});
    let c = window(sunset, at("21:00"), json!([0, 1, 2, 3, 4, 5, 6]));
    let now = local("2026-06-21T12:00");
    let (e, out) = start(c.clone(), states(&[]), now);
    assert!(!value(&e, "c", "w") && !value(&e, "c", "l"));
    assert_eq!(
        out.next_wakeup,
        Some(now + 8 * DAY),
        "kein Wechsel in 8 Tagen: danach neu prüfen"
    );
    let (e, _) = start(c, states(&[]), local("2026-06-21T23:00"));
    assert!(!value(&e, "c", "w"));
}
