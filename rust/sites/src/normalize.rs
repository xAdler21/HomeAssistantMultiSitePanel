//! Normalisieren der Standort-Konfiguration: trimmen, Standardwerte, Duplikate entfernen, prüfen.
//! `normalize(normalize(x).0).0 == normalize(x).0`. Pfade in den Hinweisen zeigen auf die Eingabe.

use std::collections::{HashMap, HashSet};

use msp_common::Issue;

use crate::model::{
    Dashboard, OFF_ACTIONS, PAGES, PANIC_ACTIONS, START_BLOCKS, SiteMode, SitesConfig,
    default_areas_title, default_domains, default_icon, default_pages,
};

/// Normalisiert die Konfiguration. Hinweise der Stufe `error` verhindern das Speichern.
pub fn normalize(mut config: SitesConfig) -> (SitesConfig, Vec<Issue>) {
    let mut issues = Vec::new();
    let mut ids = HashSet::new();
    // floor_id → Name des Standorts, dem die Etage zuerst gehört
    let mut floor_owner: HashMap<String, String> = HashMap::new();

    for (i, site) in config.sites.iter_mut().enumerate() {
        let p = format!("sites[{i}]");
        trim(&mut site.id);
        trim(&mut site.name);
        trim(&mut site.icon);
        trim(&mut site.areas_title);
        trim_opt(&mut site.image);
        trim_opt(&mut site.important_label);
        trim_opt(&mut site.energy_node);

        if !is_id(&site.id) {
            let msg = format!("ID „{}“: nur a–z, 0–9 und _ erlaubt", site.id);
            issues.push(Issue::error("invalid_id", format!("{p}.id"), msg));
        } else if is_reserved(&site.id) {
            let msg = if RESERVED_IDS.contains(&site.id.as_str()) {
                format!("ID „{}“ ist reserviert (Pfad eines festen Views)", site.id)
            } else {
                format!(
                    "ID „{}“ nur aus Ziffern: HA hält sie für eine View-Nummer",
                    site.id
                )
            };
            issues.push(Issue::error("reserved_id", format!("{p}.id"), msg));
        } else if !ids.insert(site.id.clone()) {
            let msg = format!("ID „{}“ ist doppelt", site.id);
            issues.push(Issue::error("duplicate_id", format!("{p}.id"), msg));
        }
        if site.name.is_empty() {
            issues.push(Issue::error(
                "missing_name",
                format!("{p}.name"),
                "Der Standort braucht einen Namen",
            ));
        }
        if site.areas_title.is_empty() {
            site.areas_title = default_areas_title();
        }
        if site.icon.is_empty() {
            site.icon = default_icon();
        } else if !site.icon.starts_with("mdi:") && !site.icon.starts_with("hass:") {
            let msg = format!("Symbol „{}“ ohne Präfix mdi: oder hass:", site.icon);
            issues.push(Issue::warning("icon_prefix", format!("{p}.icon"), msg));
        }

        let direct = site.mode == SiteMode::Direct;
        let mut floors: Vec<String> = Vec::new();
        for (k, floor) in std::mem::take(&mut site.floors).into_iter().enumerate() {
            let floor = floor.trim().to_string();
            let fp = format!("{p}.floors[{k}]");
            if floor.is_empty() {
                continue;
            }
            if floors.contains(&floor) {
                let msg = format!("Etage „{floor}“ ist doppelt eingetragen");
                issues.push(Issue::warning("duplicate_floor", fp, msg));
                continue;
            }
            // Bei `direct` zählen die Etagen nicht (siehe Warnung unten)
            if !direct {
                match floor_owner.get(&floor) {
                    Some(owner) => {
                        let msg = format!("Etage „{floor}“ gehört schon zum Standort „{owner}“");
                        issues.push(Issue::error("floor_in_two_sites", fp, msg));
                    }
                    None => {
                        floor_owner.insert(floor.clone(), site.name.clone());
                    }
                }
            }
            floors.push(floor);
        }
        site.floors = floors;
        if direct && !site.floors.is_empty() {
            let msg = "Modus „direct“: die Etagen werden ignoriert, es zählen nur die Bereiche";
            issues.push(Issue::warning("floors_ignored", format!("{p}.floors"), msg));
        }
        unique(&mut site.areas);
        unique(&mut site.users);
    }

    let general = &mut config.general;
    trim_opt(&mut general.weather);
    trim_opt(&mut general.outdoor_temperature);
    trim(&mut general.hide_label);
    trim(&mut general.favorite_label);
    unique(&mut general.domains);
    if general.domains.is_empty() {
        general.domains = default_domains();
        let msg = "Keine Domains angegeben: es gelten die Standard-Domains";
        issues.push(Issue::warning("default_domains", "general.domains", msg));
    }
    for (key, list, known) in [
        ("panic", &mut general.panic, &PANIC_ACTIONS[..]),
        ("all_off", &mut general.all_off, &OFF_ACTIONS[..]),
    ] {
        unique(list);
        for entry in
            (list.iter()).filter(|e| !e.starts_with("script.") && !known.contains(&e.as_str()))
        {
            let msg = format!("„{entry}“ gibt es nicht");
            issues.push(Issue::warning(
                "unknown_entry",
                format!("general.{key}"),
                msg,
            ));
        }
    }
    dashboards(&mut config.dashboards, &ids, &mut issues);
    (config, issues)
}

/// Dashboards prüfen; gibt es keins, kommt das Standard-Dashboard „Zuhause“ dazu.
fn dashboards(list: &mut Vec<Dashboard>, sites: &HashSet<String>, issues: &mut Vec<Issue>) {
    if list.is_empty() {
        list.push(Dashboard::default());
    }
    let mut ids = HashSet::new();
    for (i, d) in list.iter_mut().enumerate() {
        let p = format!("dashboards[{i}]");
        trim(&mut d.id);
        trim(&mut d.name);
        trim(&mut d.icon);
        if !is_id(&d.id) {
            let msg = format!("ID „{}“: nur a–z, 0–9 und _ erlaubt", d.id);
            issues.push(Issue::error("invalid_id", format!("{p}.id"), msg));
        } else if !ids.insert(d.id.clone()) {
            let msg = format!("ID „{}“ ist doppelt", d.id);
            issues.push(Issue::error("duplicate_id", format!("{p}.id"), msg));
        }
        if d.name.is_empty() {
            let msg = "Das Dashboard braucht einen Namen";
            issues.push(Issue::error("missing_name", format!("{p}.name"), msg));
        }
        if d.icon.is_empty() {
            d.icon = default_icon();
        }
        for (device, profile) in [("phone", &mut d.phone), ("desktop", &mut d.desktop)] {
            unique(&mut profile.pages);
            unique(&mut profile.sites);
            unique(&mut profile.start);
            if profile.pages.is_empty() {
                profile.pages = default_pages();
            }
            let mut check = |key: &str, list: &[String], known: &dyn Fn(&str) -> bool| {
                for entry in list.iter().filter(|e| !known(e)) {
                    let msg = format!("„{entry}“ gibt es nicht (mehr)");
                    let path = format!("{p}.{device}.{key}");
                    issues.push(Issue::warning("unknown_entry", path, msg));
                }
            };
            check("pages", &profile.pages, &|e| {
                PAGES.contains(&e) || sites.contains(e)
            });
            check("sites", &profile.sites, &|e| sites.contains(e));
            check("start", &profile.start, &|e| START_BLOCKS.contains(&e));
        }
    }
}

/// Pfade der festen Views der Dashboard-Strategie; ein Standort mit dieser ID kollidierte mit ihnen.
pub const RESERVED_IDS: [&str; 4] = ["start", "orte", "strom", "waerme"];

/// Als Standort-ID verboten: feste View-Pfade und reine Ziffern (HA wählt `/<dashboard>/3` auch als
/// View-Nummer 3, `hui-root.ts`).
pub fn is_reserved(id: &str) -> bool {
    RESERVED_IDS.contains(&id) || (!id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
}

/// `[a-z0-9_]+`
pub fn is_id(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

pub(crate) fn trim(s: &mut String) {
    if s.trim().len() != s.len() {
        *s = s.trim().to_string();
    }
}

/// Getrimmt; leer wird zu `None`.
pub(crate) fn trim_opt(s: &mut Option<String>) {
    *s = s
        .take()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
}

/// Getrimmt, ohne leere Einträge und Duplikate (Reihenfolge bleibt).
fn unique(list: &mut Vec<String>) {
    let mut seen = HashSet::new();
    list.retain_mut(|v| {
        trim(v);
        !v.is_empty() && seen.insert(v.clone())
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use msp_common::Level;
    use serde_json::json;

    fn run(value: serde_json::Value) -> (SitesConfig, Vec<Issue>) {
        normalize(serde_json::from_value(value).unwrap())
    }

    fn codes(issues: &[Issue]) -> Vec<(&str, &str, Level)> {
        issues
            .iter()
            .map(|i| (i.code.as_str(), i.path.as_str(), i.level))
            .collect()
    }

    #[test]
    fn defaults_and_trimming() {
        let (c, issues) = run(json!({"sites": [{
            "id": " haus ", "name": " Haus ", "icon": " ", "image": " ", "floors": [" eg ", ""],
            "areas": [" hof "], "important_label": "  ", "energy_node": "", "areas_title": " Garten "
        }], "general": {"weather": " weather.home ", "outdoor_temperature": ""}}));
        assert!(issues.is_empty(), "{issues:?}");
        let s = &c.sites[0];
        assert_eq!(
            (s.id.as_str(), s.name.as_str(), s.icon.as_str()),
            ("haus", "Haus", "mdi:home")
        );
        assert_eq!(
            (
                s.image.as_deref(),
                s.important_label.as_deref(),
                s.energy_node.as_deref()
            ),
            (None, None, None)
        );
        assert_eq!(
            (s.floors.clone(), s.areas.clone()),
            (vec!["eg".to_string()], vec!["hof".to_string()])
        );
        assert_eq!(s.areas_title, "Garten");
        assert_eq!(c.general.weather.as_deref(), Some("weather.home"));
        assert_eq!(c.general.outdoor_temperature, None);
        // fehlende Felder bekommen ihre Standardwerte
        let (c, _) = run(json!({"sites": [{"id": "a", "name": "A"}]}));
        assert_eq!(c.sites[0].important_label.as_deref(), Some("favorit"));
        assert_eq!(c.sites[0].areas_title, "Außen");
        assert_eq!(c.general.domains.len(), 12);
        // leerer Titel wie das Symbol: Standardwert statt leerer Überschrift im Dashboard
        let (c, _) = run(json!({"sites": [{"id": "a", "name": "A", "areas_title": "  "}]}));
        assert_eq!(c.sites[0].areas_title, "Außen");
    }

    #[test]
    fn reserved_ids() {
        // Pfade der festen Views; reine Ziffern wählt HA als View-Nummer (hui-root: `i === Number(path)`)
        let (_, issues) = run(json!({"sites": [
            {"id": "start", "name": "A"}, {"id": "orte", "name": "B"}, {"id": "strom", "name": "C"},
            {"id": "waerme", "name": "D"}, {"id": "42", "name": "E"}, {"id": "start_2", "name": "F"},
            {"id": "haus_1", "name": "G"}, {"id": "1a", "name": "H"}
        ]}));
        assert_eq!(
            codes(&issues),
            [
                ("reserved_id", "sites[0].id", Level::Error),
                ("reserved_id", "sites[1].id", Level::Error),
                ("reserved_id", "sites[2].id", Level::Error),
                ("reserved_id", "sites[3].id", Level::Error),
                ("reserved_id", "sites[4].id", Level::Error),
            ]
        );
        assert_eq!(
            issues[0].message,
            "ID „start“ ist reserviert (Pfad eines festen Views)"
        );
        assert!(is_reserved("waerme") && is_reserved("007") && !is_reserved("start_2"));
    }

    #[test]
    fn invalid_and_duplicate_ids() {
        let (_, issues) = run(json!({"sites": [
            {"id": "Haus-1", "name": "A"}, {"id": "b", "name": "B"}, {"id": "b", "name": "C"}, {"name": "D"}
        ]}));
        assert_eq!(
            codes(&issues),
            [
                ("invalid_id", "sites[0].id", Level::Error),
                ("duplicate_id", "sites[2].id", Level::Error),
                ("invalid_id", "sites[3].id", Level::Error),
            ]
        );
    }

    #[test]
    fn name_required() {
        let (_, issues) = run(json!({"sites": [{"id": "a", "name": "  "}, {"id": "b"}]}));
        assert_eq!(
            codes(&issues),
            [
                ("missing_name", "sites[0].name", Level::Error),
                ("missing_name", "sites[1].name", Level::Error)
            ]
        );
    }

    #[test]
    fn floors_duplicate_and_shared() {
        let (c, issues) = run(json!({"sites": [
            {"id": "a", "name": "A", "floors": ["eg", "og", "eg"]},
            {"id": "b", "name": "B", "floors": ["og"]},
            {"id": "c", "name": "C", "mode": "direct", "floors": ["eg"]}
        ]}));
        assert_eq!(c.sites[0].floors, ["eg", "og"]);
        assert_eq!(
            codes(&issues),
            [
                ("duplicate_floor", "sites[0].floors[2]", Level::Warning),
                ("floor_in_two_sites", "sites[1].floors[0]", Level::Error),
                ("floors_ignored", "sites[2].floors", Level::Warning),
            ]
        );
        assert!(issues[1].message.contains("„A“"));
    }

    #[test]
    fn lists_without_duplicates() {
        let (c, issues) = run(json!({"sites": [{
            "id": "a", "name": "A", "areas": ["hof", "hof", " hof"], "users": ["u1", "u2", "u1", ""]
        }]}));
        assert!(issues.is_empty());
        assert_eq!(c.sites[0].areas, ["hof"]);
        assert_eq!(c.sites[0].users, ["u1", "u2"]);
    }

    #[test]
    fn icon_prefix() {
        let (c, issues) = run(json!({"sites": [
            {"id": "a", "name": "A", "icon": "home"}, {"id": "b", "name": "B", "icon": "hass:home"}
        ]}));
        assert_eq!(
            codes(&issues),
            [("icon_prefix", "sites[0].icon", Level::Warning)]
        );
        assert_eq!(c.sites[0].icon, "home");
    }

    #[test]
    fn empty_domains_get_default() {
        let (c, issues) = run(json!({"general": {"domains": [" ", ""]}}));
        assert_eq!(
            codes(&issues),
            [("default_domains", "general.domains", Level::Warning)]
        );
        assert_eq!(c.general.domains, default_domains());
        let (c, issues) = run(json!({"general": {"domains": [" light "]}}));
        assert!(issues.is_empty());
        assert_eq!(c.general.domains, ["light"]);
    }

    #[test]
    fn buttons() {
        let (c, issues) = run(json!({}));
        assert!(issues.is_empty());
        assert_eq!(c.general.panic, ["lights_on"]);
        assert_eq!(c.general.all_off, ["lights_off"]);
        let (c, issues) = run(json!({"general": {
            "panic": [" lights_on ", "lights_on", "script.alarm", "lights_off"], "all_off": []}}));
        assert_eq!(c.general.panic, ["lights_on", "script.alarm", "lights_off"]);
        assert!(c.general.all_off.is_empty()); // abgewählt bleibt abgewählt
        assert_eq!(
            codes(&issues),
            [("unknown_entry", "general.panic", Level::Warning)]
        );
    }

    #[test]
    fn dashboards_checked() {
        // ohne Dashboards: das Standard-Dashboard, beide Geräte mit den Standardseiten
        let (c, issues) = run(json!({}));
        assert!(issues.is_empty());
        assert_eq!(c.dashboards, [Dashboard::default()]);
        assert_eq!(
            c.dashboards[0].phone.pages,
            ["start", "orte", "strom", "waerme"]
        );

        let (c, issues) = run(json!({
            "sites": [{"id": "haus", "name": "Haus"}],
            "dashboards": [
                {"id": " a ", "name": "A", "icon": "", "foo": 1,
                 "phone": {"pages": ["haus", " haus", "weg"], "sites": ["weg"], "start": []},
                 "desktop": {"pages": [], "start": ["quatsch"], "bar": false}},
                {"id": "a", "name": ""}, {"id": "B-1", "name": "B"}
            ]
        }));
        let a = &c.dashboards[0];
        assert_eq!((a.id.as_str(), a.icon.as_str()), ("a", "mdi:home"));
        assert_eq!(a.extra["foo"], json!(1));
        // Unbekanntes bleibt stehen: ein gelöschter Standort macht aus „nur dieser“ nicht „alle“
        assert_eq!(a.phone.pages, ["haus", "weg"]);
        assert_eq!(a.phone.sites, ["weg"]);
        assert!(a.phone.start.is_empty() && a.phone.bar && !a.desktop.bar);
        assert_eq!(a.desktop.pages, default_pages());
        assert_eq!(
            codes(&issues),
            [
                ("unknown_entry", "dashboards[0].phone.pages", Level::Warning),
                ("unknown_entry", "dashboards[0].phone.sites", Level::Warning),
                (
                    "unknown_entry",
                    "dashboards[0].desktop.start",
                    Level::Warning
                ),
                ("duplicate_id", "dashboards[1].id", Level::Error),
                ("missing_name", "dashboards[1].name", Level::Error),
                ("invalid_id", "dashboards[2].id", Level::Error),
            ]
        );
    }

    #[test]
    fn unknown_keys_kept_and_idempotent() {
        let input = json!({
            "sites": [{"id": " a ", "name": "A", "floors": ["eg", "eg"], "draft": true, "foo": {"x": 1}},
                      {"id": "b", "name": "B", "mode": "direct", "floors": ["og"], "users": ["u", "u"]}],
            "general": {"domains": [], "theme": "dunkel"},
            "version_hint": 3
        });
        let (once, _) = run(input);
        assert_eq!(once.sites[0].extra["draft"], json!(true));
        assert_eq!(once.sites[0].extra["foo"], json!({"x": 1}));
        assert_eq!(once.general.extra["theme"], json!("dunkel"));
        assert_eq!(once.extra["version_hint"], json!(3));
        let (twice, _) = normalize(once.clone());
        assert_eq!(twice, once);
        // auch über JSON hin und zurück
        let back: SitesConfig =
            serde_json::from_str(&serde_json::to_string(&once).unwrap()).unwrap();
        assert_eq!(normalize(back).0, once);
    }
}
