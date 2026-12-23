//! Diagnose: Abgleich der Standorte mit den HA-Registern (nur Warnungen, die Konfiguration bleibt gültig).

use std::collections::{HashMap, HashSet};

use msp_common::Issue;

use crate::model::{SiteMode, SitesConfig};
use crate::registry::Registry;
use crate::resolve::resolve;

/// Unbekannte Etagen/Bereiche/Entitäten, leere Standorte, nicht zugeordnete Etagen und Bereiche,
/// Bereiche in mehreren Standorten.
pub fn diagnose(config: &SitesConfig, registry: &Registry) -> Vec<Issue> {
    let mut issues = Vec::new();
    let resolved = resolve(config, registry);
    let area_name = |id: &str| {
        registry
            .areas
            .iter()
            .find(|a| a.area_id == id)
            .map_or(id.to_string(), |a| a.name.clone())
    };
    // area_id → Name des ersten Standorts, zu dem der Bereich gehört
    let mut area_site: HashMap<&str, &str> = HashMap::new();
    let mut used_floors: HashSet<&str> = HashSet::new();

    for (i, site) in config.sites.iter().enumerate() {
        let p = format!("sites[{i}]");
        if site.mode == SiteMode::Floors {
            for (k, floor) in site.floors.iter().enumerate() {
                if !registry.floors.iter().any(|f| &f.floor_id == floor) {
                    let msg = format!("Etage „{floor}“ gibt es in Home Assistant nicht");
                    issues.push(Issue::warning(
                        "unknown_floor",
                        format!("{p}.floors[{k}]"),
                        msg,
                    ));
                }
            }
        }
        for (k, area) in site.areas.iter().enumerate() {
            if !registry.areas.iter().any(|a| &a.area_id == area) {
                let msg = format!("Bereich „{area}“ gibt es in Home Assistant nicht");
                issues.push(Issue::warning(
                    "unknown_area",
                    format!("{p}.areas[{k}]"),
                    msg,
                ));
            }
        }
        let Some(r) = resolved.get(&site.id) else {
            continue;
        };
        if r.areas.is_empty() {
            let msg = format!("Standort „{}“ hat keine Bereiche", site.name);
            issues.push(Issue::warning("site_without_areas", p.clone(), msg));
        }
        used_floors.extend(r.floors.iter().map(String::as_str));
        for area in &r.areas {
            match area_site.get(area.as_str()) {
                Some(other) => {
                    let msg = format!(
                        "Bereich „{}“ gehört auch zum Standort „{other}“",
                        area_name(area)
                    );
                    issues.push(Issue::warning("area_in_two_sites", p.clone(), msg));
                }
                None => {
                    area_site.insert(area, &site.name);
                }
            }
        }
    }

    for floor in &registry.floors {
        // Etage gilt als zugeordnet, wenn ein Standort sie nennt oder (Modus direct) einen ihrer Bereiche
        let via_area = registry.areas.iter().any(|a| {
            a.floor_id.as_ref() == Some(&floor.floor_id)
                && area_site.contains_key(a.area_id.as_str())
        });
        if !used_floors.contains(floor.floor_id.as_str()) && !via_area {
            let msg = format!("Etage „{}“ gehört zu keinem Standort", floor.name);
            issues.push(Issue::warning("floor_unassigned", "", msg));
        }
    }
    for area in registry.areas.iter().filter(|a| a.floor_id.is_none()) {
        if !area_site.contains_key(area.area_id.as_str()) {
            let msg = format!(
                "Bereich „{}“ hat keine Etage und gehört zu keinem Standort",
                area.name
            );
            issues.push(Issue::warning("area_unassigned", "", msg));
        }
    }

    let general = &config.general;
    let scripts = [("panic", &general.panic), ("all_off", &general.all_off)];
    let entities = (general.weather.iter().map(|e| ("weather", e)))
        .chain((general.outdoor_temperature.iter()).map(|e| ("outdoor_temperature", e)))
        .chain((scripts.into_iter()).flat_map(|(key, list)| list.iter().map(move |e| (key, e))))
        .filter(|(key, e)| !["panic", "all_off"].contains(key) || e.starts_with("script."));
    for (key, entity) in entities {
        if !registry.entities.iter().any(|e| &e.entity_id == entity) {
            let msg = format!("Entität „{entity}“ gibt es in Home Assistant nicht");
            issues.push(Issue::warning(
                "unknown_entity",
                format!("general.{key}"),
                msg,
            ));
        }
    }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn registry() -> Registry {
        serde_json::from_value(json!({
            "entities": [{"entity_id": "weather.home"}],
            "floors": [{"floor_id": "eg", "name": "EG"}, {"floor_id": "og", "name": "OG"},
                       {"floor_id": "keller", "name": "Keller"}, {"floor_id": "halle", "name": "Halle"}],
            "areas": [
                {"area_id": "kueche", "name": "Küche", "floor_id": "eg"},
                {"area_id": "bad", "name": "Bad", "floor_id": "og"},
                {"area_id": "werkbank", "name": "Werkbank", "floor_id": "halle"},
                {"area_id": "hof", "name": "Hof"},
                {"area_id": "garten", "name": "Garten"}
            ]
        }))
        .unwrap()
    }

    fn check(config: serde_json::Value) -> Vec<(String, String)> {
        diagnose(&serde_json::from_value(config).unwrap(), &registry())
            .into_iter()
            .inspect(|i| assert_eq!(i.level, msp_common::Level::Warning))
            .map(|i| (i.code, i.path))
            .collect()
    }

    fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> {
        list.iter()
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect()
    }

    #[test]
    fn complete_config_is_quiet() {
        let config = json!({
            "sites": [{"id": "haus", "name": "Haus", "floors": ["eg", "og", "keller"], "areas": ["hof", "garten"]},
                      {"id": "halle", "name": "Halle", "mode": "direct", "areas": ["werkbank"]}],
            "general": {"weather": "weather.home"}
        });
        assert_eq!(check(config), pairs(&[]));
    }

    #[test]
    fn unknown_references() {
        let config = json!({
            "sites": [{"id": "haus", "name": "Haus", "floors": ["eg", "dach"], "areas": ["hof", "teich"]},
                      {"id": "rest", "name": "Rest", "floors": ["og", "keller", "halle"], "areas": ["garten"]}],
            "general": {"weather": "weather.fehlt", "outdoor_temperature": "sensor.fehlt",
                        "panic": ["lights_on", "script.fehlt"]}
        });
        assert_eq!(
            check(config),
            pairs(&[
                ("unknown_floor", "sites[0].floors[1]"),
                ("unknown_area", "sites[0].areas[1]"),
                ("unknown_entity", "general.weather"),
                ("unknown_entity", "general.outdoor_temperature"),
                ("unknown_entity", "general.panic"),
            ])
        );
    }

    #[test]
    fn empty_site_and_unassigned() {
        let config = json!({"sites": [
            {"id": "haus", "name": "Haus", "floors": ["eg"]},
            {"id": "leer", "name": "Leer", "floors": ["keller"]},
            {"id": "direkt", "name": "Direkt", "mode": "direct", "floors": ["og"]}
        ]});
        let issues = check(config);
        assert_eq!(
            issues,
            pairs(&[
                ("site_without_areas", "sites[1]"),
                ("site_without_areas", "sites[2]"),
                ("floor_unassigned", ""),
                ("floor_unassigned", ""),
                ("area_unassigned", ""),
                ("area_unassigned", ""),
            ])
        );
        let messages: Vec<String> = diagnose(
            &serde_json::from_value(
                json!({"sites": [{"id": "haus", "name": "Haus", "floors": ["eg"]}]}),
            )
            .unwrap(),
            &registry(),
        )
        .into_iter()
        .map(|i| i.message)
        .collect();
        assert!(messages.contains(&"Etage „OG“ gehört zu keinem Standort".to_string()));
        assert!(
            messages.contains(
                &"Bereich „Hof“ hat keine Etage und gehört zu keinem Standort".to_string()
            )
        );
    }

    #[test]
    fn area_in_two_sites() {
        let config = json!({"sites": [
            {"id": "haus", "name": "Haus", "floors": ["eg", "og", "keller", "halle"], "areas": ["hof", "garten"]},
            {"id": "hof", "name": "Hofstelle", "mode": "direct", "areas": ["hof", "kueche"]}
        ]});
        let issues = diagnose(&serde_json::from_value(config).unwrap(), &registry());
        let found: Vec<_> = issues
            .iter()
            .map(|i| (i.code.as_str(), i.path.as_str(), i.message.as_str()))
            .collect();
        assert_eq!(
            found,
            [
                (
                    "area_in_two_sites",
                    "sites[1]",
                    "Bereich „Hof“ gehört auch zum Standort „Haus“"
                ),
                (
                    "area_in_two_sites",
                    "sites[1]",
                    "Bereich „Küche“ gehört auch zum Standort „Haus“"
                ),
            ]
        );
    }
}
