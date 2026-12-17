//! Hilfen für die Tests (erfundene Daten).
#![allow(dead_code)]

use msp_automaton::engine::{Engine, Output, States};
use msp_automaton::model::{Circuit, EntityState};
use msp_time::Env;
use serde_json::{Value, json};

pub const MIN: i64 = 60_000;
pub const HOUR: i64 = 60 * MIN;

pub fn env() -> Env {
    Env {
        time_zone: "Europe/Berlin".into(),
        latitude: 48.1,
        longitude: 11.6,
        elevation: 500.0,
    }
}

/// Ortszeit Europe/Berlin `YYYY-MM-DDTHH:MM[:SS]` → ms UTC.
pub fn local(s: &str) -> i64 {
    let dt: jiff::civil::DateTime = s.parse().unwrap();
    jiff::tz::TimeZone::get("Europe/Berlin")
        .unwrap()
        .to_timestamp(dt)
        .unwrap()
        .as_millisecond()
}

pub fn node(id: &str, kind: &str, config: Value) -> Value {
    json!({"id": id, "type": kind, "position": [0, 0], "config": config})
}

/// Leitung `from.out → to.in`
pub fn wire(from: &str, to: &str) -> Value {
    wire_port(from, to, "in")
}

pub fn wire_port(from: &str, to: &str, port: &str) -> Value {
    json!({"id": format!("{from}-{to}-{port}"), "source": from, "source_port": "out", "target": to, "target_port": port})
}

pub fn circuit(id: &str, nodes: Vec<Value>, edges: Vec<Value>) -> Value {
    json!({"id": id, "name": "Lindenstraße 4 Hof", "site": "lindenstrasse", "category": "light", "nodes": nodes, "edges": edges})
}

pub fn typed(c: &Value) -> Circuit {
    serde_json::from_value(c.clone()).unwrap()
}

pub fn st(state: &str) -> Option<EntityState> {
    Some(EntityState {
        state: state.into(),
        attributes: Default::default(),
    })
}

pub fn st_attr(state: &str, attributes: Value) -> Option<EntityState> {
    Some(EntityState {
        state: state.into(),
        attributes: serde_json::from_value(attributes).unwrap(),
    })
}

pub fn states(pairs: &[(&str, &str)]) -> States {
    pairs.iter().map(|(e, s)| (e.to_string(), st(s))).collect()
}

/// Engine mit einem Schaltplan laden.
pub fn start(c: Value, states: States, now: i64) -> (Engine, Output) {
    let mut e = Engine::new(env()).unwrap();
    let out = e.load(vec![c], None, states, now);
    (e, out)
}

/// Schalter „Hof-Licht“ (`switch_out`) mit Ziel `light.hof`.
pub fn light(id: &str) -> Value {
    node(
        id,
        "switch_out",
        json!({"target": {"entity_id": "light.hof"}}),
    )
}

pub fn value(e: &Engine, circuit: &str, node: &str) -> bool {
    e.values(circuit).unwrap().nodes[node]
}

/// Services der Aktionen
pub fn services(out: &Output) -> Vec<(String, bool)> {
    out.actions
        .iter()
        .map(|a| (a.service.clone(), a.value))
        .collect()
}
