//! JSON-Schnittstelle für die Hüllen (`rust/py`, `rust/wasm`): JSON-Text rein, JSON-Text raus, Zeiten als
//! `i64` (ms UTC). Fehler als [`ApiError`] (`{"code","message","issues"}`), Vertrag 2.3.

use crate::engine::{Engine, States};
use crate::model::{self, Circuit, EntityState};
use crate::simulate::{self, Scenario};
use msp_common::{ApiError, ApiResult, parse, to_json};
use msp_time::Env;
use serde_json::Value;

fn env(json: &str) -> ApiResult<Env> {
    let env: Env = parse("Umgebung", json)?;
    msp_time::validate_env(&env).map_err(|m| ApiError::new("invalid_env", m))?;
    Ok(env)
}

/// `[BlockDef]`
pub fn automaton_catalog() -> ApiResult<String> {
    Ok(to_json(&crate::catalog::catalog()))
}

/// `Circuit` mit Standardwerten; Fehler bei kaputter Struktur.
pub fn automaton_normalize(circuit: &str) -> ApiResult<String> {
    let c: Circuit = parse("Schaltplan", circuit)?;
    Ok(to_json(&model::normalize(c)?))
}

/// `[Issue]`
pub fn automaton_validate(circuit: &str) -> ApiResult<String> {
    let c: Circuit = parse("Schaltplan", circuit)?;
    Ok(to_json(&crate::validate::validate(&c)))
}

/// Zeitleiste `[{"t","nodes","edges","actions"}]`
pub fn automaton_simulate(circuit: &str, scenario: &str, env_json: &str) -> ApiResult<String> {
    let c: Circuit = parse("Schaltplan", circuit)?;
    let s: Scenario = parse("Probelauf", scenario)?;
    Ok(to_json(&simulate::simulate(c, &s, env(env_json)?)?))
}

/// Wochenvorschau `time_window_preview(config, env, from_ms, days)` → `[{"on","off"}]`; `config` ist die
/// Konfiguration eines `time_window`-Blocks. Liegt in msp_time, hier nur weitergereicht.
pub use msp_time::api::time_window_preview;

/// Engine mit Text-Methoden; jede ändernde Methode liefert `Output` als JSON.
pub struct JsonEngine(Engine);

impl JsonEngine {
    pub fn new(env_json: &str) -> ApiResult<Self> {
        Ok(Self(Engine::new(env(env_json)?)?))
    }

    /// `circuits` = Liste der Schaltpläne, `snapshot` = gespeicherter Zustand oder `None`/`"null"`.
    pub fn load(
        &mut self,
        circuits: &str,
        snapshot: Option<&str>,
        states: &str,
        now: i64,
    ) -> ApiResult<String> {
        let circuits: Vec<Value> = parse("Schaltpläne", circuits)?;
        let snapshot: Option<Value> = snapshot.map(|s| parse("Zustand", s)).transpose()?;
        let states: States = parse("Zustände", states)?;
        Ok(to_json(&self.0.load(circuits, snapshot, states, now)))
    }

    pub fn upsert(&mut self, circuit: &str, states: &str, now: i64) -> ApiResult<String> {
        let c: Circuit = parse("Schaltplan", circuit)?;
        let states: States = parse("Zustände", states)?;
        Ok(to_json(&self.0.upsert(c, states, now)))
    }

    pub fn remove(&mut self, id: &str, now: i64) -> ApiResult<String> {
        Ok(to_json(&self.0.remove(id, now)?))
    }

    pub fn set_enabled(&mut self, id: &str, enabled: bool, now: i64) -> ApiResult<String> {
        Ok(to_json(&self.0.set_enabled(id, enabled, now)?))
    }

    /// `state` = `{"state","attributes"}`; `None` oder `"null"` = Entität entfernt.
    pub fn state_changed(
        &mut self,
        entity_id: &str,
        state: Option<&str>,
        now: i64,
    ) -> ApiResult<String> {
        let state: Option<EntityState> = match state {
            Some(s) => parse("Zustand", s)?,
            None => None,
        };
        Ok(to_json(&self.0.state_changed(entity_id, state, now)))
    }

    pub fn press(&mut self, circuit_id: &str, node_id: &str, now: i64) -> ApiResult<String> {
        Ok(to_json(&self.0.press(circuit_id, node_id, now)?))
    }

    pub fn advance(&mut self, now: i64) -> ApiResult<String> {
        Ok(to_json(&self.0.advance(now)))
    }

    /// `[entity_id]`
    pub fn entities(&self) -> ApiResult<String> {
        Ok(to_json(&self.0.entities()))
    }

    pub fn snapshot(&self) -> ApiResult<String> {
        Ok(to_json(&self.0.snapshot()))
    }

    /// `{"enabled","nodes","edges","errors"}`
    pub fn values(&self, circuit_id: &str) -> ApiResult<String> {
        Ok(to_json(&self.0.values(circuit_id)?))
    }

    pub fn next_wakeup(&self) -> Option<i64> {
        self.0.next_wakeup()
    }
}
