//! Probelauf (`automaton_simulate`).
//!
//! Der Probelauf rechnet eine Kopie mit derselben Engine: Schaltplan gilt als aktiv, Aktionen werden nur
//! aufgezeichnet. Die Zeit läuft von `start` bis `end` über alle Weckzeitpunkte und Szenario-Ereignisse.

use crate::engine::{Action, Engine};
use crate::model::{Circuit, EntityState};
use msp_common::{ApiError, ApiResult, has_errors};
use msp_time::Env;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

/// Schutz gegen endlose Probeläufe.
const MAX_STEPS: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Scenario {
    pub start: i64,
    pub end: i64,
    #[serde(default)]
    pub states: HashMap<String, EntityState>,
    #[serde(default)]
    pub forced: Vec<Forced>,
    #[serde(default)]
    pub presses: Vec<Press>,
}

/// Knotenwert ab `t` erzwingen; `value: null` hebt den Zwang auf.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Forced {
    pub t: i64,
    pub node: String,
    pub value: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Press {
    pub t: i64,
    pub node: String,
}

/// Ein Eintrag der Zeitleiste: Werte nach allen Ereignissen zum Zeitpunkt `t`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Step {
    pub t: i64,
    pub nodes: BTreeMap<String, bool>,
    pub edges: BTreeMap<String, bool>,
    pub actions: Vec<Action>,
}

/// Zeitleiste: Eintrag bei `start` und bei jedem Zeitpunkt, an dem sich Werte ändern oder Aktionen anfallen.
pub fn simulate(circuit: Circuit, scenario: &Scenario, env: Env) -> ApiResult<Vec<Step>> {
    let issues = crate::validate::validate(&circuit);
    if has_errors(&issues) {
        return Err(ApiError::invalid(issues));
    }
    if scenario.end < scenario.start {
        return Err(ApiError::new(
            "bad_range",
            "Ende des Probelaufs liegt vor dem Start",
        ));
    }
    let id = circuit.id.clone();
    let mut engine = Engine::new(env)?;
    let states = scenario
        .states
        .iter()
        .map(|(k, v)| (k.clone(), Some(v.clone())))
        .collect();
    let mut events: Vec<(i64, &str, Option<Option<bool>>)> = scenario
        .forced
        .iter()
        .map(|f| (f.t, f.node.as_str(), Some(f.value)))
        .collect();
    events.extend(
        scenario
            .presses
            .iter()
            .map(|p| (p.t, p.node.as_str(), None)),
    );
    events.sort_by_key(|e| e.0);

    let mut t = scenario.start;
    let circuit = Circuit {
        enabled: true,
        ..circuit
    };
    let mut out = engine.load(
        vec![serde_json::to_value(circuit).expect("serialisierbar")],
        None,
        states,
        t,
    );
    let mut next_event = 0;
    let mut steps = Vec::new();
    for _ in 0..MAX_STEPS {
        while let Some(&(et, node, force)) = events.get(next_event)
            && et <= t
        {
            let o = match force {
                Some(value) => engine.force(&id, node, value, t)?,
                None => engine.press(&id, node, t)?,
            };
            out.merge(o);
            next_event += 1;
        }
        if t == scenario.start || !out.dirty.is_empty() || !out.actions.is_empty() {
            let v = engine.values(&id)?;
            steps.push(Step {
                t,
                nodes: v.nodes,
                edges: v.edges,
                actions: std::mem::take(&mut out.actions),
            });
        }
        let next = engine
            .next_wakeup()
            .into_iter()
            .chain(events.get(next_event).map(|e| e.0))
            .min();
        match next {
            Some(n) if n <= scenario.end => {
                t = n.max(t);
                out = engine.advance(t);
            }
            _ => return Ok(steps),
        }
    }
    Err(ApiError::new(
        "simulation_too_long",
        format!("Probelauf nach {MAX_STEPS} Schritten abgebrochen"),
    ))
}
