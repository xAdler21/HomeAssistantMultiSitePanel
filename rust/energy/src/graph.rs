//! Teilgraph nach Filter (Medium, Standort) und topologische Reihenfolge.

use std::collections::{HashMap, VecDeque};

use serde::Deserialize;

use crate::model::{EnergyConfig, Medium, Node};

/// `{"medium": str, "site": str | null}`: genau ein Medium (Pflicht). Listen oder ein fehlendes Medium
/// lehnt die API mit `invalid_filter` ab.
#[derive(Debug, Clone, Deserialize)]
pub struct Filter {
    pub medium: Medium,
    #[serde(default)]
    pub site: Option<String>,
}

impl Filter {
    /// Gleiches Medium, ohne Standort: Rest und Bilanz rechnen über alle Kinder, auch die anderer
    /// Standorte (deren Verbrauch ist erfasst, nur nicht sichtbar).
    pub fn medium_only(&self) -> Filter {
        Filter {
            medium: self.medium,
            site: None,
        }
    }
}

/// Teilgraph: Knoten in Konfigurationsreihenfolge, Kanten nur zwischen ausgewählten Knoten.
pub struct Sub<'a> {
    pub nodes: Vec<&'a Node>,
    pub parents: Vec<Vec<usize>>,
    pub children: Vec<Vec<usize>>,
    /// (von, nach) in Konfigurationsreihenfolge
    pub edges: Vec<(usize, usize)>,
}

impl<'a> Sub<'a> {
    /// Knoten des Mediums; mit `site` nur die Knoten des Standorts, ihre Nachfahren ohne eigenes `site`
    /// (Warmwasser unter dem Kessel) und alle Vorgänger davon (damit der versorgende Zähler sichtbar bleibt).
    pub fn new(cfg: &'a EnergyConfig, filter: &Filter) -> Self {
        let mut nodes: Vec<&Node> = cfg
            .nodes
            .iter()
            .filter(|n| n.medium == filter.medium)
            .collect();
        if let Some(site) = &filter.site {
            let all = Self::link(cfg, nodes);
            let own = |i: usize| all.nodes[i].site.as_ref() == Some(site);
            let mine = reach(
                &all.children,
                (0..all.nodes.len()).filter(|&i| own(i)),
                |c| all.nodes[c].site.is_none(),
            );
            let keep = reach(
                &all.parents,
                (0..all.nodes.len()).filter(|&i| mine[i]),
                |_| true,
            );
            nodes = all
                .nodes
                .into_iter()
                .zip(keep)
                .filter_map(|(n, k)| k.then_some(n))
                .collect();
        }
        Self::link(cfg, nodes)
    }

    fn link(cfg: &EnergyConfig, nodes: Vec<&'a Node>) -> Self {
        let index: HashMap<&str, usize> = nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.as_str(), i))
            .collect();
        let mut sub = Sub {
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

    /// Wert eines Kindes zählt nur, wenn es genau ein Elternteil hat (sonst ist die Aufteilung unbekannt).
    pub fn single_parent(&self, v: usize) -> bool {
        self.parents[v].len() == 1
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
fn reach(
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
}
