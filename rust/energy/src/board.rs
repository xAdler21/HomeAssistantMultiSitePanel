//! Whiteboard der Einrichtung: Knoten platzieren, verbinden und gruppieren. Alles ergibt wieder eine `EnergyConfig`;
//! gezeichnet und gezogen wird im Frontend (React Flow).

use std::collections::BTreeMap;

use msp_common::ApiError;
use serde_json::{Map, json};

use crate::graph::Filter;
use crate::layout::{NODE_H, NODE_W, PAD, Placed, place};
use crate::model::{Edge, EnergyConfig, Kind, Measurement, Medium, Node, Position};

/// Plätze aller Knoten dieser Medien in einem Bild; `lifted` siehe `layout::place`.
pub fn board(cfg: &EnergyConfig, media: &[Medium], lifted: &[String]) -> BTreeMap<String, Placed> {
    let Some(&medium) = media.first() else {
        return BTreeMap::new();
    };
    let mut one = cfg.clone();
    for n in one.nodes.iter_mut().filter(|n| media.contains(&n.medium)) {
        n.medium = medium;
        n.measurement = Measurement::None; // ohne Plätze für Reste
    }
    let filter = Filter {
        medium,
        site: None,
        root: None,
    };
    place(&one, &filter, lifted).0
}

/// Verschiebt Knoten auf neue Plätze. Eine Gruppe nimmt ihre Mitglieder mit. Alle anderen Knoten im Bild behalten
/// ihren Platz (er wird festgeschrieben), sonst ordnete sich der Rest beim ersten Ziehen neu.
/// `drop`: Losgelassen; wer in einem Rahmen liegt, gehört dann dazu, wer draußen liegt, nicht mehr.
pub fn move_nodes(
    mut cfg: EnergyConfig,
    media: &[Medium],
    to: &BTreeMap<String, (f64, f64)>,
    drop: bool,
) -> EnergyConfig {
    let before = board(&cfg, media, &[]);
    let mut target: BTreeMap<String, (f64, f64)> = before
        .iter()
        .map(|(id, p)| (id.clone(), (p.x, p.y)))
        .collect();
    for (id, &(x, y)) in to {
        let Some(old) = before.get(id) else { continue };
        let members = before.keys().filter(|m| cfg.home(m) == Some(id.as_str()));
        for m in members.filter(|m| !to.contains_key(*m)) {
            let p = &before[m];
            target.insert(m.clone(), (p.x + x - old.x, p.y + y - old.y));
        }
        target.insert(id.clone(), (x, y));
    }
    set_positions(&mut cfg, &target);
    if !drop {
        return cfg;
    }

    let single: Vec<String> = (to.keys())
        .filter(|id| cfg.node(id).is_some_and(|n| n.kind != Kind::Group))
        .filter(|id| cfg.home(id).is_none_or(|g| !to.contains_key(g)))
        .cloned()
        .collect();
    let boxes = board(&cfg, media, &single);
    for id in &single {
        let Some(p) = boxes.get(id) else { continue };
        let (x, y) = (p.x + NODE_W / 2.0, p.y + NODE_H / 2.0);
        let into = (cfg.nodes.iter())
            .filter(|n| n.kind == Kind::Group)
            .find(|n| boxes.get(&n.id).is_some_and(|b| b.contains(x, y)))
            .map(|n| n.id.clone());
        if into.as_deref() == cfg.home(id) {
            continue;
        }
        leave(&mut cfg, id);
        if let Some(group) = into {
            join(&mut cfg, id, &group);
            line_up(&mut cfg, media, id, &group);
        }
    }
    let frames = (board(&cfg, media, &[]).into_iter())
        .map(|(id, p)| (id, (p.x, p.y)))
        .collect();
    set_positions(&mut cfg, &frames);
    cfg
}

/// Verbindet zwei Knoten in Versorgungsrichtung. Passt das Medium nicht und wird das Ziel noch von nichts anderem
/// versorgt, übernimmt es das der Quelle (ein Gebäude am Gaszähler verbraucht Gas).
pub fn connect(mut cfg: EnergyConfig, from: &str, to: &str) -> Result<EnergyConfig, ApiError> {
    let error = |code: &str, message: &str| Err(ApiError::new(code, message.to_string()));
    let (Some(a), Some(b)) = (cfg.node(from), cfg.node(to)) else {
        return error("unknown_node", "Knoten nicht gefunden");
    };
    if a.kind == Kind::Group {
        return error("group_output", "Eine Gruppe versorgt nur ihre Mitglieder");
    }
    if parents(&cfg, to).contains(&from.to_string()) {
        return Ok(cfg);
    }
    if from == to || supplies(&cfg, to, from) {
        return error("cycle", "Das ergäbe einen Kreis");
    }
    let (new, old) = (a.medium, b.medium);
    if new != old && !a.kind.converts() && !b.kind.converts() && parents(&cfg, to).is_empty() {
        let mut open = vec![to.to_string()];
        while let Some(id) = open.pop() {
            let Some(n) = cfg.nodes.iter_mut().find(|n| n.id == id) else {
                continue;
            };
            if n.medium == old && !n.kind.converts() {
                n.medium = new;
                open.extend(children(&cfg, &id));
            }
        }
    }
    cfg.edges.push(edge(from, to));
    Ok(cfg)
}

/// Neue Gruppe `id` um die genannten Knoten. Was alle gemeinsam versorgt, versorgt danach die Gruppe.
pub fn group(
    mut cfg: EnergyConfig,
    ids: &[String],
    id: &str,
    name: &str,
    medium: Medium,
) -> Result<EnergyConfig, ApiError> {
    if cfg.node(id).is_some() {
        return Err(ApiError::new(
            "duplicate_id",
            format!("ID „{id}“ gibt es schon"),
        ));
    }
    let members: Vec<String> = (cfg.nodes.iter())
        .filter(|n| n.kind != Kind::Group && ids.contains(&n.id))
        .map(|n| n.id.clone())
        .collect();
    for m in &members {
        leave(&mut cfg, m);
    }
    let first = members.first().and_then(|m| cfg.node(m));
    let site = first.and_then(|n| n.site.clone()).filter(|s| {
        (members.iter()).all(|m| cfg.node(m).is_some_and(|n| n.site.as_ref() == Some(s)))
    });
    let node: Node = serde_json::from_value(json!({
        "id": id, "name": name, "kind": "group", "site": site, "medium": first.map_or(medium, |n| n.medium),
    }))
    .map_err(|e| ApiError::new("invalid", e.to_string()))?;
    let mut common = members.first().map_or(Vec::new(), |m| parents(&cfg, m));
    common.retain(|p| members.iter().all(|m| parents(&cfg, m).contains(p)));
    cfg.nodes.push(node);
    cfg.edges.extend(common.iter().map(|p| edge(p, id)));
    for m in &members {
        join(&mut cfg, m, id);
    }
    Ok(cfg)
}

/// Aufnehmen: Was schon die Gruppe versorgt, braucht keine eigene Kante mehr. Versorgt der Knoten die Gruppe, bleibt
/// er draußen.
fn join(cfg: &mut EnergyConfig, id: &str, group: &str) {
    if supplies(cfg, id, group) {
        return;
    }
    let shared = parents(cfg, group);
    cfg.edges
        .retain(|e| e.to != id || !shared.contains(&e.from));
    cfg.edges.push(edge(group, id));
}

/// Herausnehmen: Die Versorgung der Gruppe gilt für den Knoten weiter.
fn leave(cfg: &mut EnergyConfig, id: &str) {
    let Some(group) = cfg.home(id).map(String::from) else {
        return;
    };
    cfg.edges.retain(|e| e.to != id || e.from != group);
    let own = parents(cfg, id);
    for p in parents(cfg, &group) {
        if !own.contains(&p) {
            cfg.edges.push(edge(&p, id));
        }
    }
}

/// Liegt der neue Knoten im Rahmen über einem anderen, kommt er unter das unterste Mitglied.
fn line_up(cfg: &mut EnergyConfig, media: &[Medium], id: &str, group: &str) {
    let boxes = board(cfg, media, &[]);
    let mates: Vec<&Placed> = (boxes.iter())
        .filter(|(m, _)| *m != id && cfg.home(m) == Some(group))
        .map(|(_, p)| p)
        .collect();
    if cfg.home(id) == Some(group) && mates.iter().any(|m| m.overlaps(&boxes[id])) {
        let x = mates.iter().map(|m| m.x).fold(f64::INFINITY, f64::min);
        let y = mates.iter().map(|m| m.bottom()).fold(f64::MIN, f64::max) + PAD;
        set_positions(cfg, &BTreeMap::from([(id.to_string(), (x, y))]));
    }
}

fn set_positions(cfg: &mut EnergyConfig, to: &BTreeMap<String, (f64, f64)>) {
    for n in &mut cfg.nodes {
        if let Some(&(x, y)) = to.get(&n.id) {
            let extra = n.position.take().map(|p| p.extra).unwrap_or_default();
            n.position = Some(Position { x, y, extra });
        }
    }
}

fn edge(from: &str, to: &str) -> Edge {
    Edge {
        from: from.into(),
        to: to.into(),
        extra: Map::new(),
    }
}

fn parents(cfg: &EnergyConfig, id: &str) -> Vec<String> {
    let edges = cfg.edges.iter().filter(|e| e.to == id);
    edges.map(|e| e.from.clone()).collect()
}

fn children(cfg: &EnergyConfig, id: &str) -> Vec<String> {
    let edges = cfg.edges.iter().filter(|e| e.from == id);
    edges.map(|e| e.to.clone()).collect()
}

/// Hängt `to` (auch über andere Knoten) an `from`?
fn supplies(cfg: &EnergyConfig, from: &str, to: &str) -> bool {
    let mut seen = vec![from.to_string()];
    let mut i = 0;
    while i < seen.len() {
        for c in children(cfg, &seen[i]) {
            if !seen.contains(&c) {
                seen.push(c);
            }
        }
        i += 1;
    }
    from != to && seen.iter().any(|s| s == to)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAT: [Medium; 2] = [Medium::Heat, Medium::Gas];

    /// Gaszähler versorgt Halle und Haus, dazu eine freie Garage; Kessel hinter dem Haus
    fn cfg() -> EnergyConfig {
        serde_json::from_value(json!({
            "nodes": [{"id": "z", "medium": "gas", "kind": "meter"}, {"id": "halle", "medium": "gas", "kind": "building", "site": "s"},
                      {"id": "haus", "medium": "gas", "kind": "building", "site": "s"},
                      {"id": "garage", "medium": "heat", "kind": "building"}, {"id": "kessel", "medium": "heat", "kind": "boiler"}],
            "edges": [{"from": "z", "to": "halle"}, {"from": "z", "to": "haus"}, {"from": "haus", "to": "kessel"}]
        }))
        .unwrap()
    }

    fn wires(cfg: &EnergyConfig) -> Vec<String> {
        let mut list: Vec<String> = (cfg.edges.iter())
            .map(|e| format!("{}>{}", e.from, e.to))
            .collect();
        list.sort();
        list
    }

    fn grouped() -> EnergyConfig {
        group(
            cfg(),
            &["halle".into(), "haus".into()],
            "g",
            "Hof",
            Medium::Heat,
        )
        .unwrap()
    }

    #[test]
    fn group_takes_over_the_common_supply() {
        let c = grouped();
        assert_eq!(wires(&c), ["g>halle", "g>haus", "haus>kessel", "z>g"]);
        let g = c.node("g").unwrap();
        assert_eq!((g.medium, g.site.as_deref()), (Medium::Gas, Some("s")));
        assert_eq!(c.home("haus"), Some("g"));
        assert_eq!(
            group(c, &[], "g", "", Medium::Heat).unwrap_err().code,
            "duplicate_id"
        );
    }

    #[test]
    fn dropping_joins_and_leaves() {
        let c = grouped();
        let frame = &board(&c, &HEAT, &[])["g"];
        let inside = (frame.x + 20.0, frame.y + frame.height - 40.0);
        let c = move_nodes(c, &HEAT, &BTreeMap::from([("garage".into(), inside)]), true);
        assert_eq!(c.home("garage"), Some("g"));
        let boxes = board(&c, &HEAT, &[]);
        assert_eq!(boxes["garage"].y, boxes["haus"].bottom() + PAD);
        assert_eq!(boxes["garage"].x, boxes["haus"].x);
        // während des Ziehens bleibt die Zugehörigkeit, beim Loslassen draußen endet sie; versorgt bleibt er
        let away = BTreeMap::from([("halle".to_string(), (2000.0, 2000.0))]);
        let dragging = move_nodes(c.clone(), &HEAT, &away, false);
        assert_eq!(dragging.home("halle"), Some("g"));
        assert!(board(&dragging, &HEAT, &["halle".into()])["g"].width < 1000.0);
        let c = move_nodes(c, &HEAT, &away, true);
        assert_eq!(c.home("halle"), None);
        assert!(wires(&c).contains(&"z>halle".to_string()));
        // der Kessel hängt am Haus in der Gruppe und darf trotzdem hinein, der Zähler davor nicht
        let frame = &board(&c, &HEAT, &[])["g"];
        let inside = (frame.x + 20.0, frame.y + 50.0);
        let c = move_nodes(c, &HEAT, &BTreeMap::from([("z".into(), inside)]), true);
        assert_eq!(c.home("z"), None);
    }

    #[test]
    fn moving_a_group_moves_its_members_only() {
        let c = grouped();
        let old = board(&c, &HEAT, &[]);
        let to = BTreeMap::from([("g".to_string(), (old["g"].x + 100.0, old["g"].y - 60.0))]);
        let c = move_nodes(c, &HEAT, &to, true);
        let new = board(&c, &HEAT, &[]);
        for (id, by) in [
            ("g", (100.0, -60.0)),
            ("halle", (100.0, -60.0)),
            ("kessel", (0.0, 0.0)),
        ] {
            assert_eq!((new[id].x - old[id].x, new[id].y - old[id].y), by, "{id}");
        }
        assert!(c.nodes.iter().all(|n| n.position.is_some()));
        assert_eq!(c.home("halle"), Some("g"));
    }

    #[test]
    fn connect_checks_and_adopts_the_medium() {
        let c = connect(cfg(), "z", "garage").unwrap();
        assert_eq!(c.node("garage").unwrap().medium, Medium::Gas);
        // Kessel wandelt um: Medium bleibt
        let c = connect(c, "kessel", "garage").unwrap();
        assert_eq!(c.node("garage").unwrap().medium, Medium::Gas);
        let same = wires(&c);
        assert_eq!(wires(&connect(c.clone(), "z", "haus").unwrap()), same);
        assert_eq!(connect(c.clone(), "kessel", "z").unwrap_err().code, "cycle");
        assert_eq!(connect(c, "z", "z").unwrap_err().code, "cycle");
        assert_eq!(
            connect(grouped(), "g", "garage").unwrap_err().code,
            "group_output"
        );
    }
}
