//! Import der Konfiguration aus Version 0.4 (Plan Abschnitt 9). `standorte` → Standorte (Etagen und
//! Bereiche per ID oder Name → IDs, reservierte IDs umbenannt), Benutzer-Sichtfilter → `users`,
//! `versorgung` → Energie-Knoten und -Kanten (alle `review: true`, PV als Kind des Zählers), `plaene` →
//! Lagepläne (`plans.rs`); alles andere wird verworfen und gemeldet. Pfade in den Hinweisen zeigen auf die alte
//! Konfiguration. Das Ergebnis besteht `normalize` ohne Fehler.

use std::collections::{BTreeSet, HashMap, HashSet};

use msp_common::Issue;
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::model::{General, Site, SitesConfig};
use crate::normalize::{is_id, is_reserved, normalize};
use crate::plans::{self, Marker, Plan, PlansConfig, is_image_name};
use crate::registry::Registry;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MigrateResult {
    pub sites: SitesConfig,
    /// `EnergyConfig` (docs/architektur.md 2.2)
    pub energy: Value,
    /// Lagepläne aus `plaene` (normalisiert)
    pub plans: Vec<Plan>,
    pub issues: Vec<Issue>,
}

const TOP_KEYS: [&str; 7] = [
    "wetter",
    "aussentemperatur",
    "favoriten_label",
    "standorte",
    "benutzer",
    "versorgung",
    "plaene",
];
const SITE_KEYS: [&str; 7] = [
    "id",
    "name",
    "icon",
    "etagen",
    "bereiche",
    "bereiche_titel",
    "entwurf",
];
const PLAN_KEYS: [&str; 8] = [
    "id", "name", "standort", "bild", "breite", "hoehe", "punkte", "entwurf",
];
const MARKER_KEYS: [&str; 6] = ["entity", "x", "y", "name", "icon", "entwurf"];
const USER_KEYS: [&str; 4] = ["id", "name", "standorte", "entwurf"];
const SUPPLY_KEYS: [&str; 18] = [
    "id",
    "art",
    "name",
    "standorte",
    "messung",
    "hinweis",
    "beschreibung",
    "geplant",
    "leistung",
    "netz",
    "netz_umkehren",
    "solar",
    "verbrauch_heute",
    "bezug_heute",
    "einspeisung_heute",
    "solar_heute",
    "versorgt",
    "entwurf",
];
const BUILDING_KEYS: [&str; 6] = [
    "name",
    "standort",
    "leistung",
    "energie_heute",
    "hinweis",
    "entwurf",
];
/// Werte, an denen 0.4 „gemessen“ erkannte, wenn `messung` fehlte
const MEASURED_KEYS: [&str; 8] = [
    "leistung",
    "solar",
    "netz",
    "verbrauch_heute",
    "solar_heute",
    "einspeisung_heute",
    "bezug_heute",
    "status",
];

/// Übersetzt die alte `config` (Inhalt von `.storage/multisite_panel.config`) in die neuen Stores.
pub fn migrate_v04(old: Value, registry: &Registry) -> MigrateResult {
    let empty = Map::new();
    let old = old.as_object().unwrap_or(&empty);
    let mut issues = Vec::new();

    let (mut sites, ids) = migrate_sites(old, registry, &mut issues);
    migrate_users(old, &ids, registry, &mut sites, &mut issues);
    let energy = migrate_energy(old, &ids, &sites, &mut issues);
    let plans = migrate_plans(old, &ids, &mut issues);

    let general = General {
        weather: text(old.get("wetter")),
        outdoor_temperature: text(old.get("aussentemperatur")),
        favorite_label: text(old.get("favoriten_label"))
            .map_or_else(|| General::default().favorite_label, |l| l.to_lowercase()),
        ..General::default()
    };
    // „Wichtig“ (neu in 1.0) nutzt das Favoriten-Label, wie bei den Standardwerten
    for site in &mut sites {
        site.important_label = Some(general.favorite_label.clone());
    }
    let mut dropped = BTreeSet::new();
    extra_keys(old, &TOP_KEYS, "", &mut dropped);
    report_dropped(&mut issues, "", dropped);

    let (sites, more) = normalize(SitesConfig {
        sites,
        general,
        dashboards: Vec::new(),
        extra: Map::new(),
    });
    issues.extend(more);
    MigrateResult {
        sites,
        energy,
        plans,
        issues,
    }
}

/// Standorte; dazu die Zuordnung alte ID → neue ID für die Verweise.
fn migrate_sites(
    old: &Map<String, Value>,
    registry: &Registry,
    issues: &mut Vec<Issue>,
) -> (Vec<Site>, Vec<(String, String)>) {
    let mut sites: Vec<Site> = Vec::new();
    let mut ids = Vec::new();
    let mut used = HashSet::new();
    // floor_id → Index des Standorts, der sie zuerst nennt (0.4 erlaubte eine Etage mehrfach, 1.0 nicht)
    let mut floor_site: HashMap<String, usize> = HashMap::new();
    let mut dropped = BTreeSet::new();
    let floors = || {
        registry
            .floors
            .iter()
            .map(|f| (f.floor_id.as_str(), f.name.as_str()))
    };
    let areas = || {
        registry
            .areas
            .iter()
            .map(|a| (a.area_id.as_str(), a.name.as_str()))
    };

    for (i, s) in list(old.get("standorte")).into_iter().enumerate() {
        let p = format!("standorte[{i}]");
        let Some(s) = s.as_object() else {
            issues.push(Issue::warning(
                "invalid_entry",
                p,
                "Eintrag ist kein Objekt: nicht übernommen",
            ));
            continue;
        };
        let fallback = format!("standort_{}", i + 1);
        let old_id = text(s.get("id")).unwrap_or_else(|| fallback.clone());
        let mut base = if is_id(&old_id) {
            old_id.clone()
        } else {
            Some(slug(&old_id))
                .filter(|x| !x.is_empty())
                .unwrap_or(fallback)
        };
        if is_reserved(&base) {
            base = format!("standort_{base}");
        }
        let id = unique(base, &mut used);
        if text(s.get("id")).is_some_and(|x| x != id) {
            let msg = format!(
                "ID „{old_id}“ wird zu „{id}“ (nur a–z, 0–9 und _, eindeutig, nicht reserviert)"
            );
            issues.push(Issue::warning("site_id_changed", format!("{p}.id"), msg));
        }
        let name = text(s.get("name")).unwrap_or_else(|| old_id.clone());
        let mut site: Site =
            serde_json::from_value(json!({"id": id, "name": name})).expect("Standort");
        if let Some(icon) = text(s.get("icon")) {
            site.icon = icon;
        }

        for (k, f) in list(s.get("etagen")).into_iter().enumerate() {
            let r = match f {
                Value::Object(o) => {
                    if o.contains_key("id") && o.contains_key("name") {
                        dropped.insert("etagen.name".to_string());
                    }
                    text(o.get("id")).or_else(|| text(o.get("name")))
                }
                v => text(Some(v)),
            };
            let Some(r) = r else { continue };
            let fp = format!("{p}.etagen[{k}]");
            match find(floors(), &r) {
                None => {
                    let msg =
                        format!("Etage „{r}“ gibt es in Home Assistant nicht: nicht übernommen");
                    issues.push(Issue::warning("unknown_floor", fp, msg));
                }
                Some(fid) => match floor_site.get(fid) {
                    Some(&owner) if owner == sites.len() => {}
                    Some(&owner) => {
                        let msg = format!(
                            "Etage „{r}“ gehört schon zum Standort „{}“: hier nicht übernommen",
                            sites[owner].name
                        );
                        issues.push(Issue::warning("floor_in_two_sites", fp, msg));
                    }
                    None => {
                        floor_site.insert(fid.to_string(), sites.len());
                        site.floors.push(fid.to_string());
                    }
                },
            }
        }
        for (k, a) in list(s.get("bereiche")).into_iter().enumerate() {
            let Some(r) = text(Some(a)) else { continue };
            match find(areas(), &r) {
                Some(aid) => site.areas.push(aid.to_string()),
                None => {
                    let msg =
                        format!("Bereich „{r}“ gibt es in Home Assistant nicht: nicht übernommen");
                    issues.push(Issue::warning(
                        "unknown_area",
                        format!("{p}.bereiche[{k}]"),
                        msg,
                    ));
                }
            }
        }
        // ohne Titel zeigte 0.4 „Weitere Bereiche“
        match text(s.get("bereiche_titel")) {
            Some(title) => site.areas_title = title,
            None if !site.areas.is_empty() => site.areas_title = "Weitere Bereiche".into(),
            None => {}
        }
        if yes(s.get("entwurf")) {
            site.extra.insert("draft".into(), Value::Bool(true));
            let msg = format!(
                "Standort „{}“ ist ein Entwurf: als „draft“ übernommen, bitte prüfen",
                site.name
            );
            issues.push(Issue::warning("draft", p, msg));
        }
        extra_keys(s, &SITE_KEYS, "", &mut dropped);
        ids.push((old_id, site.id.clone()));
        sites.push(site);
    }
    report_dropped(issues, "standorte", dropped);
    (sites, ids)
}

/// Sichtfilter. In 0.4 sah ein Benutzer mit Regel nur ihre Standorte, alle anderen sahen alles; in 1.0
/// hat jeder Standort eine Liste (leer = alle). Mit `registry.users` wird das genau umgerechnet, sonst
/// stehen nur die Benutzer mit Regel bei ihren Standorten (Hinweis „bitte prüfen“).
fn migrate_users(
    old: &Map<String, Value>,
    ids: &[(String, String)],
    registry: &Registry,
    sites: &mut [Site],
    issues: &mut Vec<Issue>,
) {
    let mut dropped = BTreeSet::new();
    // user_id → Standorte, die er sehen darf; wie in 0.4 gilt die erste passende Regel
    let mut rules: Vec<(String, Vec<String>)> = Vec::new();
    for (k, u) in list(old.get("benutzer")).into_iter().enumerate() {
        let p = format!("benutzer[{k}]");
        let Some(u) = u.as_object() else { continue };
        extra_keys(u, &USER_KEYS, "", &mut dropped);
        let refs = list(u.get("standorte"));
        // ohne Standorte schränkte die Regel nichts ein (nur Menü-Symbol)
        if refs.is_empty() {
            continue;
        }
        let label = text(u.get("name"))
            .or_else(|| text(u.get("id")))
            .unwrap_or_default();
        if yes(u.get("entwurf")) {
            let msg = format!("Regel für „{label}“ ist ein Entwurf: nicht übernommen");
            issues.push(Issue::warning("draft", p, msg));
            continue;
        }
        // wie `_userRule` in 0.4: ID, sonst Name ohne Groß/Klein (das 0.4-Beispiel nutzt nur den Namen)
        let users: Vec<String> = match text(u.get("id")) {
            Some(id) => vec![id],
            None => (registry.users.iter())
                .filter(|x| {
                    let name = x.name.as_deref().unwrap_or_default();
                    !name.is_empty() && name.to_lowercase() == label.to_lowercase()
                })
                .map(|x| x.id.clone())
                .collect(),
        };
        if users.is_empty() {
            let msg = format!(
                "Benutzer „{label}“ nicht gefunden: Sichtfilter nicht übernommen, bitte im Panel zuordnen"
            );
            issues.push(Issue::warning("user_without_id", p, msg));
            continue;
        }
        let allowed: Vec<String> = (refs.into_iter().enumerate())
            .filter_map(|(n, r)| site_ref(ids, Some(r), format!("{p}.standorte[{n}]"), issues))
            .collect();
        for user in users {
            if !rules.iter().any(|(x, _)| *x == user) {
                rules.push((user, allowed.clone()));
            }
        }
    }
    if !rules.is_empty() {
        let known: Vec<&str> = registry.users.iter().map(|u| u.id.as_str()).collect();
        for site in sites.iter_mut() {
            let sees = |user: &str| {
                (rules.iter().find(|(x, _)| x == user)).is_none_or(|(_, a)| a.contains(&site.id))
            };
            if known.is_empty() {
                site.users = (rules.iter())
                    .filter(|(_, a)| a.contains(&site.id))
                    .map(|(x, _)| x.clone())
                    .collect();
            } else if !known.iter().all(|u| sees(u)) {
                site.users = known
                    .iter()
                    .filter(|u| sees(u))
                    .map(|u| u.to_string())
                    .collect();
            }
        }
        let msg = "Sichtfilter übernommen: Standorte mit Benutzerliste sehen nur diese Benutzer, \
                   Standorte ohne Liste sehen alle. Bitte prüfen";
        issues.push(Issue::warning("users_review", "benutzer", msg));
    }
    report_dropped(issues, "benutzer", dropped);
}

/// Lagepläne: `standort` → neue Standort-ID, `bild`/`breite`/`hoehe` → `image`/`width`/`height`, `punkte` →
/// `markers` (`entity` → `entity_id`, x/y bleiben Prozent); Entwürfe als `draft: true`.
fn migrate_plans(
    old: &Map<String, Value>,
    ids: &[(String, String)],
    issues: &mut Vec<Issue>,
) -> Vec<Plan> {
    let mut plans = Vec::new();
    let mut used = HashSet::new();
    let mut dropped = BTreeSet::new();
    for (i, p) in list(old.get("plaene")).into_iter().enumerate() {
        let path = format!("plaene[{i}]");
        let Some(p) = p.as_object() else {
            let msg = "Eintrag ist kein Objekt: nicht übernommen";
            issues.push(Issue::warning("invalid_entry", path, msg));
            continue;
        };
        extra_keys(p, &PLAN_KEYS, "", &mut dropped);
        let name = text(p.get("name")).unwrap_or_else(|| "Lageplan".into());
        let old_id = text(p.get("id"));
        let base = match &old_id {
            Some(id) if is_id(id) => id.clone(),
            _ => Some(slug(old_id.as_deref().unwrap_or(&name)))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "plan".into()),
        };
        let id = unique(base, &mut used);
        if let Some(old_id) = old_id.filter(|x| *x != id) {
            let msg = format!("ID „{old_id}“ wird zu „{id}“ (nur a–z, 0–9 und _, eindeutig)");
            issues.push(Issue::warning("plan_id_changed", format!("{path}.id"), msg));
        }
        let site = site_ref(ids, p.get("standort"), format!("{path}.standort"), issues);
        let mut image = text(p.get("bild"));
        if let Some(bad) = image.take_if(|b| !is_image_name(b)) {
            let msg = format!("Bilddatei „{bad}“ ist kein hochgeladenes Bild: nicht übernommen");
            issues.push(Issue::warning("invalid_image", format!("{path}.bild"), msg));
        }
        let size = |key: &str| {
            num(p.get(key))
                .filter(|v| *v >= 1.0)
                .map(|v| v.round() as u32)
        };
        let mut markers = Vec::new();
        for (k, m) in list(p.get("punkte")).into_iter().enumerate() {
            let mp = format!("{path}.punkte[{k}]");
            let Some(m) = m.as_object() else {
                let msg = "Punkt ist kein Objekt: nicht übernommen";
                issues.push(Issue::warning("invalid_entry", mp, msg));
                continue;
            };
            extra_keys(m, &MARKER_KEYS, "punkte.", &mut dropped);
            let Some(entity_id) = text(m.get("entity")) else {
                let msg = "Punkt ohne Entität: nicht übernommen";
                issues.push(Issue::warning("invalid_entry", mp, msg));
                continue;
            };
            let mut marker = Marker {
                entity_id,
                x: num(m.get("x")),
                y: num(m.get("y")),
                name: text(m.get("name")),
                icon: text(m.get("icon")),
                extra: Map::new(),
            };
            if yes(m.get("entwurf")) {
                marker.extra.insert("draft".into(), Value::Bool(true));
                let msg = format!(
                    "Punkt „{}“ ist ein Entwurf: als „draft“ übernommen, bitte prüfen",
                    marker.entity_id
                );
                issues.push(Issue::warning("draft", mp, msg));
            }
            markers.push(marker);
        }
        let mut plan = Plan {
            id,
            name,
            site,
            floor: None,
            image,
            width: size("breite"),
            height: size("hoehe"),
            markers,
            extra: Map::new(),
        };
        if yes(p.get("entwurf")) {
            plan.extra.insert("draft".into(), Value::Bool(true));
            let msg = format!(
                "Lageplan „{}“ ist ein Entwurf: als „draft“ übernommen, bitte prüfen",
                plan.name
            );
            issues.push(Issue::warning("draft", path, msg));
        }
        plans.push(plan);
    }
    report_dropped(issues, "plaene", dropped);
    let config = PlansConfig {
        plans,
        extra: Map::new(),
    };
    let (config, more) = plans::normalize(config, None);
    issues.extend(more);
    config.plans
}

/// Zahl oder Zahl als Text (wie `num()` in 0.4); sonst None.
fn num(v: Option<&Value>) -> Option<f64> {
    match v? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
    .filter(|v| v.is_finite())
}

/// Pro Anschluss ein Knoten `meter`, pro versorgtem Gebäude/Standort ein Knoten `building` mit Kante.
fn migrate_energy(
    old: &Map<String, Value>,
    ids: &[(String, String)],
    sites: &[Site],
    issues: &mut Vec<Issue>,
) -> Value {
    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    let mut used = HashSet::new();
    let mut dropped = BTreeSet::new();

    for (i, s) in list(old.get("versorgung")).into_iter().enumerate() {
        let p = format!("versorgung[{i}]");
        let Some(s) = s.as_object() else {
            issues.push(Issue::warning(
                "invalid_entry",
                p,
                "Eintrag ist kein Objekt: nicht übernommen",
            ));
            continue;
        };
        let name = text(s.get("name")).unwrap_or_else(|| format!("Anschluss {}", i + 1));
        let art = text(s.get("art")).unwrap_or_default().to_lowercase();
        let Some(medium) = medium(&art) else {
            let msg =
                format!("Anschluss „{name}“ (Art „{art}“) ist keine Energie: nicht übernommen");
            issues.push(Issue::warning("supply_skipped", p, msg));
            continue;
        };
        extra_keys(s, &SUPPLY_KEYS, "", &mut dropped);
        let id = unique(
            text(s.get("id"))
                .map(|x| slug(&x))
                .filter(|x| !x.is_empty())
                .unwrap_or_else(|| format!("anschluss_{}", i + 1)),
            &mut used,
        );
        let mut site_ids: Vec<String> = Vec::new();
        for (k, r) in list(s.get("standorte")).into_iter().enumerate() {
            if let Some(site) = site_ref(ids, Some(r), format!("{p}.standorte[{k}]"), issues)
                && !site_ids.contains(&site)
            {
                site_ids.push(site);
            }
        }

        let solar = text(s.get("solar"));
        let solar_today = text(s.get("solar_heute"));
        let pv = medium == "electricity" && (solar.is_some() || solar_today.is_some());
        let netz = text(s.get("netz"));
        let power_invert = netz.is_some() && yes(s.get("netz_umkehren"));
        let mut meter = node(
            &id,
            medium,
            "meter",
            &name,
            (site_ids.len() == 1).then(|| site_ids[0].as_str()),
        );
        // `leistung`/`verbrauch_heute` sind in 0.4 der Verbrauch; mit PV zählt darin der Eigenverbrauch mit,
        // als Zählerwert (PV als Kind, docs/energie.md) stimmte dann weder Fluss noch Bilanz
        let (power, skip_power) = fallback(netz, text(s.get("leistung")), pv);
        let (energy_in, skip_in) = fallback(
            text(s.get("bezug_heute")),
            text(s.get("verbrauch_heute")),
            pv,
        );
        let skipped: Vec<String> = skip_power.into_iter().chain(skip_in).collect();
        if !skipped.is_empty() {
            let msg = format!(
                "Anschluss „{name}“: {} zählen mit PV den Eigenverbrauch mit und passen nicht zum Zähler: \
                 nicht übernommen, bitte Netzleistung und Bezug eintragen",
                skipped.join(", ")
            );
            issues.push(Issue::warning("sensor_skipped", p.clone(), msg));
        }
        meter["sensors"] = sensors(
            power,
            power_invert,
            energy_in,
            text(s.get("einspeisung_heute")),
        );
        let measured = MEASURED_KEYS.iter().any(|k| text(s.get(*k)).is_some());
        meter["measurement"] = json!(measurement(text(s.get("messung")), measured));
        let planned: Vec<String> = list(s.get("geplant"))
            .into_iter()
            .filter_map(|v| text(Some(v)))
            .collect();
        let mut note: Vec<String> = [text(s.get("beschreibung")), text(s.get("hinweis"))]
            .into_iter()
            .flatten()
            .collect();
        if !planned.is_empty() {
            note.push(format!("Geplant: {}", planned.join(", ")));
        }
        if !note.is_empty() {
            meter["note"] = json!(note.join(" · "));
        }
        if yes(s.get("entwurf")) {
            meter.insert("draft".into(), Value::Bool(true));
            let msg =
                format!("Anschluss „{name}“ ist ein Entwurf: als „draft“ übernommen, bitte prüfen");
            issues.push(Issue::warning("draft", p.clone(), msg));
        }
        let site = meter["site"].as_str().map(str::to_string);
        nodes.push(Value::Object(meter));

        if pv {
            // hinter dem Zähler, Erzeugung positiv gemeldet → umkehren (Einspeisung negativ)
            let pv = unique(format!("{id}_pv"), &mut used);
            let mut n = node(&pv, medium, "pv", &format!("PV · {name}"), site.as_deref());
            let invert = solar.is_some();
            n["sensors"] = sensors(solar, invert, None, solar_today);
            n["measurement"] = json!("full");
            nodes.push(Value::Object(n));
            edges.push(json!({"from": id, "to": pv}));
        }

        // Gebäude aus `versorgt`, dazu je Standort ohne eigenes Gebäude ein Knoten
        let mut covered = HashSet::new();
        let mut buildings: Vec<(Map<String, Value>, String)> = Vec::new();
        for (k, b) in list(s.get("versorgt")).into_iter().enumerate() {
            let bp = format!("{p}.versorgt[{k}]");
            let Some(b) = b.as_object() else { continue };
            extra_keys(b, &BUILDING_KEYS, "versorgt.", &mut dropped);
            let site = site_ref(ids, b.get("standort"), format!("{bp}.standort"), issues);
            let bname = text(b.get("name")).unwrap_or_else(|| format!("Gebäude {}", k + 1));
            let mut n = node("", medium, "building", &bname, site.as_deref());
            let power = text(b.get("leistung"));
            let energy = text(b.get("energie_heute"));
            n["measurement"] = json!(if power.is_some() || energy.is_some() {
                "full"
            } else {
                "none"
            });
            n["sensors"] = sensors(power, false, energy, None);
            if let Some(hint) = text(b.get("hinweis")) {
                n["note"] = json!(hint);
            }
            if yes(b.get("entwurf")) {
                n.insert("draft".into(), Value::Bool(true));
                let msg = format!(
                    "Gebäude „{bname}“ ist ein Entwurf: als „draft“ übernommen, bitte prüfen"
                );
                issues.push(Issue::warning("draft", bp, msg));
            }
            covered.extend(site);
            buildings.push((n, bname));
        }
        for site in site_ids.iter().filter(|s| !covered.contains(*s)) {
            let sname = sites
                .iter()
                .find(|x| &x.id == site)
                .map_or(site.as_str(), |x| x.name.as_str());
            buildings.push((
                node("", medium, "building", sname, Some(site)),
                site.clone(),
            ));
        }
        for (mut n, suffix) in buildings {
            let bid = unique(slug(&format!("{id} {suffix}")), &mut used);
            n["id"] = json!(bid);
            nodes.push(Value::Object(n));
            edges.push(json!({"from": id, "to": bid}));
        }
    }
    report_dropped(issues, "versorgung", dropped);
    json!({"nodes": nodes, "edges": edges, "heating_systems": []})
}

/// Erster Sensor, sonst der Ersatz – außer bei PV (`skip`): dann bleibt der Ersatz weg und wird gemeldet.
fn fallback(
    first: Option<String>,
    other: Option<String>,
    skip: bool,
) -> (Option<String>, Option<String>) {
    match first {
        Some(f) => (Some(f), None),
        None if skip => (None, other),
        None => (other, None),
    }
}

fn medium(art: &str) -> Option<&'static str> {
    Some(match art {
        "strom" => "electricity",
        "gas" => "gas",
        "wasser" | "brunnen" => "water",
        "holz" => "wood",
        "oel" | "öl" => "oil",
        // Wärmepumpe war in 0.4 unter „Wärme“ eingeordnet
        "waerme" | "wärme" | "waermepumpe" => "heat",
        _ => return None,
    })
}

/// `messung` → `measurement`; fehlt sie (oder ist unbekannt), galt in 0.4: gemessen, sobald ein Wert eingetragen ist.
fn measurement(messung: Option<String>, measured: bool) -> &'static str {
    match messung.map(|m| m.to_lowercase()).as_deref() {
        Some("voll") => "full",
        Some("teilweise") => "partial",
        Some("therme") => "estimated",
        Some("geplant") => "planned",
        Some("offen" | "keine" | "nein") => "none",
        _ if measured => "full",
        _ => "none",
    }
}

fn node(id: &str, medium: &str, kind: &str, name: &str, site: Option<&str>) -> Map<String, Value> {
    let n = json!({
        "id": id, "medium": medium, "kind": kind, "name": name, "site": site, "floor": null,
        "measurement": "none", "note": null, "sensors": sensors(None, false, None, None),
        "position": null, "review": true
    });
    let Value::Object(n) = n else { unreachable!() };
    n
}

fn sensors(
    power: Option<String>,
    power_invert: bool,
    energy_in: Option<String>,
    energy_out: Option<String>,
) -> Value {
    json!({"power": power, "power_invert": power_invert, "energy_in": energy_in, "energy_out": energy_out, "soc": null})
}

/// Verweis auf einen alten Standort → neue ID; unbekannte melden.
fn site_ref(
    ids: &[(String, String)],
    r: Option<&Value>,
    path: String,
    issues: &mut Vec<Issue>,
) -> Option<String> {
    let r = text(r)?;
    let found = ids
        .iter()
        .find(|(old, _)| *old == r)
        .map(|(_, new)| new.clone());
    if found.is_none() {
        issues.push(Issue::warning(
            "unknown_site",
            path,
            format!("Standort „{r}“ gibt es nicht: Verweis nicht übernommen"),
        ));
    }
    found
}

/// ID oder Name (ohne Groß/Klein und Leerzeichen); eine passende ID hat Vorrang.
fn find<'a>(items: impl Iterator<Item = (&'a str, &'a str)> + Clone, r: &str) -> Option<&'a str> {
    let k = key(r);
    items
        .clone()
        .find(|(id, _)| key(id) == k)
        .or_else(|| items.clone().find(|(_, name)| key(name) == k))
        .map(|(id, _)| id)
}

fn key(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect()
}

/// `[a-z0-9_]+` aus beliebigem Text (Umlaute ausgeschrieben); kann leer sein.
pub(crate) fn slug(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars().flat_map(char::to_lowercase) {
        match c {
            'a'..='z' | '0'..='9' => out.push(c),
            'ä' => out.push_str("ae"),
            'ö' => out.push_str("oe"),
            'ü' => out.push_str("ue"),
            'ß' => out.push_str("ss"),
            _ if !out.is_empty() && !out.ends_with('_') => out.push('_'),
            _ => {}
        }
    }
    out.trim_end_matches('_').to_string()
}

pub(crate) fn unique(base: String, used: &mut HashSet<String>) -> String {
    let mut id = base.clone();
    let mut n = 1;
    while !used.insert(id.clone()) {
        n += 1;
        id = format!("{base}_{n}");
    }
    id
}

/// Text oder Zahl (YAML macht aus `id: 1` eine Zahl), getrimmt; leer → None.
fn text(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => Some(s.trim().to_string()).filter(|s| !s.is_empty()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

/// Wie `arr()` in 0.4: Liste, Einzelwert → Liste mit einem Eintrag, fehlend → leer.
fn list(v: Option<&Value>) -> Vec<&Value> {
    match v {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(a)) => a.iter().collect(),
        Some(v) => vec![v],
    }
}

/// `true` oder „ja“ (wie `jaNein` in 0.4)
fn yes(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true))) || text(v).is_some_and(|s| s.eq_ignore_ascii_case("ja"))
}

fn extra_keys(obj: &Map<String, Value>, known: &[&str], prefix: &str, into: &mut BTreeSet<String>) {
    into.extend(
        obj.keys()
            .filter(|k| !known.contains(&k.as_str()))
            .map(|k| format!("{prefix}{k}")),
    );
}

fn report_dropped(issues: &mut Vec<Issue>, path: &str, keys: BTreeSet<String>) {
    if !keys.is_empty() {
        let keys: Vec<String> = keys.into_iter().collect();
        let msg = format!(
            "In 1.0 nicht mehr vorhanden, nicht übernommen: {}",
            keys.join(", ")
        );
        issues.push(Issue::warning("dropped_keys", path, msg));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slug_and_key() {
        assert_eq!(slug("Strom · Zähler 1"), "strom_zaehler_1");
        assert_eq!(slug(" Haus-1 "), "haus_1");
        assert_eq!(slug("ß__x_"), "ss_x");
        assert_eq!(slug("·"), "");
        assert_eq!(key(" Neue  HALLE "), "neuehalle");
    }

    #[test]
    fn unique_ids() {
        let mut used = HashSet::new();
        assert_eq!(unique("a".into(), &mut used), "a");
        assert_eq!(unique("a".into(), &mut used), "a_2");
        assert_eq!(unique("a".into(), &mut used), "a_3");
    }

    #[test]
    fn measurement_mapping() {
        let m = |v: &str| measurement(Some(v.into()), false);
        assert_eq!(
            [m("voll"), m("Teilweise"), m("therme"), m("geplant")],
            ["full", "partial", "estimated", "planned"]
        );
        assert_eq!(
            [m("offen"), m("keine"), m("nein"), m("quatsch")],
            ["none"; 4]
        );
        assert_eq!(measurement(None, true), "full");
        assert_eq!(measurement(Some("offen".into()), true), "none");
    }
}
