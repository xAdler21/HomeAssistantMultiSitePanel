//! JSON-Schnittstelle für die Hüllen (Python, WASM): JSON rein, JSON raus (docs/architektur.md 2.1).

use msp_common::{ApiResult, parse, to_json};

use crate::{StrategyInput, generate};

/// `StrategyInput` → Lovelace-Dashboard-Konfiguration `{"views": [...]}`.
pub fn strategy_generate(input: &str) -> ApiResult<String> {
    Ok(to_json(&generate(&parse::<StrategyInput>(
        "StrategyInput",
        input,
    )?)))
}
