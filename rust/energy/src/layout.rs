//! Ebenen-Layout des Flussbilds von links nach rechts (Plan 7.2, Entscheidung E5).
//!
//! Ebene = längster Pfad von den Wurzeln. Reihenfolge in der Ebene: Baryzentrum-Durchläufe (abwechselnd
//! nach Eltern und nach Kindern), behalten wird die Reihenfolge mit den wenigsten Kreuzungen. Jede Ebene
//! ist senkrecht zur höchsten Ebene zentriert. `x`/`y` sind die linke obere Ecke eines Knotens.
//! Manuelle `position` überschreibt `x`/`y` (die Ebene bleibt), begrenzt auf ≥ 0. Rest-Knoten („nicht erfasst“) heißen
//! `rest:<parent>` und stehen als letztes Kind des Elternknotens in der nächsten Ebene; sie bekommen
//! einen Platz bei jedem Knoten mit Messung (full/partial/estimated) und Kindern im Medium (wie im Fluss
//! auch an anderen Standorten), damit das Bild nicht springt, wenn der Rest live erscheint.
//!
//! `groups` ist dieselbe Topologie als flache Liste fürs Handy: je Verteiler eine Gruppe mit seinen Kindern.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::graph::{Filter, Sub, kahn};
use crate::model::EnergyConfig;

/// Knotenbreite
pub const NODE_W: f64 = 160.0;
/// Knotenhöhe
pub const NODE_H: f64 = 64.0;
/// Abstand zwischen Ebenen (waagerecht)
pub const GAP_X: f64 = 80.0;
/// Abstand zwischen Knoten einer Ebene (senkrecht)
pub const GAP_Y: f64 = 24.0;
/// Anzahl der Baryzentrum-Durchläufe (je einmal nach unten und nach oben)
pub const SWEEPS: usize = 4;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Layout {
    pub nodes: BTreeMap<String, Placed>,
    pub width: f64,
    pub height: f64,
    pub groups: Vec<Group>,
}

/// Knoten mit Kindern samt seinen direkten Kindern, der Rest zuletzt. `parent: None`: Knoten ohne Verbindungen.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Group {
    pub parent: Option<String>,
    pub nodes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Placed {
    pub x: f64,
    pub y: f64,
    pub layer: u32,
}

pub fn layout(cfg: &EnergyConfig, filter: &Filter) -> Layout {
    let sub = Sub::new(cfg, filter);
    // Kinder wie im Fluss über das ganze Medium: auch wer nur andere Standorte versorgt, hat einen Rest
    let all = Sub::new(cfg, &filter.medium_only());
    let has_children = |id: &str| {
        all.nodes
            .iter()
            .zip(&all.children)
            .any(|(n, c)| n.id == id && !c.is_empty())
    };
    let mut ids: Vec<String> = sub.nodes.iter().map(|n| n.id.clone()).collect();
    let mut parents = sub.parents.clone();
    let mut children = sub.children.clone();
    for (v, node) in sub.nodes.iter().enumerate() {
        if node.measurement.is_measured() && has_children(&node.id) {
            children[v].push(ids.len());
            children.push(Vec::new());
            parents.push(vec![v]);
            ids.push(format!("rest:{}", node.id));
        }
    }

    let mut layer = vec![0usize; ids.len()];
    for v in kahn(&parents, &children) {
        for &c in &children[v] {
            layer[c] = layer[c].max(layer[v] + 1);
        }
    }
    let mut rows = vec![Vec::new(); layer.iter().max().map_or(0, |m| m + 1)];
    for (v, &l) in layer.iter().enumerate() {
        rows[l].push(v);
    }
    order(&mut rows, &parents, &children, &layer);
    // Rest-Plätze direkt hinter das letzte Geschwister (die Baryzentren verschieben sie sonst)
    let real = sub.nodes.len();
    for row in &mut rows {
        let rests: Vec<usize> = row.iter().copied().filter(|&v| v >= real).collect();
        for r in rests {
            let kids = &children[parents[r][0]];
            let Some(from) = row.iter().position(|&v| v == r) else {
                continue;
            };
            if let Some(s) = row.iter().rposition(|&v| v != r && kids.contains(&v)) {
                row.remove(from);
                row.insert(if s > from { s } else { s + 1 }, r);
            }
        }
    }

    let skip: Vec<bool> = (0..ids.len())
        .map(|v| v < real && !sub.nodes[v].measurement.is_measured())
        .collect();
    let groups = groups(&ids, &rows, &parents, &skip);

    let tallest = rows.iter().map(Vec::len).max().unwrap_or(0);
    let mut nodes = BTreeMap::new();
    for (l, row) in rows.iter().enumerate() {
        let offset = (tallest - row.len()) as f64 / 2.0;
        for (i, &v) in row.iter().enumerate() {
            let (x, y) = match sub.nodes.get(v).and_then(|n| n.position.as_ref()) {
                // links/oben begrenzt, damit `width`/`height` alle Knoten umfassen
                Some(p) => (p.x.max(0.0), p.y.max(0.0)),
                None => (
                    l as f64 * (NODE_W + GAP_X),
                    (i as f64 + offset) * (NODE_H + GAP_Y),
                ),
            };
            nodes.insert(
                ids[v].clone(),
                Placed {
                    x,
                    y,
                    layer: l as u32,
                },
            );
        }
    }
    let width = nodes.values().map(|p| p.x + NODE_W).fold(0.0, f64::max);
    let height = nodes.values().map(|p| p.y + NODE_H).fold(0.0, f64::max);
    Layout {
        nodes,
        width,
        height,
        groups,
    }
}

/// Gruppen von oben nach unten. Ein Knoten mit mehreren Eltern steht nur beim ersten. Ein ungemessener Startknoten
/// mit einem einzigen Kind, das selbst verteilt (Netz → Zähler), sagt nichts und fällt weg (`skip`).
fn groups(
    ids: &[String],
    rows: &[Vec<usize>],
    parents: &[Vec<usize>],
    skip: &[bool],
) -> Vec<Group> {
    let order: Vec<usize> = rows.concat();
    let mut kids = vec![Vec::new(); ids.len()];
    let mut roots = Vec::new();
    for &v in &order {
        match order.iter().find(|&p| parents[v].contains(p)) {
            Some(&p) => kids[p].push(v),
            None => roots.push(v),
        }
    }
    // tiefere Ebenen kommen in `order` nach dem Rest
    for list in &mut kids {
        list.sort_by_key(|&v| ids[v].starts_with("rest:"));
    }
    let name = |list: &[usize]| list.iter().map(|&v| ids[v].clone()).collect();
    let (stems, lone): (Vec<usize>, Vec<usize>) = roots.iter().partition(|&&v| !kids[v].is_empty());
    let mut result = Vec::new();
    let mut open: Vec<usize> = stems.iter().rev().copied().collect();
    while let Some(v) = open.pop() {
        let alone = skip[v] && parents[v].is_empty() && kids[v].len() == 1;
        if !(alone && !kids[kids[v][0]].is_empty()) {
            result.push(Group {
                parent: Some(ids[v].clone()),
                nodes: name(&kids[v]),
            });
        }
        open.extend(kids[v].iter().rev().filter(|&&k| !kids[k].is_empty()));
    }
    if !lone.is_empty() {
        result.push(Group {
            parent: None,
            nodes: name(&lone),
        });
    }
    result
}

/// Baryzentrum-Durchläufe; `rows` enthält danach die beste gefundene Reihenfolge.
fn order(
    rows: &mut [Vec<usize>],
    parents: &[Vec<usize>],
    children: &[Vec<usize>],
    layer: &[usize],
) {
    let mut pos = vec![0.0; parents.len()];
    for row in rows.iter() {
        for (i, &v) in row.iter().enumerate() {
            pos[v] = i as f64;
        }
    }
    let mut best = rows.to_vec();
    let mut best_crossings = crossings(children, layer, &pos);
    for _ in 0..SWEEPS {
        for row in rows.iter_mut().skip(1) {
            sort_row(row, parents, &mut pos);
        }
        for row in rows.iter_mut().rev().skip(1) {
            sort_row(row, children, &mut pos);
        }
        let c = crossings(children, layer, &pos);
        if c < best_crossings {
            best = rows.to_vec();
            best_crossings = c;
        }
    }
    rows.clone_from_slice(&best);
}

/// Stabil nach dem Mittel der Positionen der Nachbarn sortieren; ohne Nachbarn bleibt die Position.
fn sort_row(row: &mut [usize], links: &[Vec<usize>], pos: &mut [f64]) {
    let mut keyed: Vec<(f64, usize)> = row
        .iter()
        .map(|&v| {
            let l = &links[v];
            let bary = if l.is_empty() {
                pos[v]
            } else {
                l.iter().map(|&w| pos[w]).sum::<f64>() / l.len() as f64
            };
            (bary, v)
        })
        .collect();
    keyed.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (i, (_, v)) in keyed.into_iter().enumerate() {
        row[i] = v;
        pos[v] = i as f64;
    }
}

/// Kreuzungen zwischen Kanten mit gleicher Start- und gleicher Zielebene.
fn crossings(children: &[Vec<usize>], layer: &[usize], pos: &[f64]) -> usize {
    let edges: Vec<(usize, usize)> = (0..children.len())
        .flat_map(|v| children[v].iter().map(move |&c| (v, c)))
        .collect();
    let mut n = 0;
    for (i, &(a, b)) in edges.iter().enumerate() {
        for &(c, d) in &edges[i + 1..] {
            if layer[a] == layer[c]
                && layer[b] == layer[d]
                && (pos[a] - pos[c]) * (pos[b] - pos[d]) < 0.0
            {
                n += 1;
            }
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::beispiel;
    use serde_json::json;

    fn cfg(v: serde_json::Value) -> EnergyConfig {
        serde_json::from_value(v).unwrap()
    }

    fn medium(m: &str) -> Filter {
        serde_json::from_value(json!({ "medium": m })).unwrap()
    }

    #[test]
    fn deterministic_and_no_overlap() {
        let c = beispiel();
        // Strom: 6 Knoten + Rest-Plätze bei zaehler_birkenweg und gaestehaus (full);
        // Wärme: 4 Knoten + Rest-Platz bei kessel_4a (partial)
        for (m, count) in [("electricity", 8), ("heat", 5)] {
            let a = layout(&c, &medium(m));
            let b = layout(&c, &medium(m));
            assert_eq!(
                serde_json::to_string(&a).unwrap(),
                serde_json::to_string(&b).unwrap()
            );
            assert_eq!(a.nodes.len(), count, "{m}");
            let boxes: Vec<&Placed> = a.nodes.values().collect();
            for (i, p) in boxes.iter().enumerate() {
                for q in &boxes[i + 1..] {
                    let apart = p.x + NODE_W <= q.x
                        || q.x + NODE_W <= p.x
                        || p.y + NODE_H <= q.y
                        || q.y + NODE_H <= p.y;
                    assert!(apart, "Überlappung: {p:?} {q:?}");
                }
                assert!(p.x + NODE_W <= a.width && p.y + NODE_H <= a.height);
            }
        }
    }

    #[test]
    fn layers_are_longest_path_and_rest_next_to_parent() {
        let c = beispiel();
        let l = layout(&c, &medium("electricity"));
        assert_eq!(l.nodes["netz"].layer, 0);
        assert_eq!(l.nodes["zaehler_birkenweg"].layer, 1);
        assert_eq!(l.nodes["wallbox"].layer, 3);
        let rest = &l.nodes["rest:zaehler_birkenweg"];
        assert_eq!(rest.layer, 2);
        assert_eq!(rest.x, 2.0 * (NODE_W + GAP_X));
        // letztes Kind von zaehler_birkenweg: unter Gästehaus, Werkstatt, PV
        for kid in ["gaestehaus", "werkstatt", "pv_halle"] {
            assert!(l.nodes[kid].y < rest.y, "{kid}");
        }
        assert_eq!(l.width, 4.0 * NODE_W + 3.0 * GAP_X);
        assert_eq!(l.height, 4.0 * NODE_H + 3.0 * GAP_Y);

        let c = cfg(json!({
            "nodes": [{"id": "a", "medium": "heat", "kind": "boiler"},
                      {"id": "b", "medium": "heat", "kind": "heating_circuit"},
                      {"id": "c", "medium": "heat", "kind": "building"}],
            "edges": [{"from": "a", "to": "c"}, {"from": "a", "to": "b"}, {"from": "b", "to": "c"}]
        }));
        assert_eq!(layout(&c, &medium("heat")).nodes["c"].layer, 2);
    }

    #[test]
    fn groups_list_every_distributor_once() {
        let c = cfg(json!({
            "nodes": [{"id": "netz", "medium": "electricity", "kind": "grid"},
                      {"id": "z", "medium": "electricity", "kind": "meter", "measurement": "full"},
                      {"id": "a", "medium": "electricity", "kind": "building"},
                      {"id": "uv", "medium": "electricity", "kind": "distribution"},
                      {"id": "b", "medium": "electricity", "kind": "consumer"},
                      {"id": "solo", "medium": "electricity", "kind": "building"}],
            "edges": [{"from": "netz", "to": "z"}, {"from": "z", "to": "a"}, {"from": "z", "to": "uv"},
                      {"from": "uv", "to": "b"}, {"from": "z", "to": "b"}]
        }));
        let group = |parent: Option<&str>, nodes: &[&str]| Group {
            parent: parent.map(String::from),
            nodes: nodes.iter().map(|n| n.to_string()).collect(),
        };
        // netz ist ungemessen mit einem Kind: weg; b hängt an z und uv, steht aber nur einmal
        let l = layout(&c, &medium("electricity"));
        assert_eq!(l.groups[0].parent.as_deref(), Some("z"));
        let mut shown: Vec<&str> = l
            .groups
            .iter()
            .flat_map(|g| g.nodes.iter().map(String::as_str))
            .collect();
        shown.sort_unstable();
        assert_eq!(shown, ["a", "b", "rest:z", "solo", "uv"]);
        assert_eq!(l.groups[0].nodes.last().unwrap(), "rest:z");
        assert_eq!(l.groups.last().unwrap(), &group(None, &["solo"]));
        assert!(layout(&c, &medium("heat")).groups.is_empty());
    }

    #[test]
    fn barycenter_removes_crossing() {
        // Konfigurationsreihenfolge erzeugt eine Kreuzung: a→d, b→c mit c vor d
        let c = cfg(json!({
            "nodes": [{"id": "a", "medium": "electricity", "kind": "meter"},
                      {"id": "b", "medium": "electricity", "kind": "meter"},
                      {"id": "c", "medium": "electricity", "kind": "building"},
                      {"id": "d", "medium": "electricity", "kind": "building"}],
            "edges": [{"from": "b", "to": "c"}, {"from": "a", "to": "d"}]
        }));
        let l = layout(&c, &medium("electricity"));
        assert!(l.nodes["a"].y < l.nodes["b"].y);
        assert!(l.nodes["d"].y < l.nodes["c"].y);
    }

    #[test]
    fn rest_slot_when_children_are_outside_the_site() {
        // Zähler am Standort a versorgt nur ein Gebäude am Standort b: der Fluss zeigt seinen Rest,
        // also braucht das Layout einen Platz dafür.
        let c = cfg(json!({
            "nodes": [{"id": "m", "medium": "electricity", "kind": "meter", "site": "a", "measurement": "full"},
                      {"id": "b", "medium": "electricity", "kind": "building", "site": "b", "measurement": "full"}],
            "edges": [{"from": "m", "to": "b"}]
        }));
        let f: Filter =
            serde_json::from_value(json!({"medium": "electricity", "site": "a"})).unwrap();
        let values = BTreeMap::from([
            ("m".to_string(), Some(100.0)),
            ("b".to_string(), Some(60.0)),
        ]);
        let flow = crate::flow::flow(&c, &values, &f);
        let l = layout(&c, &f);
        for r in &flow.rest {
            assert!(l.nodes.contains_key(&format!("rest:{}", r.parent)), "{r:?}");
        }
        assert_eq!(l.nodes["rest:m"].layer, 1);
    }

    #[test]
    fn rest_stays_right_after_its_siblings() {
        // p (gemessen) → a, b; q → c, d; die Enkel x, y, z ziehen c beim Sortieren nach den Kindern nach oben
        let c = cfg(json!({
            "nodes": [{"id": "p", "medium": "electricity", "kind": "meter", "measurement": "full"},
                      {"id": "q", "medium": "electricity", "kind": "meter"},
                      {"id": "a", "medium": "electricity", "kind": "distribution"},
                      {"id": "b", "medium": "electricity", "kind": "building"},
                      {"id": "c", "medium": "electricity", "kind": "distribution"},
                      {"id": "d", "medium": "electricity", "kind": "distribution"},
                      {"id": "x", "medium": "electricity", "kind": "consumer"},
                      {"id": "y", "medium": "electricity", "kind": "consumer"},
                      {"id": "z", "medium": "electricity", "kind": "consumer"}],
            "edges": [{"from": "p", "to": "a"}, {"from": "p", "to": "b"}, {"from": "q", "to": "c"},
                      {"from": "q", "to": "d"}, {"from": "a", "to": "x"}, {"from": "c", "to": "y"},
                      {"from": "d", "to": "z"}]
        }));
        let l = layout(&c, &medium("electricity"));
        let mut row: Vec<(&str, f64)> = ["a", "b", "c", "d", "rest:p"]
            .into_iter()
            .map(|id| (id, l.nodes[id].y))
            .collect();
        row.sort_by(|a, b| a.1.total_cmp(&b.1));
        let order: Vec<&str> = row.into_iter().map(|(id, _)| id).collect();
        let rest = order.iter().position(|&id| id == "rest:p").unwrap();
        let last_sibling = order
            .iter()
            .rposition(|&id| id == "a" || id == "b")
            .unwrap();
        assert_eq!(rest, last_sibling + 1, "{order:?}");
    }

    #[test]
    fn manual_position_wins_but_stays_non_negative() {
        let mut c = beispiel();
        c.nodes[3].position = Some(serde_json::from_value(json!({"x": 1000, "y": -5})).unwrap());
        c.nodes[1].position = Some(serde_json::from_value(json!({"x": -300, "y": 4000})).unwrap());
        let l = layout(&c, &medium("electricity"));
        let p = &l.nodes["werkstatt"];
        assert_eq!((p.x, p.y, p.layer), (1000.0, 0.0, 2));
        let p = &l.nodes["zaehler_birkenweg"];
        assert_eq!((p.x, p.y, p.layer), (0.0, 4000.0, 1));
        assert_eq!(l.width, 1000.0 + NODE_W);
        assert_eq!(l.height, 4000.0 + NODE_H);
        for p in l.nodes.values() {
            assert!(
                p.x >= 0.0 && p.y >= 0.0 && p.x + NODE_W <= l.width && p.y + NODE_H <= l.height
            );
        }
    }
}
