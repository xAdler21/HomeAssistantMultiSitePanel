//! Datenmodell `SitesConfig` (Store `multisite_panel.sites`, Version 1), siehe docs/architektur.md 2.1.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct SitesConfig {
    #[serde(default)]
    pub sites: Vec<Site>,
    #[serde(default)]
    pub general: General,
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
            extra: Map::new(),
        }
    }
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
    DEFAULT_DOMAINS.iter().map(|d| (*d).to_string()).collect()
}
