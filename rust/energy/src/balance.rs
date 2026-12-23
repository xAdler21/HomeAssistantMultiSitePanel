//! Bilanz über einen Zeitraum (Plan 7.3). Die Summen (kWh) liefert das Backend aus dem Recorder.
//!
//! Netto eines Knotens = `in − out` (fehlende Seite = 0), sobald mindestens eine Seite bekannt ist.
//! Damit zählt Einspeisung/Erzeugung eines Kindes (z. B. PV) richtig gegen den Bezug des Elternknotens.
//! Wie im Fluss zählen Summen nur bei `measurement` full, partial oder estimated.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::flow::notable;
use crate::graph::{Filter, Sub};
use crate::model::{EnergyConfig, Kind, Node};

/// Mindestabweichung in kWh, darunter ist der Rest Rundung/Messrauschen.
pub const REST_MIN_KWH: f64 = 0.05;

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct InOut {
    #[serde(rename = "in", default)]
    pub input: Option<f64>,
    #[serde(rename = "out", default)]
    pub output: Option<f64>,
}

impl InOut {
    fn net(self) -> Option<f64> {
        (self.input.is_some() || self.output.is_some())
            .then(|| self.input.unwrap_or(0.0) - self.output.unwrap_or(0.0))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BalanceNode {
    #[serde(rename = "in")]
    pub input: Option<f64>,
    #[serde(rename = "out")]
    pub output: Option<f64>,
    /// Netto Eltern − Summe Netto der Kinder; nur wenn alle Werte da sind und |Rest| > max(1 % der
    /// Eltern, `REST_MIN_KWH`)
    pub untracked: Option<f64>,
    /// alle Kinder gemessen (ohne Kinder: true)
    pub complete: bool,
    pub previous_in: Option<f64>,
    /// Änderung von `in` gegenüber dem Vorzeitraum in %
    pub change_pct: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Balance {
    pub nodes: BTreeMap<String, BalanceNode>,
    /// Summe der obersten Knoten mit Wert (kein sichtbarer Vorgänger hat einen Wert); mit
    /// Standort nur dessen Knoten
    pub total: InOut,
}

pub fn balance(
    cfg: &EnergyConfig,
    sums: &BTreeMap<String, InOut>,
    previous: &BTreeMap<String, InOut>,
    filter: &Filter,
) -> Balance {
    // Rest und Vollständigkeit über das ganze Medium, ausgegeben nur der Teilgraph des Filters
    let sub = Sub::new(cfg, &filter.medium_only());
    let view = Sub::new(cfg, filter);
    // Summen von Knoten ohne Messung (none, planned) zählen nicht, wie im Fluss
    let get = |m: &BTreeMap<String, InOut>, n: &Node| {
        n.measurement
            .is_measured()
            .then(|| m.get(&n.id).copied())
            .flatten()
            .unwrap_or_default()
    };
    let net: Vec<Option<f64>> = sub.nodes.iter().map(|n| get(sums, n).net()).collect();

    let nodes = (0..sub.nodes.len())
        .filter(|&v| view.contains(&sub.nodes[v].id))
        .map(|v| {
            let node = sub.nodes[v];
            let now = get(sums, node);
            let kids = sub.kids(v, &net);
            let complete = kids.iter().all(Option::is_some);
            // Kessel und Erzeuger versorgen ihre Kinder mit dem, was sie erzeugen
            let supplied = match node.kind {
                Kind::Boiler | Kind::Generator if now.output.is_some() => now.output,
                _ => net[v],
            };
            let untracked = match supplied {
                Some(p) if complete && !kids.is_empty() => {
                    let rest = p - kids.iter().flatten().sum::<f64>();
                    notable(rest, p, REST_MIN_KWH).then_some(rest)
                }
                _ => None,
            };
            let previous_in = get(previous, node).input;
            let change_pct = match (now.input, previous_in) {
                (Some(a), Some(b)) if b != 0.0 => Some((a - b) / b * 100.0),
                _ => None,
            };
            let out = BalanceNode {
                input: now.input,
                output: now.output,
                untracked,
                complete,
                previous_in,
                change_pct,
            };
            (node.id.clone(), out)
        })
        .collect();

    // Summe der obersten Knoten mit Wert im sichtbaren Teilgraph. Mit Standort zählen nur dessen Knoten
    // (`mine`): Vorgänger anderer Standorte versorgen auch andere.
    let mut covered = vec![false; view.nodes.len()];
    let mut total = InOut::default();
    for v in view.topo() {
        let io = get(sums, view.nodes[v]);
        let has = view.mine[v] && io.net().is_some();
        if has && !covered[v] {
            total.input = add(total.input, io.input);
            total.output = add(total.output, io.output);
        }
        if has || covered[v] {
            for &c in &view.children[v] {
                covered[c] |= view.supply(c).contains(&v);
            }
        }
    }
    Balance { nodes, total }
}

fn add(a: Option<f64>, b: Option<f64>) -> Option<f64> {
    match (a, b) {
        (Some(x), Some(y)) => Some(x + y),
        (x, None) => x,
        (None, y) => y,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::beispiel;
    use serde_json::json;

    fn sums(v: serde_json::Value) -> BTreeMap<String, InOut> {
        serde_json::from_value(v).unwrap()
    }

    fn electricity() -> Filter {
        serde_json::from_value(json!({"medium": "electricity"})).unwrap()
    }

    /// Beispiel mit Messung an allen Knoten außer der geplanten Wallbox
    fn measured() -> EnergyConfig {
        let mut cfg = beispiel();
        for n in &mut cfg.nodes {
            if n.id != "wallbox" {
                n.measurement = crate::model::Measurement::Full;
            }
        }
        cfg
    }

    #[test]
    fn group_is_transparent() {
        let node = |id: &str, kind: &str, measurement: &str| json!({"id": id, "medium": "electricity", "kind": kind, "measurement": measurement});
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [node("z", "meter", "full"), node("g", "group", "none"),
                      node("halle", "building", "full"), node("haus", "building", "full")],
            "edges": [{"from": "z", "to": "g"}, {"from": "g", "to": "halle"}, {"from": "g", "to": "haus"}]
        }))
        .unwrap();
        let now = sums(json!({"z": {"in": 100.0}, "halle": {"in": 30.0}, "haus": {"in": 50.0}}));
        let b = balance(&cfg, &now, &BTreeMap::new(), &electricity());
        assert!(b.nodes["z"].complete);
        assert_eq!(b.nodes["z"].untracked, Some(20.0));
        assert_eq!(b.total.input, Some(100.0));
    }

    /// Ein Mitglied mit eigener Leitung zählt dort, auch in der Summe
    #[test]
    fn total_counts_members_with_an_own_wire() {
        let node = |id: &str, kind: &str, measurement: &str| json!({"id": id, "medium": "electricity", "kind": kind, "measurement": measurement});
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [node("z", "meter", "full"), node("netz2", "grid", "none"), node("g", "group", "none"),
                      node("halle", "building", "full"), node("haus", "building", "full")],
            "edges": [{"from": "z", "to": "g"}, {"from": "g", "to": "halle"}, {"from": "g", "to": "haus"}, {"from": "netz2", "to": "haus"}]
        }))
        .unwrap();
        let now = sums(json!({"z": {"in": 100.0}, "halle": {"in": 90.0}, "haus": {"in": 50.0}}));
        let b = balance(&cfg, &now, &BTreeMap::new(), &electricity());
        assert_eq!(b.nodes["z"].untracked, Some(10.0));
        assert_eq!(b.total.input, Some(150.0));
    }

    #[test]
    fn boiler_supplies_what_it_produces() {
        let node = |id: &str, kind: &str| json!({"id": id, "medium": "heat", "kind": kind, "measurement": "full"});
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [node("kessel", "boiler"), node("hk1", "heating_circuit"), node("ww", "dhw")],
            "edges": [{"from": "kessel", "to": "hk1"}, {"from": "kessel", "to": "ww"}]
        }))
        .unwrap();
        let now = sums(json!({"kessel": {"out": 100.0}, "hk1": {"in": 60.0}, "ww": {"in": 30.0}}));
        let filter = serde_json::from_value(json!({"medium": "heat"})).unwrap();
        let b = balance(&cfg, &now, &BTreeMap::new(), &filter);
        assert_eq!(b.nodes["kessel"].untracked, Some(10.0));
        assert_eq!((b.total.input, b.total.output), (None, Some(100.0)));
    }

    #[test]
    fn untracked_with_all_values() {
        let now = sums(json!({
            "zaehler_birkenweg": {"in": 100.0, "out": 20.0},
            "gaestehaus": {"in": 30.0, "out": null},
            "werkstatt": {"in": 40.0},
            "pv_halle": {"out": 50.0}
        }));
        let before = sums(json!({"zaehler_birkenweg": {"in": 80.0}, "gaestehaus": {"in": 0.0}}));
        let b = balance(&measured(), &now, &before, &electricity());
        let z = &b.nodes["zaehler_birkenweg"];
        // (100 − 20) − (30 + 40 − 50) = 60
        assert_eq!(z.untracked, Some(60.0));
        assert!(z.complete);
        assert_eq!(z.previous_in, Some(80.0));
        assert_eq!(z.change_pct, Some(25.0));
        // Vorzeitraum 0: keine Änderung in %
        assert_eq!(b.nodes["gaestehaus"].change_pct, None);
        // Wallbox ohne Wert: Gästehaus unvollständig
        assert!(!b.nodes["gaestehaus"].complete);
        assert_eq!(b.nodes["gaestehaus"].untracked, None);
        // Blatt: vollständig, ohne Rest
        assert!(b.nodes["werkstatt"].complete);
        assert_eq!(b.nodes["werkstatt"].untracked, None);
        // Netz ohne Wert, Summe aus dem Zähler darunter
        assert_eq!(
            b.total,
            InOut {
                input: Some(100.0),
                output: Some(20.0)
            }
        );
    }

    #[test]
    fn site_view_counts_children_of_other_sites() {
        let now = sums(json!({
            "zaehler_birkenweg": {"in": 100.0, "out": 20.0},
            "gaestehaus": {"in": 30.0},
            "werkstatt": {"in": 40.0},
            "pv_halle": {"out": 50.0}
        }));
        let filter = serde_json::from_value(json!({"medium": "electricity", "site": "am_feld"}));
        let b = balance(&measured(), &now, &BTreeMap::new(), &filter.unwrap());
        assert!(!b.nodes.contains_key("gaestehaus"));
        assert_eq!(b.nodes["zaehler_birkenweg"].untracked, Some(60.0));
        // Summe nur über die Knoten des Standorts: der Zähler (Birkenweg) versorgt auch das Gästehaus
        assert_eq!(
            b.total,
            InOut {
                input: Some(40.0),
                output: Some(50.0)
            }
        );
    }

    #[test]
    fn site_total_inherits_site_from_parents() {
        // Heizkreis ohne `site` hängt am Kessel der Lindenstraße (ohne Wert) und zählt zu ihr; das Netz
        // (ohne `site`, ohne Eltern) gehört zu keinem Standort.
        let now =
            sums(json!({"netz": {"in": 500.0}, "hk1_4a": {"in": 10.0}, "haus_4a": {"in": 8.0}}));
        let filter = serde_json::from_value(json!({"medium": "heat", "site": "lindenstrasse"}));
        let b = balance(&measured(), &now, &BTreeMap::new(), &filter.unwrap());
        assert_eq!(b.total.input, Some(10.0));
        let filter = serde_json::from_value(json!({"medium": "electricity", "site": "birkenweg"}));
        let b = balance(&measured(), &now, &BTreeMap::new(), &filter.unwrap());
        assert_eq!(b.total.input, None);
    }

    #[test]
    fn root_total_and_nodes() {
        let now = sums(json!({
            "zaehler_birkenweg": {"in": 100.0, "out": 20.0},
            "gaestehaus": {"in": 30.0}, "werkstatt": {"in": 40.0}, "pv_halle": {"out": 50.0},
            "kessel_4a": {"in": 20.0}, "hk1_4a": {"in": 12.0}, "ww_4a": {"in": 5.0}
        }));
        let run = |f: serde_json::Value| {
            balance(
                &measured(),
                &now,
                &BTreeMap::new(),
                &serde_json::from_value(f).unwrap(),
            )
        };
        let all = run(json!({"medium": "electricity"}));
        let b = run(json!({"medium": "electricity", "root": "gaestehaus"}));
        // Summe = Startknoten, auch wenn ein Vorgänger außerhalb einen Wert hat; Knoten wie im ganzen Bild
        assert_eq!(b.total.input, Some(30.0));
        assert_eq!(b.nodes.len(), 2);
        assert_eq!(b.nodes["gaestehaus"], all.nodes["gaestehaus"]);
        // mit Standort: der Zähler (Birkenweg) ist Startknoten, gezählt werden nur Knoten von „Am Feld“
        let b =
            run(json!({"medium": "electricity", "root": "zaehler_birkenweg", "site": "am_feld"}));
        assert_eq!(b.nodes["zaehler_birkenweg"].untracked, Some(60.0));
        assert_eq!((b.total.input, b.total.output), (Some(40.0), Some(50.0)));
        // Warmwasser erbt den Standort vom Kessel oberhalb des Startknotens
        let b = run(json!({"medium": "heat", "root": "ww_4a", "site": "lindenstrasse"}));
        assert_eq!(b.total.input, Some(5.0));
    }

    #[test]
    fn missing_child_value() {
        let now = sums(json!({
            "zaehler_birkenweg": {"in": 100.0},
            "gaestehaus": {"in": 30.0},
            "pv_halle": {"in": null, "out": null}
        }));
        let b = balance(&measured(), &now, &BTreeMap::new(), &electricity());
        let z = &b.nodes["zaehler_birkenweg"];
        assert!(!z.complete);
        assert_eq!(z.untracked, None);
        assert_eq!(z.previous_in, None);
        assert_eq!(b.nodes["netz"].input, None);
        assert_eq!(
            b.total,
            InOut {
                input: Some(100.0),
                output: None
            }
        );
    }

    #[test]
    fn total_sums_independent_roots() {
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [{"id": "z1", "medium": "electricity", "kind": "meter", "measurement": "full"},
                      {"id": "z2", "medium": "electricity", "kind": "meter", "measurement": "full"},
                      {"id": "halle", "medium": "electricity", "kind": "building", "measurement": "full"}],
            "edges": [{"from": "z1", "to": "halle"}]
        }))
        .unwrap();
        let now = sums(json!({"z1": {"in": 10.0}, "z2": {"in": 5.0}, "halle": {"in": 4.0}}));
        let b = balance(&cfg, &now, &BTreeMap::new(), &electricity());
        assert_eq!(b.total.input, Some(15.0));
        assert_eq!(b.total.output, None);
    }

    #[test]
    fn sums_of_unmeasured_nodes_are_ignored() {
        // Netz, Werkstatt (none) und Wallbox (planned) haben Summen, die wie im Fluss nicht zählen
        let now = sums(json!({
            "netz": {"in": 500.0},
            "zaehler_birkenweg": {"in": 100.0},
            "gaestehaus": {"in": 30.0},
            "werkstatt": {"in": 40.0},
            "pv_halle": {"out": 50.0},
            "wallbox": {"in": 3.0}
        }));
        let before = sums(json!({"werkstatt": {"in": 20.0}}));
        let b = balance(&beispiel(), &now, &before, &electricity());
        for id in ["netz", "werkstatt", "wallbox"] {
            assert_eq!(b.nodes[id].input, None, "{id}");
        }
        assert_eq!(b.nodes["werkstatt"].previous_in, None);
        assert!(!b.nodes["zaehler_birkenweg"].complete);
        assert_eq!(b.nodes["zaehler_birkenweg"].untracked, None);
        assert!(!b.nodes["gaestehaus"].complete);
        assert_eq!(b.total.input, Some(100.0));
    }

    #[test]
    fn untracked_threshold() {
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [{"id": "a", "medium": "electricity", "kind": "meter", "measurement": "full"},
                      {"id": "b", "medium": "electricity", "kind": "building", "measurement": "full"}],
            "edges": [{"from": "a", "to": "b"}]
        }))
        .unwrap();
        let untracked = |a: f64, b: f64| {
            let now = sums(json!({"a": {"in": a}, "b": {"in": b}}));
            let r = balance(&cfg, &now, &BTreeMap::new(), &electricity());
            assert!(r.nodes["a"].complete);
            r.nodes["a"].untracked
        };
        // Mindestschwelle 0,05 kWh: Eltern 0, Kind −0,01 → kein Rest; −0,1 → Rest
        assert_eq!(untracked(0.0, -0.01), None);
        assert_eq!(untracked(0.0, -0.1), Some(0.1));
        // 1 % von 100 kWh: 0,5 kWh Abweichung ist Rauschen, 2 kWh nicht
        assert_eq!(untracked(100.0, 99.5), None);
        assert_eq!(untracked(100.0, 98.0), Some(2.0));
    }
}
