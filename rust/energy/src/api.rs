//! JSON-Schnittstelle (docs/architektur.md 2.2): Text rein, Text raus. Die Hüllen (py, wasm) reichen nur
//! durch. Jede Funktion mit Konfiguration normalisiert zuerst; Fehler ⇒ `ApiError` „invalid“ mit Issues.
//! Filter brauchen genau ein Medium, sonst `ApiError` „invalid_filter“.

use std::collections::BTreeMap;

use msp_common::{ApiError, ApiResult, has_errors, parse, to_json};
use serde::de::DeserializeOwned;

use crate::balance::InOut;
use crate::graph::Filter;
use crate::model::EnergyConfig;
use crate::normalize::normalize;

/// `EnergyConfig` → `EnergyConfig` (normalisiert) oder Fehler mit allen Issues (auch Warnungen).
pub fn energy_normalize(config: &str) -> ApiResult<String> {
    Ok(to_json(&valid(config)?))
}

/// `EnergyConfig` → `[Issue]` (Fehler und Warnungen), scheitert nur an kaputtem JSON.
pub fn energy_diagnose(config: &str) -> ApiResult<String> {
    Ok(to_json(&normalize(parse("EnergyConfig", config)?).1))
}

/// `EnergyConfig`, `{node_id: W | null}`, Filter → `Flow`
pub fn energy_flow(config: &str, values: &str, filter: &str) -> ApiResult<String> {
    let values: BTreeMap<String, Option<f64>> = or_default("values", values)?;
    Ok(to_json(&crate::flow::flow(
        &valid(config)?,
        &values,
        &parse_filter(filter)?,
    )))
}

/// `EnergyConfig`, Filter → `{"nodes": {id: {"x", "y", "layer"}}, "width", "height"}`
pub fn energy_layout(config: &str, filter: &str) -> ApiResult<String> {
    Ok(to_json(&crate::layout::layout(
        &valid(config)?,
        &parse_filter(filter)?,
    )))
}

/// `EnergyConfig`, Summen, Summen des Vorzeitraums (`{node_id: {"in", "out"}}`), Filter → `Balance`
pub fn energy_balance(config: &str, sums: &str, previous: &str, filter: &str) -> ApiResult<String> {
    let sums: BTreeMap<String, InOut> = or_default("sums", sums)?;
    let previous: BTreeMap<String, InOut> = or_default("previous", previous)?;
    let filter = parse_filter(filter)?;
    Ok(to_json(&crate::balance::balance(
        &valid(config)?,
        &sums,
        &previous,
        &filter,
    )))
}

/// Vorlagen `ems_esp` und `generic`
pub fn heating_templates() -> ApiResult<String> {
    Ok(to_json(&crate::heating::templates()))
}

/// `[{"entity_id", "name", "device_name", "unit"}]` → `{"systems": [{"mapping", "circuits", "score"}]}`
pub fn ems_suggest(entities: &str) -> ApiResult<String> {
    let entities: Vec<crate::heating::EntityInfo> = parse("entities", entities)?;
    Ok(to_json(&crate::heating::ems_suggest(&entities)))
}

fn valid(config: &str) -> ApiResult<EnergyConfig> {
    let (cfg, issues) = normalize(parse("EnergyConfig", config)?);
    if has_errors(&issues) {
        Err(ApiError::invalid(issues))
    } else {
        Ok(cfg)
    }
}

/// `{"medium": str, "site": str | null}`; eine Liste, ein fehlendes oder unbekanntes Medium ⇒ `invalid_filter`.
fn parse_filter(json: &str) -> ApiResult<Filter> {
    serde_json::from_str(json).map_err(|e| {
        ApiError::new(
            "invalid_filter",
            format!(
                "Filter braucht genau ein Medium ({{\"medium\": str, \"site\": str|null}}): {e}"
            ),
        )
    })
}

/// `null` gilt wie der Standardwert (leere Werte bzw. Summen).
fn or_default<T: DeserializeOwned + Default>(what: &str, json: &str) -> ApiResult<T> {
    Ok(parse::<Option<T>>(what, json)?.unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn example() -> String {
        serde_json::to_string(&crate::beispiel()).unwrap()
    }

    fn value(s: ApiResult<String>) -> Value {
        serde_json::from_str(&s.unwrap()).unwrap()
    }

    #[test]
    fn normalize_ok_and_error() {
        let once = energy_normalize(&example()).unwrap();
        assert_eq!(energy_normalize(&once).unwrap(), once);

        let mut cfg = crate::beispiel();
        cfg.edges
            .push(serde_json::from_value(json!({"from": "hk1_4a", "to": "kessel_4a"})).unwrap());
        let err = energy_normalize(&serde_json::to_string(&cfg).unwrap()).unwrap_err();
        assert_eq!(err.code, "invalid");
        let back: Value = serde_json::from_str(&err.to_json()).unwrap();
        assert_eq!(back["issues"][0]["code"], "cycle");
        assert_eq!(
            value(energy_diagnose(&serde_json::to_string(&cfg).unwrap()))[0]["level"],
            "error"
        );
        assert!(energy_flow(&serde_json::to_string(&cfg).unwrap(), "{}", "null").is_err());

        assert_eq!(energy_normalize("{").unwrap_err().code, "bad_json");
    }

    #[test]
    fn flow_layout_balance_roundtrip() {
        let f = value(energy_flow(
            &example(),
            r#"{"zaehler_birkenweg": 10}"#,
            r#"{"medium": "electricity", "site": null}"#,
        ));
        assert_eq!(f["nodes"]["zaehler_birkenweg"]["status"], "ok");
        assert_eq!(
            f["edges"][0],
            json!({"from": "netz", "to": "zaehler_birkenweg", "power": 10.0, "direction": 1})
        );
        assert_eq!(
            f["rest"][0],
            json!({"parent": "zaehler_birkenweg", "power": 10.0})
        );

        let l = value(energy_layout(&example(), r#"{"medium": "heat"}"#));
        assert_eq!(
            l["nodes"]["kessel_4a"],
            json!({"x": 0.0, "y": 88.0, "layer": 0})
        );
        assert!(l["nodes"]["rest:kessel_4a"].is_object());

        let b = value(energy_balance(
            &example(),
            r#"{"zaehler_birkenweg": {"in": 7}}"#,
            "null",
            r#"{"medium": "electricity"}"#,
        ));
        assert_eq!(b["total"], json!({"in": 7.0, "out": null}));
        assert_eq!(b["nodes"]["zaehler_birkenweg"]["complete"], false);
    }

    #[test]
    fn filter_needs_exactly_one_medium() {
        let cfg = example();
        for bad in [
            "null",
            "{}",
            r#"{"site": "birkenweg"}"#,
            r#"{"medium": ["gas", "heat"]}"#,
            r#"{"medium": "plasma"}"#,
            "{",
        ] {
            let errors = [
                energy_flow(&cfg, "{}", bad),
                energy_layout(&cfg, bad),
                energy_balance(&cfg, "{}", "{}", bad),
            ];
            for e in errors {
                assert_eq!(e.unwrap_err().code, "invalid_filter", "{bad}");
            }
        }
    }

    #[test]
    fn odd_input_gives_errors_not_panics() {
        // Doppelte IDs, Zyklus über doppelte Knoten, Kanten ins Leere, riesige Zahlen, negative Positionen
        let cfg = r#"{"nodes": [
            {"id": "a", "medium": "electricity", "kind": "meter", "measurement": "full", "position": {"x": -1e300, "y": 1e300}},
            {"id": "a", "medium": "electricity", "kind": "meter"},
            {"id": "b", "medium": "heat", "kind": "boiler", "measurement": "full"}],
            "edges": [{"from": "a", "to": "b"}, {"from": "b", "to": "a"}, {"from": "x", "to": "x"}],
            "heating_systems": [{"id": "h", "node": "a"}]}"#;
        let f = r#"{"medium": "electricity"}"#;
        assert_eq!(energy_normalize(cfg).unwrap_err().code, "invalid");
        assert!(!value(energy_diagnose(cfg)).as_array().unwrap().is_empty());
        assert_eq!(energy_flow(cfg, "{}", f).unwrap_err().code, "invalid");
        assert_eq!(energy_layout(cfg, f).unwrap_err().code, "invalid");
        assert_eq!(
            energy_balance(cfg, "{}", "{}", f).unwrap_err().code,
            "invalid"
        );

        let cfg = r#"{"nodes": [
            {"id": "a", "medium": "electricity", "kind": "meter", "measurement": "full", "position": {"x": -1e300, "y": 1e300}},
            {"id": "b", "medium": "electricity", "kind": "building", "measurement": "full"}],
            "edges": [{"from": "a", "to": "b"}, {"from": "a", "to": "b"}]}"#;
        let flow = energy_flow(cfg, r#"{"a": 1.7e308, "b": -1.7e308, "c": 1}"#, f);
        assert!(flow.is_ok());
        let sums = r#"{"a": {"in": 1.7e308, "out": -1.7e308}, "b": {"in": 0}}"#;
        assert!(energy_balance(cfg, sums, sums, f).is_ok());
        let l = value(energy_layout(cfg, f));
        assert_eq!(l["nodes"]["a"]["x"], 0.0);
        assert_eq!(
            energy_flow(cfg, r#"{"a": 1e999}"#, f).unwrap_err().code,
            "bad_json"
        );
        assert_eq!(
            energy_flow("{}", "null", f).map(|s| s.contains("\"rest\":[]")),
            Ok(true)
        );
        assert!(
            value(ems_suggest(
                r#"[{"entity_id": "sensor.boiler_hc"}, {"entity_id": "x"}]"#
            ))["systems"]
                .is_array()
        );
    }

    #[test]
    fn heating_roundtrip() {
        assert!(value(heating_templates())["generic"].is_object());
        let s = value(ems_suggest(
            r#"[{"entity_id": "sensor.boiler_curflowtemp", "name": "Vorlauf", "device_name": "Boiler", "unit": "°C"}]"#,
        ));
        assert_eq!(
            s["systems"][0]["mapping"]["boiler.flow_temp"],
            "sensor.boiler_curflowtemp"
        );
        assert_eq!(s["systems"][0]["circuits"], json!([]));
    }
}
