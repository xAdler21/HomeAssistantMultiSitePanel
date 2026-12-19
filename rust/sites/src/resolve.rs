//! Standort → Etagen und Bereiche.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::model::{SiteMode, SitesConfig};
use crate::registry::Registry;

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
pub struct Resolved {
    /// Etagen des Standorts (nur bekannte, Reihenfolge wie konfiguriert)
    pub floors: Vec<String>,
    /// Alle Bereiche des Standorts: Bereiche der Etagen + zusätzliche
    pub areas: Vec<String>,
    /// Zusätzliche Bereiche ohne Etagen-Zuordnung zum Standort („Außen“)
    pub extra_areas: Vec<String>,
}

/// Löst alle Standorte auf. Unbekannte Etagen/Bereiche werden übergangen (die Diagnose meldet sie).
pub fn resolve(config: &SitesConfig, registry: &Registry) -> BTreeMap<String, Resolved> {
    config
        .sites
        .iter()
        .map(|site| {
            let mut r = Resolved::default();
            if site.mode == SiteMode::Floors {
                for floor in &site.floors {
                    if registry.floors.iter().any(|f| &f.floor_id == floor) {
                        r.floors.push(floor.clone());
                        for area in registry
                            .areas
                            .iter()
                            .filter(|a| a.floor_id.as_ref() == Some(floor))
                        {
                            push_unique(&mut r.areas, &area.area_id);
                        }
                    }
                }
            }
            // ein Bereich einer eigenen Etage steht schon in deren Subview, nicht noch einmal unter „Außen“
            let own = r.areas.len();
            for area in &site.areas {
                if registry.areas.iter().any(|a| &a.area_id == area)
                    && !r.areas[..own].contains(area)
                {
                    push_unique(&mut r.extra_areas, area);
                    push_unique(&mut r.areas, area);
                }
            }
            (site.id.clone(), r)
        })
        .collect()
}

fn push_unique(list: &mut Vec<String>, value: &str) {
    if !list.iter().any(|v| v == value) {
        list.push(value.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn registry() -> Registry {
        serde_json::from_value(serde_json::json!({
            "floors": [{"floor_id": "eg", "name": "EG"}, {"floor_id": "og", "name": "OG"}],
            "areas": [
                {"area_id": "kueche", "name": "Küche", "floor_id": "eg"},
                {"area_id": "bad", "name": "Bad", "floor_id": "og"},
                {"area_id": "hof", "name": "Hof"}
            ]
        }))
        .unwrap()
    }

    #[test]
    fn floors_and_extra_areas() {
        let config: SitesConfig = serde_json::from_value(serde_json::json!({
            "sites": [{"id": "haus", "name": "Haus", "floors": ["og", "eg", "fehlt"], "areas": ["hof"]}]
        }))
        .unwrap();
        let r = &resolve(&config, &registry())["haus"];
        assert_eq!(r.floors, ["og", "eg"]);
        assert_eq!(r.areas, ["bad", "kueche", "hof"]);
        assert_eq!(r.extra_areas, ["hof"]);
    }

    #[test]
    fn extra_areas_without_own_floors() {
        // Ein Bereich einer eigenen Etage ist kein zusätzlicher Bereich, sonst stünde er im Dashboard doppelt
        // (Etagen-Subview und Sektion „Außen“). Ein Bereich einer fremden Etage bleibt zusätzlich.
        let config: SitesConfig = serde_json::from_value(serde_json::json!({
            "sites": [{"id": "haus", "name": "Haus", "floors": ["eg"], "areas": ["kueche", "hof", "bad"]}]
        }))
        .unwrap();
        let r = &resolve(&config, &registry())["haus"];
        assert_eq!(r.areas, ["kueche", "hof", "bad"]);
        assert_eq!(r.extra_areas, ["hof", "bad"]);
    }

    #[test]
    fn direct_mode_ignores_floors() {
        let config: SitesConfig = serde_json::from_value(serde_json::json!({
            "sites": [{"id": "halle", "name": "Halle", "mode": "direct", "floors": ["eg"], "areas": ["hof"]}]
        }))
        .unwrap();
        let r = &resolve(&config, &registry())["halle"];
        assert!(r.floors.is_empty());
        assert_eq!(r.areas, ["hof"]);
    }
}
