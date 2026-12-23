//! Auszug aus den HA-Registern (hass.entities/devices/areas/floors/labels bzw. Register im Backend).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct Registry {
    #[serde(default)]
    pub entities: Vec<EntityEntry>,
    #[serde(default)]
    pub devices: Vec<DeviceEntry>,
    #[serde(default)]
    pub areas: Vec<AreaEntry>,
    #[serde(default)]
    pub floors: Vec<FloorEntry>,
    #[serde(default)]
    pub labels: Vec<LabelEntry>,
    /// Aktive, nicht vom System erzeugte Benutzer; nur für den Import der Sichtfilter aus 0.4
    #[serde(default)]
    pub users: Vec<UserEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UserEntry {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EntityEntry {
    pub entity_id: String,
    #[serde(default)]
    pub device_id: Option<String>,
    #[serde(default)]
    pub area_id: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub disabled: bool,
    /// `config` | `diagnostic` | None
    #[serde(default)]
    pub entity_category: Option<String>,
    /// Anzeigename (im Frontend `hass.formatEntityName`), None = aus der ID
    #[serde(default)]
    pub name: Option<String>,
    /// Attribut `device_class`; nur die Strategie im Browser liefert es (Seite „Zugang“)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_class: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceEntry {
    pub id: String,
    #[serde(default)]
    pub area_id: Option<String>,
    /// Hub, über den das Gerät verbunden ist (vererbt keinen Bereich)
    #[serde(default)]
    pub via_device_id: Option<String>,
    /// Übergeordnetes Gerät bei Child Devices (ab HA 2026.11); vererbt seinen Bereich
    #[serde(default)]
    pub parent_device_id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AreaEntry {
    pub area_id: String,
    pub name: String,
    #[serde(default)]
    pub floor_id: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub icon: Option<String>,
    /// In HA beim Bereich gewählte Sensoren; nur die Strategie im Browser liefert sie
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub temperature_entity_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub humidity_entity_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FloorEntry {
    pub floor_id: String,
    pub name: String,
    #[serde(default)]
    pub level: Option<i32>,
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LabelEntry {
    pub label_id: String,
    pub name: String,
}

impl Registry {
    /// Bereich einer Entität wie im HA-Frontend (`getEntityAreaId`): eigener Bereich, sonst der des
    /// Geräts, sonst der des übergeordneten Geräts (`parent_device_id`, eine Ebene). `via_device_id`
    /// (Hub) vererbt keinen Bereich.
    pub fn entity_area<'a>(&'a self, entity: &'a EntityEntry) -> Option<&'a str> {
        if let Some(area) = entity.area_id.as_deref() {
            return Some(area);
        }
        let device = self.device(entity.device_id.as_deref()?)?;
        device.area_id.as_deref().or_else(|| {
            self.device(device.parent_device_id.as_deref()?)?
                .area_id
                .as_deref()
        })
    }

    pub fn device(&self, id: &str) -> Option<&DeviceEntry> {
        self.devices.iter().find(|d| d.id == id)
    }
}
