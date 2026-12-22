//! Python-Modul `multisite_core`: dünne Hülle um die Rust-Logik für die HA-Integration.
//!
//! Alle Funktionen nehmen und liefern JSON-Strings (docs/architektur.md 1). Fehler kommen als
//! `ValueError`, dessen Text ein `ApiError` als JSON ist (`custom_components/multisite_panel/corecall.py`).
use msp_common::{ApiError, ApiResult};
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;

fn py(result: ApiResult<String>) -> PyResult<String> {
    result.map_err(|e: ApiError| PyValueError::new_err(e.to_json()))
}

/// Erzeugt je API-Funktion eine gleichnamige Python-Funktion und `add_functions`.
macro_rules! export {
    ($($name:ident => $path:path [$($arg:ident: $ty:ty),*];)*) => {
        $(
            #[pyfunction]
            fn $name($($arg: $ty),*) -> PyResult<String> {
                py($path($($arg),*))
            }
        )*
        fn add_functions(m: &Bound<'_, PyModule>) -> PyResult<()> {
            $(m.add_function(wrap_pyfunction!($name, m)?)?;)*
            Ok(())
        }
    };
}

export! {
    sites_normalize => msp_sites::api::sites_normalize [config: &str];
    sites_resolve => msp_sites::api::sites_resolve [config: &str, registry: &str];
    sites_diagnose => msp_sites::api::sites_diagnose [config: &str, registry: &str];
    migrate_v04 => msp_sites::api::migrate_v04 [old: &str, registry: &str];
    plans_normalize => msp_sites::api::plans_normalize [config: &str];
    plans_diagnose => msp_sites::api::plans_diagnose [config: &str, sites: &str];
    energy_normalize => msp_energy::api::energy_normalize [config: &str];
    energy_diagnose => msp_energy::api::energy_diagnose [config: &str];
    energy_flow => msp_energy::api::energy_flow [config: &str, values: &str, filter: &str];
    energy_layout => msp_energy::api::energy_layout [config: &str, filter: &str];
    energy_balance => msp_energy::api::energy_balance [config: &str, sums: &str, previous: &str, filter: &str];
    heating_templates => msp_energy::api::heating_templates [];
    ems_suggest => msp_energy::api::ems_suggest [entities: &str];
    automaton_catalog => msp_automaton::api::automaton_catalog [];
    automaton_normalize => msp_automaton::api::automaton_normalize [circuit: &str];
    automaton_validate => msp_automaton::api::automaton_validate [circuit: &str];
    automaton_simulate => msp_automaton::api::automaton_simulate [circuit: &str, scenario: &str, env: &str];
    time_window_preview => msp_time::api::time_window_preview [config: &str, env: &str, from_ms: i64, days: u32];
}

/// Laufende Automaton-Engine (eine für alle Schaltpläne); Methoden wie `msp_automaton::api::JsonEngine`.
// Send + Sync: HA darf die Engine in einem anderen Thread freigeben (z. B. Garbage Collector im Executor)
#[pyclass]
struct Engine(msp_automaton::api::JsonEngine);

#[pymethods]
impl Engine {
    #[new]
    fn new(env: &str) -> PyResult<Self> {
        msp_automaton::api::JsonEngine::new(env)
            .map(Self)
            .map_err(|e| PyValueError::new_err(e.to_json()))
    }

    #[pyo3(signature = (circuits, snapshot, states, now))]
    fn load(
        &mut self,
        circuits: &str,
        snapshot: Option<&str>,
        states: &str,
        now: i64,
    ) -> PyResult<String> {
        py(self.0.load(circuits, snapshot, states, now))
    }

    fn upsert(&mut self, circuit: &str, states: &str, now: i64) -> PyResult<String> {
        py(self.0.upsert(circuit, states, now))
    }

    fn remove(&mut self, id: &str, now: i64) -> PyResult<String> {
        py(self.0.remove(id, now))
    }

    fn set_enabled(&mut self, id: &str, enabled: bool, now: i64) -> PyResult<String> {
        py(self.0.set_enabled(id, enabled, now))
    }

    #[pyo3(signature = (entity_id, state, now))]
    fn state_changed(
        &mut self,
        entity_id: &str,
        state: Option<&str>,
        now: i64,
    ) -> PyResult<String> {
        py(self.0.state_changed(entity_id, state, now))
    }

    fn press(&mut self, circuit_id: &str, node_id: &str, now: i64) -> PyResult<String> {
        py(self.0.press(circuit_id, node_id, now))
    }

    fn advance(&mut self, now: i64) -> PyResult<String> {
        py(self.0.advance(now))
    }

    fn entities(&self) -> PyResult<String> {
        py(self.0.entities())
    }

    fn snapshot(&self) -> PyResult<String> {
        py(self.0.snapshot())
    }

    fn values(&self, circuit_id: &str) -> PyResult<String> {
        py(self.0.values(circuit_id))
    }
}

#[pymodule]
fn multisite_core(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add("__version__", env!("CARGO_PKG_VERSION"))?;
    add_functions(m)?;
    m.add_class::<Engine>()?;
    Ok(())
}
