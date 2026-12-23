//! Datenmodell `SitesConfig` (Store `multisite_panel.sites`, Version 1), siehe docs/architektur.md 2.1.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct SitesConfig {
    #[serde(default)]
    pub sites: Vec<Site>,
    #[serde(default)]
    pub general: General,
    /// Dashboards, die die Strategie erzeugt; nach `normalize` mindestens eines. Das erste gilt auch für
    /// Dashboards ohne `dashboard:` in der Strategie.
    #[serde(default)]
    pub dashboards: Vec<Dashboard>,
    /// Unbekannte Schlüssel bleiben erhalten
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SiteMode {
    #[default]
    Floors,
    Direct,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Site {
    /// fehlt sie, meldet `normalize` den Fehler (statt eines JSON-Fehlers ohne Pfad)
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "default_icon")]
    pub icon: String,
    #[serde(default)]
    pub image: Option<String>,
    #[serde(default)]
    pub mode: SiteMode,
    /// floor_ids in Anzeigereihenfolge
    #[serde(default)]
    pub floors: Vec<String>,
    /// Bereiche ohne Etage („Außen“); bei `direct` alle Bereiche des Standorts
    #[serde(default)]
    pub areas: Vec<String>,
    #[serde(default = "default_areas_title")]
    pub areas_title: String,
    /// Label für die Sektion „Wichtig“; `None` = keine Sektion
    #[serde(default = "default_important_label")]
    pub important_label: Option<String>,
    /// leer = alle Benutzer, sonst user_ids (Sichtfilter)
    #[serde(default)]
    pub users: Vec<String>,
    #[serde(default)]
    pub energy_node: Option<String>,
    /// Unbekannte Schlüssel bleiben erhalten
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct General {
    #[serde(default)]
    pub weather: Option<String>,
    #[serde(default)]
    pub outdoor_temperature: Option<String>,
    #[serde(default = "default_hide_label")]
    pub hide_label: String,
    #[serde(default = "default_important")]
    pub favorite_label: String,
    #[serde(default = "default_domains")]
    pub domains: Vec<String>,
    /// Panik-Knopf der Startseite: `PANIC_ACTIONS` und Skripte (`script.…`)
    #[serde(default = "default_panic")]
    pub panic: Vec<String>,
    /// Knopf „Alles aus“ der Startseite: `OFF_ACTIONS` und Skripte
    #[serde(default = "default_all_off")]
    pub all_off: Vec<String>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

impl Default for General {
    fn default() -> Self {
        Self {
            weather: None,
            outdoor_temperature: None,
            hide_label: default_hide_label(),
            favorite_label: default_important(),
            domains: default_domains(),
            panic: default_panic(),
            all_off: default_all_off(),
            extra: Map::new(),
        }
    }
}

/// Ein Dashboard mit getrennter Handy- und PC-Version.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Dashboard {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "default_icon")]
    pub icon: String,
    #[serde(default)]
    pub phone: Profile,
    #[serde(default)]
    pub desktop: Profile,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

impl Default for Dashboard {
    fn default() -> Self {
        Self {
            id: "zuhause".into(),
            name: "Zuhause".into(),
            icon: default_icon(),
            phone: Profile::default(),
            desktop: Profile::default(),
            extra: Map::new(),
        }
    }
}

/// Was ein Dashboard auf einem Gerät zeigt.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    /// Seiten in Reihenfolge (Leiste unten bzw. Reiter oben), die erste öffnet sich: `PAGES` oder Standort-IDs
    #[serde(default = "default_pages")]
    pub pages: Vec<String>,
    /// Standort-IDs, die das Dashboard zeigt; leer = alle
    #[serde(default)]
    pub sites: Vec<String>,
    /// Abschnitte der Startseite in Reihenfolge: `START_BLOCKS`
    #[serde(default = "default_start")]
    pub start: Vec<String>,
    /// Leiste unten (braucht navbar-card)
    #[serde(default = "default_true")]
    pub bar: bool,
    /// Beschriftung unter den Symbolen der Leiste
    #[serde(default)]
    pub labels: bool,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            pages: default_pages(),
            sites: Vec::new(),
            start: default_start(),
            bar: true,
            labels: false,
            extra: Map::new(),
        }
    }
}

/// Feste Seiten (= View-Pfade); dazu kommen die Standorte mit ihrer ID.
pub const PAGES: [&str; 6] = [
    "start",
    "orte",
    "alle-lichter",
    "alle-zugaenge",
    "strom",
    "waerme",
];
pub const START_BLOCKS: [&str; 11] = [
    "greeting",
    "weather",
    "sites",
    "favorites",
    "alerts",
    "outdoor",
    "panic",
    "all_off",
    "electricity",
    "heat",
    "plans",
];
pub const PANIC_ACTIONS: [&str; 4] = ["lights_on", "sirens_on", "covers_open", "locks_lock"];
pub const OFF_ACTIONS: [&str; 5] = [
    "lights_off",
    "switches_off",
    "fans_off",
    "media_off",
    "sirens_off",
];

fn strings(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| (*s).to_string()).collect()
}

pub fn default_pages() -> Vec<String> {
    strings(&["start", "orte", "strom", "waerme"])
}

fn default_start() -> Vec<String> {
    strings(&START_BLOCKS[..5])
}

fn default_panic() -> Vec<String> {
    strings(&PANIC_ACTIONS[..1])
}

fn default_all_off() -> Vec<String> {
    strings(&OFF_ACTIONS[..1])
}

fn default_true() -> bool {
    true
}

pub fn default_icon() -> String {
    "mdi:home".into()
}

pub fn default_areas_title() -> String {
    "Außen".into()
}

fn default_important_label() -> Option<String> {
    Some(default_important())
}

fn default_important() -> String {
    "favorit".into()
}

pub fn default_hide_label() -> String {
    "ausblenden".into()
}

/// Domains, deren Entitäten im Dashboard erscheinen (Reihenfolge = Sortierung).
pub const DEFAULT_DOMAINS: [&str; 12] = [
    "light",
    "switch",
    "cover",
    "climate",
    "fan",
    "lock",
    "valve",
    "media_player",
    "scene",
    "script",
    "button",
    "input_boolean",
];

pub fn default_domains() -> Vec<String> {
    strings(&DEFAULT_DOMAINS)
}
