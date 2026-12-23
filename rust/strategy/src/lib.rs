//! Dashboard-Strategie `custom:multisite`: erzeugt aus Standorten und HA-Registern die Lovelace-Konfiguration.
//!
//! Läuft im Browser (WASM): `api::strategy_generate(StrategyInput)` → `{"views": [...]}`. Vertrag:
//! docs/architektur.md 2.1, Kartenformate und Festlegungen: docs/dashboard.md.

pub mod api;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, BTreeSet};

use msp_sites::model::{Profile, Site, SiteMode, SitesConfig};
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
    /// ID aus `config.dashboards`; fehlt sie, gilt das erste
    #[serde(default)]
    pub dashboard: Option<String>,
    /// Handy- oder PC-Version des Dashboards
    #[serde(default)]
    pub device: Device,
    /// Lagepläne (`plans` aus `config/subscribe`); je Plan eine Karte im View seines Standorts bzw. seiner Etage
    #[serde(default)]
    pub plans: Vec<Plan>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    Phone,
    #[default]
    Desktop,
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

impl Energy {
    /// Heizanlagen, deren Kessel nicht ausgeblendet ist
    fn shown_systems(&self) -> impl Iterator<Item = &HeatingSystem> {
        (self.heating_systems.iter()).filter(|h| self.nodes.iter().any(|n| n.id == h.node))
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct EnergyNode {
    pub id: String,
    pub medium: String,
    /// eingerichtet, aber nicht zur Anzeige
    pub hidden: bool,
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
    pub name: String,
    pub node: String,
    pub template: String,
    pub mapping: BTreeMap<String, String>,
    pub circuits: Vec<HeatingCircuit>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct HeatingCircuit {
    pub mapping: BTreeMap<String, String>,
}

/// navbar-card als schwebende, durchscheinende Leiste: flach, rund, die offene Seite als farbige Pille.
/// Der Home-Strich des iPhones braucht nur die unteren 26 der 34 px Rand, die es meldet.
const NAVBAR_STYLES: &str = "\
.navbar .navbar-card {
  box-sizing: border-box;
  padding: 6px !important;
  gap: 2px;
  border-radius: 24px !important;
  background: color-mix(in srgb, var(--card-background-color) 82%, transparent);
  -webkit-backdrop-filter: saturate(1.8) blur(20px);
  backdrop-filter: saturate(1.8) blur(20px);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 8%, transparent), 0 2px 12px rgba(0, 0, 0, 0.22) !important;
}
.navbar.mobile .navbar-card {
  width: calc(100% - 56px) !important;
  max-width: 440px;
  margin-bottom: max(10px, calc(var(--safe-area-inset-bottom, 0px) - 8px)) !important;
}
.navbar .route, .navbar .button { height: 40px; border-radius: 18px; }
.navbar .button { max-width: 72px; }
.navbar .route:has(.label) .button { height: 26px; border-radius: 13px; }
.navbar .label { flex: none; font-size: 10px; line-height: 14px; color: var(--secondary-text-color); }
.navbar .label.active { color: var(--primary-color); }
";

/// Überschriften; Namen von Standorten, Etagen und Bereichen kommen aus der Konfiguration bzw. aus HA.
struct Texts {
    start: &'static str,
    places: &'static str,
    electricity: &'static str,
    heat: &'static str,
    lights: &'static str,
    access: &'static str,
    welcome: &'static str,
    menu: &'static str,
    sites: &'static str,
    favorites: &'static str,
    alerts: &'static str,
    important: &'static str,
    floors: &'static str,
    power: &'static str,
    energy: &'static str,
    temperatures: &'static str,
    running: &'static str,
    plan: &'static str,
    outdoor: &'static str,
    /// Start-View ohne Standorte, für Admins mit dem Namen des Panels in der Seitenleiste (const.py)
    no_sites_admin: &'static str,
    no_sites: &'static str,
}

const DE: Texts = Texts {
    start: "Start",
    places: "Orte",
    electricity: "Strom",
    heat: "Wärme",
    lights: "Licht",
    access: "Zugang",
    welcome: "Hallo {{ user }}",
    menu: "Menü",
    sites: "Standorte",
    favorites: "Favoriten",
    alerts: "Hinweise",
    important: "Wichtig",
    floors: "Gebäude und Etagen",
    power: "Leistung",
    energy: "Energie",
    temperatures: "Temperaturen",
    running: "Laufzeiten",
    plan: "Lageplan",
    outdoor: "Außentemperatur",
    no_sites_admin: "Noch keine Standorte eingerichtet – Einrichtung über **Multi-Site** in der Seitenleiste.",
    no_sites: "Hier gibt es noch nichts zu sehen. Ein Administrator muss zuerst Standorte einrichten.",
};

const EN: Texts = Texts {
    start: "Home",
    places: "Places",
    electricity: "Electricity",
    heat: "Heat",
    lights: "Lights",
    access: "Access",
    welcome: "Hello {{ user }}",
    menu: "Menu",
    sites: "Sites",
    favorites: "Favorites",
    alerts: "Alerts",
    important: "Important",
    floors: "Buildings and floors",
    power: "Power",
    energy: "Energy",
    temperatures: "Temperatures",
    running: "Running times",
    plan: "Floor plan",
    outdoor: "Outdoor temperature",
    no_sites_admin: "No sites set up yet – set them up via **Multi-Site** in the sidebar.",
    no_sites: "There is nothing to see here yet. An administrator has to set up sites first.",
};

const ELECTRICITY: &str = "electricity";
/// Medien des Views `waerme`: Wärme und Brennstoffe
const HEAT_MEDIA: [&str; 4] = ["heat", "gas", "oil", "wood"];
/// Geräteklassen von Abdeckungen und Sensoren, die auf die Seite „Zugang“ gehören (Rollos nicht)
const ACCESS_CLASSES: [&str; 5] = ["door", "garage", "garage_door", "gate", "opening"];
/// Domains der Hinweise auf der Startseite (offene Türen, Tore, Schlösser, Abdeckungen)
const ALERT_DOMAINS: [&str; 3] = ["lock", "cover", "binary_sensor"];
/// Rollläden und Verwandte: nur sie öffnet der Panik-Knopf, keine Tore und Türen
const BLIND_CLASSES: [&str; 4] = ["blind", "curtain", "shade", "shutter"];

/// Erzeugt die Lovelace-Dashboard-Konfiguration `{"views": [...]}`.
pub fn generate(input: &StrategyInput) -> Value {
    if let Some(energy) = &input.energy
        && energy.nodes.iter().any(|n| n.hidden)
    {
        let mut input = input.clone();
        let mut energy = energy.clone();
        // die Heizanlagen bleiben (`heating_devices`); gezeigt werden nur die mit Knoten (`Energy::shown_systems`)
        energy.nodes.retain(|n| !n.hidden);
        input.energy = Some(energy);
        return generate(&input);
    }
    // Entwürfe (aus 0.4 `entwurf`) zeigt nur das Einrichtungs-Panel, wie in 0.4
    let is_draft = |s: &Site| s.extra.get("draft") == Some(&Value::Bool(true));
    if input.config.sites.iter().any(is_draft) {
        let mut drafts = input.config.clone();
        drafts.sites.retain(is_draft);
        let mut input = input.clone();
        input.config.sites.retain(|s| !is_draft(s));
        let mut out = Gen::new(&input);
        out.drafts = (resolve(&drafts, &input.registry).into_values())
            .flat_map(|r| r.areas)
            .collect();
        return out.dashboard();
    }
    Gen::new(input).dashboard()
}

struct Gen<'a> {
    input: &'a StrategyInput,
    /// Handy- bzw. PC-Version des gewählten Dashboards
    profile: Profile,
    t: &'static Texts,
    resolved: BTreeMap<String, Resolved>,
    /// Bereiche der Entwürfe: gehören nicht auf ein Dashboard mit ausgewählten Standorten
    drafts: BTreeSet<String>,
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
        // Gelöschtes Dashboard, das in HA noch steht: alles zeigen wie ohne Einstellungen
        let dashboards = &input.config.dashboards;
        let profile = match &input.dashboard {
            Some(id) => dashboards.iter().find(|d| &d.id == id),
            None => dashboards.first(),
        }
        .map(|d| match input.device {
            Device::Phone => d.phone.clone(),
            Device::Desktop => d.desktop.clone(),
        })
        .unwrap_or_default();
        Self {
            input,
            profile,
            t: if english { &EN } else { &DE },
            resolved: resolve(&input.config, registry),
            drafts: BTreeSet::new(),
            listed: sorted(shown, &general.domains)
                .into_iter()
                .map(|e| (e, registry.entity_area(e)))
                .collect(),
        }
    }

    /// Der Teil der Energie, wenn es dafür einen View gibt
    fn energy(&self, media: &[&str]) -> Option<&'a Energy> {
        (self.input.energy.as_ref()).filter(|e| self.input.options.energy && has_medium(e, media))
    }

    fn site(&self, id: &str) -> Option<&'a Site> {
        self.input.config.sites.iter().find(|s| s.id == id)
    }

    /// Zeigt dieses Dashboard den Standort? Ohne Auswahl alle.
    fn shows(&self, site: &str) -> bool {
        self.profile.sites.is_empty() || self.profile.sites.iter().any(|s| s == site)
    }

    /// Darf der Benutzer den Standort sehen? Seiten ohne Standort sind für alle.
    fn allowed(&self, page: &str) -> bool {
        let user = &self.input.user.id;
        (self.site(page)).is_none_or(|s| s.users.is_empty() || s.users.contains(user))
    }

    /// Sieht der Benutzer eine davon (Karten oder Sektionen aus `visible_to`)?
    fn any_visible(&self, items: &[Value]) -> bool {
        let user = json!(self.input.user.id);
        items.iter().any(|c| {
            (c["visibility"][0]["users"].as_array()).is_none_or(|users| users.contains(&user))
        })
    }

    /// Views, Name und Symbol einer Seite; None, wenn es dafür nichts zu zeigen gibt.
    fn page(&self, id: &str) -> Option<(Vec<Value>, &'a str, &'a str)> {
        let t = self.t;
        Some(match id {
            "start" => (vec![self.start()], t.start, "mdi:home"),
            "orte" => (
                vec![view(id, t.places, vec![section(self.site_cards())])],
                t.places,
                "mdi:map-marker-multiple",
            ),
            "alle-lichter" => {
                let lights = self.rooms(id, t.lights, &["light"], |_| true)?;
                (vec![lights], t.lights, "mdi:lightbulb")
            }
            "alle-zugaenge" => {
                let access = self.rooms(id, t.access, &ALERT_DOMAINS, |e| {
                    domain(e) == "lock"
                        || (e.device_class.as_deref()).is_some_and(|c| ACCESS_CLASSES.contains(&c))
                })?;
                (vec![access], t.access, "mdi:door-closed-lock")
            }
            "strom" => (
                vec![self.electricity(self.energy(&[ELECTRICITY])?)],
                t.electricity,
                "mdi:flash",
            ),
            "waerme" => (
                vec![self.heat(self.energy(&HEAT_MEDIA)?)],
                t.heat,
                "mdi:fire",
            ),
            _ => {
                let site = self.site(id)?;
                let name = if site.name.is_empty() {
                    &site.id
                } else {
                    &site.name
                };
                (self.site_views(site), name, &site.icon)
            }
        })
    }

    fn dashboard(&self) -> Value {
        let sites = || self.input.config.sites.iter().map(|s| s.id.as_str());
        // Jede Seite einmal erzeugen: gewünschte, feste und alle Standorte
        let mut built: BTreeMap<&str, _> = (self.profile.pages.iter().map(String::as_str))
            .chain(["start", "orte", "strom", "waerme"])
            .chain(sites())
            .filter_map(|id| Some((id, self.page(id)?)))
            .collect();
        let mut pages: Vec<&str> = (self.profile.pages.iter().map(String::as_str))
            .filter(|id| built.contains_key(id))
            .collect();
        // Ohne sichtbaren View bleibt das Dashboard in HA leer (hui-root stürzt ab)
        if !pages.iter().any(|id| self.allowed(id)) {
            pages.push("start");
        }
        let routes: Vec<Value> = (pages.iter())
            .filter(|id| self.allowed(id))
            .map(|id| json!({"url": id, "label": built[id].1, "icon": built[id].2}))
            .collect();
        // Standorte stehen auch ohne Eintrag als Reiter da, hinter „Orte“
        let at = (pages.iter().position(|p| *p == "orte")).map_or(pages.len(), |k| k + 1);
        let tabs: Vec<&str> = sites()
            .filter(|id| self.shows(id) && !pages.contains(id))
            .collect();
        pages.splice(at..at, tabs);
        let mut views: Vec<Value> = (pages.iter())
            .filter_map(|id| built.remove(id))
            .flat_map(|(views, ..)| views)
            .collect();
        // Der Rest bleibt erreichbar (Verweise, Vorschau der Einrichtung), aber ohne Reiter
        for mut view in built.into_values().flat_map(|(views, ..)| views) {
            view["visible"] = json!(false);
            views.push(view);
        }
        if self.input.options.navbar && self.profile.bar {
            // Am Handy fehlen die Reiter: was nicht in der Leiste steht, bekommt den Zurück-Pfeil von HA. Der geht im
            // Verlauf zurück; `back_path` ersetzte den Eintrag nur und führte vom Standort noch einmal zum Standort.
            if self.input.device == Device::Phone {
                for view in &mut views {
                    if !routes.iter().any(|r| r["url"] == view["path"]) {
                        view["subview"] = json!(true);
                        view.as_object_mut().expect("Objekt").remove("back_path");
                    }
                }
            }
            self.add_navbar(&mut views, routes);
        }
        json!({ "views": views })
    }

    /// Hängt an jeden View die navbar-card. Routen relativ zum Dashboard: navbar-card ≥ 1.8 vergleicht sie mit dem
    /// Ende des Pfads.
    fn add_navbar(&self, views: &mut [Value], mut routes: Vec<Value>) {
        // Am Handy ist die Kopfleiste mit dem Menü-Knopf weg (header-card); am PC ist die Seitenleiste da
        routes.push(
            json!({"label": self.t.menu, "icon": "mdi:dots-horizontal", "tap_action": {"action": "toggle-menu"},
                   "hidden": "[[[ return navbar.isDesktop; ]]]"}),
        );
        // safe_area setzt die Klasse, auf die navbar-card den Abstand zum Home-Strich des iPhones stützt
        let labels = self.profile.labels;
        let navbar = json!({"type": "custom:navbar-card", "routes": routes, "styles": NAVBAR_STYLES,
                            "mobile": {"mode": "floating", "safe_area": true, "show_labels": labels},
                            "desktop": {"show_labels": labels},
                            "layout": {"auto_padding": {"mobile_px": 64}}});
        for view in views {
            let mut cards = vec![navbar.clone()];
            // Subviews behalten die Kopfleiste: dort sitzt der Zurück-Pfeil
            if view["subview"] != json!(true) {
                cards.push(json!({"type": "custom:multisite-header-card"}));
                if self
                    .site(view["path"].as_str().unwrap_or_default())
                    .is_some()
                {
                    view["header"] = json!({"card": heading(view["title"].as_str().unwrap_or_default(), None, false)});
                }
            }
            view["sections"]
                .as_array_mut()
                .expect("jeder View hat Sektionen")
                .push(section(cards));
        }
    }

    fn start(&self) -> Value {
        let blocks = &self.profile.start;
        let mut sections: Vec<Value> = Vec::new();
        let mut row = false;
        for block in blocks {
            // Knöpfe und Außentemperatur hintereinander teilen sich eine Sektion und stehen nebeneinander
            if let Some(card) = self.button(block) {
                match sections.last_mut().filter(|_| row) {
                    Some(last) => last["cards"].as_array_mut().expect("Karten").push(card),
                    None => sections.push(section(vec![card])),
                }
                row = true;
            } else {
                let found = self.start_block(block);
                row &= found.is_empty();
                sections.extend(found);
            }
        }
        let mut start = view("start", self.t.start, sections);
        if blocks.iter().any(|b| b == "greeting") {
            start["header"] = json!({"card": {"type": "markdown", "text_only": true, "content": format!("## {}", self.t.welcome)}});
        }
        start
    }

    /// Kleiner Abschnitt der Startseite: eine Karte in halber Breite
    fn button(&self, block: &str) -> Option<Value> {
        let general = &self.input.config.general;
        let (kind, options) = match block {
            "outdoor" => {
                let entity = general
                    .outdoor_temperature
                    .as_ref()
                    .filter(|e| !e.is_empty())?;
                return Some(json!({"type": "tile", "entity": entity, "name": self.t.outdoor}));
            }
            "panic" => ("panic", &general.panic),
            "all_off" => ("all_off", &general.all_off),
            _ => return None,
        };
        let calls: Vec<Value> = options.iter().filter_map(|o| self.call(o)).collect();
        (!calls.is_empty())
            .then(|| json!({"type": "custom:multisite-action-card", "kind": kind, "calls": calls}))
    }

    /// Aktion eines Knopfs mit ihren Entitäten: die der gezeigten Standorte, die der Benutzer sehen darf. Zeigt das
    /// Dashboard alle Standorte, kommt dazu, was keinen Raum hat; Schalter nicht, dort hängt oft Technik dran.
    fn call(&self, option: &str) -> Option<Value> {
        let (action, domain) = match option {
            "lights_on" => ("light.turn_on", "light"),
            "sirens_on" => ("siren.turn_on", "siren"),
            "covers_open" => ("cover.open_cover", "cover"),
            "locks_lock" => ("lock.lock", "lock"),
            "lights_off" => ("light.turn_off", "light"),
            "switches_off" => ("switch.turn_off", "switch"),
            "fans_off" => ("fan.turn_off", "fan"),
            "media_off" => ("media_player.turn_off", "media_player"),
            "sirens_off" => ("siren.turn_off", "siren"),
            script => {
                let entities = &self.input.registry.entities;
                let found =
                    script.starts_with("script.") && entities.iter().any(|e| e.entity_id == script);
                return found.then(|| json!({"action": "script.turn_on", "entity_id": [script]}));
            }
        };
        let user = &self.input.user.id;
        let loose = self.profile.sites.is_empty() && domain != "switch";
        let heating = self.heating_parts();
        let entities: Vec<&str> = (self.of_domains(&[domain]).into_iter())
            .filter(|e| {
                let area = self.input.registry.entity_area(e);
                let sites = area.map_or(Vec::new(), |a| self.sites_of(a));
                let users = self.users_of(area);
                (loose || sites.iter().any(|s| self.shows(&s.id)))
                    && (users.is_empty() || users.contains(user))
                    && !(domain == "switch"
                        && (heating.contains(e.entity_id.as_str())
                            || (e.device_id.as_deref()).is_some_and(|d| heating.contains(d))))
                    && (domain != "cover"
                        || (e.device_class.as_deref()).is_some_and(|c| BLIND_CLASSES.contains(&c)))
            })
            .map(|e| e.entity_id.as_str())
            .collect();
        (!entities.is_empty()).then(|| json!({"action": action, "entity_id": entities}))
    }

    /// Entitäten und Geräte der Heizanlagen, auch der ausgeblendeten: „Alles aus“ schaltet dort weder Pumpen noch
    /// Heizbetrieb ab. Bei EMS-ESP gehören alle Geräte am Gateway dazu, auch Module ohne zugeordneten Wert; das Gateway
    /// ist das mit den meisten zugeordneten Werten (wie `emsEntities` der Karte), ein fremder Fühler zählt nicht.
    fn heating_parts(&self) -> BTreeSet<&'a str> {
        let registry = &self.input.registry;
        let mut out = BTreeSet::new();
        for h in (self.input.energy.iter()).flat_map(|e| &e.heating_systems) {
            let ids: BTreeSet<&str> = (h.mapping.values())
                .chain(h.circuits.iter().flat_map(|c| c.mapping.values()))
                .map(String::as_str)
                .collect();
            let devices: Vec<&str> = (registry.entities.iter())
                .filter(|e| ids.contains(e.entity_id.as_str()))
                .filter_map(|e| e.device_id.as_deref())
                .collect();
            if h.template == "ems_esp" {
                let hub = |id: &'a str| {
                    (registry.device(id).and_then(|d| d.via_device_id.as_deref())).unwrap_or(id)
                };
                let mut count: BTreeMap<&str, usize> = BTreeMap::new();
                for id in &devices {
                    *count.entry(hub(id)).or_default() += 1;
                }
                let most = count.values().max().copied();
                out.extend(
                    (registry.devices.iter())
                        .map(|d| d.id.as_str())
                        .filter(|id| count.get(hub(id)).is_some_and(|n| Some(*n) == most)),
                );
            }
            out.extend(ids);
            out.extend(devices);
        }
        out
    }

    /// Standorte, zu denen ein Bereich gehört
    fn sites_of(&self, area: &str) -> Vec<&'a Site> {
        (self.input.config.sites.iter())
            .filter(|s| {
                (self.resolved.get(&s.id)).is_some_and(|r| r.areas.iter().any(|a| a == area))
            })
            .collect()
    }

    /// Sektionen eines Abschnitts der Startseite (`msp_sites::model::START_BLOCKS`)
    fn start_block(&self, block: &str) -> Vec<Value> {
        let t = self.t;
        let general = &self.input.config.general;
        // sonst stünde die Überschrift allein da
        let one = |cards: Vec<Value>, title: &str| match self.any_visible(&cards) {
            true => vec![titled(title, cards)],
            false => Vec::new(),
        };
        match block {
            "weather" => (general.weather.iter())
                .filter(|w| !w.is_empty())
                .map(|w| {
                    section(vec![
                        json!({"type": "weather-forecast", "entity": w, "forecast_type": "daily"}),
                    ])
                })
                .collect(),
            "sites" if self.input.config.sites.is_empty() => {
                let text = if self.input.user.is_admin {
                    t.no_sites_admin
                } else {
                    t.no_sites
                };
                vec![section(vec![json!({"type": "markdown", "content": text})])]
            }
            "sites" => one(self.site_cards(), t.sites),
            "favorites" => {
                let favorites = (self.listed.iter())
                    .filter(|(e, area)| {
                        e.labels.contains(&general.favorite_label) && self.in_scope(*area)
                    })
                    .map(|(e, area)| visible_to(tile(e), &self.users_of(*area)));
                one(favorites.collect(), t.favorites)
            }
            "alerts" => self.alerts(),
            "electricity" => (self.energy(&[ELECTRICITY]).iter())
                .map(|_| {
                    section(vec![
                        json!({"type": "custom:multisite-energy-flow-card", "medium": ELECTRICITY}),
                    ])
                })
                .collect(),
            "heat" => (self.energy(&HEAT_MEDIA).iter())
                .flat_map(|e| heating_sections(e))
                .collect(),
            "plans" => {
                let plans = (self.input.plans.iter()).filter(|p| {
                    drawable(p)
                        && (p.site.as_deref())
                            .is_some_and(|s| self.site(s).is_some() && self.shows(s))
                });
                let cards = plans.map(|p| {
                    let users = p.site.as_deref().and_then(|s| self.site(s));
                    visible_to(plan_card(p), users.map_or(&[], |s| &s.users))
                });
                one(cards.collect(), t.plan)
            }
            _ => Vec::new(),
        }
    }

    fn alerts(&self) -> Vec<Value> {
        let t = self.t;
        let registry = &self.input.registry;
        let alerts: Vec<Value> = self
            .of_domains(&ALERT_DOMAINS)
            .into_iter()
            .filter(|e| self.in_scope(registry.entity_area(e)))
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
        if hints.is_empty() {
            return Vec::new();
        }
        vec![section(hints)]
    }

    /// Angezeigte Entitäten dieser Domains, sortiert
    fn of_domains(&self, domains: &[&str]) -> Vec<&'a EntityEntry> {
        let hide = &self.input.config.general.hide_label;
        sorted(
            (self.input.registry.entities.iter()).filter(|e| shown(e, hide)),
            domains,
        )
    }

    /// View über alle Standorte des Dashboards: je Standort eine Sektion, darin je Raum die passenden Geräte.
    fn rooms(
        &self,
        path: &str,
        title: &str,
        domains: &[&str],
        fits: impl Fn(&EntityEntry) -> bool,
    ) -> Option<Value> {
        let registry = &self.input.registry;
        let entities: Vec<(&EntityEntry, Option<&str>)> = (self.of_domains(domains).into_iter())
            .filter(|e| fits(e))
            .map(|e| (e, registry.entity_area(e)))
            .collect();
        let sections: Vec<Value> = (self.input.config.sites.iter())
            .filter(|s| self.shows(&s.id))
            .filter_map(|s| {
                let mut cards: Vec<Value> = (self.resolved.get(&s.id)?.areas.iter())
                    .flat_map(|a| self.area_cards(&entities, a, true, Vec::new()))
                    .collect();
                if cards.is_empty() {
                    return None;
                }
                cards.insert(0, heading(&s.name, Some(&s.icon), false));
                Some(visible_to(section(cards), &s.users))
            })
            .collect();
        self.any_visible(&sections)
            .then(|| view(path, title, sections))
    }

    fn site_cards(&self) -> Vec<Value> {
        (self.input.config.sites.iter())
            .filter(|s| self.shows(&s.id))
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
            .filter(|p| p.site.as_ref() == Some(&site.id) && drawable(p))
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
                    .flat_map(|a| self.area_cards(&self.listed, a, true, self.badges(a)))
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
            .map(|(p, _)| plan_card(p))
            .collect();
        (!cards.is_empty()).then(|| titled(self.t.plan, cards))
    }

    /// Temperatur und Luftfeuchte eines Bereichs für seine Überschrift: der in HA beim Bereich gewählte Sensor, sonst
    /// der einzige passende im Raum. Farben wie in HAs Bereichs-Ansicht.
    fn badges(&self, area_id: &str) -> Vec<Value> {
        let registry = &self.input.registry;
        let area = registry.areas.iter().find(|a| a.area_id == area_id);
        let chosen = |id: Option<&'a String>| {
            id.filter(|id| registry.entities.iter().any(|e| &e.entity_id == *id))
        };
        let hide = &self.input.config.general.hide_label;
        [
            (
                "temperature",
                area.and_then(|a| chosen(a.temperature_entity_id.as_ref())),
                "red",
            ),
            (
                "humidity",
                area.and_then(|a| chosen(a.humidity_entity_id.as_ref())),
                "indigo",
            ),
        ]
        .into_iter()
        .filter_map(|(class, chosen, color)| {
            let entity = chosen.or_else(|| {
                let mut found = registry.entities.iter().filter(|e| {
                    domain(e) == "sensor"
                        && e.device_class.as_deref() == Some(class)
                        && shown(e, hide)
                        && registry.entity_area(e) == Some(area_id)
                });
                let only = found.next()?;
                found.next().is_none().then_some(&only.entity_id)
            })?;
            Some(json!({"type": "entity", "entity": entity, "color": color}))
        })
        .collect()
    }

    /// Überschrift (Bereichsname) und Tiles eines Bereichs; leer, wenn er weder Entitäten noch `badges` hat.
    fn area_cards(
        &self,
        entities: &[(&EntityEntry, Option<&str>)],
        area_id: &str,
        subtitle: bool,
        badges: Vec<Value>,
    ) -> Vec<Value> {
        let tiles: Vec<Value> = (entities.iter())
            .filter(|(_, a)| *a == Some(area_id))
            .map(|(e, _)| tile(e))
            .collect();
        if tiles.is_empty() && badges.is_empty() {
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
        if !badges.is_empty() {
            cards[0]["badges"] = json!(badges);
        }
        cards.extend(tiles);
        cards
    }

    fn area_section(&self, area_id: &str) -> Option<Value> {
        let cards = self.area_cards(&self.listed, area_id, false, self.badges(area_id));
        (!cards.is_empty()).then(|| section(cards))
    }

    /// Gehört der Bereich zu einem Standort dieses Dashboards (oder zu gar keinem)?
    fn in_scope(&self, area: Option<&str>) -> bool {
        let Some(area) = area else { return true };
        let sites = self.sites_of(area);
        if sites.is_empty() {
            return self.profile.sites.is_empty() || !self.drafts.contains(area);
        }
        sites.iter().any(|s| self.shows(&s.id))
    }

    /// Benutzer, die einen Bereich sehen dürfen; leer = alle (Bereich ohne Standort oder in einem
    /// Standort ohne Einschränkung).
    fn users_of(&self, area: Option<&str>) -> Vec<String> {
        let mut users: Vec<String> = Vec::new();
        let Some(area) = area else { return users };
        for site in self.sites_of(area) {
            if site.users.is_empty() {
                return Vec::new();
            }
            for user in &site.users {
                if !users.contains(user) {
                    users.push(user.clone());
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
        let mut sections = heating_sections(energy);
        let balances = HEAT_MEDIA
            .iter()
            .filter(|m| has_medium(energy, &[m]))
            .map(|m| balance_card(m));
        sections.push(section(balances.collect()));
        sections.extend((energy.shown_systems()).flat_map(|h| self.heating_graphs(h)));
        sections.extend(self.graphs(energy, &HEAT_MEDIA));
        view("waerme", self.t.heat, sections)
    }

    /// Verlauf einer Heizanlage: ihre Temperaturen (auch Kachelofen und Puffer) und wann Brenner und Pumpen liefen
    fn heating_graphs(&self, h: &HeatingSystem) -> Option<Value> {
        let values = || {
            (h.mapping.iter())
                .chain(h.circuits.iter().flat_map(|c| &c.mapping))
                .map(|(key, id)| (key.as_str(), id.as_str()))
        };
        let pick = |domains: &[&str], wanted: &dyn Fn(&str) -> bool| {
            let mut ids: Vec<&str> = Vec::new();
            for (key, id) in values() {
                let fits = (id.split_once('.')).is_some_and(|(d, _)| domains.contains(&d));
                if fits && wanted(key) && !ids.contains(&id) {
                    ids.push(id);
                }
            }
            ids
        };
        let temperatures = pick(&["sensor"], &|k| {
            k.ends_with("temp") || k.starts_with("source.buffer_")
        });
        // keine Schalter: Antippen des Namens öffnet in dieser HA-Karte den Dialog zum Umschalten, am Schloss der
        // Heizungskarte vorbei
        let running = pick(&["binary_sensor"], &|k| {
            k.ends_with("burner") || k.ends_with("pump")
        });
        let mut cards = Vec::new();
        if !temperatures.is_empty() {
            cards.push(json!({"type": "statistics-graph", "title": self.t.temperatures, "entities": temperatures,
                "stat_types": ["mean"], "chart_type": "line", "period": "hour", "days_to_show": 7}));
        }
        if !running.is_empty() {
            cards.push(json!({"type": "history-graph", "title": self.t.running, "entities": running, "hours_to_show": 24}));
        }
        let name = if h.name.is_empty() { &h.id } else { &h.name };
        (!cards.is_empty()).then(|| titled(name, cards))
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

/// Je Heizanlage eine Sektion mit ihrer Karte
fn heating_sections(energy: &Energy) -> Vec<Value> {
    (energy.shown_systems())
        .map(|h| {
            section(vec![
                json!({"type": "custom:multisite-heating-card", "system": h.id}),
            ])
        })
        .collect()
}

/// Lageplan mit Bild und kein Entwurf
fn drawable(plan: &Plan) -> bool {
    plan.image.is_some() && plan.extra.get("draft") != Some(&Value::Bool(true))
}

fn plan_card(plan: &Plan) -> Value {
    json!({"type": "custom:multisite-plan-card", "plan": plan.id})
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
