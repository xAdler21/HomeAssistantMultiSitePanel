//! Whiteboard der Einrichtung: Knoten platzieren, verbinden und gruppieren. Alles ergibt wieder eine `EnergyConfig`;
//! gezeichnet und gezogen wird im Frontend (React Flow).

use std::collections::BTreeMap;

use msp_common::ApiError;
use serde_json::{Map, json};

use crate::graph::Filter;
use crate::layout::{HEAD, NODE_H, NODE_W, PAD, Placed, place};
use crate::model::{Edge, EnergyConfig, Kind, Measurement, Medium, Node, Position};

/// Plätze aller Knoten dieser Medien in einem Bild
fn board(cfg: &EnergyConfig, media: &[Medium]) -> BTreeMap<String, Placed> {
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
    place(&one, &filter).0
}

type Points = BTreeMap<String, (f64, f64)>;

/// Bild, während `to` gezogen wird. Rahmen, die nicht selbst gezogen werden, bleiben stehen, sonst liefen sie ihrem
/// Mitglied hinterher.
pub fn dragged(cfg: &EnergyConfig, media: &[Medium], to: &Points) -> BTreeMap<String, Placed> {
    let before = board(cfg, media);
    if to.is_empty() {
        return before;
    }
    let mut now = board(&shifted(cfg.clone(), &before, to), media);
    for g in cfg.nodes.iter().filter(|n| n.kind == Kind::Group) {
        if let (Some(old), false) = (before.get(&g.id), to.contains_key(&g.id)) {
            now.insert(g.id.clone(), old.clone());
        }
    }
    now
}

/// Neue Plätze; eine Gruppe nimmt ihre Mitglieder mit. Alle anderen Knoten im Bild behalten ihren Platz (er wird
/// festgeschrieben), sonst ordnete sich der Rest beim ersten Ziehen neu.
fn shifted(mut cfg: EnergyConfig, before: &BTreeMap<String, Placed>, to: &Points) -> EnergyConfig {
    let mut target: Points = before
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
    cfg
}

/// Losgelassen: Wer in einem Rahmen liegt, gehört dann dazu, wer draußen liegt, nicht mehr.
pub fn move_nodes(cfg: EnergyConfig, media: &[Medium], to: &Points) -> EnergyConfig {
    let boxes = dragged(&cfg, media, to);
    let mut cfg = shifted(cfg.clone(), &board(&cfg, media), to);
    let single: Vec<String> = (to.keys())
        .filter(|id| cfg.node(id).is_some_and(|n| n.kind != Kind::Group))
        .filter(|id| cfg.home(id).is_none_or(|g| !to.contains_key(g)))
        .cloned()
        .collect();
    for id in &single {
        let Some(p) = boxes.get(id) else { continue };
        let (x, y) = (p.x + NODE_W / 2.0, p.y + NODE_H / 2.0);
        let holds = |g: &str| boxes.get(g).is_some_and(|b| b.contains(x, y));
        // mit ihm in denselben Rahmen gezogen: gehört gleich auch dazu
        let along = |p: &String, g: &str| {
            let (Some(p), Some(g), true) = (boxes.get(p), boxes.get(g), single.contains(p)) else {
                return false;
            };
            g.contains(p.x + NODE_W / 2.0, p.y + NODE_H / 2.0)
        };
        if cfg.home(id).is_some_and(holds) {
            continue;
        }
        let into = (cfg.nodes.iter())
            .find(|n| n.kind == Kind::Group && holds(&n.id))
            .map(|n| n.id.clone());
        leave(&mut cfg, id);
        if let Some(group) = into.filter(|g| !supplies(&cfg, id, g)) {
            // Die Gruppe versorgt ihn jetzt; Leitungen von außen im selben Medium entfallen
            let medium = cfg.node(&group).map(|n| n.medium);
            if !parents(&cfg, &group).is_empty() {
                let outside: Vec<String> = parents(&cfg, id)
                    .into_iter()
                    .filter(|p| cfg.home(p) != Some(group.as_str()) && !along(p, &group))
                    .filter(|p| cfg.node(p).map(|n| n.medium) == medium)
                    .collect();
                cfg.edges
                    .retain(|e| e.to != *id || !outside.contains(&e.from));
            }
            join(&mut cfg, id, &group);
            line_up(&mut cfg, media, id, &group);
        }
    }
    let frames = (board(&cfg, media).into_iter())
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
    let (new, converts) = (a.medium, a.kind.converts());
    if b.kind == Kind::Group {
        let inside = |id: &str| cfg.home(id) == Some(to);
        let double: Vec<String> = (cfg.nodes.iter())
            .filter(|n| inside(&n.id) && wires(&cfg, &n.id).iter().all(|p| p == from))
            .map(|n| n.id.clone())
            .collect();
        cfg.edges
            .retain(|e| e.from != from || !double.contains(&e.to));
    } else if wires(&cfg, to).is_empty()
        && (cfg.home(to)).is_some_and(|g| parents(&cfg, g).contains(&from.to_string()))
    {
        return Ok(cfg); // versorgt ihn schon über die Gruppe
    }
    if !converts {
        adopt(&mut cfg, to, new);
    }
    cfg.edges.push(edge(from, to));
    Ok(cfg)
}

/// Stellt `id` und was daran hängt auf das Medium um. Wer umwandelt (Kessel) oder noch von einem anderen Medium
/// versorgt wird, bleibt, wie er ist.
fn adopt(cfg: &mut EnergyConfig, id: &str, new: Medium) {
    let Some(old) = cfg.node(id).map(|n| n.medium).filter(|&m| m != new) else {
        return;
    };
    let mut open = vec![id.to_string()];
    while let Some(id) = open.pop() {
        let free = (parents(cfg, &id).iter()).all(|p| cfg.node(p).is_none_or(|n| n.medium == new));
        let node = cfg.nodes.iter_mut().find(|n| n.id == id);
        if let Some(n) = node.filter(|n| free && n.medium == old && !n.kind.converts()) {
            n.medium = new;
            open.extend(children(cfg, &id));
        }
    }
}

/// Neue Gruppe `id` um die genannten Knoten. Was alle gemeinsam versorgt, versorgt danach die Gruppe. Läge im Rahmen
/// auch ein fremder Knoten, rücken die Mitglieder an einer freien Stelle zusammen.
pub fn group(
    mut cfg: EnergyConfig,
    media: &[Medium],
    ids: &[String],
    id: &str,
    name: &str,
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
        "id": id, "name": name, "kind": "group", "site": site, "medium": first.map(|n| n.medium).or(media.first().copied()),
    }))
    .map_err(|e| ApiError::new("invalid", e.to_string()))?;
    let mut common = members.first().map_or(Vec::new(), |m| parents(&cfg, m));
    common.retain(|p| members.iter().all(|m| parents(&cfg, m).contains(p)));
    cfg.nodes.push(node);
    cfg.edges.extend(common.iter().map(|p| edge(p, id)));
    for m in &members {
        join(&mut cfg, m, id);
    }
    gather(&mut cfg, media, id);
    Ok(cfg)
}

fn gather(cfg: &mut EnergyConfig, media: &[Medium], group: &str) {
    let boxes = board(cfg, media);
    let is_member = |id: &str| cfg.home(id) == Some(group);
    let mut members: Vec<(&String, &Placed)> =
        boxes.iter().filter(|(id, _)| is_member(id)).collect();
    let others: Vec<&Placed> = (boxes.iter())
        .filter(|(id, _)| *id != group && !is_member(id))
        .map(|(_, p)| p)
        .collect();
    let Some(frame) = boxes.get(group).filter(|_| !members.is_empty()) else {
        return;
    };
    if !others.iter().any(|o| o.overlaps(frame)) {
        return;
    }
    members.sort_by(|a, b| a.1.y.total_cmp(&b.1.y));
    let mut free = Placed {
        width: NODE_W + 2.0 * PAD,
        height: HEAD + members.len() as f64 * (NODE_H + PAD),
        ..frame.clone()
    };
    while let Some(o) = others.iter().find(|o| o.overlaps(&free)) {
        free.y = o.bottom() + PAD;
    }
    let row = |i: usize| free.y + HEAD + i as f64 * (NODE_H + PAD);
    let to = (members.iter().enumerate())
        .map(|(i, (id, _))| (id.to_string(), (free.x + PAD, row(i))))
        .collect();
    set_positions(cfg, &to);
}

/// Aufnehmen: Was schon die Gruppe versorgt, braucht keine eigene Kante mehr. Versorgt der Knoten die Gruppe, bleibt
/// er draußen. Sonst unversorgt, übernimmt er das Medium der Gruppe.
fn join(cfg: &mut EnergyConfig, id: &str, group: &str) {
    if supplies(cfg, id, group) {
        return;
    }
    let shared = parents(cfg, group);
    // mit einer weiteren Leitung bleibt die Aufteilung unbekannt, dann bleiben alle
    if wires(cfg, id).iter().all(|p| shared.contains(p)) {
        cfg.edges
            .retain(|e| e.to != id || !shared.contains(&e.from));
    }
    if let Some(medium) = cfg.node(group).map(|n| n.medium) {
        adopt(cfg, id, medium);
    }
    cfg.edges.push(edge(group, id));
}

/// Herausnehmen: Die Versorgung der Gruppe gilt für den Knoten weiter, wenn er keine eigene Leitung hat.
fn leave(cfg: &mut EnergyConfig, id: &str) {
    let Some(group) = cfg.home(id).map(String::from) else {
        return;
    };
    cfg.edges.retain(|e| e.to != id || e.from != group);
    if wires(cfg, id).is_empty() {
        for p in parents(cfg, &group) {
            cfg.edges.push(edge(&p, id));
        }
    }
}

/// Liegt der neue Knoten im Rahmen über einem anderen, kommt er unter das unterste Mitglied.
fn line_up(cfg: &mut EnergyConfig, media: &[Medium], id: &str, group: &str) {
    let boxes = board(cfg, media);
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

fn set_positions(cfg: &mut EnergyConfig, to: &Points) {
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

/// Eigene Leitungen eines Knotens, ohne Zugehörigkeit zu Gruppen
fn wires(cfg: &EnergyConfig, id: &str) -> Vec<String> {
    let mut list = parents(cfg, id);
    list.retain(|p| cfg.node(p).is_none_or(|n| n.kind != Kind::Group));
    list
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

    fn list(cfg: &EnergyConfig) -> Vec<String> {
        let mut list: Vec<String> = (cfg.edges.iter())
            .map(|e| format!("{}>{}", e.from, e.to))
            .collect();
        list.sort();
        list
    }

    fn grouped() -> EnergyConfig {
        group(cfg(), &HEAT, &["halle".into(), "haus".into()], "g", "Hof").unwrap()
    }

    #[test]
    fn group_takes_over_the_common_supply() {
        let c = grouped();
        assert_eq!(list(&c), ["g>halle", "g>haus", "haus>kessel", "z>g"]);
        let g = c.node("g").unwrap();
        assert_eq!((g.medium, g.site.as_deref()), (Medium::Gas, Some("s")));
        assert_eq!(c.home("haus"), Some("g"));
        assert_eq!(
            group(c, &HEAT, &[], "g", "").unwrap_err().code,
            "duplicate_id"
        );
    }

    #[test]
    fn dropping_joins_and_leaves() {
        let c = grouped();
        let frame = &board(&c, &HEAT)["g"];
        let inside = (frame.x + 20.0, frame.y + frame.height - 40.0);
        let c = move_nodes(c, &HEAT, &BTreeMap::from([("garage".into(), inside)]));
        assert_eq!(c.home("garage"), Some("g"));
        assert_eq!(c.node("garage").unwrap().medium, Medium::Gas);
        let boxes = board(&c, &HEAT);
        assert_eq!(boxes["garage"].y, boxes["haus"].bottom() + PAD);
        assert_eq!(boxes["garage"].x, boxes["haus"].x);
        // während des Ziehens bleibt die Zugehörigkeit, beim Loslassen draußen endet sie; versorgt bleibt er
        let away = BTreeMap::from([("halle".to_string(), (2000.0, 2000.0))]);
        let during = dragged(&c, &HEAT, &away);
        assert_eq!((during["halle"].x, during["halle"].y), (2000.0, 2000.0));
        assert_eq!(during["g"], board(&c, &HEAT)["g"]);
        let c = move_nodes(c, &HEAT, &away);
        assert_eq!(c.home("halle"), None);
        assert!(list(&c).contains(&"z>halle".to_string()));
        // der Kessel hängt am Haus in der Gruppe und darf trotzdem hinein, der Zähler davor nicht
        let frame = &board(&c, &HEAT)["g"];
        let inside = (frame.x + 20.0, frame.y + 50.0);
        let c = move_nodes(c, &HEAT, &BTreeMap::from([("z".into(), inside)]));
        assert_eq!(c.home("z"), None);
    }

    /// Zurechtrücken im Rahmen löst niemanden heraus, das einzige Mitglied kommt trotzdem hinaus
    #[test]
    fn nudging_stays_and_the_last_member_can_leave() {
        let c = grouped();
        let p = board(&c, &HEAT)["haus"].clone();
        let near = BTreeMap::from([("haus".to_string(), (p.x + 20.0, p.y + 10.0))]);
        let c = move_nodes(c, &HEAT, &near);
        assert_eq!(c.home("haus"), Some("g"));
        let far = |id: &str| BTreeMap::from([(id.to_string(), (1500.0, 1500.0))]);
        let c = move_nodes(c, &HEAT, &far("halle"));
        let c = move_nodes(c, &HEAT, &far("haus"));
        assert_eq!((c.home("halle"), c.home("haus")), (None, None));
        assert_eq!(list(&c), ["haus>kessel", "z>g", "z>halle", "z>haus"]);
    }

    #[test]
    fn joining_replaces_the_supply_from_outside() {
        let mut c = grouped();
        c.nodes.push(
            serde_json::from_value(json!({"id": "z2", "medium": "gas", "kind": "meter"})).unwrap(),
        );
        let c = connect(c, "z2", "garage").unwrap();
        let frame = board(&c, &HEAT)["g"].clone();
        let to = BTreeMap::from([("garage".to_string(), (frame.x + 20.0, frame.y + 50.0))]);
        let c = move_nodes(c, &HEAT, &to);
        assert!(!list(&c).contains(&"z2>garage".to_string()));
        assert_eq!(c.home("garage"), Some("g"));
    }

    /// Haus und die daran hängende Garage zusammen hinein, die Garage allein wieder heraus
    #[test]
    fn an_own_wire_survives_in_and_out() {
        let mut c = connect(grouped(), "z", "garage").unwrap();
        c.nodes.push(
            serde_json::from_value(json!({"id": "neben", "medium": "gas", "kind": "building"}))
                .unwrap(),
        );
        c.edges.retain(|e| e.to != "garage");
        c.edges
            .extend([edge("z", "neben"), edge("neben", "garage")]);
        let frame = board(&c, &HEAT)["g"].clone();
        let to = BTreeMap::from([
            ("garage".to_string(), (frame.x + 20.0, frame.y + 50.0)),
            ("neben".to_string(), (frame.x + 20.0, frame.y + 120.0)),
        ]);
        let c = move_nodes(c, &HEAT, &to);
        assert_eq!((c.home("garage"), c.home("neben")), (Some("g"), Some("g")));
        assert!(list(&c).contains(&"neben>garage".to_string()));
        let away = BTreeMap::from([("garage".to_string(), (2000.0, 2000.0))]);
        let c = move_nodes(c, &HEAT, &away);
        assert_eq!(parents(&c, "garage"), ["neben"]);
    }

    /// Zwei Zähler am Haus: Gruppieren macht aus der unbekannten Aufteilung keine falsche
    #[test]
    fn grouping_keeps_a_second_supply() {
        let mut c = cfg();
        c.nodes.push(
            serde_json::from_value(json!({"id": "z2", "medium": "gas", "kind": "meter"})).unwrap(),
        );
        let c = connect(c, "z2", "haus").unwrap();
        let c = group(c, &HEAT, &["halle".into(), "haus".into()], "g", "").unwrap();
        assert_eq!(parents(&c, "halle"), ["g"]);
        assert_eq!(parents(&c, "haus"), ["z", "z2", "g"]);
    }

    /// Verschieden versorgte Knoten gruppieren, dann eine Leitung zum Rahmen
    #[test]
    fn one_wire_to_the_frame_is_enough() {
        let ids = ["halle".to_string(), "garage".to_string()];
        let c = group(cfg(), &HEAT, &ids, "g", "Hof").unwrap();
        assert!(list(&c).contains(&"z>halle".to_string()));
        let c = connect(c, "z", "g").unwrap();
        assert_eq!(
            list(&c),
            ["g>garage", "g>halle", "haus>kessel", "z>g", "z>haus"]
        );
        assert_eq!(list(&connect(c.clone(), "z", "halle").unwrap()), list(&c));
        // fremder Knoten läge im Rahmen: Die Mitglieder rücken zusammen
        let boxes = board(&c, &HEAT);
        for (id, p) in boxes
            .iter()
            .filter(|(id, _)| !["g", "halle", "garage"].contains(&id.as_str()))
        {
            assert!(!p.overlaps(&boxes["g"]), "{id}");
        }
    }

    /// Das Gebäude am Kessel bleibt Wärme, auch wenn seine Gruppe an den Gaszähler kommt
    #[test]
    fn adopting_spares_what_is_supplied_otherwise() {
        let mut c = connect(cfg(), "kessel", "garage").unwrap();
        c.nodes.push(
            serde_json::from_value(json!({"id": "neu", "medium": "heat", "kind": "building"}))
                .unwrap(),
        );
        let c = group(c, &HEAT, &["garage".into(), "neu".into()], "g", "").unwrap();
        let c = connect(c, "z", "g").unwrap();
        let medium = |id: &str| c.node(id).unwrap().medium;
        assert_eq!(
            (medium("garage"), medium("neu"), medium("g")),
            (Medium::Heat, Medium::Gas, Medium::Gas)
        );
    }

    #[test]
    fn moving_a_group_moves_its_members_only() {
        let c = grouped();
        let old = board(&c, &HEAT);
        let to = BTreeMap::from([("g".to_string(), (old["g"].x + 100.0, old["g"].y - 60.0))]);
        let c = move_nodes(c, &HEAT, &to);
        let new = board(&c, &HEAT);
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
        let same = list(&c);
        assert_eq!(list(&connect(c.clone(), "z", "haus").unwrap()), same);
        assert_eq!(connect(c.clone(), "kessel", "z").unwrap_err().code, "cycle");
        assert_eq!(connect(c, "z", "z").unwrap_err().code, "cycle");
        assert_eq!(
            connect(grouped(), "g", "garage").unwrap_err().code,
            "group_output"
        );
    }
}
