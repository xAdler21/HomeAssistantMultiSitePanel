//! Datenmodell eines Schaltplans (Store `multisite_panel.automaton`, Version 1; Plan 8.2, Vertrag 2.3).
//!
//! Die Konfiguration eines Knotens bleibt `serde_json::Value` (so bleiben unbekannte Schlüssel erhalten);
//! typisiert wird sie erst beim Kompilieren über [`Block::parse`], mit den Standardwerten des Katalogs.

use crate::catalog;
use msp_common::{ApiError, ApiResult, Issue};
use msp_time::TimeWindow;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value, json};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Circuit {
    /// `[a-z0-9_]+`, eindeutig (wird Teil von `switch.automaton_<id>`)
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub site: Option<String>,
    #[serde(default)]
    pub category: Category,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
    #[serde(default)]
    pub notes: Vec<Value>,
    /// Unbekannte Schlüssel bleiben erhalten
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Light,
    Heating,
    Security,
    #[default]
    Other,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Node {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    /// `[x, y]` auf der Leinwand
    #[serde(default)]
    pub position: [f64; 2],
    #[serde(default = "empty_object")]
    pub config: Value,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Edge {
    pub id: String,
    pub source: String,
    #[serde(default = "port_out")]
    pub source_port: String,
    pub target: String,
    #[serde(default = "port_in")]
    pub target_port: String,
    #[serde(default, flatten)]
    pub extra: Map<String, Value>,
}

fn yes() -> bool {
    true
}
fn port_out() -> String {
    "out".into()
}
fn port_in() -> String {
    "in".into()
}
fn empty_object() -> Value {
    Value::Object(Map::new())
}

/// Normalisieren: `config: null` → `{}`, fehlende Felder mit Standardwerten des Katalogs ergänzen, Impulsdauern
/// unter [`catalog::MIN_PULSE_S`] anheben, unbekannte Schlüssel behalten. Idempotent. Fehler nur bei kaputter
/// Struktur (Konfiguration kein Objekt).
pub fn normalize(mut c: Circuit) -> ApiResult<Circuit> {
    let mut issues = Vec::new();
    for (i, n) in c.nodes.iter_mut().enumerate() {
        if n.config.is_null() {
            n.config = empty_object();
        }
        match &mut n.config {
            Value::Object(cfg) => {
                catalog::fill_defaults(&n.kind, cfg);
                // zu kurze Impulse anheben (negative bleiben, die meldet die Prüfung)
                let short = |d: f64| (0.0..catalog::MIN_PULSE_S).contains(&d);
                if catalog::is_pulse(&n.kind, cfg)
                    && cfg
                        .get("duration_s")
                        .and_then(Value::as_f64)
                        .is_some_and(short)
                {
                    cfg.insert("duration_s".into(), json!(catalog::MIN_PULSE_S));
                }
            }
            _ => issues.push(
                Issue::error(
                    "bad_config",
                    format!("nodes[{i}].config"),
                    "Die Konfiguration eines Blocks muss ein Objekt sein",
                )
                .with_node(&n.id),
            ),
        }
    }
    if issues.is_empty() {
        Ok(c)
    } else {
        Err(ApiError::invalid(issues))
    }
}

/// Zustand einer Entität, wie das Backend ihn liefert.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EntityState {
    pub state: String,
    #[serde(default)]
    pub attributes: Map<String, Value>,
}

/// Typisierte Konfiguration je Blocktyp (Felder siehe Katalog).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", content = "config", rename_all = "snake_case")]
pub enum Block {
    Entity(EntityCfg),
    Button(ButtonCfg),
    TimeWindow(TimeWindow),
    Sun(SunCfg),
    Constant(ConstantCfg),
    Gate(GateCfg),
    Not(Empty),
    Timer(TimerCfg),
    Latch(LatchCfg),
    SwitchOut(SwitchOutCfg),
    SceneOut(SceneOutCfg),
    NotifyOut(NotifyOutCfg),
    ClimateOut(ClimateOutCfg),
    Comment(Empty),
}

impl Block {
    /// Konfiguration mit Standardwerten ergänzen und typisieren. Fehlertext von serde (englisch).
    pub fn parse(kind: &str, config: &Value) -> Result<Block, String> {
        let mut cfg = config.as_object().cloned().unwrap_or_default();
        catalog::fill_defaults(kind, &mut cfg);
        serde_json::from_value(json!({"type": kind, "config": cfg})).map_err(|e| e.to_string())
    }

    pub fn is_output(&self) -> bool {
        matches!(
            self,
            Block::SwitchOut(_) | Block::SceneOut(_) | Block::NotifyOut(_) | Block::ClimateOut(_)
        )
    }

    pub fn on_start(&self) -> OnStart {
        match self {
            Block::SwitchOut(c) => c.on_start,
            Block::SceneOut(c) => c.on_start,
            Block::ClimateOut(c) => c.on_start,
            _ => OnStart::Skip,
        }
    }

    /// Entität, deren Zustand der Block beobachtet.
    pub fn entity(&self) -> Option<&str> {
        match self {
            Block::Entity(c) => Some(c.entity_id.as_str()),
            Block::Button(c) => c.entity_id.as_deref(),
            _ => None,
        }
        .filter(|e| !e.is_empty())
    }
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Empty {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntityMode {
    OnLike,
    Equals,
    Above,
    Below,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnUnavailable {
    Keep,
    Off,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct EntityCfg {
    pub entity_id: String,
    pub mode: EntityMode,
    pub value: Option<String>,
    pub threshold: Option<f64>,
    pub hysteresis: f64,
    pub attribute: Option<String>,
    pub on_unavailable: OnUnavailable,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ButtonCfg {
    pub entity_id: Option<String>,
    pub duration_s: f64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SunCfg {
    pub elevation: f64,
    pub above: bool,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ConstantCfg {
    pub value: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GateMode {
    And,
    Or,
    Xor,
    Nand,
    Nor,
    Xnor,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct GateCfg {
    pub mode: GateMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimerMode {
    Delay,
    OnDelay,
    OffDelay,
    Pulse,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct TimerCfg {
    pub mode: TimerMode,
    pub duration_s: f64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct LatchCfg {
    pub initial: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnStart {
    #[serde(rename = "none")]
    Skip,
    Sync,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SwitchAction {
    TurnOn,
    TurnOff,
    Toggle,
    #[serde(rename = "none")]
    Skip,
}

impl SwitchAction {
    pub fn service(self) -> Option<&'static str> {
        match self {
            SwitchAction::TurnOn => Some("homeassistant.turn_on"),
            SwitchAction::TurnOff => Some("homeassistant.turn_off"),
            SwitchAction::Toggle => Some("homeassistant.toggle"),
            SwitchAction::Skip => None,
        }
    }
}

/// HA-Target; jede Liste darf im JSON auch ein einzelner Text sein.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct Target {
    #[serde(default, deserialize_with = "list")]
    pub entity_id: Vec<String>,
    #[serde(default, deserialize_with = "list")]
    pub area_id: Vec<String>,
    #[serde(default, deserialize_with = "list")]
    pub floor_id: Vec<String>,
    #[serde(default, deserialize_with = "list")]
    pub label_id: Vec<String>,
}

impl Target {
    pub fn entity(id: &str) -> Self {
        Target {
            entity_id: vec![id.into()],
            ..Default::default()
        }
    }
}

/// Text, Liste von Texten oder `null` → Liste ohne leere Einträge.
pub fn list<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum OneOrMany {
        One(String),
        Many(Vec<String>),
    }
    let v = match Option::<OneOrMany>::deserialize(d)? {
        None => vec![],
        Some(OneOrMany::One(s)) => vec![s],
        Some(OneOrMany::Many(v)) => v,
    };
    Ok(v.into_iter().filter(|s| !s.is_empty()).collect())
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SwitchOutCfg {
    pub target: Target,
    #[serde(deserialize_with = "list")]
    pub exclude: Vec<String>,
    pub on_action: SwitchAction,
    pub off_action: SwitchAction,
    pub on_start: OnStart,
    pub data: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct SceneOutCfg {
    pub on_entity: String,
    pub off_entity: Option<String>,
    pub on_start: OnStart,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NotifyEdge {
    Rising,
    Falling,
    Both,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct NotifyOutCfg {
    pub service: String,
    pub title: String,
    pub message: String,
    pub edge: NotifyEdge,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ClimateSetting {
    pub hvac_mode: Option<String>,
    pub temperature: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ClimateOutCfg {
    pub target: Target,
    pub on: ClimateSetting,
    pub off: ClimateSetting,
    pub on_start: OnStart,
}
