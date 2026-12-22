//! Live-Fluss: Leistung je Knoten und Kante, Status, Rest-Knoten „nicht erfasst“ (Plan 7.2).

use std::collections::BTreeMap;

use serde::Serialize;

use crate::graph::{Filter, Sub};
use crate::model::{EnergyConfig, Measurement};

/// Ab dieser Abweichung (Anteil der Elternleistung) erscheint der Rest auch, wenn alle Kinder gemessen sind.
pub const REST_THRESHOLD: f64 = 0.01;
/// Mindestabweichung in W, darunter ist der Rest Messrauschen (auch bei Elternleistung nahe 0).
pub const REST_MIN_W: f64 = 5.0;

/// Ist der Rest mehr als Messrauschen? |Rest| > max(1 % der Eltern, Mindestschwelle).
pub(crate) fn notable(rest: f64, parent: f64, min: f64) -> bool {
    rest.abs() > (REST_THRESHOLD * parent.abs()).max(min)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Flow {
    pub nodes: BTreeMap<String, FlowNode>,
    pub edges: Vec<FlowEdge>,
    pub rest: Vec<Rest>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FlowNode {
    /// W nach `power_invert`; `None` = unbekannt
    pub power: Option<f64>,
    pub measured: bool,
    pub status: Status,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Ok,
    Planned,
    None,
    Estimated,
    Partial,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FlowEdge {
    pub from: String,
    pub to: String,
    pub power: Option<f64>,
    /// 1 = in Kantenrichtung, -1 = dagegen (z. B. Einspeisung), 0 = kein Fluss oder unbekannt
    pub direction: i8,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Rest {
    pub parent: String,
    pub power: f64,
}

/// `values`: rohe Leistung in W je Knoten-ID (`None` oder fehlend = unbekannt).
/// Gerechnet wird über das ganze Medium, ausgegeben nur der Teilgraph des Filters.
pub fn flow(cfg: &EnergyConfig, values: &BTreeMap<String, Option<f64>>, filter: &Filter) -> Flow {
    let sub = Sub::new(cfg, &filter.medium_only());
    let view = Sub::new(cfg, filter);
    // Ein Wert zählt nur bei measurement full/partial/estimated.
    let power: Vec<Option<f64>> = sub
        .nodes
        .iter()
        .map(|n| {
            let raw = values.get(&n.id).copied().flatten()?;
            let w = if n.sensors.power_invert { -raw } else { raw };
            n.measurement.is_measured().then_some(w)
        })
        .collect();
    // Gruppe ohne eigenen Zähler: Summe der bekannten Mitglieder, so genau wie das ungenaueste
    let only = |m: Measurement| -> Vec<Option<f64>> {
        (sub.nodes.iter().zip(&power))
            .map(|(n, p)| p.filter(|_| n.measurement == m))
            .collect()
    };
    let (partial, estimated) = (only(Measurement::Partial), only(Measurement::Estimated));
    let sums: Vec<Option<(f64, Status)>> = (0..sub.nodes.len())
        .map(|v| {
            let kids = sub.transparent(v).then(|| sub.kids(v, &power))?;
            let any = |of: &[Option<f64>]| sub.kids(v, of).iter().any(Option::is_some);
            let status = match kids.contains(&None) || any(&partial) {
                true => Status::Partial,
                false if any(&estimated) => Status::Estimated,
                false => Status::Ok,
            };
            any(&power).then(|| (kids.iter().flatten().sum(), status))
        })
        .collect();
    let shown = |v: usize| power[v].or(sums[v].map(|s| s.0));

    let nodes = (sub.nodes.iter().enumerate())
        .filter(|(_, n)| view.contains(&n.id))
        .map(|(v, n)| {
            let p = shown(v);
            let status = match (n.measurement, p) {
                _ if sums[v].is_some() => sums[v].map_or(Status::None, |s| s.1),
                (Measurement::None, _) => Status::None,
                (Measurement::Planned, _) => Status::Planned,
                (_, None) => Status::Unavailable,
                (Measurement::Full, _) => Status::Ok,
                (Measurement::Partial, _) => Status::Partial,
                (Measurement::Estimated, _) => Status::Estimated,
            };
            (
                n.id.clone(),
                FlowNode {
                    power: p,
                    measured: p.is_some(),
                    status,
                },
            )
        })
        .collect();

    let edges = sub
        .edges
        .iter()
        .filter(|&&(a, b)| view.contains(&sub.nodes[a].id) && view.contains(&sub.nodes[b].id))
        .map(|&(a, b)| {
            let p = sub.feeds(a, b).then(|| shown(b)).flatten();
            FlowEdge {
                from: sub.nodes[a].id.clone(),
                to: sub.nodes[b].id.clone(),
                power: p,
                direction: p.map_or(0, |p| (p > 0.0) as i8 - (p < 0.0) as i8),
            }
        })
        .collect();

    let rest = (0..sub.nodes.len())
        .filter(|&v| view.contains(&sub.nodes[v].id))
        .filter_map(|v| {
            let parent = power[v]?;
            let kids = sub.kids(v, &power);
            if kids.is_empty() {
                return None;
            }
            let rest = parent - kids.iter().flatten().sum::<f64>();
            (kids.contains(&None) || notable(rest, parent, REST_MIN_W)).then(|| Rest {
                parent: sub.nodes[v].id.clone(),
                power: rest,
            })
        })
        .collect();

    Flow { nodes, edges, rest }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::beispiel;
    use serde_json::json;

    fn values(v: serde_json::Value) -> BTreeMap<String, Option<f64>> {
        serde_json::from_value(v).unwrap()
    }

    fn electricity() -> Filter {
        serde_json::from_value(json!({"medium": "electricity"})).unwrap()
    }

    fn edge<'a>(f: &'a Flow, from: &str, to: &str) -> &'a FlowEdge {
        f.edges
            .iter()
            .find(|e| e.from == from && e.to == to)
            .unwrap()
    }

    #[test]
    fn group_counts_through_its_members() {
        let node = |id: &str, kind: &str, measurement: &str| json!({"id": id, "medium": "electricity", "kind": kind, "measurement": measurement});
        let mut cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [node("z", "meter", "full"), node("g", "group", "none"),
                      node("halle", "building", "full"), node("haus", "building", "full"), node("x", "building", "full")],
            "edges": [{"from": "z", "to": "g"}, {"from": "g", "to": "halle"}, {"from": "g", "to": "haus"}, {"from": "z", "to": "x"}]
        }))
        .unwrap();
        let all = json!({"z": 1000.0, "halle": 300.0, "haus": 200.0, "x": 400.0});
        let f = flow(&cfg, &values(all.clone()), &electricity());
        assert_eq!(f.nodes["g"].power, Some(500.0));
        assert_eq!(f.nodes["g"].status, Status::Ok);
        assert_eq!(edge(&f, "z", "g").power, Some(500.0));
        assert_eq!(
            f.rest,
            [Rest {
                parent: "z".into(),
                power: 100.0
            }]
        );
        // ein Mitglied unbekannt: Teilsumme, der Rest zieht das bekannte trotzdem ab
        let part = json!({"z": 1000.0, "halle": 300.0, "x": 400.0});
        let f = flow(&cfg, &values(part), &electricity());
        assert_eq!(f.nodes["g"].status, Status::Partial);
        assert_eq!(f.rest[0].power, 300.0);
        // eigener Zähler an der Gruppe: der gilt, die Gruppe bekommt selbst einen Rest
        cfg.nodes[1].measurement = Measurement::Full;
        let mut own = all;
        own["g"] = json!(550.0);
        let f = flow(&cfg, &values(own), &electricity());
        assert_eq!(f.nodes["g"].power, Some(550.0));
        let rest: Vec<(&str, f64)> = (f.rest.iter())
            .map(|r| (r.parent.as_str(), r.power))
            .collect();
        assert_eq!(rest, [("z", 50.0), ("g", 50.0)]);
    }

    /// Rahmen um Knoten mit verschiedener Versorgung, leere Gruppen und geschätzte Mitglieder verfälschen nichts
    #[test]
    fn own_wire_beats_the_group() {
        let node = |id: &str, kind: &str, measurement: &str| json!({"id": id, "medium": "electricity", "kind": kind, "measurement": measurement});
        let mut raw = json!({
            "nodes": [node("z", "meter", "full"), node("g", "group", "none"), node("leer", "group", "none"),
                      node("haus", "building", "full"), node("wallbox", "consumer", "full")],
            "edges": [{"from": "z", "to": "haus"}, {"from": "haus", "to": "wallbox"}, {"from": "z", "to": "leer"},
                      {"from": "g", "to": "haus"}, {"from": "g", "to": "wallbox"}]
        });
        let watt = values(json!({"z": 1000.0, "haus": 600.0, "wallbox": 200.0}));
        let run = |raw: &serde_json::Value| {
            flow(
                &serde_json::from_value(raw.clone()).unwrap(),
                &watt,
                &electricity(),
            )
        };
        let rests = |f: &Flow| -> Vec<(String, f64)> {
            (f.rest.iter())
                .map(|r| (r.parent.clone(), r.power))
                .collect()
        };
        let want = [("z".to_string(), 400.0), ("haus".to_string(), 400.0)];
        let f = run(&raw);
        assert_eq!(rests(&f), want);
        assert_eq!(edge(&f, "z", "haus").power, Some(600.0));
        assert_eq!(f.nodes["g"].power, None);
        // Verbindung zum Rahmen dazu: Es bleibt dabei, nichts zählt doppelt
        raw["edges"]
            .as_array_mut()
            .unwrap()
            .push(json!({"from": "z", "to": "g"}));
        assert_eq!(rests(&run(&raw)), want);
        // ohne eigene Leitung zählt das Haus über die Gruppe, geschätzt bleibt geschätzt
        raw["edges"].as_array_mut().unwrap().remove(0);
        raw["nodes"][3]["measurement"] = json!("estimated");
        let f = run(&raw);
        assert_eq!(rests(&f), want);
        assert_eq!(
            (f.nodes["g"].power, &f.nodes["g"].status),
            (Some(600.0), &Status::Estimated)
        );
    }

    #[test]
    fn invert_status_direction_rest() {
        let cfg = beispiel();
        let f = flow(
            &cfg,
            &values(
                json!({"netz": 99.0, "zaehler_birkenweg": 5000.0, "gaestehaus": 1200.0,
                           "pv_halle": 3000.0, "werkstatt": 400.0, "wallbox": null}),
            ),
            &electricity(),
        );
        // PV meldet Erzeugung positiv, power_invert macht daraus Einspeisung (negativ)
        assert_eq!(f.nodes["pv_halle"].power, Some(-3000.0));
        assert_eq!(edge(&f, "zaehler_birkenweg", "pv_halle").direction, -1);
        assert_eq!(edge(&f, "netz", "zaehler_birkenweg").power, Some(5000.0));
        assert_eq!(edge(&f, "netz", "zaehler_birkenweg").direction, 1);
        // measurement none/planned: Wert zählt nicht
        assert_eq!(f.nodes["netz"].power, None);
        assert_eq!(f.nodes["netz"].status, Status::None);
        assert_eq!(f.nodes["werkstatt"].status, Status::None);
        assert_eq!(f.nodes["wallbox"].status, Status::Planned);
        assert_eq!(edge(&f, "zaehler_birkenweg", "werkstatt").power, None);
        assert_eq!(edge(&f, "zaehler_birkenweg", "werkstatt").direction, 0);
        assert_eq!(f.nodes["zaehler_birkenweg"].status, Status::Ok);
        assert!(f.nodes["zaehler_birkenweg"].measured);
        // Rest: 5000 − (1200 − 3000) = 6800, Werkstatt nicht gemessen
        assert_eq!(
            f.rest,
            [
                Rest {
                    parent: "zaehler_birkenweg".into(),
                    power: 6800.0
                },
                Rest {
                    parent: "gaestehaus".into(),
                    power: 1200.0
                },
            ]
        );
        assert!(!f.nodes.contains_key("kessel_4a"));
    }

    #[test]
    fn site_view_counts_children_of_other_sites() {
        let f = flow(
            &beispiel(),
            &values(json!({"zaehler_birkenweg": 5000.0, "gaestehaus": 1200.0, "pv_halle": 3000.0})),
            &serde_json::from_value(json!({"medium": "electricity", "site": "am_feld"})).unwrap(),
        );
        let ids: Vec<&str> = f.nodes.keys().map(String::as_str).collect();
        assert_eq!(ids, ["netz", "pv_halle", "werkstatt", "zaehler_birkenweg"]);
        assert_eq!(f.edges.len(), 3);
        // Gästehaus (Birkenweg) ist gemessen, gehört also nicht zu „nicht erfasst“: 5000 − (1200 − 3000)
        assert_eq!(
            f.rest,
            [Rest {
                parent: "zaehler_birkenweg".into(),
                power: 6800.0
            }]
        );
    }

    /// Mit `root` stehen dieselben Werte da wie im ganzen Bild, nur auf den Teilbaum begrenzt.
    #[test]
    fn root_view_is_a_cutout_of_the_whole_flow() {
        let v =
            values(json!({"zaehler_birkenweg": 5000.0, "gaestehaus": 1200.0, "pv_halle": 3000.0}));
        let all = flow(&beispiel(), &v, &electricity());
        let f = flow(
            &beispiel(),
            &v,
            &serde_json::from_value(json!({"medium": "electricity", "root": "gaestehaus"}))
                .unwrap(),
        );
        let ids: Vec<&str> = f.nodes.keys().map(String::as_str).collect();
        assert_eq!(ids, ["gaestehaus", "wallbox"]);
        assert_eq!(f.nodes["gaestehaus"], all.nodes["gaestehaus"]);
        assert_eq!(f.edges, [edge(&all, "gaestehaus", "wallbox").clone()]);
        assert_eq!(f.rest, [all.rest[1].clone()]);
    }

    #[test]
    fn unavailable_and_no_rest_without_parent() {
        let f = flow(
            &beispiel(),
            &values(json!({"gaestehaus": 800.0})),
            &electricity(),
        );
        assert_eq!(f.nodes["zaehler_birkenweg"].status, Status::Unavailable);
        assert!(!f.nodes["zaehler_birkenweg"].measured);
        assert_eq!(
            f.rest,
            [Rest {
                parent: "gaestehaus".into(),
                power: 800.0
            }]
        );
    }

    #[test]
    fn rest_threshold_when_all_children_measured() {
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [
                {"id": "a", "medium": "electricity", "kind": "meter", "measurement": "full"},
                {"id": "b", "medium": "electricity", "kind": "building", "measurement": "full"},
                {"id": "c", "medium": "electricity", "kind": "building", "measurement": "estimated"}
            ],
            "edges": [{"from": "a", "to": "b"}, {"from": "a", "to": "c"}]
        }))
        .unwrap();
        let f = electricity();
        // 1000 − 600 − 395 = 5 W = 0,5 % → kein Rest
        let r = flow(&cfg, &values(json!({"a": 1000, "b": 600, "c": 395})), &f);
        assert!(r.rest.is_empty());
        assert_eq!(r.nodes["c"].status, Status::Estimated);
        // 20 W = 2 % → Rest
        let r = flow(&cfg, &values(json!({"a": 1000, "b": 600, "c": 380})), &f);
        assert_eq!(
            r.rest,
            [Rest {
                parent: "a".into(),
                power: 20.0
            }]
        );
        // Mindestschwelle 5 W: Eltern 0 W, Kind −0,5 W (Rauschen um 0) → kein Rest
        let r = flow(&cfg, &values(json!({"a": 0, "b": -0.5, "c": 0})), &f);
        assert!(r.rest.is_empty(), "{:?}", r.rest);
        // 4 W über 1 % von 100 W, aber unter 5 W → kein Rest; 6 W → Rest
        let r = flow(&cfg, &values(json!({"a": 100, "b": 50, "c": 46})), &f);
        assert!(r.rest.is_empty(), "{:?}", r.rest);
        let r = flow(&cfg, &values(json!({"a": 100, "b": 50, "c": 44})), &f);
        assert_eq!(
            r.rest,
            [Rest {
                parent: "a".into(),
                power: 6.0
            }]
        );
    }

    #[test]
    fn child_with_two_parents_counts_as_unknown() {
        let cfg: EnergyConfig = serde_json::from_value(json!({
            "nodes": [
                {"id": "z1", "medium": "electricity", "kind": "meter", "measurement": "full"},
                {"id": "z2", "medium": "electricity", "kind": "meter", "measurement": "full"},
                {"id": "halle", "medium": "electricity", "kind": "building", "measurement": "full"}
            ],
            "edges": [{"from": "z1", "to": "halle"}, {"from": "z2", "to": "halle"}]
        }))
        .unwrap();
        let r = flow(
            &cfg,
            &values(json!({"z1": 100, "z2": 50, "halle": 150})),
            &electricity(),
        );
        assert!(r.edges.iter().all(|e| e.power.is_none()));
        assert_eq!(r.rest.len(), 2);
    }
}
