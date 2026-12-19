//! Katalog, Normalisieren und Prüfung.

mod util;

use msp_automaton::catalog::{BlockCategory, catalog};
use msp_automaton::model::normalize;
use msp_automaton::validate::validate;
use msp_common::{Issue, Level};
use serde_json::{Value, json};
use util::*;

fn issues(c: &Value) -> Vec<Issue> {
    validate(&typed(c))
}

fn codes(c: &Value) -> Vec<(String, Option<String>)> {
    issues(c)
        .into_iter()
        .filter(|i| i.level == Level::Error)
        .map(|i| (i.code, i.node))
        .collect()
}

fn err(code: &str, node: Option<&str>) -> (String, Option<String>) {
    (code.into(), node.map(Into::into))
}

/// Beispiel aus Plan 8.1: Zeitfenster ODER Treppenlicht, UND NICHT Urlaub → Label `aussenlicht_firma`.
fn example() -> Value {
    circuit(
        "aussenlicht_firma",
        vec![
            node(
                "n1",
                "time_window",
                json!({"start": {"kind": "sun", "event": "sunset", "offset_min": 10}, "end": {"kind": "time", "time": "23:00"}}),
            ),
            node("taster", "button", json!({"entity_id": "event.taster_hof"})),
            node(
                "nachlauf",
                "timer",
                json!({"mode": "pulse", "duration_s": 600}),
            ),
            node("oder", "gate", json!({"mode": "or"})),
            node(
                "urlaub",
                "entity",
                json!({"entity_id": "input_boolean.urlaub"}),
            ),
            node("nicht", "not", json!({})),
            node("und", "gate", json!({"mode": "and"})),
            node(
                "licht",
                "switch_out",
                json!({"target": {"label_id": ["aussenlicht_firma"]}}),
            ),
            node("notiz", "comment", json!({"text": "Halle"})),
        ],
        vec![
            wire("taster", "nachlauf"),
            wire("n1", "oder"),
            wire("nachlauf", "oder"),
            wire("urlaub", "nicht"),
            wire("oder", "und"),
            wire("nicht", "und"),
            wire("und", "licht"),
        ],
    )
}

#[test]
fn catalog_has_all_blocks_with_ports_and_texts() {
    let kinds: Vec<&str> = catalog().iter().map(|b| b.kind).collect();
    assert_eq!(
        kinds,
        [
            "entity",
            "button",
            "time_window",
            "sun",
            "constant",
            "gate",
            "not",
            "timer",
            "latch",
            "switch_out",
            "scene_out",
            "notify_out",
            "climate_out",
            "comment"
        ]
    );
    for b in catalog() {
        let names =
            |p: &[msp_automaton::catalog::Port]| p.iter().map(|p| p.name).collect::<Vec<_>>();
        let (ins, outs) = (names(&b.inputs), names(&b.outputs));
        match b.category {
            BlockCategory::Input => assert!(ins.is_empty() && outs == ["out"], "{}", b.kind),
            BlockCategory::Logic | BlockCategory::Memory if b.kind == "latch" => {
                assert_eq!(ins, ["set", "reset", "toggle"])
            }
            BlockCategory::Logic | BlockCategory::Memory => {
                assert!(ins == ["in"] && outs == ["out"], "{}", b.kind)
            }
            BlockCategory::Output => assert!(ins == ["in"] && outs.is_empty(), "{}", b.kind),
            BlockCategory::Note => assert!(ins.is_empty() && outs.is_empty()),
        }
        assert!(
            !b.label.de.is_empty()
                && !b.label.en.is_empty()
                && !b.description.de.is_empty()
                && !b.description.en.is_empty()
        );
        assert!(
            b.fields
                .iter()
                .all(|f| !f.label.de.is_empty() && !f.label.en.is_empty()),
            "{}",
            b.kind
        );
    }
    let json: Value = serde_json::from_str(&msp_automaton::automaton_catalog().unwrap()).unwrap();
    let timer = &json[7];
    assert_eq!(
        (timer["type"].as_str(), timer["category"].as_str()),
        (Some("timer"), Some("memory"))
    );
    assert_eq!(
        timer["fields"][1],
        json!({"key": "duration_s", "type": "duration_s", "label": {"de": "Dauer (s)", "en": "Duration (s)"}, "required": false, "default": 60, "min": 0.0, "max": 31_536_000.0})
    );
    assert_eq!(
        json[0]["fields"][2]["when"],
        json!({"key": "mode", "values": ["equals"]})
    );
}

#[test]
fn every_block_type_validates_with_minimal_config() {
    let minimal = [
        ("entity", json!({"entity_id": "binary_sensor.tor"})),
        ("button", json!({})),
        ("time_window", json!({})),
        ("sun", json!({})),
        ("constant", json!({})),
        ("gate", json!({})),
        ("not", json!({})),
        ("timer", json!({})),
        ("latch", json!({})),
        ("switch_out", json!({"target": {"area_id": "hof"}})),
        ("scene_out", json!({"on_entity": "scene.abend"})),
        (
            "notify_out",
            json!({"service": "notify.handy", "message": "Tor offen"}),
        ),
        (
            "climate_out",
            json!({"target": {"entity_id": "climate.buero"}}),
        ),
        ("comment", json!({})),
    ];
    assert_eq!(minimal.len(), catalog().len());
    for (kind, cfg) in minimal {
        let c = circuit("c", vec![node("x", kind, cfg)], vec![]);
        assert!(codes(&c).is_empty(), "{kind}: {:?}", issues(&c));
    }
}

#[test]
fn normalize_fills_defaults_keeps_unknown_keys_and_is_idempotent() {
    let mut c = example();
    c["zusatz"] = json!({"farbe": "blau"});
    c["nodes"][3]["config"]["eigen"] = json!(1);
    c["nodes"][3]["notiz"] = json!("x");
    c["edges"][0]["stil"] = json!("gestrichelt");
    c["nodes"][5]["config"] = Value::Null;
    let once = serde_json::to_value(normalize(typed(&c)).unwrap()).unwrap();
    assert_eq!(once["zusatz"], json!({"farbe": "blau"}));
    assert_eq!(
        once["nodes"][3]["config"],
        json!({"mode": "or", "eigen": 1})
    );
    assert_eq!(once["nodes"][3]["notiz"], "x");
    assert_eq!(once["edges"][0]["stil"], "gestrichelt");
    assert_eq!(once["nodes"][5]["config"], json!({}));
    assert_eq!(once["enabled"], true);
    assert_eq!(
        once["nodes"][0]["config"]["weekdays"],
        json!([0, 1, 2, 3, 4, 5, 6])
    );
    assert_eq!(
        once["nodes"][2]["config"],
        json!({"mode": "pulse", "duration_s": 600})
    );
    assert_eq!(
        once["nodes"][7]["config"],
        json!({"target": {"label_id": ["aussenlicht_firma"]}, "exclude": [], "on_action": "turn_on", "off_action": "turn_off", "on_start": "none", "data": {}})
    );
    let twice = serde_json::to_value(normalize(typed(&once)).unwrap()).unwrap();
    assert_eq!(once, twice);

    let climate = circuit(
        "c",
        vec![node("k", "climate_out", json!({"on": {"temperature": 21}}))],
        vec![],
    );
    let n = serde_json::to_value(normalize(typed(&climate)).unwrap()).unwrap();
    assert_eq!(
        n["nodes"][0]["config"]["on"],
        json!({"temperature": 21, "hvac_mode": "heat"})
    );
    assert_eq!(
        n["nodes"][0]["config"]["off"],
        json!({"hvac_mode": "off", "temperature": null})
    );

    let mut broken = example();
    broken["nodes"][1]["config"] = json!("kaputt");
    let e = normalize(typed(&broken)).unwrap_err();
    assert_eq!(
        (
            e.code.as_str(),
            e.issues[0].code.as_str(),
            e.issues[0].path.as_str()
        ),
        ("invalid", "bad_config", "nodes[1].config")
    );
    assert_eq!(
        msp_automaton::automaton_normalize("{").unwrap_err().code,
        "bad_json"
    );
}

#[test]
fn example_is_valid() {
    assert_eq!(issues(&example()), vec![]);
}

#[test]
fn ids_types_edges_and_ports() {
    let mut c = example();
    c["id"] = json!("Außenlicht");
    c["nodes"][1]["id"] = json!("n1");
    c["nodes"][4]["type"] = json!("gibts_nicht");
    c["edges"][1]["id"] = c["edges"][0]["id"].clone();
    c["edges"].as_array_mut().unwrap().extend([
        wire("fehlt", "oder"),
        json!({"id": "p1", "source": "licht", "target": "oder"}),
        json!({"id": "p2", "source": "n1", "target": "notiz"}),
        json!({"id": "p3", "source": "oder", "target": "und", "target_port": "set"}),
        json!({"id": "p4", "source": "oder", "target": "und"}),
    ]);
    let got = codes(&c);
    for want in [
        err("invalid_id", None),
        err("duplicate_id", Some("n1")),
        err("unknown_type", Some("urlaub")),
        err("duplicate_id", None),
        err("unknown_node", None),
        err("unknown_port", Some("licht")),
        err("unknown_port", Some("notiz")),
        err("unknown_port", Some("und")),
        err("duplicate_edge", Some("und")),
    ] {
        assert!(got.contains(&want), "{want:?} fehlt in {got:?}");
    }
    let notiz = issues(&c)
        .into_iter()
        .find(|i| i.node.as_deref() == Some("notiz"))
        .unwrap();
    assert_eq!(
        (notiz.path.as_str(), notiz.message.as_str()),
        ("edges[9].target_port", "Notizzettel haben keine Anschlüsse")
    );
}

#[test]
fn cycle_reports_only_nodes_on_the_cycle() {
    let c = circuit(
        "c",
        vec![
            node("k", "constant", json!({})),
            node("a", "gate", json!({"mode": "or"})),
            node("b", "not", json!({})),
            node("s", "gate", json!({})),
            light("l"),
        ],
        vec![
            wire("k", "a"),
            wire("a", "b"),
            wire("b", "a"),
            wire("b", "l"),
            wire("s", "s"),
        ],
    );
    let cyc: Vec<Issue> = issues(&c)
        .into_iter()
        .filter(|i| i.code == "cycle")
        .collect();
    let nodes: Vec<&str> = cyc.iter().filter_map(|i| i.node.as_deref()).collect();
    assert_eq!(
        nodes,
        ["a", "b", "s"],
        "Ausgang l liegt nur dahinter, s ist eine Schleife auf sich selbst"
    );
    assert!(
        cyc.iter()
            .all(|i| i.level == Level::Error && i.message.contains("a, b, s"))
    );
}

#[test]
fn latch_feeds_back_without_cycle_error_is_not_possible() {
    // Rückkopplung bleibt auch über einen Speicher ein Zyklus (v1: keine Zyklen)
    let c = circuit(
        "c",
        vec![node("m", "latch", json!({})), node("n", "not", json!({}))],
        vec![
            wire("m", "n"),
            json!({"id": "e2", "source": "n", "target": "m", "target_port": "toggle"}),
        ],
    );
    assert_eq!(
        codes(&c),
        [err("cycle", Some("m")), err("cycle", Some("n"))]
    );
}

#[test]
fn required_fields_and_outputs_without_target() {
    let c = circuit(
        "c",
        vec![
            node("e", "entity", json!({})),
            node(
                "eq",
                "entity",
                json!({"entity_id": "sensor.x", "mode": "equals"}),
            ),
            node(
                "ab",
                "entity",
                json!({"entity_id": "sensor.x", "mode": "above"}),
            ),
            node(
                "ok",
                "entity",
                json!({"entity_id": "sensor.x", "value": ""}),
            ),
            node(
                "sw",
                "switch_out",
                json!({"target": {"entity_id": [], "area_id": ""}}),
            ),
            node("sc", "scene_out", json!({})),
            node("no", "notify_out", json!({"message": "x"})),
            node("nm", "notify_out", json!({"service": "notify.handy"})),
            node("cl", "climate_out", json!({})),
        ],
        vec![],
    );
    assert_eq!(
        codes(&c),
        [
            err("required", Some("e")),
            err("required", Some("eq")),
            err("required", Some("ab")),
            err("no_target", Some("sw")),
            err("no_target", Some("sc")),
            err("no_target", Some("no")),
            err("required", Some("nm")),
            err("no_target", Some("cl")),
        ],
        "value ist nur bei equals Pflicht"
    );
    assert_eq!(issues(&c)[0].path, "nodes[0].config.entity_id");
}

#[test]
fn wrong_values_and_time_windows() {
    let c = circuit(
        "c",
        vec![
            node("a", "entity", json!({"entity_id": "kein_punkt"})),
            node("b", "gate", json!({"mode": "vielleicht"})),
            node("c", "timer", json!({"duration_s": -1})),
            node("d", "time_window", json!({"weekdays": [1, 7]})),
            node("e", "scene_out", json!({"on_entity": "light.hof"})),
            node("f", "switch_out", json!({"target": {"device_id": "x"}})),
            node("g", "sun", json!({"elevation": 91})),
            node(
                "h",
                "time_window",
                json!({"end": {"kind": "time", "time": "25:00"}}),
            ),
            node("i", "time_window", json!({"weekdays": []})),
            node(
                "j",
                "time_window",
                json!({"start": {"kind": "sun", "event": "mittag"}}),
            ),
            node(
                "k",
                "notify_out",
                json!({"service": "notify", "message": "x"}),
            ),
            node("l", "constant", json!({"value": "ja"})),
        ],
        vec![],
    );
    assert_eq!(
        codes(&c),
        [
            err("invalid_value", Some("a")),
            err("invalid_value", Some("b")),
            err("invalid_value", Some("c")),
            err("invalid_value", Some("d")),
            err("invalid_value", Some("e")),
            err("invalid_value", Some("f")),
            err("invalid_value", Some("g")),
            err("invalid_window", Some("h")),
            err("invalid_window", Some("i")),
            err("invalid_config", Some("j")),
            err("invalid_value", Some("k")),
            err("invalid_value", Some("l")),
        ]
    );
}

#[test]
fn too_short_pulses_are_warned_and_raised_by_normalize() {
    // Impulse unter 0,1 s (auch 0) wären nie sichtbar; Verzögerungen dürfen 0 s sein, Bruchteile sind erlaubt.
    let c = circuit(
        "c",
        vec![
            node("b", "button", json!({"duration_s": 0})),
            node("p", "timer", json!({"mode": "pulse", "duration_s": 0.05})),
            node("d", "timer", json!({"mode": "delay", "duration_s": 0})),
            node("ok", "button", json!({"duration_s": 0.5})),
        ],
        vec![],
    );
    let short: Vec<(String, Option<String>)> = issues(&c)
        .into_iter()
        .filter(|i| i.code == "pulse_too_short")
        .inspect(|i| assert_eq!(i.level, Level::Warning))
        .map(|i| (i.path, i.node))
        .collect();
    assert_eq!(
        short,
        [
            ("nodes[0].config.duration_s".to_string(), Some("b".into())),
            ("nodes[1].config.duration_s".to_string(), Some("p".into())),
        ]
    );
    assert!(codes(&c).is_empty(), "nur Warnungen");

    let n = normalize(typed(&c)).unwrap();
    let durations: Vec<&Value> = n.nodes.iter().map(|x| &x.config["duration_s"]).collect();
    assert_eq!(
        durations,
        [&json!(0.1), &json!(0.1), &json!(0), &json!(0.5)]
    );
    assert_eq!(normalize(n.clone()).unwrap(), n, "idempotent");
    assert!(validate(&n).iter().all(|i| i.code != "pulse_too_short"));
}

#[test]
fn open_inputs_are_warnings() {
    let c = circuit(
        "c",
        vec![
            node("g", "gate", json!({})),
            node("n", "not", json!({})),
            node("m", "latch", json!({})),
            node("k", "constant", json!({})),
            light("l"),
        ],
        vec![wire_port("k", "m", "reset")],
    );
    let warn: Vec<(String, Option<String>)> = issues(&c)
        .into_iter()
        .filter(|i| i.level == Level::Warning)
        .map(|i| (i.code, i.node))
        .collect();
    assert_eq!(
        warn,
        [
            err("input_open", Some("g")),
            err("input_open", Some("n")),
            err("input_open", Some("l"))
        ],
        "latch hat einen Eingang"
    );
    assert!(codes(&c).is_empty(), "nur Warnungen: der Schaltplan läuft");
}
