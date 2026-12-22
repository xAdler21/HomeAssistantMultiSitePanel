//! Dashboard-Strategie `custom:multisite`: erzeugt aus Standorten und HA-Registern die Lovelace-Konfiguration.
//!
//! Läuft im Browser (WASM): `api::strategy_generate(StrategyInput)` → `{"views": [...]}`. Vertrag:
//! docs/architektur.md 2.1, Kartenformate und Festlegungen: docs/dashboard.md.

pub mod api;
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;

use msp_sites::model::{Site, SiteMode, SitesConfig};
use msp_sites::plans::Plan;
use msp_sites::registry::{EntityEntry, Registry};
use msp_sites::resolve::{Resolved, resolve};
use serde::Deserialize;
use serde_json::{Value, json};

/// Eingabe der Strategie.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct StrategyInput {
    #[serde(default)]
    pub config: SitesConfig,
    #[serde(default)]
    pub registry: Registry,
    #[serde(default)]
    pub user: User,
    #[serde(default)]
    pub options: Options,
    /// `EnergyConfig` (Plan 7.1) oder null; gelesen werden nur Medien, Sensoren und Heizanlagen
    #[serde(default)]
    pub energy: Option<Energy>,
    /// Sprache der Überschriften: `en…` → Englisch, sonst Deutsch
    #[serde(default)]
    pub language: Option<String>,
    /// Lagepläne (`plans` aus `config/subscribe`); je Plan eine Karte im View seines Standorts bzw. seiner Etage
    #[serde(default)]
    pub plans: Vec<Plan>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct User {
    pub id: String,
    pub is_admin: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct Options {
    /// navbar-card (Marketplace) in jeden View einfügen
    pub navbar: bool,
    /// Views `strom` und `waerme` erzeugen, wenn die Topologie passende Knoten hat
    pub energy: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            navbar: false,
            energy: true,
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Energy {
    pub nodes: Vec<EnergyNode>,
    pub heating_systems: Vec<HeatingSystem>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct EnergyNode {
    pub medium: String,
    pub sensors: Sensors,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Sensors {
    pub power: Option<String>,
    pub energy_in: Option<String>,
    pub energy_out: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct HeatingSystem {
    pub id: String,
}

/// navbar-card am Handy wie eine iOS-Leiste: flach, durchscheinend, kleine Beschriftung statt der hohen Karte.
/// Der Home-Strich braucht nur die unteren 20 der 34 px Rand, die das iPhone meldet.
const NAVBAR_STYLES: &str = "\
.navbar.mobile .navbar-card {
  padding: 5px 4px max(5px, calc(var(--safe-area-inset-bottom, 0px) - 14px)) !important;
  border-width: 0.5px 0 0 !important;
  border-radius: 0;
  box-shadow: none;
  background: color-mix(in srgb, var(--card-background-color) 80%, transparent);
  -webkit-backdrop-filter: saturate(1.8) blur(20px);
  backdrop-filter: saturate(1.8) blur(20px);
}
.navbar.mobile .button { height: 25px; background: none; }
.navbar.mobile .label { font-size: 10px; line-height: 14px; color: var(--secondary-text-color); }
.navbar.mobile .label.active { color: var(--primary-color); }
";

/// Überschriften; Namen von Standorten, Etagen und Bereichen kommen aus der Konfiguration bzw. aus HA.
struct Texts {
    start: &'static str,
    places: &'static str,
    electricity: &'static str,
    heat: &'static str,
    welcome: &'static str,
    menu: &'static str,
    sites: &'static str,
    favorites: &'static str,
    alerts: &'static str,
    important: &'static str,
    floors: &'static str,
    power: &'static str,
    energy: &'static str,
    plan: &'static str,
    /// Start-View ohne Standorte, für Admins mit dem Namen des Panels in der Seitenleiste (const.py)
    no_sites_admin: &'static str,
    no_sites: &'static str,
}

const DE: Texts = Texts {
    start: "Start",
    places: "Orte",
    electricity: "Strom",
    heat: "Wärme",
    welcome: "Hallo {{ user }}",
    menu: "Menü",
    sites: "Standorte",
    favorites: "Favoriten",
    alerts: "Hinweise",
    important: "Wichtig",
    floors: "Gebäude und Etagen",
    power: "Leistung",
    energy: "Energie",
    plan: "Lageplan",
    no_sites_admin: "Noch keine Standorte eingerichtet – Einrichtung über **Multi-Site** in der Seitenleiste.",
    no_sites: "Hier gibt es noch nichts zu sehen. Ein Administrator muss zuerst Standorte einrichten.",
};

const EN: Texts = Texts {
    start: "Home",
    places: "Places",
    electricity: "Electricity",
    heat: "Heat",
    welcome: "Hello {{ user }}",
    menu: "Menu",
    sites: "Sites",
    favorites: "Favorites",
    alerts: "Alerts",
    important: "Important",
    floors: "Buildings and floors",
    power: "Power",
    energy: "Energy",
    plan: "Floor plan",
    no_sites_admin: "No sites set up yet – set them up via **Multi-Site** in the sidebar.",
    no_sites: "There is nothing to see here yet. An administrator has to set up sites first.",
};

const ELECTRICITY: &str = "electricity";
/// Medien des Views `waerme`: Wärme und Brennstoffe
const HEAT_MEDIA: [&str; 4] = ["heat", "gas", "oil", "wood"];
/// Domains der Hinweise auf der Startseite (offene Türen, Tore, Schlösser, Abdeckungen)
const ALERT_DOMAINS: [&str; 3] = ["lock", "cover", "binary_sensor"];

/// Erzeugt die Lovelace-Dashboard-Konfiguration `{"views": [...]}`.
pub fn generate(input: &StrategyInput) -> Value {
    // Entwürfe (aus 0.4 `entwurf`) zeigt nur das Einrichtungs-Panel, wie in 0.4
    let is_draft = |s: &Site| s.extra.get("draft") == Some(&Value::Bool(true));
    if input.config.sites.iter().any(is_draft) {
        let mut input = input.clone();
        input.config.sites.retain(|s| !is_draft(s));
        return Gen::new(&input).dashboard();
    }
    Gen::new(input).dashboard()
}

struct Gen<'a> {
    input: &'a StrategyInput,
    t: &'static Texts,
    resolved: BTreeMap<String, Resolved>,
    /// Entitäten der Gerätelisten (Regeln Plan 5.2), sortiert, mit ihrem Bereich
    listed: Vec<(&'a EntityEntry, Option<&'a str>)>,
}

impl<'a> Gen<'a> {
    fn new(input: &'a StrategyInput) -> Self {
        let general = &input.config.general;
        let registry = &input.registry;
        let shown = registry
            .entities
            .iter()
            .filter(|e| shown(e, &general.hide_label));
        let english = input
            .language
            .as_deref()
            .is_some_and(|l| l.starts_with("en"));
        Self {
            input,
            t: if english { &EN } else { &DE },
            resolved: resolve(&input.config, registry),
            listed: sorted(shown, &general.domains)
                .into_iter()
                .map(|e| (e, registry.entity_area(e)))
                .collect(),
        }
    }

    fn dashboard(&self) -> Value {
        let t = self.t;
        let mut views = vec![
            self.start(),
            view("orte", t.places, vec![section(self.site_cards())]),
        ];
        for site in &self.input.config.sites {
            views.extend(self.site_views(site));
        }
        let mut routes = vec![
            ("start", t.start, "mdi:home"),
            ("orte", t.places, "mdi:map-marker-multiple"),
        ];
        if let Some(energy) = self
            .input
            .energy
            .as_ref()
            .filter(|_| self.input.options.energy)
        {
            if has_medium(energy, &[ELECTRICITY]) {
                views.push(self.electricity(energy));
                routes.push(("strom", t.electricity, "mdi:flash"));
            }
            if has_medium(energy, &HEAT_MEDIA) {
                views.push(self.heat(energy));
                routes.push(("waerme", t.heat, "mdi:fire"));
            }
        }
        if self.input.options.navbar {
            // Routen relativ zum Dashboard: navbar-card ≥ 1.8 vergleicht sie mit dem Ende des Pfads
            let mut routes: Vec<Value> = routes
                .iter()
                .map(|(url, label, icon)| json!({"url": url, "label": label, "icon": icon}))
                .collect();
            // Am Handy ist die Kopfleiste mit dem Menü-Knopf weg (header-card); am PC ist die Seitenleiste da
            routes.push(
                json!({"label": t.menu, "icon": "mdi:menu", "tap_action": {"action": "toggle-menu"},
                               "hidden": "[[[ return navbar.isDesktop; ]]]"}),
            );
            // safe_area setzt die Klasse, auf die NAVBAR_STYLES den Abstand zum Home-Strich des iPhones stützt
            let navbar = json!({"type": "custom:navbar-card", "routes": routes, "styles": NAVBAR_STYLES,
                                "mobile": {"safe_area": true, "show_labels": true},
                                "layout": {"auto_padding": {"mobile_px": 48}}});
            for view in &mut views {
                let mut cards = vec![navbar.clone()];
                // Subviews behalten die Kopfleiste: dort sitzt der Zurück-Pfeil
                if view["subview"] != json!(true) {
                    cards.push(json!({"type": "custom:multisite-header-card"}));
                    let site =
                        (self.input.config.sites.iter()).any(|s| view["path"] == json!(s.id));
                    if site {
                        view["header"] = json!({"card": heading(view["title"].as_str().unwrap_or_default(), None, false)});
                    }
                }
                view["sections"]
                    .as_array_mut()
                    .expect("jeder View hat Sektionen")
                    .push(section(cards));
            }
        }
        json!({ "views": views })
    }

    fn start(&self) -> Value {
        let t = self.t;
        let general = &self.input.config.general;
        let registry = &self.input.registry;
        let mut sections = Vec::new();
        if let Some(weather) = general.weather.as_deref().filter(|w| !w.is_empty()) {
            sections.push(section(vec![
                json!({"type": "weather-forecast", "entity": weather, "forecast_type": "daily"}),
            ]));
        }
        let sites = self.site_cards();
        if sites.is_empty() {
            let text = if self.input.user.is_admin {
                t.no_sites_admin
            } else {
                t.no_sites
            };
            sections.push(section(vec![json!({"type": "markdown", "content": text})]));
        } else {
            sections.push(titled(t.sites, sites));
        }
        let favorites: Vec<Value> = (self.listed.iter())
            .filter(|(e, _)| e.labels.contains(&general.favorite_label))
            .map(|(e, area)| visible_to(tile(e), &self.users_of(*area)))
            .collect();
        if !favorites.is_empty() {
            sections.push(titled(t.favorites, favorites));
        }
        let alerts: Vec<Value> = sorted(
            registry
                .entities
                .iter()
                .filter(|e| shown(e, &general.hide_label)),
            &ALERT_DOMAINS,
        )
        .into_iter()
        .map(|e| {
            let users = self.users_of(registry.entity_area(e));
            let mut conditions = Vec::new();
            if !users.is_empty() {
                conditions.push(json!({"condition": "user", "users": users}));
            }
            conditions.push(alert_condition(domain(e)));
            json!({"entity": e.entity_id, "conditions": conditions})
        })
        .collect();
        let mut hints = Vec::new();
        if !alerts.is_empty() {
            hints.push(
                json!({"type": "entity-filter", "entities": alerts, "show_empty": false,
                              "card": {"type": "entities", "title": t.alerts}}),
            );
        }
        if self.input.user.is_admin {
            // Automaton-Fehler stehen als Reparatur-Hinweise in HA (automaton.py). Ohne `visibility`: die
            // Karte blendet sich bei Nicht-Admins selbst aus, auch nach „Kontrolle übernehmen“.
            hints.push(json!({"type": "repairs", "hide_empty": true,
                              "tap_action": {"action": "navigate", "navigation_path": "/config/repairs?historyBack=1"}}));
        }
        if !hints.is_empty() {
            sections.push(section(hints));
        }
        let mut start = view("start", t.start, sections);
        start["header"] = json!({"card": {"type": "markdown", "text_only": true, "content": format!("## {}", t.welcome)}});
        start
    }

    fn site_cards(&self) -> Vec<Value> {
        (self.input.config.sites.iter())
            .map(|s| {
                visible_to(
                    json!({"type": "custom:multisite-site-card", "site": s.id, "view": s.id}),
                    &s.users,
                )
            })
            .collect()
    }

    /// Standort-View und (Modus `floors`) je Etage ein Subview `<site>-<floor>`.
    fn site_views(&self, site: &Site) -> Vec<Value> {
        let registry = &self.input.registry;
        let r = self.resolved.get(&site.id).cloned().unwrap_or_default();
        // je Plan die Etage, in deren Subview er kommt (nur Modus floors und eine Etage des Standorts)
        let plans: Vec<(&Plan, Option<&String>)> = (self.input.plans.iter())
            .filter(|p| {
                p.site.as_ref() == Some(&site.id)
                    && p.image.is_some()
                    && p.extra.get("draft") != Some(&Value::Bool(true))
            })
            .map(|p| {
                let floor = (p.floor.as_ref())
                    .filter(|f| site.mode == SiteMode::Floors && r.floors.contains(f));
                (p, floor)
            })
            .collect();
        let mut sections = Vec::new();
        let mut subviews = Vec::new();
        match site.mode {
            SiteMode::Direct => {
                sections.extend(r.areas.iter().filter_map(|a| self.area_section(a)))
            }
            SiteMode::Floors => {
                if let Some(label) = &site.important_label {
                    let tiles: Vec<Value> = (self.listed.iter())
                        .filter(|(e, area)| {
                            e.labels.contains(label)
                                && area.is_some_and(|a| r.areas.iter().any(|x| x == a))
                        })
                        .map(|(e, _)| tile(e))
                        .collect();
                    if !tiles.is_empty() {
                        sections.push(titled(self.t.important, tiles));
                    }
                }
                if !r.floors.is_empty() {
                    let cards = r.floors.iter().map(|f| {
                        json!({"type": "custom:multisite-floor-card", "site": site.id, "floor": f, "view": floor_path(site, f)})
                    });
                    sections.push(titled(self.t.floors, cards.collect()));
                }
                // eine Sektion `areas_title` (Plan 5.2 „Außen“), darin je Bereich eine Unterüberschrift
                let mut outside: Vec<Value> = r
                    .extra_areas
                    .iter()
                    .flat_map(|a| self.area_cards(a, true))
                    .collect();
                if !outside.is_empty() {
                    outside.insert(0, heading(&site.areas_title, None, false));
                    sections.push(section(outside));
                }
                for floor in &r.floors {
                    let name = registry
                        .floors
                        .iter()
                        .find(|f| &f.floor_id == floor)
                        .map_or(floor, |f| &f.name);
                    let areas = registry
                        .areas
                        .iter()
                        .filter(|a| a.floor_id.as_ref() == Some(floor));
                    let mut sub_sections: Vec<Value> = areas
                        .filter_map(|a| self.area_section(&a.area_id))
                        .collect();
                    sub_sections.extend(self.plan_section(&plans, Some(floor)));
                    let mut sub = view(&floor_path(site, floor), name, sub_sections);
                    sub["subview"] = json!(true);
                    sub["back_path"] = json!(site.id);
                    subviews.push(sub);
                }
            }
        }
        sections.extend(self.plan_section(&plans, None));
        let title = if site.name.is_empty() {
            &site.id
        } else {
            &site.name
        };
        let mut views = vec![view(&site.id, title, sections)];
        views.extend(subviews);
        if !site.users.is_empty() {
            let visible: Vec<Value> = site.users.iter().map(|u| json!({ "user": u })).collect();
            for view in &mut views {
                view["visible"] = json!(visible);
            }
        }
        views
    }

    /// Sektion „Lageplan“ mit je einer `multisite-plan-card` für die Pläne dieser Etage (None = Standort-View).
    fn plan_section(
        &self,
        plans: &[(&Plan, Option<&String>)],
        floor: Option<&String>,
    ) -> Option<Value> {
        let cards: Vec<Value> = (plans.iter())
            .filter(|(_, f)| *f == floor)
            .map(|(p, _)| json!({"type": "custom:multisite-plan-card", "plan": p.id}))
            .collect();
        (!cards.is_empty()).then(|| titled(self.t.plan, cards))
    }

    /// Überschrift (Bereichsname) und Tiles eines Bereichs; leer, wenn er keine Geräte hat.
    fn area_cards(&self, area_id: &str, subtitle: bool) -> Vec<Value> {
        let tiles: Vec<Value> = self
            .listed
            .iter()
            .filter(|(_, a)| *a == Some(area_id))
            .map(|(e, _)| tile(e))
            .collect();
        if tiles.is_empty() {
            return tiles;
        }
        let area = self
            .input
            .registry
            .areas
            .iter()
            .find(|a| a.area_id == area_id);
        let name = area.map_or(area_id, |a| &a.name);
        let mut cards = vec![heading(
            name,
            area.and_then(|a| a.icon.as_deref()),
            subtitle,
        )];
        cards.extend(tiles);
        cards
    }

    fn area_section(&self, area_id: &str) -> Option<Value> {
        let cards = self.area_cards(area_id, false);
        (!cards.is_empty()).then(|| section(cards))
    }

    /// Benutzer, die einen Bereich sehen dürfen; leer = alle (Bereich ohne Standort oder in einem
    /// Standort ohne Einschränkung).
    fn users_of(&self, area: Option<&str>) -> Vec<String> {
        let mut users: Vec<String> = Vec::new();
        let Some(area) = area else { return users };
        for site in &self.input.config.sites {
            if self
                .resolved
                .get(&site.id)
                .is_some_and(|r| r.areas.iter().any(|a| a == area))
            {
                if site.users.is_empty() {
                    return Vec::new();
                }
                for user in &site.users {
                    if !users.contains(user) {
                        users.push(user.clone());
                    }
                }
            }
        }
        users
    }

    fn electricity(&self, energy: &Energy) -> Value {
        let mut sections = vec![
            section(vec![
                json!({"type": "custom:multisite-energy-flow-card", "medium": ELECTRICITY}),
            ]),
            section(vec![balance_card(ELECTRICITY)]),
        ];
        sections.extend(self.graphs(energy, &[ELECTRICITY]));
        view("strom", self.t.electricity, sections)
    }

    fn heat(&self, energy: &Energy) -> Value {
        let mut sections: Vec<Value> = (energy.heating_systems.iter())
            .map(|h| {
                section(vec![
                    json!({"type": "custom:multisite-heating-card", "system": h.id}),
                ])
            })
            .collect();
        let balances = HEAT_MEDIA
            .iter()
            .filter(|m| has_medium(energy, &[m]))
            .map(|m| balance_card(m));
        sections.push(section(balances.collect()));
        sections.extend(self.graphs(energy, &HEAT_MEDIA));
        view("waerme", self.t.heat, sections)
    }

    /// Native `statistics-graph`-Karten für die Leistungs- und Energiesensoren der Knoten dieser Medien.
    fn graphs(&self, energy: &Energy, media: &[&str]) -> Vec<Value> {
        let nodes = || {
            energy
                .nodes
                .iter()
                .filter(|n| media.contains(&n.medium.as_str()))
        };
        let power = unique(nodes().map(|n| &n.sensors.power));
        let meters = unique(nodes().flat_map(|n| [&n.sensors.energy_in, &n.sensors.energy_out]));
        let mut sections = Vec::new();
        if !power.is_empty() {
            sections.push(titled(self.t.power, vec![json!({"type": "statistics-graph", "entities": power,
                "stat_types": ["mean"], "chart_type": "line", "period": "5minute", "days_to_show": 1})]));
        }
        if !meters.is_empty() {
            sections.push(titled(self.t.energy, vec![json!({"type": "statistics-graph", "entities": meters,
                "stat_types": ["change"], "chart_type": "bar", "period": "day", "days_to_show": 30})]));
        }
        sections
    }
}

/// Ausschlussregeln der Gerätelisten: versteckt, deaktiviert, config/diagnostic, Label `hide_label` an der Entität.
fn shown(e: &EntityEntry, hide_label: &str) -> bool {
    !(e.hidden
        || e.disabled
        || matches!(e.entity_category.as_deref(), Some("config" | "diagnostic"))
        || e.labels.iter().any(|l| l == hide_label))
}

/// Nur Entitäten der Domains in `order`, sortiert nach deren Reihenfolge, dann Name (deutsch, `fold`); bei
/// Gleichstand der Originaltext, dann die Entitäts-ID.
fn sorted<'e, S: AsRef<str>>(
    entities: impl Iterator<Item = &'e EntityEntry>,
    order: &[S],
) -> Vec<&'e EntityEntry> {
    let mut keyed: Vec<_> = entities
        .filter_map(|e| {
            let rank = order.iter().position(|d| d.as_ref() == domain(e))?;
            let name = (e.name.as_deref())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| e.entity_id.split_once('.').map_or("", |(_, o)| o));
            Some(((rank, fold(name), name, e.entity_id.as_str()), e))
        })
        .collect();
    keyed.sort_by(|a, b| a.0.cmp(&b.0));
    keyed.into_iter().map(|(_, e)| e).collect()
}

/// Vergleichsschlüssel wie im deutschen Telefonbuch: ohne Groß/Klein, ä/ö/ü wie a/o/u, ß wie ss.
fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars().flat_map(char::to_lowercase) {
        match c {
            'ä' => out.push('a'),
            'ö' => out.push('o'),
            'ü' => out.push('u'),
            'ß' => out.push_str("ss"),
            c => out.push(c),
        }
    }
    out
}

fn domain(e: &EntityEntry) -> &str {
    e.entity_id.split_once('.').map_or("", |(d, _)| d)
}

/// Bedingung der Hinweis-Karte („offen“) je Domain aus `ALERT_DOMAINS`.
fn alert_condition(domain: &str) -> Value {
    match domain {
        "lock" => {
            json!({"condition": "state", "state": ["unlocked", "unlocking", "open", "opening", "jammed"]})
        }
        "cover" => json!({"condition": "state", "state": ["open", "opening"]}),
        // binary_sensor: das Register kennt keine device_class, darum prüft die Karte das Attribut
        _ => json!({"condition": "and", "conditions": [
            {"condition": "state", "attribute": "device_class", "state": ["door", "garage_door", "opening"]},
            {"condition": "state", "state": "on"}
        ]}),
    }
}

fn has_medium(energy: &Energy, media: &[&str]) -> bool {
    energy
        .nodes
        .iter()
        .any(|n| media.contains(&n.medium.as_str()))
}

fn unique<'s>(sensors: impl Iterator<Item = &'s Option<String>>) -> Vec<&'s str> {
    let mut out: Vec<&str> = Vec::new();
    for s in sensors.flatten().filter(|s| !s.is_empty()) {
        if !out.contains(&s.as_str()) {
            out.push(s);
        }
    }
    out
}

fn floor_path(site: &Site, floor: &str) -> String {
    format!("{}-{floor}", site.id)
}

fn view(path: &str, title: &str, sections: Vec<Value>) -> Value {
    json!({"type": "sections", "path": path, "title": title, "sections": sections})
}

fn section(cards: Vec<Value>) -> Value {
    json!({"type": "grid", "cards": cards})
}

fn titled(text: &str, cards: Vec<Value>) -> Value {
    let mut all = vec![heading(text, None, false)];
    all.extend(cards);
    section(all)
}

fn heading(text: &str, icon: Option<&str>, subtitle: bool) -> Value {
    let mut card = json!({"type": "heading", "heading": text});
    if let Some(icon) = icon {
        card["icon"] = json!(icon);
    }
    if subtitle {
        card["heading_style"] = json!("subtitle");
    }
    card
}

fn tile(e: &EntityEntry) -> Value {
    json!({"type": "tile", "entity": e.entity_id})
}

/// Sichtbarkeit einer Karte auf diese Benutzer beschränken (leer = alle).
fn visible_to(mut card: Value, users: &[String]) -> Value {
    if !users.is_empty() {
        card["visibility"] = json!([{"condition": "user", "users": users}]);
    }
    card
}

fn balance_card(medium: &str) -> Value {
    json!({"type": "custom:multisite-energy-balance-card", "medium": medium})
}
