//! Normalisieren und Prüfen der Energie-Topologie. Idempotent: `normalize(normalize(x)) == normalize(x)`.

use std::collections::{HashMap, HashSet};

use msp_common::Issue;

use crate::graph::kahn;
use crate::model::{EnergyConfig, Kind, Node};

/// Ergänzt Standardwerte (Name = ID), entfernt doppelte Kanten und liefert alle Hinweise.
/// Fehler: ungültige/doppelte IDs, Kanten zu unbekannten Knoten, Selbstkanten, Zyklen, Heizanlage ohne
/// Kessel-Knoten. Warnungen: Medienwechsel ohne Umwandler, Sensor-IDs nicht im Format `domain.object_id`.
pub fn normalize(mut cfg: EnergyConfig) -> (EnergyConfig, Vec<Issue>) {
    let mut issues = Vec::new();

    let mut seen = HashSet::new();
    for (i, n) in cfg.nodes.iter_mut().enumerate() {
        check_id(&n.id, format!("nodes[{i}].id"), &mut seen, &mut issues);
        if n.name.is_empty() {
            n.name = n.id.clone();
        }
        let s = &n.sensors;
        for (key, entity) in [
            ("power", &s.power),
            ("energy_in", &s.energy_in),
            ("energy_out", &s.energy_out),
            ("soc", &s.soc),
        ] {
            if let Some(e) = entity {
                check_entity(e, format!("nodes[{i}].sensors.{key}"), &n.id, &mut issues);
            }
        }
    }

    let by_id: HashMap<&str, &Node> = cfg.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut pairs = HashSet::new();
    let mut edges = Vec::new();
    for (j, e) in cfg.edges.iter().enumerate() {
        let (from, to) = (by_id.get(e.from.as_str()), by_id.get(e.to.as_str()));
        for (end, id, found) in [("from", &e.from, from), ("to", &e.to, to)] {
            if found.is_none() {
                issues.push(
                    Issue::error(
                        "unknown_node",
                        format!("edges[{j}].{end}"),
                        format!("Kante zu unbekanntem Knoten „{id}“"),
                    )
                    .with_node(id),
                );
            }
        }
        let (Some(a), Some(b)) = (from, to) else {
            continue;
        };
        if e.from == e.to {
            issues.push(
                Issue::error(
                    "self_edge",
                    format!("edges[{j}]"),
                    format!("Kante von „{}“ zu sich selbst", a.id),
                )
                .with_node(&a.id),
            );
            continue;
        }
        if !pairs.insert((&e.from, &e.to)) {
            continue; // doppelte Kante: still entfernen
        }
        if a.medium != b.medium && !a.kind.converts() && !b.kind.converts() {
            issues.push(
                Issue::warning(
                    "medium_mismatch",
                    format!("edges[{j}]"),
                    format!(
                        "Medium wechselt zwischen „{}“ und „{}“, aber keiner ist Kessel, Erzeuger, Brennstofflager, Heizkreis oder Warmwasser",
                        a.id, b.id
                    ),
                )
                .with_node(&b.id),
            );
        }
        edges.push(e.clone());
    }

    if let Some(cycle) = find_cycle(&cfg.nodes, &edges) {
        issues.push(
            Issue::error("cycle", "edges", format!("Zyklus: {}", cycle.join(" → ")))
                .with_node(&cycle[0]),
        );
    }

    let mut seen = HashSet::new();
    for (i, h) in cfg.heating_systems.iter_mut().enumerate() {
        check_id(
            &h.id,
            format!("heating_systems[{i}].id"),
            &mut seen,
            &mut issues,
        );
        if h.name.is_empty() {
            h.name = h.id.clone();
        }
        let path = format!("heating_systems[{i}].node");
        match by_id.get(h.node.as_str()) {
            None => issues.push(
                Issue::error(
                    "unknown_node",
                    path,
                    format!("Heizanlage „{}“: Knoten „{}“ fehlt", h.id, h.node),
                )
                .with_node(&h.node),
            ),
            Some(n) if n.kind != Kind::Boiler => issues.push(
                Issue::error(
                    "not_boiler",
                    path,
                    format!("Heizanlage „{}“: Knoten „{}“ ist kein Kessel", h.id, h.node),
                )
                .with_node(&h.node),
            ),
            Some(_) => {}
        }
        for (key, e) in &h.mapping {
            check_entity(
                e,
                format!("heating_systems[{i}].mapping.{key}"),
                &h.node,
                &mut issues,
            );
        }
        for (c, circuit) in h.circuits.iter().enumerate() {
            for (key, e) in &circuit.mapping {
                let path = format!("heating_systems[{i}].circuits[{c}].mapping.{key}");
                check_entity(e, path, &h.node, &mut issues);
            }
        }
    }

    cfg.edges = edges;
    (cfg, issues)
}

fn is_slug(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn check_id(id: &str, path: String, seen: &mut HashSet<String>, issues: &mut Vec<Issue>) {
    if !is_slug(id) {
        issues.push(
            Issue::error(
                "invalid_id",
                path,
                format!("ID „{id}“: nur a–z, 0–9 und _ erlaubt"),
            )
            .with_node(id),
        );
    } else if !seen.insert(id.to_string()) {
        issues.push(
            Issue::error("duplicate_id", path, format!("ID „{id}“ ist doppelt")).with_node(id),
        );
    }
}

fn check_entity(entity: &str, path: String, node: &str, issues: &mut Vec<Issue>) {
    let ok = entity
        .split_once('.')
        .is_some_and(|(d, o)| is_slug(d) && is_slug(o));
    if !ok {
        issues.push(
            Issue::warning(
                "invalid_entity_id",
                path,
                format!("„{entity}“ ist keine Entitäts-ID im Format domain.object_id"),
            )
            .with_node(node),
        );
    }
}

/// Ein Zyklus als Knoten-IDs (erster Knoten am Ende wiederholt) oder `None`.
fn find_cycle(nodes: &[Node], edges: &[crate::model::Edge]) -> Option<Vec<String>> {
    let index: HashMap<&str, usize> = nodes
        .iter()
        .enumerate()
        .map(|(i, n)| (n.id.as_str(), i))
        .collect();
    let mut parents = vec![Vec::new(); nodes.len()];
    let mut children = vec![Vec::new(); nodes.len()];
    for e in edges {
        let (a, b) = (index[e.from.as_str()], index[e.to.as_str()]);
        parents[b].push(a);
        children[a].push(b);
    }
    let mut done = vec![false; nodes.len()];
    for v in kahn(&parents, &children) {
        done[v] = true;
    }
    // Jeder übrige Knoten hat einen übrigen Vorgänger: rückwärts laufen, bis sich ein Knoten wiederholt.
    let mut path = vec![(0..nodes.len()).find(|&v| !done[v])?];
    loop {
        let last = path[path.len() - 1];
        // Jeder übrige Knoten hat einen übrigen Vorgänger, `None` kommt also nicht vor.
        let prev = *parents[last].iter().find(|&&p| !done[p])?;
        if let Some(k) = path.iter().position(|&v| v == prev) {
            let mut cycle: Vec<String> = path[k..]
                .iter()
                .rev()
                .map(|&v| nodes[v].id.clone())
                .collect();
            cycle.push(cycle[0].clone());
            return Some(cycle);
        }
        path.push(prev);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::beispiel;
    use msp_common::{Level, has_errors};
    use serde_json::json;

    fn codes(issues: &[Issue]) -> Vec<&str> {
        issues.iter().map(|i| i.code.as_str()).collect()
    }

    fn with(edit: impl FnOnce(&mut serde_json::Value)) -> EnergyConfig {
        let mut v = serde_json::to_value(beispiel()).unwrap();
        edit(&mut v);
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn example_is_valid_and_idempotent() {
        let (once, issues) = normalize(beispiel());
        assert!(issues.is_empty(), "{issues:?}");
        let (twice, issues) = normalize(once.clone());
        assert!(issues.is_empty());
        assert_eq!(once, twice);
        assert_eq!(
            serde_json::to_string(&once).unwrap(),
            serde_json::to_string(&twice).unwrap()
        );
    }

    #[test]
    fn defaults_and_unknown_keys() {
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "zukunft": 1,
            "nodes": [{"id": "a", "medium": "heat", "kind": "boiler", "farbe": "rot",
                       "sensors": {"power": "sensor.a", "faktor": 2}, "position": {"x": 1, "y": 2, "z": 3}}],
            "edges": [],
            "heating_systems": [{"id": "h", "node": "a", "neu": true, "circuits": [{"name": "HK1", "x": 1}]}]
        }))
        .unwrap();
        let (cfg, issues) = normalize(cfg);
        assert!(issues.is_empty());
        let v = serde_json::to_value(&cfg).unwrap();
        assert_eq!(v["zukunft"], 1);
        assert_eq!(v["nodes"][0]["farbe"], "rot");
        assert_eq!(v["nodes"][0]["name"], "a");
        assert_eq!(v["nodes"][0]["measurement"], "none");
        assert_eq!(v["nodes"][0]["sensors"]["faktor"], 2);
        assert_eq!(v["nodes"][0]["position"]["z"], 3);
        assert_eq!(v["heating_systems"][0]["neu"], true);
        assert_eq!(v["heating_systems"][0]["name"], "h");
        assert_eq!(v["heating_systems"][0]["template"], "generic");
        assert_eq!(v["heating_systems"][0]["circuits"][0]["x"], 1);
    }

    #[test]
    fn ids() {
        let cfg = with(|v| {
            v["nodes"][1]["id"] = json!("Zähler");
            v["nodes"][2]["id"] = json!("netz");
        });
        let (_, issues) = normalize(cfg);
        assert!(codes(&issues).contains(&"invalid_id"));
        let dup = issues.iter().find(|i| i.code == "duplicate_id").unwrap();
        assert_eq!(dup.path, "nodes[2].id");
    }

    #[test]
    fn edges_unknown_self_duplicate() {
        let cfg = with(|v| {
            let edges = v["edges"].as_array_mut().unwrap();
            edges.push(json!({"from": "netz", "to": "gibtsnicht"}));
            edges.push(json!({"from": "werkstatt", "to": "werkstatt"}));
        });
        let (_, issues) = normalize(cfg);
        assert_eq!(codes(&issues), ["unknown_node", "self_edge"]);
        assert_eq!(
            issues[0].path,
            format!("edges[{}].to", beispiel().edges.len())
        );

        let n = beispiel().edges.len();
        let cfg = with(|v| {
            let first = v["edges"][0].clone();
            v["edges"].as_array_mut().unwrap().push(first);
        });
        assert_eq!(cfg.edges.len(), n + 1);
        let (cfg, issues) = normalize(cfg);
        assert!(issues.is_empty());
        assert_eq!(cfg.edges.len(), n);
    }

    #[test]
    fn cycle_is_error() {
        let cfg = with(|v| {
            v["edges"]
                .as_array_mut()
                .unwrap()
                .push(json!({"from": "wallbox", "to": "zaehler_birkenweg"}));
        });
        let (_, issues) = normalize(cfg);
        assert!(has_errors(&issues));
        let cycle = issues.iter().find(|i| i.code == "cycle").unwrap();
        assert_eq!(
            cycle.message,
            "Zyklus: gaestehaus → wallbox → zaehler_birkenweg → gaestehaus"
        );
    }

    #[test]
    fn medium_change_needs_converter() {
        // Gas direkt in ein Strom-Gebäude: Warnung
        let cfg = with(|v| {
            v["edges"]
                .as_array_mut()
                .unwrap()
                .push(json!({"from": "gaszaehler", "to": "werkstatt"}));
        });
        let (_, issues) = normalize(cfg);
        assert_eq!(codes(&issues), ["medium_mismatch"]);
        assert_eq!(issues[0].level, Level::Warning);
        // Gas → Kessel (Wärme) ist erlaubt (im Beispiel enthalten)
        assert!(normalize(beispiel()).1.is_empty());
    }

    #[test]
    fn heating_system_node() {
        let cfg = with(|v| v["heating_systems"][0]["node"] = json!("gaszaehler"));
        assert_eq!(codes(&normalize(cfg).1), ["not_boiler"]);
        let cfg = with(|v| v["heating_systems"][0]["node"] = json!("fehlt"));
        assert_eq!(codes(&normalize(cfg).1), ["unknown_node"]);
    }

    #[test]
    fn entity_ids_are_warnings() {
        let cfg = with(|v| {
            v["nodes"][1]["sensors"]["power"] = json!("Zähler Leistung");
            v["heating_systems"][0]["mapping"]["boiler.flow_temp"] = json!("sensor_ohne_punkt");
        });
        let (_, issues) = normalize(cfg);
        assert_eq!(codes(&issues), ["invalid_entity_id", "invalid_entity_id"]);
        assert!(!has_errors(&issues));
        assert_eq!(issues[0].path, "nodes[1].sensors.power");
        assert_eq!(
            issues[1].path,
            "heating_systems[0].mapping.boiler.flow_temp"
        );
    }
}
