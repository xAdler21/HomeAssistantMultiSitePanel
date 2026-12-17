//! JSON-Schnittstelle für die Hüllen (Python, WASM): JSON rein, JSON raus (docs/architektur.md 2.3).

use crate::{Env, TimeWindow, validate_env, validate_window, window_preview};
use msp_common::{ApiError, ApiResult, parse, to_json};

/// Obergrenze der Vorschau; schützt vor sehr langen Rechnungen durch unsinnige Eingaben.
const MAX_PREVIEW_DAYS: u32 = 366;

/// `time_window_preview(config, env, from_ms, days)` → `[{"on": ms, "off": ms}]`.
pub fn time_window_preview(config: &str, env: &str, from_ms: i64, days: u32) -> ApiResult<String> {
    let window: TimeWindow = parse("Zeitfenster", config)?;
    let env: Env = parse("Umgebung", env)?;
    validate_window(&window).map_err(|m| ApiError::new("invalid_window", m))?;
    validate_env(&env).map_err(|m| ApiError::new("invalid_env", m))?;
    if days > MAX_PREVIEW_DAYS {
        return Err(ApiError::new(
            "invalid_days",
            format!("Vorschau höchstens {MAX_PREVIEW_DAYS} Tage, nicht {days}"),
        ));
    }
    Ok(to_json(&window_preview(&window, &env, from_ms, days)))
}
