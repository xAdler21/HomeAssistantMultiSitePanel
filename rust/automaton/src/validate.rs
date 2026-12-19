//! Prüfung eines Schaltplans (`automaton_validate`): liefert alle Hinweise auf einmal (Vertrag 1).
//!
//! Fehler (Schaltplan wird nicht geladen): `invalid_id`, `duplicate_id`, `unknown_type`, `bad_config`,
//! `required`, `no_target`, `invalid_value`, `invalid_config`, `invalid_window`, `unknown_node`,
//! `unknown_port`, `duplicate_edge`, `cycle`. Warnungen: `input_open`, `pulse_too_short`.

use crate::catalog::{self, BlockCategory, BlockDef, Field, FieldType, MIN_PULSE_S};
use crate::model::{Block, ButtonCfg, Circuit, Node, TimerCfg, TimerMode};
use msp_common::Issue;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};

const TARGET_KEYS: [&str; 4] = ["entity_id", "area_id", "floor_id", "label_id"];

pub fn validate(c: &Circuit) -> Vec<Issue> {
    let mut out = Vec::new();
    if !is_slug(&c.id) {
        out.push(Issue::error(
            "invalid_id",
            "id",
            "Die ID darf nur a–z, 0–9 und _ enthalten",
        ));
    }

    let mut defs: HashMap<&str, &BlockDef> = HashMap::new();
    let mut seen = HashSet::new();
    for (i, n) in c.nodes.iter().enumerate() {
        if n.id.is_empty() {
            out.push(Issue::error(
                "invalid_id",
                format!("nodes[{i}].id"),
                "Block ohne ID",
            ));
        } else if !seen.insert(n.id.as_str()) {
            out.push(
                Issue::error(
                    "duplicate_id",
                    format!("nodes[{i}].id"),
                    format!("Block-ID „{}“ doppelt", n.id),
                )
                .with_node(&n.id),
            );
        }
        match catalog::block(&n.kind) {
            Some(def) => {
                defs.entry(n.id.as_str()).or_insert(def);
                check_config(i, n, def, &mut out);
            }
            None => out.push(
                Issue::error(
                    "unknown_type",
                    format!("nodes[{i}].type"),
                    format!("Unbekannter Blocktyp „{}“", n.kind),
                )
                .with_node(&n.id),
            ),
        }
    }

    let mut edge_ids = HashSet::new();
    let mut links = HashSet::new();
    let mut fed = HashSet::new();
    for (i, e) in c.edges.iter().enumerate() {
        let p = format!("edges[{i}]");
        if e.id.is_empty() {
            out.push(Issue::error(
                "invalid_id",
                format!("{p}.id"),
                "Leitung ohne ID",
            ));
        } else if !edge_ids.insert(e.id.as_str()) {
            out.push(Issue::error(
                "duplicate_id",
                format!("{p}.id"),
                format!("Leitungs-ID „{}“ doppelt", e.id),
            ));
        }
        let mut ok = true;
        for (node, port, outgoing, field) in [
            (&e.source, &e.source_port, true, "source"),
            (&e.target, &e.target_port, false, "target"),
        ] {
            if !seen.contains(node.as_str()) {
                out.push(Issue::error(
                    "unknown_node",
                    format!("{p}.{field}"),
                    format!("Leitung zu unbekanntem Block „{node}“"),
                ));
                ok = false;
                continue;
            }
            let Some(def) = defs.get(node.as_str()) else {
                ok = false; // unbekannter Typ, schon gemeldet
                continue;
            };
            let ports = if outgoing { &def.outputs } else { &def.inputs };
            if !ports.iter().any(|q| q.name == port) {
                let msg = if def.category == BlockCategory::Note {
                    "Notizzettel haben keine Anschlüsse".to_string()
                } else {
                    format!(
                        "Block „{node}“ hat keinen {} „{port}“",
                        if outgoing { "Ausgang" } else { "Eingang" }
                    )
                };
                out.push(
                    Issue::error("unknown_port", format!("{p}.{field}_port"), msg).with_node(node),
                );
                ok = false;
            }
        }
        if !links.insert((&e.source, &e.source_port, &e.target, &e.target_port)) {
            out.push(
                Issue::error("duplicate_edge", p, "Diese Verbindung gibt es schon")
                    .with_node(&e.target),
            );
        } else if ok {
            fed.insert(e.target.as_str());
        }
    }

    for (i, n) in c.nodes.iter().enumerate() {
        if defs
            .get(n.id.as_str())
            .is_some_and(|d| !d.inputs.is_empty())
            && !fed.contains(n.id.as_str())
        {
            out.push(
                Issue::warning(
                    "input_open",
                    format!("nodes[{i}]"),
                    "Eingang nicht verbunden",
                )
                .with_node(&n.id),
            );
        }
    }

    if let Err(members) = topo_order(c) {
        let names: Vec<&str> = members.iter().map(|&i| c.nodes[i].id.as_str()).collect();
        for &i in &members {
            out.push(
                Issue::error(
                    "cycle",
                    format!("nodes[{i}]"),
                    format!(
                        "Rückkopplung über {} – Speicher nur mit dem Block „Speicher“",
                        names.join(", ")
                    ),
                )
                .with_node(&c.nodes[i].id),
            );
        }
    }
    out
}

fn is_slug(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn check_config(i: usize, n: &Node, def: &BlockDef, out: &mut Vec<Issue>) {
    let p = format!("nodes[{i}].config");
    let issue =
        |code: &str, path: String, msg: String| Issue::error(code, path, msg).with_node(&n.id);
    if !(n.config.is_object() || n.config.is_null()) {
        out.push(issue(
            "bad_config",
            p,
            "Die Konfiguration eines Blocks muss ein Objekt sein".into(),
        ));
        return;
    }
    let mut cfg = n.config.as_object().cloned().unwrap_or_default();
    catalog::fill_defaults(&n.kind, &mut cfg);
    let cfg = Value::Object(cfg);
    let before = out.len();
    for f in &def.fields {
        if let Some(w) = &f.when
            && !catalog::get(&cfg, w.key)
                .and_then(Value::as_str)
                .is_some_and(|v| w.values.contains(&v))
        {
            continue;
        }
        let path = format!("{p}.{}", f.key);
        match catalog::get(&cfg, f.key).filter(|v| !v.is_null()) {
            v if f.required && v.is_none_or(is_empty) => {
                let output = def.category == BlockCategory::Output;
                out.push(
                    if output
                        && matches!(
                            f.kind,
                            FieldType::Target | FieldType::Entity | FieldType::Service
                        )
                    {
                        issue(
                            "no_target",
                            path,
                            format!("Ausgang ohne Ziel: „{}“ fehlt", f.label.de),
                        )
                    } else {
                        issue(
                            "required",
                            path,
                            format!("Pflichtfeld „{}“ fehlt", f.label.de),
                        )
                    },
                );
            }
            Some(v) if !type_ok(f, v) => out.push(issue(
                "invalid_value",
                path,
                format!("Ungültiger Wert für „{}“", f.label.de),
            )),
            _ => {}
        }
    }
    if out.len() > before {
        return;
    }
    match Block::parse(&n.kind, &n.config) {
        Err(e) => out.push(issue(
            "invalid_config",
            p,
            format!("Konfiguration ungültig: {e}"),
        )),
        Ok(Block::TimeWindow(w)) => {
            if let Err(m) = msp_time::validate_window(&w) {
                out.push(issue("invalid_window", p, m));
            }
        }
        Ok(
            Block::Button(ButtonCfg { duration_s: d, .. })
            | Block::Timer(TimerCfg {
                mode: TimerMode::Pulse,
                duration_s: d,
            }),
        ) if d < MIN_PULSE_S => out.push(
            Issue::warning(
                "pulse_too_short",
                format!("{p}.duration_s"),
                "Impulse unter 0,1 s wären nicht sichtbar, es gilt 0,1 s",
            )
            .with_node(&n.id),
        ),
        Ok(_) => {}
    }
}

fn is_empty(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.trim().is_empty(),
        Value::Array(a) => a.iter().all(is_empty),
        Value::Object(m) => m.values().all(is_empty),
        _ => false,
    }
}

fn type_ok(f: &Field, v: &Value) -> bool {
    let entity_ok = |s: &str| {
        s.split_once('.').is_some_and(|(d, o)| {
            !o.is_empty()
                && if f.domains.is_empty() {
                    !d.is_empty()
                } else {
                    f.domains.contains(&d)
                }
        })
    };
    let in_range = |x: f64| f.min.is_none_or(|m| x >= m) && f.max.is_none_or(|m| x <= m);
    match f.kind {
        FieldType::Entity if f.multiple => list_ok(v, entity_ok),
        FieldType::Entity => v.as_str().is_some_and(entity_ok),
        FieldType::Target => v.as_object().is_some_and(|m| {
            m.iter().all(|(k, x)| {
                TARGET_KEYS.contains(&k.as_str())
                    && list_ok(x, |s| k != "entity_id" || entity_ok(s))
            })
        }),
        FieldType::Select => v
            .as_str()
            .is_some_and(|s| f.options.iter().any(|o| o.value == s)),
        FieldType::Number | FieldType::DurationS => v.as_f64().is_some_and(in_range),
        FieldType::TimePoint | FieldType::Json => v.is_object(),
        FieldType::Weekdays => v
            .as_array()
            .is_some_and(|a| a.iter().all(|d| d.as_u64().is_some_and(|d| d <= 6))),
        FieldType::Text => v.is_string(),
        FieldType::Boolean => v.is_boolean(),
        FieldType::Service => v.as_str().is_some_and(|s| {
            s.split_once('.')
                .is_some_and(|(a, b)| !a.is_empty() && !b.is_empty())
        }),
    }
}

/// Text oder Liste von Texten, jeder (nicht leere) Eintrag erfüllt `ok`.
fn list_ok(v: &Value, ok: impl Fn(&str) -> bool) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.is_empty() || ok(s),
        Value::Array(a) => a
            .iter()
            .all(|x| x.as_str().is_some_and(|s| s.is_empty() || ok(s))),
        _ => false,
    }
}

/// Topologische Reihenfolge der Knoten (Indizes, stabil nach Reihenfolge im Schaltplan) oder bei einem
/// Zyklus die Knoten, die selbst auf einem Zyklus liegen (nicht die nur nachgelagerten).
pub(crate) fn topo_order(c: &Circuit) -> Result<Vec<usize>, Vec<usize>> {
    let n = c.nodes.len();
    let mut index = HashMap::new();
    for (i, node) in c.nodes.iter().enumerate() {
        index.entry(node.id.as_str()).or_insert(i);
    }
    let mut succ = vec![Vec::new(); n];
    let mut indeg = vec![0usize; n];
    for e in &c.edges {
        if let (Some(&a), Some(&b)) = (index.get(e.source.as_str()), index.get(e.target.as_str())) {
            succ[a].push(b);
            indeg[b] += 1;
        }
    }
    let mut queue: VecDeque<usize> = (0..n).filter(|&i| indeg[i] == 0).collect();
    let mut order = Vec::with_capacity(n);
    while let Some(i) = queue.pop_front() {
        order.push(i);
        for &j in &succ[i] {
            indeg[j] -= 1;
            if indeg[j] == 0 {
                queue.push_back(j);
            }
        }
    }
    if order.len() == n {
        return Ok(order);
    }
    Err((0..n)
        .filter(|&i| indeg[i] > 0 && reaches(&succ, i, i))
        .collect())
}

/// Führt ein Weg (mindestens eine Kante) von `from` nach `to`?
fn reaches(succ: &[Vec<usize>], from: usize, to: usize) -> bool {
    let mut seen = vec![false; succ.len()];
    let mut stack = succ[from].clone();
    while let Some(i) = stack.pop() {
        if i == to {
            return true;
        }
        if !std::mem::replace(&mut seen[i], true) {
            stack.extend(&succ[i]);
        }
    }
    false
}
