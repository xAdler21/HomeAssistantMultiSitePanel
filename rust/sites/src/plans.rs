//! Lagepläne (Store `multisite_panel.plans`, Version 1), siehe docs/architektur.md 2.1. Ein Plan ist ein Bild
//! mit Markern für Entitäten; `x`/`y` sind Prozent der Bildbreite/-höhe (0–100, wie in 0.4), `null` = noch
//! nicht platziert. `normalize(normalize(x).0).0 == normalize(x).0`.

use std::collections::HashSet;

use msp_common::Issue;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::migrate::{slug, unique};
use crate::model::SitesConfig;
use crate::normalize::{is_id, trim, trim_opt};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct PlansConfig {
    #[serde(default)]
    pub plans: Vec<Plan>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct Plan {
    /// fehlt sie, entsteht sie aus dem Namen
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub site: Option<String>,
    /// Etage des Standorts: der Plan erscheint dann in deren Subview
    #[serde(default)]
    pub floor: Option<String>,
    /// `plan-<sha256:16>.<jpg|png|webp>` (Upload `POST /api/multisite_panel/image`)
    #[serde(default)]
    pub image: Option<String>,
    /// Bildgröße in Pixeln (Seitenverhältnis vor dem Laden des Bilds)
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub markers: Vec<Marker>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct Marker {
    #[serde(default)]
    pub entity_id: String,
    /// Prozent der Bildbreite (0–100)
    #[serde(default)]
    pub x: Option<f64>,
    /// Prozent der Bildhöhe (0–100)
    #[serde(default)]
    pub y: Option<f64>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

/// `plan-[0-9a-f]{16}.(jpg|png|webp)`: so heißen hochgeladene Bilder; schließt Pfade aus.
pub fn is_image_name(name: &str) -> bool {
    let Some((hash, ext)) = name
        .strip_prefix("plan-")
        .and_then(|rest| rest.split_once('.'))
    else {
        return false;
    };
    hash.len() == 16
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && matches!(ext, "jpg" | "png" | "webp")
}

/// Normalisiert die Lagepläne. Mit `sites` kommen Warnungen zu Standort und Etage dazu (Diagnose).
pub fn normalize(
    mut config: PlansConfig,
    sites: Option<&SitesConfig>,
) -> (PlansConfig, Vec<Issue>) {
    let mut issues = Vec::new();
    // erst die vorhandenen IDs, damit eine aus dem Namen erzeugte keine spätere belegt
    let mut used = HashSet::new();
    for (i, plan) in config.plans.iter_mut().enumerate() {
        trim(&mut plan.id);
        if plan.id.is_empty() {
            continue;
        }
        if !is_id(&plan.id) {
            let msg = format!("ID „{}“: nur a–z, 0–9 und _ erlaubt", plan.id);
            issues.push(Issue::error("invalid_id", format!("plans[{i}].id"), msg));
        } else if !used.insert(plan.id.clone()) {
            let msg = format!("ID „{}“ ist doppelt", plan.id);
            issues.push(Issue::error("duplicate_id", format!("plans[{i}].id"), msg));
        }
    }
    for (i, plan) in config.plans.iter_mut().enumerate() {
        let p = format!("plans[{i}]");
        trim(&mut plan.name);
        trim_opt(&mut plan.site);
        trim_opt(&mut plan.floor);
        trim_opt(&mut plan.image);
        if plan.id.is_empty() {
            let base = Some(slug(&plan.name))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "plan".into());
            plan.id = unique(base, &mut used);
        }
        if plan.name.is_empty() {
            let msg = "Der Lageplan braucht einen Namen";
            issues.push(Issue::error("missing_name", format!("{p}.name"), msg));
        }
        if let Some(image) = plan.image.as_deref().filter(|i| !is_image_name(i)) {
            let msg =
                format!("Bilddatei „{image}“: erwartet plan-<16 Hex-Zeichen>.jpg, .png oder .webp");
            issues.push(Issue::error("invalid_image", format!("{p}.image"), msg));
        }
        plan.width = plan.width.filter(|w| *w > 0);
        plan.height = plan.height.filter(|h| *h > 0);
        for (k, m) in plan.markers.iter_mut().enumerate() {
            let mp = format!("{p}.markers[{k}]");
            trim(&mut m.entity_id);
            trim_opt(&mut m.name);
            trim_opt(&mut m.icon);
            if m.entity_id.is_empty() {
                issues.push(Issue::error(
                    "missing_entity",
                    format!("{mp}.entity_id"),
                    "Der Punkt braucht eine Entität",
                ));
            }
            if [m.x, m.y]
                .into_iter()
                .flatten()
                .any(|v| !(0.0..=100.0).contains(&v))
            {
                let msg = format!("Punkt „{}“ liegt außerhalb des Bilds", m.entity_id);
                issues.push(Issue::warning("marker_outside", mp, msg));
            }
        }
        if let Some(sites) = sites {
            check_site(plan, sites, &p, &mut issues);
        }
    }
    (config, issues)
}

fn check_site(plan: &Plan, sites: &SitesConfig, p: &str, issues: &mut Vec<Issue>) {
    let Some(site_id) = &plan.site else {
        let msg = format!(
            "Lageplan „{}“ hat keinen Standort und erscheint nicht im Dashboard",
            plan.name
        );
        issues.push(Issue::warning(
            "plan_without_site",
            format!("{p}.site"),
            msg,
        ));
        return;
    };
    let Some(site) = sites.sites.iter().find(|s| &s.id == site_id) else {
        let msg = format!("Standort „{site_id}“ gibt es nicht");
        issues.push(Issue::warning("unknown_site", format!("{p}.site"), msg));
        return;
    };
    if let Some(floor) = plan.floor.as_ref().filter(|f| !site.floors.contains(f)) {
        let msg = format!(
            "Etage „{floor}“ gehört nicht zum Standort „{}“: der Plan erscheint in dessen Ansicht",
            site.name
        );
        issues.push(Issue::warning(
            "floor_not_in_site",
            format!("{p}.floor"),
            msg,
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use msp_common::Level;
    use serde_json::json;

    fn run(value: Value, sites: Option<Value>) -> (PlansConfig, Vec<Issue>) {
        let sites: Option<SitesConfig> = sites.map(|s| serde_json::from_value(s).unwrap());
        normalize(serde_json::from_value(value).unwrap(), sites.as_ref())
    }

    fn codes(issues: &[Issue]) -> Vec<(&str, &str, Level)> {
        issues
            .iter()
            .map(|i| (i.code.as_str(), i.path.as_str(), i.level))
            .collect()
    }

    #[test]
    fn image_names() {
        assert!(is_image_name("plan-0123456789abcdef.jpg"));
        assert!(is_image_name("plan-ffffffffffffffff.webp"));
        for bad in [
            "plan-0123456789ABCDEF.jpg",
            "plan-0123456789abcde.png",
            "plan-0123456789abcdef.gif",
            "plan-0123456789abcdef.jpg.png",
            "../plan-0123456789abcdef.jpg",
            "plan-0123456789abcdef",
            "",
        ] {
            assert!(!is_image_name(bad), "{bad}");
        }
    }

    #[test]
    fn ids_from_name_unique() {
        let (c, issues) = run(
            json!({"plans": [
                {"name": " Hof "}, {"id": "hof", "name": "Hof alt"}, {"name": "Hof"}, {"name": "·"},
                {"id": " eg ", "name": "EG", "image": " "}
            ]}),
            None,
        );
        assert!(issues.is_empty(), "{issues:?}");
        let ids: Vec<&str> = c.plans.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["hof_2", "hof", "hof_3", "plan", "eg"]);
        assert_eq!(c.plans[0].name, "Hof");
        assert_eq!(c.plans[4].image, None);
    }

    #[test]
    fn errors() {
        let (_, issues) = run(
            json!({"plans": [
                {"id": "Hof-1", "name": "A"}, {"id": "b", "name": ""}, {"id": "b", "name": "C", "image": "bild.jpg"},
                {"id": "d", "name": "D", "markers": [{"entity_id": " ", "x": 5, "y": 5}]}
            ]}),
            None,
        );
        assert_eq!(
            codes(&issues),
            [
                ("invalid_id", "plans[0].id", Level::Error),
                ("duplicate_id", "plans[2].id", Level::Error),
                ("missing_name", "plans[1].name", Level::Error),
                ("invalid_image", "plans[2].image", Level::Error),
                (
                    "missing_entity",
                    "plans[3].markers[0].entity_id",
                    Level::Error
                ),
            ]
        );
    }

    #[test]
    fn markers_and_sites() {
        let sites = json!({"sites": [{"id": "haus", "name": "Haus", "floors": ["eg"]}]});
        let (c, issues) = run(
            json!({"plans": [
                {"id": "a", "name": "A", "site": "haus", "floor": "eg", "width": 0, "height": 600, "markers": [
                    {"entity_id": " light.hof ", "x": 0, "y": 100, "name": " ", "icon": "mdi:lamp"},
                    {"entity_id": "light.weg", "x": 100.5, "y": 50},
                    {"entity_id": "light.neu"}
                ]},
                {"id": "b", "name": "B", "site": "haus", "floor": "og"},
                {"id": "c", "name": "C", "site": "weg"},
                {"id": "d", "name": "D"}
            ]}),
            Some(sites),
        );
        let m = &c.plans[0].markers;
        assert_eq!(m[0].entity_id, "light.hof");
        assert_eq!(
            (m[0].name.as_deref(), m[0].icon.as_deref()),
            (None, Some("mdi:lamp"))
        );
        assert_eq!((m[2].x, m[2].y), (None, None));
        assert_eq!((c.plans[0].width, c.plans[0].height), (None, Some(600)));
        assert_eq!(
            codes(&issues),
            [
                ("marker_outside", "plans[0].markers[1]", Level::Warning),
                ("floor_not_in_site", "plans[1].floor", Level::Warning),
                ("unknown_site", "plans[2].site", Level::Warning),
                ("plan_without_site", "plans[3].site", Level::Warning),
            ]
        );
        // ohne Standorte keine Warnungen dazu
        let (_, issues) = run(
            json!({"plans": [{"id": "c", "name": "C", "site": "weg"}]}),
            None,
        );
        assert!(issues.is_empty());
    }

    #[test]
    fn unknown_keys_kept_and_idempotent() {
        let input = json!({
            "plans": [{"name": "Hof", "draft": true, "zoom": 2,
                       "markers": [{"entity_id": "light.a", "x": 10, "y": 20.5, "farbe": "rot"}]}],
            "hinweis": "x"
        });
        let (once, issues) = run(input, None);
        assert!(issues.is_empty());
        assert_eq!(once.plans[0].extra["draft"], json!(true));
        assert_eq!(once.plans[0].markers[0].extra["farbe"], json!("rot"));
        assert_eq!(once.extra["hinweis"], json!("x"));
        assert_eq!(normalize(once.clone(), None).0, once);
        let back: PlansConfig =
            serde_json::from_str(&serde_json::to_string(&once).unwrap()).unwrap();
        assert_eq!(normalize(back, None).0, once);
    }
}
