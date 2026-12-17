//! Bilanz über einen Zeitraum (Plan 7.3). Die Summen (kWh) liefert das Backend aus dem Recorder.
//!
//! Netto eines Knotens = `in − out` (fehlende Seite = 0), sobald mindestens eine Seite bekannt ist.
//! Damit zählt Einspeisung/Erzeugung eines Kindes (z. B. PV) richtig gegen den Bezug des Elternknotens.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::graph::{Filter, Sub};
use crate::model::EnergyConfig;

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
    /// Netto Eltern − Summe Netto der Kinder; nur wenn alle Werte da sind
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
    /// Summe der obersten Knoten mit Wert (kein Vorgänger hat einen Wert); mit Standort nur dessen Knoten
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
    let get = |m: &BTreeMap<String, InOut>, id: &str| m.get(id).copied().unwrap_or_default();
    let net: Vec<Option<f64>> = sub.nodes.iter().map(|n| get(sums, &n.id).net()).collect();

    let nodes = (0..sub.nodes.len())
        .filter(|&v| view.contains(&sub.nodes[v].id))
        .map(|v| {
            let id = &sub.nodes[v].id;
            let now = get(sums, id);
            // Kinder mit mehreren Eltern: Aufteilung unbekannt, zählen als nicht gemessen
            let kids: Vec<Option<f64>> = sub.children[v]
                .iter()
                .map(|&c| if sub.single_parent(c) { net[c] } else { None })
                .collect();
            let complete = kids.iter().all(Option::is_some);
            let untracked = match net[v] {
                Some(p) if complete && !kids.is_empty() => {
                    Some(p - kids.iter().flatten().sum::<f64>())
                }
                _ => None,
            };
            let previous_in = get(previous, id).input;
            let change_pct = match (now.input, previous_in) {
                (Some(a), Some(b)) if b != 0.0 => Some((a - b) / b * 100.0),
                _ => None,
            };
            let node = BalanceNode {
                input: now.input,
                output: now.output,
                untracked,
                complete,
                previous_in,
                change_pct,
            };
            (id.clone(), node)
        })
        .collect();

    // Summe der obersten Knoten mit Wert im sichtbaren Teilgraph. Mit Standort zählen nur dessen Knoten
    // (ohne eigenes `site` wie ein Eltern-Knoten): Vorgänger anderer Standorte versorgen auch andere.
    let mut covered = vec![false; view.nodes.len()];
    let mut mine = vec![false; view.nodes.len()];
    let mut total = InOut::default();
    for v in view.topo() {
        let node = view.nodes[v];
        mine[v] = match (&filter.site, &node.site) {
            (None, _) => true,
            (Some(site), Some(own)) => site == own,
            (Some(_), None) => view.parents[v].iter().any(|&p| mine[p]),
        };
        let io = get(sums, &node.id);
        let has = mine[v] && io.net().is_some();
        if has && !covered[v] {
            total.input = add(total.input, io.input);
            total.output = add(total.output, io.output);
        }
        if has || covered[v] {
            for &c in &view.children[v] {
                covered[c] = true;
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

    #[test]
    fn untracked_with_all_values() {
        let now = sums(json!({
            "zaehler_birkenweg": {"in": 100.0, "out": 20.0},
            "gaestehaus": {"in": 30.0, "out": null},
            "werkstatt": {"in": 40.0},
            "pv_halle": {"out": 50.0}
        }));
        let before = sums(json!({"zaehler_birkenweg": {"in": 80.0}, "gaestehaus": {"in": 0.0}}));
        let b = balance(&beispiel(), &now, &before, &electricity());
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
        let b = balance(&beispiel(), &now, &BTreeMap::new(), &filter.unwrap());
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
        // Heizkreis ohne `site` hängt am Kessel der Lindenstraße und zählt zu ihr; der Gaszähler (Standort)
        // hat keinen Wert, das Netz (ohne `site`, ohne Eltern) gehört zu keinem Standort.
        let now =
            sums(json!({"netz": {"in": 500.0}, "hk1_4a": {"in": 10.0}, "haus_4a": {"in": 8.0}}));
        let filter = serde_json::from_value(json!({"site": "lindenstrasse"})).unwrap();
        let b = balance(&beispiel(), &now, &BTreeMap::new(), &filter);
        assert_eq!(b.total.input, Some(10.0));
        let filter = serde_json::from_value(json!({"site": "birkenweg"})).unwrap();
        let b = balance(&beispiel(), &now, &BTreeMap::new(), &filter);
        assert_eq!(b.total.input, None);
    }

    #[test]
    fn missing_child_value() {
        let now = sums(json!({
            "zaehler_birkenweg": {"in": 100.0},
            "gaestehaus": {"in": 30.0},
            "pv_halle": {"in": null, "out": null}
        }));
        let b = balance(&beispiel(), &now, &BTreeMap::new(), &electricity());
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
        let now = sums(
            json!({"zaehler_birkenweg": {"in": 10.0}, "gaszaehler": {"in": 5.0}, "kessel_4a": {"in": 4.0}}),
        );
        let b = balance(&beispiel(), &now, &BTreeMap::new(), &Filter::default());
        assert_eq!(b.total.input, Some(15.0));
        assert_eq!(b.total.output, None);
    }
}
