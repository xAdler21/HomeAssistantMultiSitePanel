//! Probelauf und JSON-Schnittstelle der Hüllen (Vertrag 2.3).

mod util;

use msp_automaton::{JsonEngine, automaton_simulate, automaton_validate, time_window_preview};
use serde_json::{Value, json};
use util::*;

const S: i64 = 1000;

fn env_json() -> String {
    serde_json::to_string(&env()).unwrap()
}

fn simulate(c: &Value, scenario: Value) -> Vec<Value> {
    let out = automaton_simulate(&c.to_string(), &scenario.to_string(), &env_json()).unwrap();
    serde_json::from_str(&out).unwrap()
}

fn staircase() -> Value {
    circuit(
        "treppe",
        vec![
            node("b", "button", json!({})),
            node("t", "timer", json!({"mode": "pulse", "duration_s": 600})),
            light("l"),
        ],
        vec![wire("b", "t"), wire("t", "l")],
    )
}

#[test]
fn simulate_press_and_timer() {
    let mut c = staircase();
    c["enabled"] = json!(false); // Probelauf rechnet wie aktiv, führt aber nichts aus
    let steps = simulate(
        &c,
        json!({"start": 0, "end": 1000 * S, "presses": [{"t": 60 * S, "node": "b"}]}),
    );
    let short: Vec<(i64, bool, bool, bool, Vec<&str>)> = steps
        .iter()
        .map(|s| {
            let n = &s["nodes"];
            let services = s["actions"]
                .as_array()
                .unwrap()
                .iter()
                .map(|a| a["service"].as_str().unwrap())
                .collect();
            (
                s["t"].as_i64().unwrap(),
                n["b"] == true,
                n["t"] == true,
                n["l"] == true,
                services,
            )
        })
        .collect();
    assert_eq!(
        short,
        [
            (0, false, false, false, vec![]),
            (60 * S, true, true, true, vec!["homeassistant.turn_on"]),
            (61 * S, false, true, true, vec![]),
            (660 * S, false, false, false, vec!["homeassistant.turn_off"]),
        ]
    );
    assert_eq!(steps[1]["edges"], json!({"b-t-in": true, "t-l-in": true}));
    assert_eq!(
        steps[1]["actions"][0]["target"]["entity_id"],
        json!(["light.hof"])
    );
}

#[test]
fn simulate_forced_inputs_and_time() {
    // „heute 22:59“: Zeitfenster bis 23:00, Eingang „Urlaub“ erzwungen
    let c = circuit(
        "c",
        vec![
            node(
                "w",
                "time_window",
                json!({"start": {"kind": "time", "time": "18:00"}, "end": {"kind": "time", "time": "23:00"}}),
            ),
            node("u", "entity", json!({"entity_id": "input_boolean.urlaub"})),
            node("n", "not", json!({})),
            node("g", "gate", json!({"mode": "and"})),
            light("l"),
        ],
        vec![
            wire("w", "g"),
            wire("u", "n"),
            wire("n", "g"),
            wire("g", "l"),
        ],
    );
    let t0 = local("2026-12-16T22:59");
    let scenario = json!({
        "start": t0, "end": t0 + 2 * MIN,
        "states": {"input_boolean.urlaub": {"state": "off", "attributes": {}}},
        "forced": [{"t": t0 + 10 * S, "node": "u", "value": true}, {"t": t0 + 20 * S, "node": "u", "value": null}]
    });
    let steps = simulate(&c, scenario);
    let ts: Vec<(i64, bool, usize)> = steps
        .iter()
        .map(|s| {
            (
                s["t"].as_i64().unwrap() - t0,
                s["nodes"]["l"] == true,
                s["actions"].as_array().unwrap().len(),
            )
        })
        .collect();
    assert_eq!(
        ts,
        [
            (0, true, 0),
            (10 * S, false, 1),
            (20 * S, true, 1),
            (MIN, false, 1)
        ]
    );
    assert_eq!(
        steps[1]["nodes"]["u"], true,
        "erzwungener Wert ist sichtbar"
    );
    assert_eq!(
        steps[2]["nodes"]["u"], false,
        "Zwang aufgehoben: wieder der Zustand der Entität"
    );
}

#[test]
fn simulate_rejects_invalid_input() {
    let mut bad = staircase();
    bad["edges"][0]["target"] = json!("fehlt");
    let e =
        automaton_simulate(&bad.to_string(), r#"{"start":0,"end":1}"#, &env_json()).unwrap_err();
    assert_eq!(
        (e.code.as_str(), e.issues[0].code.as_str()),
        ("invalid", "unknown_node")
    );
    let e = automaton_simulate(
        &staircase().to_string(),
        r#"{"start":5,"end":1}"#,
        &env_json(),
    )
    .unwrap_err();
    assert_eq!(e.code, "bad_range");
    let e = automaton_simulate(
        &staircase().to_string(),
        r#"{"start":0,"end":1}"#,
        r#"{"time_zone":"Mond/Basis","latitude":0,"longitude":0}"#,
    )
    .unwrap_err();
    assert_eq!(e.code, "invalid_env");
}

#[test]
fn json_engine_round_trip() {
    assert_eq!(
        JsonEngine::new(r#"{"time_zone":"Mond/Basis","latitude":0,"longitude":0}"#)
            .err()
            .unwrap()
            .code,
        "invalid_env"
    );
    let mut e = JsonEngine::new(&env_json()).unwrap();
    let c = circuit(
        "c",
        vec![
            node("a", "entity", json!({"entity_id": "binary_sensor.tor"})),
            light("l"),
        ],
        vec![wire("a", "l")],
    );
    let out: Value = serde_json::from_str(
        &e.load(&json!([c]).to_string(), Some("null"), "{}", 0)
            .unwrap(),
    )
    .unwrap();
    assert_eq!(
        out,
        json!({
            "actions": [], "changes": [{"circuit": "c", "node": "l", "value": false}], "dirty": ["c"],
            "errors": [{"circuit": "c", "node": "a", "code": "entity_missing", "message": "Entität binary_sensor.tor fehlt"}],
            "next_wakeup": null
        })
    );
    assert_eq!(e.entities().unwrap(), r#"["binary_sensor.tor"]"#);
    let out: Value = serde_json::from_str(
        &e.state_changed("binary_sensor.tor", Some(r#"{"state":"open"}"#), S)
            .unwrap(),
    )
    .unwrap();
    assert_eq!(
        out["actions"],
        json!([{
            "circuit": "c", "node": "l", "value": true, "service": "homeassistant.turn_on",
            "target": {"entity_id": ["light.hof"], "area_id": [], "floor_id": [], "label_id": []}, "exclude": [], "data": {}
        }])
    );
    let v: Value = serde_json::from_str(&e.values("c").unwrap()).unwrap();
    assert_eq!(
        v,
        json!({"enabled": true, "nodes": {"a": true, "l": true}, "edges": {"a-l-in": true}, "errors": []})
    );
    assert_eq!(e.snapshot().unwrap(), r#"{"version":1,"circuits":{}}"#);
    let out: Value =
        serde_json::from_str(&e.state_changed("binary_sensor.tor", None, 2 * S).unwrap()).unwrap();
    assert_eq!(out["errors"][0]["code"], "entity_missing");
    assert!(e.set_enabled("c", false, 3 * S).is_ok());
    assert_eq!(e.press("c", "a", 0).unwrap_err().code, "not_a_button");
    assert!(e.upsert(&c_with_button().to_string(), "{}", 4 * S).is_ok());
    assert!(
        e.press("c", "b", 5 * S)
            .unwrap()
            .contains(r#""next_wakeup":6000"#)
    );
    assert_eq!(e.next_wakeup(), Some(6 * S));
    assert!(e.advance(6 * S).is_ok());
    assert!(e.remove("c", 7 * S).is_ok());
    assert_eq!(
        e.load("[]", None, "kein json", 0).unwrap_err().code,
        "bad_json"
    );
}

#[test]
fn extreme_times_give_results_not_panics() {
    // `now`, Szenario-Zeiten und Deadlines kommen ungeprüft aus JSON: am Rand von i64 darf nichts überlaufen
    // (Python-Modul: eine Panik wäre eine Ausnahme mitten im Ereignis, WASM bricht ab).
    let all = circuit(
        "alles",
        vec![
            node("b", "button", json!({})),
            node("t", "timer", json!({"mode": "pulse", "duration_s": 600})),
            node("w", "time_window", json!({})),
            node("s", "sun", json!({})),
            light("l"),
        ],
        vec![wire("b", "t"), wire("t", "l")],
    );
    for now in [i64::MIN, -1, i64::MAX - 1] {
        let mut e = JsonEngine::new(&env_json()).unwrap();
        e.load(&json!([all]).to_string(), None, "{}", now).unwrap();
        e.press("alles", "b", now).unwrap();
        e.state_changed("sensor.x", Some(r#"{"state":"1"}"#), now)
            .unwrap();
        e.advance(now.saturating_add(1)).unwrap();
        e.advance(i64::MAX).unwrap();
        e.snapshot().unwrap();
    }
    let scenario = json!({"start": i64::MAX - 1000, "end": i64::MAX, "presses": [{"t": i64::MAX - 1000, "node": "b"}]});
    let steps = simulate(&staircase(), scenario);
    assert_eq!(steps.last().unwrap()["t"], json!(i64::MAX));
    assert_eq!(steps.last().unwrap()["nodes"]["l"], false);
}

fn c_with_button() -> Value {
    circuit(
        "c",
        vec![node("b", "button", json!({})), light("l")],
        vec![wire("b", "l")],
    )
}

#[test]
fn validate_and_preview_via_json() {
    let issues: Vec<Value> =
        serde_json::from_str(&automaton_validate(&staircase().to_string()).unwrap()).unwrap();
    assert!(issues.is_empty());
    let cfg = json!({"start": {"kind": "time", "time": "18:00"}, "end": {"kind": "time", "time": "06:00"}, "weekdays": [4]});
    let out: Value = serde_json::from_str(
        &time_window_preview(&cfg.to_string(), &env_json(), local("2026-12-16T00:00"), 7).unwrap(),
    )
    .unwrap();
    assert_eq!(
        out,
        json!([{"on": local("2026-12-18T18:00"), "off": local("2026-12-19T06:00")}])
    );
}
