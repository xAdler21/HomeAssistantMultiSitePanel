//! Datenmodell `EnergyConfig` (Store `multisite_panel.energy`, Version 1), siehe Plan 7.1 und
//! docs/architektur.md 2.2. Unbekannte Schlüssel bleiben in `extra` erhalten.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct EnergyConfig {
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
    #[serde(default)]
    pub heating_systems: Vec<HeatingSystem>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

impl EnergyConfig {
    pub fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    /// Gruppe, in deren Rahmen der Knoten steht (bei mehreren die erste); Gruppen stehen in keinem Rahmen.
    pub fn home(&self, id: &str) -> Option<&str> {
        let group = |id: &str| self.node(id).is_some_and(|n| n.kind == Kind::Group);
        if group(id) {
            return None;
        }
        (self.edges.iter())
            .find(|e| e.to == id && group(&e.from))
            .map(|e| e.from.as_str())
    }

    /// Für die Anzeige: ohne ausgeblendete Knoten. Was sie versorgen, hängt danach an deren Versorgung, und ihr
    /// Verbrauch erscheint dort als „nicht erfasst“.
    pub fn visible(mut self) -> Self {
        while let Some(i) = self.nodes.iter().position(|n| n.hidden) {
            let gone = self.nodes[i].clone();
            let above = self.lines(&gone.id);
            let below: Vec<String> = (self.edges.iter())
                .filter(|e| e.from == gone.id)
                .map(|e| e.to.clone())
                .collect();
            for to in below {
                // Mitglied einer Gruppe mit eigener Leitung: bleibt dabei
                if gone.kind == Kind::Group && self.wired(&to).next().is_some() {
                    continue;
                }
                for from in &above {
                    if !(self.edges.iter()).any(|e| &e.from == from && e.to == to) {
                        self.edges.push(Edge {
                            from: from.clone(),
                            to: to.clone(),
                            extra: Map::new(),
                        });
                    }
                }
                // ohne eigenen Standort zählte es zu dem seiner Versorgung
                for n in self.nodes.iter_mut().filter(|n| n.id == to) {
                    n.site = n.site.take().or_else(|| gone.site.clone());
                }
            }
            self.edges.retain(|e| e.from != gone.id && e.to != gone.id);
            self.nodes.remove(i);
        }
        self
    }

    /// Eltern über eine eigene Leitung (keine Gruppe)
    fn wired<'a>(&'a self, id: &'a str) -> impl Iterator<Item = &'a str> {
        let group = |id: &str| self.node(id).is_some_and(|n| n.kind == Kind::Group);
        (self.edges.iter())
            .filter(move |e| e.to == id && !group(&e.from))
            .map(|e| e.from.as_str())
    }

    /// Woher ein Knoten versorgt wird; ohne eigene Leitung über die seiner Gruppen
    fn lines(&self, id: &str) -> Vec<String> {
        let own: Vec<String> = self.wired(id).map(String::from).collect();
        if !own.is_empty() {
            return own;
        }
        (self.edges.iter().filter(|e| e.to == id))
            .flat_map(|e| self.wired(&e.from).map(String::from))
            .collect()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Medium {
    Electricity,
    Heat,
    Gas,
    Oil,
    Wood,
    Water,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Grid,
    Pv,
    Battery,
    Meter,
    Distribution,
    Building,
    Consumer,
    Generator,
    Boiler,
    HeatingCircuit,
    Dhw,
    FuelStore,
    /// Rahmen um mehrere Knoten: Kanten von der Gruppe zeigen auf ihre Mitglieder, eine Kante zur Gruppe versorgt alle
    Group,
}

impl Kind {
    /// Knoten, an denen das Medium wechseln darf (Umwandlung oder Brennstoff).
    pub fn converts(self) -> bool {
        matches!(
            self,
            Kind::Boiler | Kind::Generator | Kind::FuelStore | Kind::HeatingCircuit | Kind::Dhw
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Measurement {
    Full,
    Partial,
    Estimated,
    #[default]
    None,
    Planned,
}

impl Measurement {
    /// Liefert der Knoten (laut Konfiguration) einen Wert?
    pub fn is_measured(self) -> bool {
        matches!(
            self,
            Measurement::Full | Measurement::Partial | Measurement::Estimated
        )
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Node {
    /// `[a-z0-9_]+`, eindeutig
    pub id: String,
    pub medium: Medium,
    pub kind: Kind,
    /// Standard: die ID
    #[serde(default)]
    pub name: String,
    /// optional, für Filter und Kacheln
    #[serde(default)]
    pub site: Option<String>,
    /// optional: verknüpft ein Gebäude mit einer HA-Etage
    #[serde(default)]
    pub floor: Option<String>,
    #[serde(default)]
    pub measurement: Measurement,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub sensors: Sensors,
    /// manuelle Position im Flussbild (überschreibt das Layout)
    #[serde(default)]
    pub position: Option<Position>,
    /// „bitte prüfen“ (z. B. nach dem Import aus 0.4)
    #[serde(default)]
    pub review: bool,
    /// eingerichtet, aber nicht in den Dashboards
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct Sensors {
    /// W oder kW, Vorzeichen: + Bezug/Verbrauch
    #[serde(default)]
    pub power: Option<String>,
    #[serde(default)]
    pub power_invert: bool,
    /// kWh, total_increasing (Bezug/Verbrauch)
    #[serde(default)]
    pub energy_in: Option<String>,
    /// kWh (Einspeisung/Erzeugung)
    #[serde(default)]
    pub energy_out: Option<String>,
    /// Ladestand eines Speichers
    #[serde(default)]
    pub soc: Option<String>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Position {
    pub x: f64,
    pub y: f64,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

/// Kante in Versorgungsrichtung (vom Netz weg).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Edge {
    pub from: String,
    pub to: String,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Template {
    EmsEsp,
    #[default]
    Generic,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HeatingSystem {
    /// `[a-z0-9_]+`, eindeutig unter den Heizanlagen
    pub id: String,
    /// Standard: die ID
    #[serde(default)]
    pub name: String,
    /// Knoten mit `kind: boiler`
    pub node: String,
    #[serde(default)]
    pub template: Template,
    /// Werte-Schlüssel der Vorlage → entity_id
    #[serde(default)]
    pub mapping: BTreeMap<String, String>,
    #[serde(default)]
    pub circuits: Vec<Circuit>,
    /// Name des zweiten Wärmeerzeugers (`source.*`), z. B. „Kachelofen“
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_name: Option<String>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Circuit {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub mapping: BTreeMap<String, String>,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}
