//! Engine: jeder Blocktyp, Flanken, Glitches, Neustart, on_start, deaktiviert, Fehler-Isolation.

mod util;

use msp_automaton::engine::{Change, Engine, ON_LIKE, Output};
use serde_json::{Value, json};
use util::*;

const S: i64 = 1000;

fn change(circuit: &str, node: &str, value: bool) -> Change {
    Change {
        circuit: circuit.into(),
        node: node.into(),
        value,
    }
}

fn sensor(id: &str, entity: &str) -> Value {
    node(id, "entity", json!({"entity_id": entity}))
}

/// Eingang (Entität `binary_sensor.<name>`) → Block `kind` → Licht; liefert Engine nach dem Laden mit „off“.
fn chain(kind: &str, config: Value) -> Engine {
    let c = circuit(
        "c",
        vec![
            sensor("a", "binary_sensor.a"),
            node("x", kind, config),
            light("l"),
        ],
        vec![wire("a", "x"), wire("x", "l")],
    );
    start(c, states(&[("binary_sensor.a", "off")]), 0).0
}

/// Eingang `binary_sensor.a` → Ausgang `x` vom Typ `kind`; Engine nach dem Laden mit „off“.
fn output(kind: &str, config: Value) -> Engine {
    let c = circuit(
        "c",
        vec![sensor("a", "binary_sensor.a"), node("x", kind, config)],
        vec![wire("a", "x")],
    );
    start(c, states(&[("binary_sensor.a", "off")]), 0).0
}

fn set_a(e: &mut Engine, state: &str, t: i64) -> Output {
    e.state_changed("binary_sensor.a", st(state), t)
}

// ---------- entity ----------

#[test]
fn entity_on_like_and_output_acts_only_on_change() {
    let c = circuit(
        "hof",
        vec![sensor("m", "binary_sensor.bewegung"), light("l")],
        vec![wire("m", "l")],
    );
    let (mut e, out) = start(c, states(&[("binary_sensor.bewegung", "on")]), 0);
    assert!(
        out.actions.is_empty(),
        "on_start none: Wert still übernehmen"
    );
    assert_eq!(out.changes, vec![change("hof", "l", true)]);
    assert_eq!(out.dirty, vec!["hof".to_string()]);

    let out = e.state_changed("binary_sensor.bewegung", st("off"), S);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert_eq!(out.actions[0].target.entity_id, ["light.hof"]);
    assert_eq!(out.changes, vec![change("hof", "l", false)]);

    let out = e.state_changed("binary_sensor.bewegung", st("off"), 2 * S);
    assert_eq!(out, Output::default(), "kein Wechsel, nichts zu tun");

    for s in ON_LIKE {
        e.state_changed("binary_sensor.bewegung", st(s), 3 * S);
        assert!(value(&e, "hof", "m"), "{s} ist ein-artig");
        e.state_changed("binary_sensor.bewegung", st("off"), 3 * S);
    }
    for s in ["off", "closed", "not_home", "idle", "locked", "42"] {
        e.state_changed("binary_sensor.bewegung", st(s), 4 * S);
        assert!(!value(&e, "hof", "m"), "{s} ist nicht ein-artig");
    }
}

#[test]
fn entity_equals_with_and_without_attribute() {
    let c = circuit(
        "c",
        vec![
            node(
                "s",
                "entity",
                json!({"entity_id": "climate.bad", "mode": "equals", "value": "heat"}),
            ),
            node(
                "a",
                "entity",
                json!({"entity_id": "climate.bad", "mode": "equals", "value": "21", "attribute": "temperature"}),
            ),
        ],
        vec![],
    );
    let (mut e, _) = start(
        c,
        [(
            "climate.bad".to_string(),
            st_attr("heat", json!({"temperature": 21})),
        )]
        .into(),
        0,
    );
    assert!(value(&e, "c", "s") && value(&e, "c", "a"));
    e.state_changed(
        "climate.bad",
        st_attr("off", json!({"temperature": 19.5})),
        S,
    );
    assert!(!value(&e, "c", "s") && !value(&e, "c", "a"));
    e.state_changed(
        "climate.bad",
        st_attr("heat", json!({"temperature": 21.0})),
        2 * S,
    );
    assert!(value(&e, "c", "a"), "Zahlen numerisch: 21.0 = „21“");
}

#[test]
fn entity_threshold_with_hysteresis() {
    let above = json!({"entity_id": "sensor.t", "mode": "above", "threshold": 20, "hysteresis": 1});
    let below = json!({"entity_id": "sensor.t", "mode": "below", "threshold": 20, "hysteresis": 1});
    let c = circuit(
        "c",
        vec![node("hi", "entity", above), node("lo", "entity", below)],
        vec![],
    );
    let (mut e, _) = start(c, states(&[("sensor.t", "19.5")]), 0);
    let mut check = |t: &str, hi: bool, lo: bool| {
        e.state_changed("sensor.t", st(t), S);
        assert_eq!(
            (value(&e, "c", "hi"), value(&e, "c", "lo")),
            (hi, lo),
            "bei {t}"
        );
    };
    check("19.5", false, true);
    check("20", false, true); // im Band: unter bleibt an
    check("20.5", true, true); // über an; unter noch im Band (< 21)
    check("21", true, false);
    check("19.5", true, true); // über bleibt im Band an
    check("19", false, true);
    check("abc", false, true); // keine Zahl → wie nicht verfügbar (keep)
}

#[test]
fn entity_threshold_without_hysteresis_and_on_attribute() {
    let cfg =
        json!({"entity_id": "sensor.w", "mode": "above", "threshold": 5, "attribute": "speed"});
    let c = circuit("c", vec![node("x", "entity", cfg)], vec![]);
    let (mut e, _) = start(
        c,
        [("sensor.w".to_string(), st_attr("ok", json!({"speed": 5})))].into(),
        0,
    );
    assert!(
        !value(&e, "c", "x"),
        "genau auf der Schwelle ist nicht darüber"
    );
    e.state_changed("sensor.w", st_attr("ok", json!({"speed": "5.1"})), S);
    assert!(value(&e, "c", "x"));
    e.state_changed("sensor.w", st_attr("ok", json!({})), S);
    assert!(
        value(&e, "c", "x"),
        "Attribut fehlt → wie nicht verfügbar (keep)"
    );
}

#[test]
fn entity_unavailable_keep_or_off() {
    let c = circuit(
        "c",
        vec![
            node("k", "entity", json!({"entity_id": "switch.p"})),
            node(
                "o",
                "entity",
                json!({"entity_id": "switch.p", "on_unavailable": "off"}),
            ),
        ],
        vec![],
    );
    let (mut e, _) = start(c, states(&[("switch.p", "on")]), 0);
    for s in ["unavailable", "unknown"] {
        e.state_changed("switch.p", st(s), S);
        assert!(value(&e, "c", "k"), "keep hält bei {s}");
        assert!(!value(&e, "c", "o"), "off bei {s}");
        e.state_changed("switch.p", st("on"), S);
    }
    let out = e.state_changed("switch.p", None, 2 * S);
    assert!(value(&e, "c", "k") && !value(&e, "c", "o"));
    assert_eq!(out.errors.len(), 2);
    assert!(out.errors.iter().all(|x| x.code == "entity_missing"));
    assert_eq!(e.values("c").unwrap().errors.len(), 2);
    e.state_changed("switch.p", st("off"), 3 * S);
    assert!(e.values("c").unwrap().errors.is_empty());
}

#[test]
fn missing_entity_at_load_is_reported_and_keep_starts_off() {
    let c = circuit(
        "c",
        vec![sensor("a", "binary_sensor.fehlt"), light("l")],
        vec![wire("a", "l")],
    );
    let (e, out) = start(c, states(&[]), 0);
    assert_eq!(out.errors.len(), 1);
    assert_eq!(
        (out.errors[0].code.as_str(), out.errors[0].node.as_deref()),
        ("entity_missing", Some("a"))
    );
    assert!(!value(&e, "c", "a"));
    assert_eq!(e.entities(), ["binary_sensor.fehlt"]);
}

// ---------- button ----------

#[test]
fn button_pulses_on_state_change_but_not_from_or_to_unavailable() {
    let c = circuit(
        "c",
        vec![
            node(
                "b",
                "button",
                json!({"entity_id": "event.taster_hof", "duration_s": 2}),
            ),
            light("l"),
        ],
        vec![wire("b", "l")],
    );
    let (mut e, out) = start(
        c,
        states(&[("event.taster_hof", "2026-12-16T10:00:00.000+00:00")]),
        0,
    );
    assert!(!value(&e, "c", "b") && out.next_wakeup.is_none());

    let out = e.state_changed(
        "event.taster_hof",
        st("2026-12-16T10:00:05.000+00:00"),
        10 * S,
    );
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.next_wakeup, Some(12 * S));
    let out = e.state_changed(
        "event.taster_hof",
        st("2026-12-16T10:00:06.000+00:00"),
        11 * S,
    );
    assert!(out.actions.is_empty(), "erneuter Druck verlängert nur");
    assert_eq!(out.next_wakeup, Some(13 * S));
    assert!(e.advance(12 * S).actions.is_empty());
    let out = e.advance(13 * S);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert_eq!(out.next_wakeup, None);

    for (s, t) in [
        ("unavailable", 20),
        ("2026-12-16T10:01:00.000+00:00", 21),
        ("unknown", 22),
    ] {
        let out = e.state_changed("event.taster_hof", st(s), t * S);
        assert!(out.actions.is_empty(), "kein Impuls bei {s}");
    }
    // von unknown auf einen Zeitstempel ist bei event-Entitäten ein Druck (siehe unten)
    let out = e.state_changed(
        "event.taster_hof",
        st("2026-12-16T10:02:00.000+00:00"),
        23 * S,
    );
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    e.advance(25 * S);
    // nur Attribute geändert: kein Zustandswechsel
    let out = e.state_changed(
        "event.taster_hof",
        st_attr("2026-12-16T10:02:00.000+00:00", json!({"event_type": "x"})),
        30 * S,
    );
    assert!(out.actions.is_empty());
}

#[test]
fn button_first_press_from_unknown_counts_only_for_press_domains() {
    // event, button und input_button stehen vor dem ersten Druck auf unknown, danach auf dessen Zeitstempel.
    for (entity, first_press) in [
        ("event.taster_hof", true),
        ("button.klingel", true),
        ("input_button.tor_auf", true),
        ("sensor.zaehler", false),
    ] {
        let c = circuit(
            "c",
            vec![
                node("b", "button", json!({"entity_id": entity})),
                light("l"),
            ],
            vec![wire("b", "l")],
        );
        let (mut e, _) = start(c, states(&[(entity, "unknown")]), 0);
        let out = e.state_changed(entity, st("2026-12-16T10:00:00.000+00:00"), S);
        assert_eq!(!out.actions.is_empty(), first_press, "{entity}");
        e.advance(3 * S);
        // ein Wechsel zwischen zwei Werten zählt bei jeder Domain
        let out = e.state_changed(entity, st("2026-12-16T10:00:09.000+00:00"), 4 * S);
        assert_eq!(
            services(&out),
            [("homeassistant.turn_on".to_string(), true)],
            "{entity}"
        );
        e.advance(6 * S);
        // zu unknown oder unavailable und von unavailable zurück: kein Druck
        for (s, t) in [
            ("unknown", 7),
            ("unavailable", 8),
            ("2026-12-16T10:00:20.000+00:00", 9),
        ] {
            let out = e.state_changed(entity, st(s), t * S);
            assert!(out.actions.is_empty(), "{entity}: kein Impuls bei {s}");
        }
    }
}

#[test]
fn zero_pulse_duration_still_gives_a_visible_pulse() {
    // Älter gespeichert, nicht normalisiert: 0 s gälten nur innerhalb eines Durchgangs, darum mindestens 0,1 s.
    let c = circuit(
        "c",
        vec![node("b", "button", json!({"duration_s": 0})), light("l")],
        vec![wire("b", "l")],
    );
    let (mut e, _) = start(c, states(&[]), 0);
    let out = e.press("c", "b", S).unwrap();
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.next_wakeup, Some(S + 100));

    let mut e = chain("timer", json!({"mode": "pulse", "duration_s": 0}));
    let out = set_a(&mut e, "on", S);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.next_wakeup, Some(S + 100));
    assert_eq!(
        services(&e.advance(S + 100)),
        [("homeassistant.turn_off".to_string(), false)]
    );
}

#[test]
fn virtual_press() {
    let c = circuit(
        "c",
        vec![
            node("b", "button", json!({})),
            light("l"),
            node("n", "not", json!({})),
        ],
        vec![wire("b", "l")],
    );
    let (mut e, _) = start(c, states(&[]), 0);
    let out = e.press("c", "b", 5 * S).unwrap();
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.next_wakeup, Some(6 * S), "Standard 1 s");
    assert_eq!(e.press("c", "n", 0).unwrap_err().code, "not_a_button");
    assert_eq!(e.press("c", "fehlt", 0).unwrap_err().code, "not_found");
    assert_eq!(e.press("fehlt", "b", 0).unwrap_err().code, "not_found");
}

// ---------- constant, gate, not ----------

fn gate_value(mode: &str, inputs: &[bool]) -> bool {
    let mut nodes: Vec<Value> = inputs
        .iter()
        .enumerate()
        .map(|(i, v)| node(&format!("k{i}"), "constant", json!({"value": v})))
        .collect();
    let edges = (0..inputs.len())
        .map(|i| wire(&format!("k{i}"), "g"))
        .collect();
    nodes.push(node("g", "gate", json!({"mode": mode})));
    let (e, _) = start(circuit("c", nodes, edges), states(&[]), 0);
    value(&e, "c", "g")
}

#[test]
fn gate_modes_without_and_with_many_inputs() {
    for mode in ["and", "or", "xor", "nand", "nor", "xnor"] {
        assert!(!gate_value(mode, &[]), "{mode} ohne Eingang ist aus");
    }
    let cases: [(&[bool], [bool; 6]); 6] = [
        //                    and    or     xor    nand   nor    xnor
        (&[false], [false, false, false, true, true, true]),
        (&[true], [true, true, true, false, false, false]),
        (&[true, false], [false, true, true, true, false, false]),
        (&[true, true], [true, true, false, false, false, true]),
        (
            &[true, true, true, false, false],
            [false, true, true, true, false, false],
        ),
        (
            &[true, true, true, true, true],
            [true, true, true, false, false, false],
        ),
    ];
    for (inputs, expected) in cases {
        for (mode, want) in ["and", "or", "xor", "nand", "nor", "xnor"]
            .into_iter()
            .zip(expected)
        {
            assert_eq!(gate_value(mode, inputs), want, "{mode} {inputs:?}");
        }
    }
    assert!(
        gate_value("xnor", &[false, false]),
        "xnor: null an ist gerade"
    );
}

#[test]
fn not_block() {
    let c = circuit(
        "c",
        vec![
            node("k1", "constant", json!({"value": true})),
            node("k0", "constant", json!({})),
            node("n0", "not", json!({})),
            node("n1", "not", json!({})),
            node("n2", "not", json!({})),
            node("n3", "not", json!({})),
        ],
        vec![
            wire("k0", "n1"),
            wire("k1", "n2"),
            wire("k0", "n3"),
            wire("k1", "n3"),
        ],
    );
    let (e, _) = start(c, states(&[]), 0);
    let v = e.values("c").unwrap().nodes;
    assert_eq!(
        (v["n0"], v["n1"], v["n2"], v["n3"]),
        (false, true, false, false)
    );
}

#[test]
fn constant_with_on_start_sync() {
    let c = circuit(
        "c",
        vec![
            node("k", "constant", json!({"value": true})),
            node(
                "l",
                "switch_out",
                json!({"target": {"area_id": ["hof"]}, "on_start": "sync"}),
            ),
        ],
        vec![wire("k", "l")],
    );
    let (_, out) = start(c, states(&[]), 0);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.actions[0].target.area_id, ["hof"]);
}

#[test]
fn glitch_free_a_and_not_a() {
    let c = circuit(
        "c",
        vec![
            node("g", "gate", json!({"mode": "and"})),
            light("l"),
            node("n", "not", json!({})),
            sensor("a", "binary_sensor.a"),
        ],
        vec![
            wire("g", "l"),
            wire("a", "g"),
            wire("n", "g"),
            wire("a", "n"),
        ],
    );
    let (mut e, out) = start(c, states(&[("binary_sensor.a", "off")]), 0);
    assert_eq!(out.changes, vec![change("c", "l", false)]);
    for i in 1..20 {
        let out = set_a(&mut e, if i % 2 == 1 { "on" } else { "off" }, i * S);
        assert!(
            out.actions.is_empty() && out.changes.is_empty(),
            "A UND NICHT A darf nie an gehen"
        );
        assert!(!value(&e, "c", "g"));
    }
}

// ---------- timer ----------

#[test]
fn timer_delay_queues_every_change() {
    let mut e = chain("timer", json!({"mode": "delay", "duration_s": 10}));
    set_a(&mut e, "on", S);
    let out = set_a(&mut e, "off", 3 * S);
    assert!(out.actions.is_empty());
    assert_eq!(out.next_wakeup, Some(11 * S));
    let out = e.advance(11 * S);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(out.next_wakeup, Some(13 * S));
    let out = e.advance(13 * S);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert_eq!(out.next_wakeup, None);
}

#[test]
fn timer_on_delay() {
    let mut e = chain("timer", json!({"mode": "on_delay", "duration_s": 10}));
    assert_eq!(set_a(&mut e, "on", S).next_wakeup, Some(11 * S));
    assert_eq!(
        set_a(&mut e, "off", 5 * S).next_wakeup,
        None,
        "zu kurz: abgebrochen"
    );
    assert!(e.advance(11 * S).actions.is_empty());
    set_a(&mut e, "on", 6 * S);
    assert_eq!(
        services(&e.advance(16 * S)),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(
        services(&set_a(&mut e, "off", 20 * S)),
        [("homeassistant.turn_off".to_string(), false)]
    );
}

#[test]
fn timer_off_delay() {
    let mut e = chain("timer", json!({"mode": "off_delay", "duration_s": 10}));
    assert_eq!(
        services(&set_a(&mut e, "on", S)),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert_eq!(set_a(&mut e, "off", 2 * S).next_wakeup, Some(12 * S));
    let out = set_a(&mut e, "on", 5 * S);
    assert!(
        out.actions.is_empty() && out.next_wakeup.is_none(),
        "Nachlauf abgebrochen, bleibt an"
    );
    assert_eq!(set_a(&mut e, "off", 6 * S).next_wakeup, Some(16 * S));
    assert_eq!(
        services(&e.advance(16 * S)),
        [("homeassistant.turn_off".to_string(), false)]
    );
}

#[test]
fn timer_pulse_extends_on_new_edge() {
    let mut e = chain("timer", json!({"mode": "pulse", "duration_s": 10}));
    assert_eq!(
        services(&set_a(&mut e, "on", S)),
        [("homeassistant.turn_on".to_string(), true)]
    );
    assert!(
        set_a(&mut e, "off", 2 * S).actions.is_empty(),
        "fallende Flanke ändert nichts"
    );
    assert_eq!(set_a(&mut e, "on", 5 * S).next_wakeup, Some(15 * S));
    assert!(e.advance(11 * S).actions.is_empty());
    assert_eq!(
        services(&e.advance(15 * S)),
        [("homeassistant.turn_off".to_string(), false)]
    );
}

#[test]
fn timer_zero_duration_and_steady_input_at_start() {
    let mut e = chain("timer", json!({"mode": "on_delay", "duration_s": 0}));
    assert_eq!(
        services(&set_a(&mut e, "on", S)),
        [("homeassistant.turn_on".to_string(), true)]
    );
    let c = circuit(
        "c",
        vec![
            node("k", "constant", json!({"value": true})),
            node("t", "timer", json!({"mode": "delay"})),
        ],
        vec![wire("k", "t")],
    );
    let (e, out) = start(c, states(&[]), 0);
    assert!(
        value(&e, "c", "t"),
        "erster Start: Eingang gilt als lange stabil"
    );
    assert_eq!(out.next_wakeup, None);
}

// ---------- latch ----------

fn latch_circuit(initial: bool) -> Value {
    circuit(
        "c",
        vec![
            sensor("s", "binary_sensor.set"),
            sensor("r", "binary_sensor.reset"),
            sensor("g", "binary_sensor.toggle"),
            sensor("b", "binary_sensor.both"),
            node("m", "latch", json!({"initial": initial})),
            light("l"),
        ],
        vec![
            wire_port("s", "m", "set"),
            wire_port("r", "m", "reset"),
            wire_port("g", "m", "toggle"),
            wire_port("b", "m", "set"),
            wire_port("b", "m", "reset"),
            wire("m", "l"),
        ],
    )
}

#[test]
fn latch_edges_and_reset_priority() {
    let all_off = states(&[
        ("binary_sensor.set", "off"),
        ("binary_sensor.reset", "off"),
        ("binary_sensor.toggle", "off"),
        ("binary_sensor.both", "off"),
    ]);
    let (mut e, _) = start(latch_circuit(false), all_off.clone(), 0);
    let mut flip = |entity: &str, state: &str| {
        e.state_changed(entity, st(state), S);
        value(&e, "c", "m")
    };
    assert!(flip("binary_sensor.set", "on"));
    assert!(flip("binary_sensor.set", "off"), "nur Flanken zählen");
    assert!(!flip("binary_sensor.reset", "on"));
    assert!(
        flip("binary_sensor.set", "on"),
        "set-Flanke wirkt, auch wenn reset noch an ist"
    );
    assert!(flip("binary_sensor.set", "off"));
    assert!(
        flip("binary_sensor.reset", "off"),
        "fallende Flanke ändert nichts"
    );
    assert!(!flip("binary_sensor.toggle", "on"));
    assert!(!flip("binary_sensor.toggle", "off"));
    assert!(flip("binary_sensor.toggle", "on"));
    assert!(flip("binary_sensor.toggle", "off"));
    assert!(!flip("binary_sensor.reset", "on"));
    assert!(!flip("binary_sensor.reset", "off"));
    assert!(
        !flip("binary_sensor.both", "on"),
        "gleichzeitig set und reset: reset gewinnt"
    );
    assert!(!flip("binary_sensor.both", "off"));
    assert!(flip("binary_sensor.set", "on"));
    assert!(
        !flip("binary_sensor.both", "on"),
        "reset-Flanke gewinnt auch bei schon anliegendem set"
    );

    let (e, _) = start(latch_circuit(true), all_off, 0);
    assert!(value(&e, "c", "m"), "Anfangswert");
}

// ---------- Ausgänge ----------

#[test]
fn switch_out_actions_target_exclude_data() {
    let cfg = json!({
        "target": {"label_id": "aussenlicht", "floor_id": ["eg"]},
        "exclude": ["light.einfahrt"],
        "on_action": "toggle", "off_action": "none",
        "data": {"brightness_pct": 80}
    });
    let mut e = output("switch_out", cfg);
    let out = set_a(&mut e, "on", S);
    let a = &out.actions[0];
    assert_eq!(
        (
            a.service.as_str(),
            a.value,
            a.node.as_str(),
            a.circuit.as_str()
        ),
        ("homeassistant.toggle", true, "x", "c")
    );
    assert_eq!(
        (a.target.label_id.clone(), a.target.floor_id.clone()),
        (vec!["aussenlicht".to_string()], vec!["eg".to_string()])
    );
    assert_eq!(a.exclude, ["light.einfahrt"]);
    assert_eq!(a.data["brightness_pct"], 80);
    let out = set_a(&mut e, "off", 2 * S);
    assert!(out.actions.is_empty(), "off_action none");
    assert_eq!(
        out.changes,
        vec![change("c", "x", false)],
        "Signal wird trotzdem gemeldet"
    );
}

#[test]
fn scene_out_scene_and_script() {
    let mut e = output(
        "scene_out",
        json!({"on_entity": "scene.abend", "off_entity": "script.alles_aus"}),
    );
    let out = set_a(&mut e, "on", S);
    assert_eq!(services(&out), [("scene.turn_on".to_string(), true)]);
    assert_eq!(out.actions[0].target.entity_id, ["scene.abend"]);
    let out = set_a(&mut e, "off", 2 * S);
    assert_eq!(services(&out), [("script.turn_on".to_string(), false)]);

    let mut e = output("scene_out", json!({"on_entity": "scene.abend"}));
    set_a(&mut e, "on", S);
    assert!(
        set_a(&mut e, "off", 2 * S).actions.is_empty(),
        "ohne B bei aus nichts"
    );
}

#[test]
fn notify_out_edges() {
    for (edge, on, off) in [
        ("rising", true, false),
        ("falling", false, true),
        ("both", true, true),
    ] {
        let mut e = output(
            "notify_out",
            json!({"service": "notify.handy", "title": "Halle", "message": "Tor offen", "edge": edge}),
        );
        let out = set_a(&mut e, "on", S);
        assert_eq!(out.actions.len(), usize::from(on), "{edge} an");
        if on {
            assert_eq!(out.actions[0].service, "notify.handy");
            assert_eq!(
                Value::Object(out.actions[0].data.clone()),
                json!({"message": "Tor offen", "title": "Halle"})
            );
        }
        assert_eq!(
            set_a(&mut e, "off", 2 * S).actions.len(),
            usize::from(off),
            "{edge} aus"
        );
    }
    let mut e = output(
        "notify_out",
        json!({"service": "notify.handy", "message": "x"}),
    );
    assert_eq!(
        Value::Object(set_a(&mut e, "on", S).actions[0].data.clone()),
        json!({"message": "x"}),
        "ohne Titel"
    );
}

#[test]
fn climate_out_mode_and_temperature() {
    let cfg = json!({"target": {"entity_id": "climate.buero"}, "on": {"temperature": 21}, "off": {"hvac_mode": "off"}});
    let mut e = output("climate_out", cfg);
    let out = set_a(&mut e, "on", S);
    assert_eq!(
        services(&out),
        [("climate.set_temperature".to_string(), true)]
    );
    assert_eq!(
        Value::Object(out.actions[0].data.clone()),
        json!({"hvac_mode": "heat", "temperature": 21.0})
    );
    assert_eq!(out.actions[0].target.entity_id, ["climate.buero"]);
    let out = set_a(&mut e, "off", 2 * S);
    assert_eq!(
        services(&out),
        [("climate.set_hvac_mode".to_string(), false)]
    );
    assert_eq!(
        Value::Object(out.actions[0].data.clone()),
        json!({"hvac_mode": "off"})
    );

    let mut e = output(
        "climate_out",
        json!({"target": {"entity_id": "climate.buero"}, "on": {"hvac_mode": null}, "off": {"hvac_mode": null}}),
    );
    assert!(
        set_a(&mut e, "on", S).actions.is_empty(),
        "alles leer = unverändert"
    );
}

#[test]
fn comment_is_ignored_at_runtime() {
    let c = circuit(
        "c",
        vec![
            node("z", "comment", json!({"text": "Gartenhaus"})),
            node("k", "constant", json!({})),
        ],
        vec![],
    );
    let (e, out) = start(c, states(&[]), 0);
    assert!(out.errors.is_empty());
    assert_eq!(
        e.values("c").unwrap().nodes.keys().collect::<Vec<_>>(),
        ["k"]
    );
}

// ---------- on_start, deaktiviert ----------

#[test]
fn on_start_sync_switches_once_also_when_off() {
    let c = circuit(
        "c",
        vec![
            sensor("a", "binary_sensor.a"),
            node(
                "l",
                "switch_out",
                json!({"target": {"entity_id": "light.hof"}, "on_start": "sync"}),
            ),
        ],
        vec![wire("a", "l")],
    );
    let (_, out) = start(c.clone(), states(&[("binary_sensor.a", "off")]), 0);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    let (_, out) = start(c, states(&[("binary_sensor.a", "on")]), 0);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)]
    );
}

#[test]
fn disabled_circuit_runs_values_but_no_actions() {
    let mut c = circuit(
        "c",
        vec![
            sensor("a", "binary_sensor.a"),
            node(
                "l",
                "switch_out",
                json!({"target": {"entity_id": "light.hof"}, "on_start": "sync"}),
            ),
        ],
        vec![wire("a", "l")],
    );
    c["enabled"] = json!(false);
    let (mut e, out) = start(c, states(&[("binary_sensor.a", "off")]), 0);
    assert!(out.actions.is_empty(), "deaktiviert: auch kein sync");
    let out = set_a(&mut e, "on", S);
    assert!(out.actions.is_empty());
    assert_eq!(out.changes, vec![change("c", "l", true)]);
    assert_eq!(out.dirty, vec!["c".to_string()]);
    assert!(value(&e, "c", "l") && !e.values("c").unwrap().enabled);

    let out = e.set_enabled("c", true, 2 * S).unwrap();
    assert_eq!(
        services(&out),
        [("homeassistant.turn_on".to_string(), true)],
        "Aktivieren wirkt wie ein Start (sync)"
    );
    assert_eq!(out.dirty, vec!["c".to_string()]);
    assert_eq!(
        e.set_enabled("c", true, 3 * S).unwrap(),
        Output::default(),
        "unverändert"
    );
    assert_eq!(
        services(&set_a(&mut e, "off", 4 * S)),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert!(e.set_enabled("c", false, 5 * S).unwrap().actions.is_empty());
    assert_eq!(
        e.set_enabled("fehlt", true, 0).unwrap_err().code,
        "not_found"
    );
}

// ---------- Fehler-Isolation, Verwaltung ----------

#[test]
fn broken_circuit_is_isolated() {
    let bad = circuit(
        "kaputt",
        vec![
            node("g1", "gate", json!({})),
            node("g2", "gate", json!({})),
            light("l"),
        ],
        vec![wire("g1", "g2"), wire("g2", "g1"), wire("g2", "l")],
    );
    let good = circuit(
        "gut",
        vec![sensor("a", "binary_sensor.a"), light("l")],
        vec![wire("a", "l")],
    );
    let mut e = Engine::new(env()).unwrap();
    let out = e.load(
        vec![json!({"name": "ohne ID"}), bad, good],
        None,
        states(&[("binary_sensor.a", "off")]),
        0,
    );
    assert_eq!(
        out.errors
            .iter()
            .filter(|x| x.circuit == "kaputt" && x.code == "cycle")
            .count(),
        2
    );
    assert!(
        out.errors
            .iter()
            .any(|x| x.circuit == "circuits[0]" && x.code == "bad_json")
    );
    assert_eq!(out.changes, vec![change("gut", "l", false)]);
    assert_eq!(
        services(&set_a(&mut e, "on", S)),
        [("homeassistant.turn_on".to_string(), true)]
    );
    let v = e.values("kaputt").unwrap();
    assert!(v.nodes.is_empty() && v.errors.len() == 2);
    assert_eq!(e.entities(), ["binary_sensor.a"]);
}

#[test]
fn absurd_duration_is_rejected_not_overflowing() {
    // 1e16 s liefe als ms über i64 hinaus (Panik bzw. Überlauf), schon > 1 Jahr kann das Backend
    // (Python-datetime) nicht mehr planen; die anderen Schaltpläne müssen weiterlaufen.
    let huge = |kind: &str, cfg: Value| {
        circuit(
            kind,
            vec![node("x", kind, cfg), light("l")],
            vec![wire("x", "l")],
        )
    };
    let good = circuit(
        "gut",
        vec![sensor("a", "binary_sensor.a"), light("l")],
        vec![wire("a", "l")],
    );
    let mut e = Engine::new(env()).unwrap();
    let out = e.load(
        vec![
            huge("button", json!({"duration_s": 1e16})),
            huge("timer", json!({"mode": "pulse", "duration_s": 1e16})),
            good,
        ],
        None,
        states(&[("binary_sensor.a", "off")]),
        0,
    );
    for id in ["button", "timer"] {
        assert!(
            out.errors
                .iter()
                .any(|x| x.circuit == id && x.code == "invalid_value"),
            "{id}: {:?}",
            out.errors
        );
    }
    assert_eq!(e.press("button", "x", S).unwrap_err().code, "not_found");
    assert_eq!(
        services(&set_a(&mut e, "on", S)),
        [("homeassistant.turn_on".to_string(), true)]
    );
}

#[test]
fn upsert_remove_and_entities() {
    let c = circuit(
        "c",
        vec![sensor("a", "binary_sensor.a"), light("l")],
        vec![wire("a", "l")],
    );
    let (mut e, _) = start(c, states(&[("binary_sensor.a", "on")]), 0);
    let c2 = circuit(
        "c",
        vec![sensor("a", "binary_sensor.b"), light("l")],
        vec![wire("a", "l")],
    );
    let out = e.upsert(typed(&c2), states(&[("binary_sensor.b", "off")]), S);
    assert!(out.actions.is_empty(), "neu geladen: on_start none");
    assert_eq!(out.changes, vec![change("c", "l", false)]);
    assert_eq!(e.entities(), ["binary_sensor.b"]);
    assert_eq!(e.remove("c", 2 * S).unwrap().dirty, vec!["c".to_string()]);
    assert_eq!(e.values("c").unwrap_err().code, "not_found");
    assert!(e.entities().is_empty());
    assert_eq!(e.remove("c", 2 * S).unwrap_err().code, "not_found");
}

// ---------- Neustart über Snapshot ----------

#[test]
fn snapshot_restores_latch_and_survives_upsert() {
    let off = states(&[
        ("binary_sensor.set", "off"),
        ("binary_sensor.reset", "off"),
        ("binary_sensor.toggle", "off"),
        ("binary_sensor.both", "off"),
    ]);
    let (mut e, _) = start(latch_circuit(false), off.clone(), 0);
    e.state_changed("binary_sensor.set", st("on"), S);
    let snap = serde_json::to_value(e.snapshot()).unwrap();
    assert_eq!(snap["version"], 1);
    assert_eq!(snap["circuits"]["c"]["m"]["value"], true);

    let mut e2 = Engine::new(env()).unwrap();
    let out = e2.load(vec![latch_circuit(false)], Some(snap), off.clone(), 10 * S);
    assert!(value(&e2, "c", "m"));
    assert!(out.actions.is_empty(), "Ausgang übernimmt still");
    let set_on = states(&[("binary_sensor.set", "on")]);
    e2.upsert(typed(&latch_circuit(false)), set_on, 11 * S);
    assert!(value(&e2, "c", "m"), "upsert behält den Speicher");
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
fn snapshot_restores_running_timer() {
    let (mut e, _) = start(staircase(), states(&[]), 0);
    e.press("treppe", "b", 0).unwrap();
    let snap = serde_json::to_value(e.snapshot()).unwrap();
    assert_eq!(
        snap["circuits"]["treppe"]["t"]["pending"],
        json!([{"t": 600 * S, "value": false}])
    );

    let mut e2 = Engine::new(env()).unwrap();
    let out = e2.load(vec![staircase()], Some(snap), states(&[]), 100 * S);
    assert!(out.actions.is_empty() && value(&e2, "treppe", "l"));
    assert_eq!(out.next_wakeup, Some(600 * S));
    assert_eq!(
        services(&e2.advance(600 * S)),
        [("homeassistant.turn_off".to_string(), false)]
    );
}

#[test]
fn snapshot_deadline_in_the_past_fires_at_advance() {
    let (mut e, _) = start(staircase(), states(&[]), 0);
    e.press("treppe", "b", 0).unwrap();
    let snap = serde_json::to_value(e.snapshot()).unwrap();

    let mut e2 = Engine::new(env()).unwrap();
    let out = e2.load(vec![staircase()], Some(snap), states(&[]), 700 * S);
    assert!(out.actions.is_empty(), "beim Laden noch nichts");
    assert_eq!(
        out.next_wakeup,
        Some(600 * S),
        "Weckzeit liegt in der Vergangenheit → sofort advance"
    );
    let out = e2.advance(700 * S);
    assert_eq!(
        services(&out),
        [("homeassistant.turn_off".to_string(), false)]
    );
    assert_eq!(out.next_wakeup, None);
}

#[test]
fn snapshot_timer_sees_input_change_during_restart() {
    let c = || {
        circuit(
            "c",
            vec![
                sensor("a", "binary_sensor.a"),
                node("t", "timer", json!({"mode": "on_delay", "duration_s": 60})),
                light("l"),
            ],
            vec![wire("a", "t"), wire("t", "l")],
        )
    };
    let (mut e, _) = start(c(), states(&[("binary_sensor.a", "off")]), 0);
    set_a(&mut e, "on", 0);
    let snap = serde_json::to_value(e.snapshot()).unwrap();
    let mut e2 = Engine::new(env()).unwrap();
    let out = e2.load(
        vec![c()],
        Some(snap),
        states(&[("binary_sensor.a", "off")]),
        120 * S,
    );
    assert_eq!(
        out.next_wakeup, None,
        "Eingang fiel während des Neustarts: Verzögerung abgebrochen"
    );
    assert!(e2.advance(120 * S).actions.is_empty() && !value(&e2, "c", "l"));
}

#[test]
fn invalid_snapshot_is_reported_and_ignored() {
    let mut e = Engine::new(env()).unwrap();
    let out = e.load(
        vec![latch_circuit(true)],
        Some(json!({"version": 99, "circuits": {}})),
        states(&[]),
        0,
    );
    assert!(out.errors.iter().any(|x| x.code == "snapshot_invalid"));
    assert!(value(&e, "c", "m"));
    let out = e.load(
        vec![latch_circuit(true)],
        Some(json!("kaputt")),
        states(&[]),
        0,
    );
    assert!(out.errors.iter().any(|x| x.code == "snapshot_invalid"));
}

#[test]
fn snapshot_of_unloadable_circuit_is_kept() {
    let (mut e, _) = start(
        latch_circuit(false),
        states(&[("binary_sensor.set", "off")]),
        0,
    );
    e.state_changed("binary_sensor.set", st("on"), S);
    let snap = serde_json::to_value(e.snapshot()).unwrap();
    let mut broken = latch_circuit(false);
    broken["nodes"][0]["type"] = json!("gibts_nicht");
    let mut e2 = Engine::new(env()).unwrap();
    e2.load(vec![broken], Some(snap.clone()), states(&[]), 2 * S);
    assert_eq!(
        serde_json::to_value(e2.snapshot()).unwrap(),
        snap,
        "Zustand geht nicht verloren"
    );
}

/// Heizung: an unter `threshold` °C, aus ab `threshold` + 1 °C.
fn heating(threshold: f64) -> Value {
    circuit(
        "heizung",
        vec![
            node(
                "kalt",
                "entity",
                json!({"entity_id": "sensor.temperatur", "mode": "below", "threshold": threshold, "hysteresis": 1}),
            ),
            light("l"),
        ],
        vec![wire("kalt", "l")],
    )
}

/// Heizung bei 20,5 °C: aufgeheizt von 19,5 °C, also an (im Band 20 … 21).
fn heating_in_band() -> Engine {
    let (mut e, _) = start(heating(20.0), states(&[("sensor.temperatur", "19.5")]), 0);
    e.state_changed("sensor.temperatur", st("20.5"), S);
    assert!(value(&e, "heizung", "kalt"));
    e
}

#[test]
fn snapshot_keeps_the_hysteresis_value_over_a_restart() {
    let snap = serde_json::to_value(heating_in_band().snapshot()).unwrap();
    assert_eq!(
        snap["circuits"]["heizung"]["kalt"],
        json!({"type": "entity", "value": true})
    );
    let restart = |temperature: &str| {
        let mut e = Engine::new(env()).unwrap();
        let out = e.load(
            vec![heating(20.0)],
            Some(snap.clone()),
            states(&[("sensor.temperatur", temperature)]),
            10 * S,
        );
        assert!(out.actions.is_empty(), "on_start none");
        value(&e, "heizung", "l")
    };
    assert!(restart("20.5"), "im Band: die Heizung bleibt an");
    assert!(!restart("21"), "außerhalb des Bands zählt der Messwert");
    assert!(
        restart("unavailable"),
        "keep: der gespeicherte Wert ist der letzte Wert"
    );

    // Alter Snapshot (ohne Eintrag für die Entität): im Band aus wie beim ersten Start.
    let mut e = Engine::new(env()).unwrap();
    let out = e.load(
        vec![heating(20.0)],
        Some(json!({"version": 1, "circuits": {"heizung": {}}})),
        states(&[("sensor.temperatur", "20.5")]),
        10 * S,
    );
    assert!(out.errors.is_empty() && !value(&e, "heizung", "kalt"));
}

#[test]
fn upsert_keeps_the_hysteresis_value_only_with_the_same_config() {
    let mut e = heating_in_band();
    let out = e.upsert(typed(&heating(20.0)), states(&[]), 2 * S);
    assert!(value(&e, "heizung", "kalt"), "gleiche Konfiguration");
    assert!(out.actions.is_empty());
    // Schwelle 20,2: 20,5 liegt im neuen Band (20,2 … 21,2), neu gerechnet wie beim ersten Start → aus
    let out = e.upsert(typed(&heating(20.2)), states(&[]), 3 * S);
    assert!(!value(&e, "heizung", "kalt"));
    assert_eq!(out.changes, vec![change("heizung", "l", false)]);
}

#[test]
fn next_wakeup_is_the_earliest_of_all_circuits() {
    let mut e = Engine::new(env()).unwrap();
    let mut second = staircase();
    second["id"] = json!("treppe2");
    e.load(vec![staircase(), second], None, states(&[]), 0);
    assert_eq!(
        e.press("treppe", "b", 10 * S).unwrap().next_wakeup,
        Some(11 * S),
        "Impulsende des Tasters"
    );
    let out = e.advance(11 * S);
    assert!(out.actions.is_empty());
    assert_eq!(out.next_wakeup, Some(610 * S));
    assert_eq!(
        e.press("treppe2", "b", 20 * S).unwrap().next_wakeup,
        Some(21 * S)
    );
    e.advance(21 * S);
    assert_eq!(e.next_wakeup(), Some(610 * S));
    let out = e.advance(610 * S);
    assert_eq!(out.actions.len(), 1);
    assert_eq!(out.next_wakeup, Some(620 * S));
}
