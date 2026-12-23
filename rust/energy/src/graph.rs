//! Teilgraph nach Filter (Medium, Standort, Startknoten) und topologische Reihenfolge.

use std::collections::{HashMap, VecDeque};

use serde::Deserialize;

use crate::model::{EnergyConfig, Kind, Medium, Node};

/// `{"medium": str, "site": str | null, "root": str | null}`: genau ein Medium (Pflicht). Listen, ein
/// fehlendes Medium oder ein `root`, das es im Medium nicht gibt, lehnt die API mit `invalid_filter` ab.
#[derive(Debug, Clone, Deserialize)]
pub struct Filter {
    pub medium: Medium,
    #[serde(default)]
    pub site: Option<String>,
    /// Startknoten: nur er und seine Nachfahren
    #[serde(default)]
    pub root: Option<String>,
}

impl Filter {
    /// Gleiches Medium, ohne Standort und Startknoten: Rest und Bilanz rechnen über alle Kinder, auch die
    /// anderer Standorte (deren Verbrauch ist erfasst, nur nicht sichtbar).
    pub fn medium_only(&self) -> Filter {
        Filter {
            medium: self.medium,
            site: None,
            root: None,
        }
    }
}

/// Teilgraph: Knoten in Konfigurationsreihenfolge, Kanten nur zwischen ausgewählten Knoten.
pub struct Sub<'a> {
    pub nodes: Vec<&'a Node>,
    /// gehört zum gefilterten Standort (nicht nur als Vorgänger sichtbar); ohne `site` alle
    pub mine: Vec<bool>,
    pub parents: Vec<Vec<usize>>,
    pub children: Vec<Vec<usize>>,
    /// (von, nach) in Konfigurationsreihenfolge
    pub edges: Vec<(usize, usize)>,
}

impl<'a> Sub<'a> {
    /// Knoten des Mediums; mit `site` nur die Knoten des Standorts, ihre Nachfahren ohne eigenes `site`
    /// (Warmwasser unter dem Kessel) und alle Vorgänger davon (damit der versorgende Zähler sichtbar bleibt).
    /// Mit `root` davon nur der Startknoten und seine Nachfahren (Schnittmenge, kann leer sein).
    pub fn new(cfg: &'a EnergyConfig, filter: &Filter) -> Self {
        let medium = (cfg.nodes.iter()).filter(|n| n.medium == filter.medium);
        let all = Self::link(cfg, medium.collect());
        let ids = 0..all.nodes.len();
        let mut mine = vec![true; ids.len()];
        let mut keep = mine.clone();
        if let Some(site) = &filter.site {
            let own = |&i: &usize| all.nodes[i].site.as_ref() == Some(site);
            mine = reach(&all.children, ids.clone().filter(own), |c| {
                all.nodes[c].site.is_none()
            });
            keep = reach(&all.parents, ids.clone().filter(|&i| mine[i]), |_| true);
        }
        if let Some(root) = &filter.root {
            let start = ids.clone().filter(|&i| &all.nodes[i].id == root);
            let below = reach(&all.children, start, |_| true);
            keep.iter_mut().zip(below).for_each(|(k, b)| *k &= b);
        }
        let kept = || ids.clone().filter(|&i| keep[i]);
        let mut view = Self::link(cfg, kept().map(|i| all.nodes[i]).collect());
        view.mine = kept().map(|i| mine[i]).collect();
        view
    }

    fn link(cfg: &EnergyConfig, nodes: Vec<&'a Node>) -> Self {
        let index: HashMap<&str, usize> = nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.as_str(), i))
            .collect();
        let mut sub = Sub {
            mine: vec![true; nodes.len()],
            parents: vec![Vec::new(); nodes.len()],
            children: vec![Vec::new(); nodes.len()],
            edges: Vec::new(),
            nodes,
        };
        for e in &cfg.edges {
            if let (Some(&a), Some(&b)) = (index.get(e.from.as_str()), index.get(e.to.as_str())) {
                sub.parents[b].push(a);
                sub.children[a].push(b);
                sub.edges.push((a, b));
            }
        }
        sub
    }

    /// Eltern, über die `v` zählt: Eine eigene Leitung geht vor der Zugehörigkeit zu einer Gruppe.
    pub(crate) fn supply(&self, v: usize) -> Vec<usize> {
        let own = |&p: &usize| self.nodes[p].kind != Kind::Group;
        let wired: Vec<usize> = self.parents[v].iter().copied().filter(own).collect();
        if wired.is_empty() {
            self.parents[v].clone()
        } else {
            wired
        }
    }

    /// Versorgt `a` allein `b`? Bei mehreren Eltern ist die Aufteilung unbekannt.
    pub fn feeds(&self, a: usize, b: usize) -> bool {
        self.supply(b) == [a]
    }

    /// Gruppe ohne eigenen Zähler: zählt über ihre Mitglieder
    pub fn transparent(&self, v: usize) -> bool {
        self.nodes[v].kind == Kind::Group && !self.nodes[v].measurement.is_measured()
    }

    /// Werte der Kinder für Rest und Summen; Kinder mit mehreren Eltern gelten als unbekannt. Mitglieder mit eigener
    /// Leitung zählen dort und nicht über die Gruppe.
    pub fn kids(&self, v: usize, value: &[Option<f64>]) -> Vec<Option<f64>> {
        (self.children[v].iter())
            .filter(|&&c| self.supply(c).contains(&v))
            .flat_map(|&c| match self.feeds(v, c) {
                false => vec![None],
                true if self.transparent(c) => self.kids(c, value),
                true => vec![value[c]],
            })
            .collect()
    }

    pub fn topo(&self) -> Vec<usize> {
        kahn(&self.parents, &self.children)
    }

    pub fn contains(&self, id: &str) -> bool {
        self.nodes.iter().any(|n| n.id == id)
    }
}

/// Von `start` aus über `links` erreichbare Knoten (inklusive `start`); `step` entscheidet, ob ein Nachbar
/// mitgeht.
pub(crate) fn reach(
    links: &[Vec<usize>],
    start: impl Iterator<Item = usize>,
    step: impl Fn(usize) -> bool,
) -> Vec<bool> {
    let mut seen = vec![false; links.len()];
    let mut stack: Vec<usize> = start.collect();
    while let Some(v) = stack.pop() {
        if !seen[v] {
            seen[v] = true;
            stack.extend(links[v].iter().copied().filter(|&w| step(w)));
        }
    }
    seen
}

/// Topologische Reihenfolge (Kahn). Knoten in Zyklen (und dahinter) fehlen im Ergebnis.
pub(crate) fn kahn(parents: &[Vec<usize>], children: &[Vec<usize>]) -> Vec<usize> {
    let mut indeg: Vec<usize> = parents.iter().map(Vec::len).collect();
    let mut queue: VecDeque<usize> = (0..indeg.len()).filter(|&v| indeg[v] == 0).collect();
    let mut order = Vec::with_capacity(indeg.len());
    while let Some(v) = queue.pop_front() {
        order.push(v);
        for &w in &children[v] {
            indeg[w] -= 1;
            if indeg[w] == 0 {
                queue.push_back(w);
            }
        }
    }
    order
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::beispiel;

    fn ids(sub: &Sub) -> Vec<String> {
        sub.nodes.iter().map(|n| n.id.clone()).collect()
    }

    fn filter(json: &str) -> Filter {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn exactly_one_medium() {
        let cfg = beispiel();
        let sub = Sub::new(&cfg, &filter(r#"{"medium": "gas"}"#));
        assert_eq!(ids(&sub), ["gaszaehler"]);
        let sub = Sub::new(&cfg, &filter(r#"{"medium": "heat"}"#));
        assert_eq!(ids(&sub), ["kessel_4a", "hk1_4a", "haus_4a", "ww_4a"]);
        for bad in [
            r#"{"medium": ["gas", "heat"]}"#,
            r#"{"site": "lindenstrasse"}"#,
            "null",
        ] {
            assert!(serde_json::from_str::<Filter>(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn site_keeps_descendants_without_own_site() {
        // Warmwasser und Heizkreis (ohne `site`) hängen am Kessel der Lindenstraße und gehören dazu;
        // ein Gebäude eines anderen Standorts darunter (und was ohne `site` daran hängt) nicht.
        let mut v = serde_json::to_value(beispiel()).unwrap();
        v["nodes"].as_array_mut().unwrap().extend([
            serde_json::json!({"id": "nachbar", "medium": "heat", "kind": "building", "site": "birkenweg"}),
            serde_json::json!({"id": "nachbar_hk", "medium": "heat", "kind": "heating_circuit"}),
        ]);
        v["edges"].as_array_mut().unwrap().extend([
            serde_json::json!({"from": "kessel_4a", "to": "nachbar"}),
            serde_json::json!({"from": "nachbar", "to": "nachbar_hk"}),
        ]);
        let cfg: EnergyConfig = serde_json::from_value(v).unwrap();
        let sub = Sub::new(
            &cfg,
            &filter(r#"{"medium": "heat", "site": "lindenstrasse"}"#),
        );
        assert_eq!(ids(&sub), ["kessel_4a", "hk1_4a", "haus_4a", "ww_4a"]);
        let sub = Sub::new(&cfg, &filter(r#"{"medium": "heat", "site": "birkenweg"}"#));
        assert_eq!(ids(&sub), ["kessel_4a", "nachbar", "nachbar_hk"]);
    }

    #[test]
    fn site_keeps_ancestors() {
        let cfg = beispiel();
        let sub = Sub::new(
            &cfg,
            &filter(r#"{"medium": "electricity", "site": "am_feld"}"#),
        );
        assert_eq!(
            ids(&sub),
            ["netz", "zaehler_birkenweg", "werkstatt", "pv_halle"]
        );
        assert_eq!(sub.edges.len(), 3);
    }

    #[test]
    fn root_keeps_subtree_of_the_medium() {
        let cfg = beispiel();
        let view = |f: &str| ids(&Sub::new(&cfg, &filter(f)));
        // Startknoten einschließlich, ohne seine Vorgänger (netz) und Geschwister
        assert_eq!(
            view(r#"{"medium": "electricity", "root": "zaehler_birkenweg"}"#),
            [
                "zaehler_birkenweg",
                "gaestehaus",
                "werkstatt",
                "pv_halle",
                "wallbox"
            ]
        );
        assert_eq!(
            view(r#"{"medium": "electricity", "root": "wallbox"}"#),
            ["wallbox"]
        );
        // nur im gewählten Medium: der Kessel hinter dem Gaszähler gehört zur Wärme
        assert_eq!(
            view(r#"{"medium": "gas", "root": "gaszaehler"}"#),
            ["gaszaehler"]
        );
        assert_eq!(view(r#"{"medium": "gas", "root": null}"#), ["gaszaehler"]);
    }

    #[test]
    fn root_and_site_intersect() {
        let cfg = beispiel();
        let view = |f: &str| ids(&Sub::new(&cfg, &filter(f)));
        // Vorgänger des Standorts nur bis zum Startknoten
        assert_eq!(
            view(r#"{"medium": "electricity", "site": "am_feld", "root": "zaehler_birkenweg"}"#),
            ["zaehler_birkenweg", "werkstatt", "pv_halle"]
        );
        // Warmwasser ohne eigenes `site` erbt es vom Kessel, auch wenn der über dem Startknoten liegt
        assert_eq!(
            view(r#"{"medium": "heat", "site": "lindenstrasse", "root": "ww_4a"}"#),
            ["ww_4a"]
        );
        assert!(
            view(r#"{"medium": "electricity", "site": "am_feld", "root": "gaestehaus"}"#)
                .is_empty()
        );
    }

    /// Über die API kommt kein Zyklus an (`cycle` ist ein Fehler), der Teilgraph endet trotzdem.
    #[test]
    fn root_in_cycle_terminates() {
        let mut cfg = beispiel();
        cfg.edges.push(
            serde_json::from_value(serde_json::json!({"from": "haus_4a", "to": "hk1_4a"})).unwrap(),
        );
        let sub = Sub::new(&cfg, &filter(r#"{"medium": "heat", "root": "hk1_4a"}"#));
        assert_eq!(ids(&sub), ["hk1_4a", "haus_4a"]);
    }
}
