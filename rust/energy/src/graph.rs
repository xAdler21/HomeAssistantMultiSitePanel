//! Teilgraph nach Filter (Medium, Standort) und topologische Reihenfolge.

use std::collections::{HashMap, VecDeque};

use serde::Deserialize;

use crate::model::{EnergyConfig, Medium, Node};

/// `{"medium": str | [str], "site": str | null}`; ohne `medium` gelten alle Medien.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Filter {
    #[serde(default)]
    pub medium: Option<Media>,
    #[serde(default)]
    pub site: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum Media {
    One(Medium),
    Many(Vec<Medium>),
}

impl Filter {
    /// Gleiches Medium, ohne Standort: Rest und Bilanz rechnen über alle Kinder, auch die anderer
    /// Standorte (deren Verbrauch ist erfasst, nur nicht sichtbar).
    pub fn medium_only(&self) -> Filter {
        Filter {
            medium: self.medium.clone(),
            site: None,
        }
    }

    fn wants(&self, medium: Medium) -> bool {
        match &self.medium {
            None => true,
            Some(Media::One(m)) => *m == medium,
            Some(Media::Many(list)) => list.contains(&medium),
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
    /// Knoten der gewählten Medien; mit `site` nur die Knoten des Standorts und alle ihre Vorgänger
    /// (damit der versorgende Zähler sichtbar bleibt).
    pub fn new(cfg: &'a EnergyConfig, filter: &Filter) -> Self {
        let mut nodes: Vec<&Node> = cfg
            .nodes
            .iter()
            .filter(|n| filter.wants(n.medium))
            .collect();
        if let Some(site) = &filter.site {
            let all = Self::link(cfg, nodes);
            let mut keep = vec![false; all.nodes.len()];
            let mut stack: Vec<usize> = (0..all.nodes.len())
                .filter(|&i| all.nodes[i].site.as_ref() == Some(site))
                .collect();
            while let Some(v) = stack.pop() {
                if !keep[v] {
                    keep[v] = true;
                    stack.extend(&all.parents[v]);
                }
            }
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
    fn medium_one_or_many() {
        let cfg = beispiel();
        let sub = Sub::new(&cfg, &filter(r#"{"medium": "gas"}"#));
        assert_eq!(ids(&sub), ["gaszaehler"]);
        let sub = Sub::new(&cfg, &filter(r#"{"medium": ["gas", "heat"]}"#));
        assert_eq!(
            ids(&sub),
            ["gaszaehler", "kessel_4a", "hk1_4a", "haus_4a", "ww_4a"]
        );
        assert!(sub.edges.contains(&(0, 1)), "Kante Gas → Kessel bleibt");
        assert_eq!(
            Sub::new(&cfg, &Filter::default()).nodes.len(),
            cfg.nodes.len()
        );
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
