//! WASM-Modul für das Frontend: dieselbe Rust-Logik im Browser (docs/architektur.md, Entscheidung E4).
//!
//! JSON-Strings rein und raus. Fehler werden als JS-`Error` geworfen, dessen `message` ein `ApiError`
//! als JSON ist (`frontend/src/shared/ws.ts` → `apiError`). Zeiten kommen als `f64` (ms), damit JS
//! keine BigInt braucht.
use msp_common::ApiResult;
use wasm_bindgen::prelude::*;

fn js(result: ApiResult<String>) -> Result<String, JsError> {
    result.map_err(|e| JsError::new(&e.to_json()))
}

macro_rules! export {
    ($($name:ident => $path:path [$($arg:ident: $ty:ty),*];)*) => {
        $(
            #[wasm_bindgen]
            pub fn $name($($arg: $ty),*) -> Result<String, JsError> {
                js($path($($arg),*))
            }
        )*
    };
}

#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

export! {
    sites_normalize => msp_sites::api::sites_normalize [config: &str];
    sites_check => msp_sites::api::sites_check [config: &str];
    sites_resolve => msp_sites::api::sites_resolve [config: &str, registry: &str];
    sites_diagnose => msp_sites::api::sites_diagnose [config: &str, registry: &str];
    assign_suggest => msp_sites::api::assign_suggest [config: &str, registry: &str, own: &str];
    plans_normalize => msp_sites::api::plans_normalize [config: &str];
    plans_diagnose => msp_sites::api::plans_diagnose [config: &str, sites: &str];
    strategy_generate => msp_strategy::api::strategy_generate [input: &str];
    energy_normalize => msp_energy::api::energy_normalize [config: &str];
    energy_diagnose => msp_energy::api::energy_diagnose [config: &str];
    energy_flow => msp_energy::api::energy_flow [config: &str, values: &str, filter: &str];
    energy_layout => msp_energy::api::energy_layout [config: &str, filter: &str];
    energy_balance => msp_energy::api::energy_balance [config: &str, sums: &str, previous: &str, filter: &str];
    energy_board => msp_energy::api::energy_board [config: &str, media: &str, drag: &str];
    energy_move => msp_energy::api::energy_move [config: &str, media: &str, positions: &str];
    energy_connect => msp_energy::api::energy_connect [config: &str, from: &str, to: &str];
    energy_group => msp_energy::api::energy_group [config: &str, media: &str, ids: &str, id: &str, name: &str];
    ems_suggest => msp_energy::api::ems_suggest [entities: &str];
    heating_templates => msp_energy::api::heating_templates [];
    automaton_catalog => msp_automaton::api::automaton_catalog [];
    automaton_normalize => msp_automaton::api::automaton_normalize [circuit: &str];
    automaton_validate => msp_automaton::api::automaton_validate [circuit: &str];
    automaton_simulate => msp_automaton::api::automaton_simulate [circuit: &str, scenario: &str, env: &str];
}

#[wasm_bindgen]
pub fn time_window_preview(
    config: &str,
    env: &str,
    from_ms: f64,
    days: u32,
) -> Result<String, JsError> {
    js(msp_time::api::time_window_preview(
        config,
        env,
        from_ms as i64,
        days,
    ))
}
