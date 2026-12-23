//! JSON-Schnittstelle (docs/architektur.md 2.2): Text rein, Text raus. Die Hüllen (py, wasm) reichen nur
//! durch. Jede Funktion mit Konfiguration normalisiert zuerst; Fehler ⇒ `ApiError` „invalid“ mit Issues.
//! Filter brauchen genau ein Medium und ein `root` aus diesem Medium, sonst `ApiError` „invalid_filter“.

use std::collections::BTreeMap;

use msp_common::{ApiError, ApiResult, has_errors, parse, to_json};
use serde::de::DeserializeOwned;

use crate::balance::InOut;
use crate::graph::Filter;
use crate::layout::Placed;
use crate::model::{EnergyConfig, Medium};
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
    let (config, filter) = filtered(config, filter)?;
    Ok(to_json(&crate::flow::flow(&config, &values, &filter)))
}

/// `EnergyConfig`, Filter → `Layout`
pub fn energy_layout(config: &str, filter: &str) -> ApiResult<String> {
    let (config, filter) = filtered(config, filter)?;
    Ok(to_json(&crate::layout::layout(&config, &filter)))
}

/// `EnergyConfig`, Summen, Summen des Vorzeitraums (`{node_id: {"in", "out"}}`), Filter → `Balance`
pub fn energy_balance(config: &str, sums: &str, previous: &str, filter: &str) -> ApiResult<String> {
    let sums: BTreeMap<String, InOut> = or_default("sums", sums)?;
    let previous: BTreeMap<String, InOut> = or_default("previous", previous)?;
    let (config, filter) = filtered(config, filter)?;
    Ok(to_json(&crate::balance::balance(
        &config, &sums, &previous, &filter,
    )))
}

/// Whiteboard: `EnergyConfig`, `[Medium]`, gerade gezogene `{node_id: [x, y]}` → `{node_id: Placed}`. Fehler in der Konfiguration (z. B. ein
/// Zyklus) verhindern das Bild nicht, sonst ließen sie sich dort nicht beheben.
pub fn energy_board(config: &str, media: &str, drag: &str) -> ApiResult<String> {
    let places: BTreeMap<String, Placed> = crate::board::dragged(
        &draft(config)?,
        &parse::<Vec<Medium>>("media", media)?,
        &parse("drag", drag)?,
    );
    Ok(to_json(&places))
}

/// Losgelassen: `{node_id: [x, y]}` → `EnergyConfig`
pub fn energy_move(config: &str, media: &str, positions: &str) -> ApiResult<String> {
    let media: Vec<Medium> = parse("media", media)?;
    let positions = parse("positions", positions)?;
    Ok(to_json(&crate::board::move_nodes(
        draft(config)?,
        &media,
        &positions,
    )))
}

pub fn energy_connect(config: &str, from: &str, to: &str) -> ApiResult<String> {
    Ok(to_json(&crate::board::connect(draft(config)?, from, to)?))
}

/// `ids`: Mitglieder; ohne sie eine leere Gruppe im ersten Medium
pub fn energy_group(
    config: &str,
    media: &str,
    ids: &str,
    id: &str,
    name: &str,
) -> ApiResult<String> {
    let ids: Vec<String> = parse("ids", ids)?;
    let media: Vec<Medium> = parse("media", media)?;
    let config = crate::board::group(draft(config)?, &media, &ids, id, name)?;
    Ok(to_json(&config))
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

/// Entwurf aus dem Editor, auch mit Fehlern
fn draft(config: &str) -> ApiResult<EnergyConfig> {
    parse("EnergyConfig", config)
}

fn valid(config: &str) -> ApiResult<EnergyConfig> {
    let (cfg, issues) = normalize(parse("EnergyConfig", config)?);
    if has_errors(&issues) {
        Err(ApiError::invalid(issues))
    } else {
        Ok(cfg)
    }
}

/// Geprüfte Konfiguration und Filter `{"medium": str, "site": str | null, "root": str | null}`; eine Liste, ein
/// fehlendes oder unbekanntes Medium oder ein `root`, das kein Knoten dieses Mediums ist ⇒ `invalid_filter`.
/// Ausgeblendete Knoten sind danach entfernt; ein ausgeblendetes `root` ergibt ein leeres Bild.
fn filtered(config: &str, filter: &str) -> ApiResult<(EnergyConfig, Filter)> {
    let invalid = |message: String| ApiError::new("invalid_filter", message);
    let filter: Filter = serde_json::from_str(filter).map_err(|e| {
        invalid(format!(
            "Filter braucht genau ein Medium ({{\"medium\": str, \"site\": str|null, \"root\": str|null}}): {e}"
        ))
    })?;
    let config = valid(config)?;
    if let Some(root) = &filter.root
        && !(config.nodes.iter()).any(|n| &n.id == root && n.medium == filter.medium)
    {
        return Err(invalid(format!(
            "Startknoten „{root}“ gibt es in diesem Medium nicht"
        )));
    }
    Ok((config.visible(), filter))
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
    fn hidden_nodes_are_not_shown() {
        let hide = |ids: &[&str]| {
            let mut cfg = crate::beispiel();
            for n in cfg
                .nodes
                .iter_mut()
                .filter(|n| ids.contains(&n.id.as_str()))
            {
                n.hidden = true;
            }
            serde_json::to_string(&cfg).unwrap()
        };
        let flow = |cfg: &str, filter: &str| {
            value(energy_flow(cfg, r#"{"zaehler_birkenweg": 1000}"#, filter))
        };
        let power = r#"{"medium": "electricity"}"#;
        let f = flow(&hide(&["wallbox"]), power);
        assert!(f["nodes"].get("wallbox").is_none() && f["nodes"]["gaestehaus"].is_object());
        // Zähler: was er versorgt, hängt am Netz
        let f = flow(&hide(&["zaehler_birkenweg"]), power);
        let edges = f["edges"].as_array().unwrap();
        assert!(
            edges
                .iter()
                .any(|e| e["from"] == "netz" && e["to"] == "werkstatt")
        );
        assert!(edges.iter().all(|e| e["from"] != "zaehler_birkenweg"));
        // ohne eigenen Standort bleibt der des ausgeblendeten Kessels
        let l = value(energy_layout(
            &hide(&["kessel_4a"]),
            r#"{"medium": "heat", "site": "lindenstrasse"}"#,
        ));
        assert!(l["nodes"]["ww_4a"].is_object() && l["nodes"].get("kessel_4a").is_none());
        // ausgeblendeter Startknoten: leer statt Fehler
        let f = flow(
            &hide(&["wallbox"]),
            r#"{"medium": "electricity", "root": "wallbox"}"#,
        );
        assert_eq!(f["nodes"], json!({}));
        // gespeichert und auf dem Whiteboard bleibt alles
        let saved = value(energy_normalize(&hide(&["wallbox"])));
        let nodes = saved["nodes"].as_array().unwrap();
        assert!(
            nodes
                .iter()
                .any(|n| n["id"] == "wallbox" && n["hidden"] == true)
        );
        let board = value(energy_board(
            &hide(&["wallbox"]),
            r#"["electricity"]"#,
            "{}",
        ));
        assert!(board["wallbox"].is_object());
    }

    #[test]
    fn hidden_frame_and_member() {
        let node = |id: &str, kind: &str, hidden: bool| json!({"id": id, "medium": "electricity", "kind": kind, "hidden": hidden});
        let edges = |frame: bool, member: bool| {
            let cfg: EnergyConfig = serde_json::from_value(json!({
                "nodes": [node("netz", "grid", false), node("pv", "pv", false), node("hof", "group", frame),
                    node("a", "building", member), node("b", "building", false), node("c", "consumer", false)],
                "edges": [{"from": "netz", "to": "hof"}, {"from": "hof", "to": "a"}, {"from": "hof", "to": "b"},
                    {"from": "pv", "to": "b"}, {"from": "a", "to": "c"}]
            }))
            .unwrap();
            let edge = |e: crate::model::Edge| format!("{}>{}", e.from, e.to);
            cfg.visible()
                .edges
                .into_iter()
                .map(edge)
                .collect::<Vec<_>>()
        };
        // Rahmen weg: Mitglieder hängen an seiner Leitung, wer eine eigene hat, behält nur die
        assert_eq!(edges(true, false), ["pv>b", "a>c", "netz>a"]);
        // Mitglied weg: sein Verbraucher rückt nicht in den Rahmen
        assert_eq!(edges(false, true), ["netz>hof", "hof>b", "pv>b", "netz>c"]);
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
            json!({"x": 0.0, "y": 88.0, "width": 160.0, "height": 64.0, "layer": 0})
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
    fn filter_root_must_exist_in_the_medium() {
        let run = |cfg: &str, f: &str| {
            [
                energy_flow(cfg, "{}", f),
                energy_layout(cfg, f),
                energy_balance(cfg, "{}", "{}", f),
            ]
        };
        let cfg = example();
        // unbekannt, leer, anderes Medium
        for root in ["gibt_es_nicht", "", "kessel_4a"] {
            let f = json!({"medium": "electricity", "root": root}).to_string();
            for e in run(&cfg, &f) {
                let e = e.unwrap_err();
                assert_eq!(e.code, "invalid_filter", "{root}");
                assert!(e.message.contains(&format!("„{root}“")), "{}", e.message);
            }
        }
        let f = r#"{"medium": "heat", "root": "hk1_4a"}"#;
        let [flow, layout, balance] = run(&cfg, f).map(value);
        for out in [&flow, &balance] {
            let ids: Vec<&String> = out["nodes"].as_object().unwrap().keys().collect();
            assert_eq!(ids, ["haus_4a", "hk1_4a"]);
        }
        assert_eq!(
            layout["nodes"]["hk1_4a"],
            json!({"x": 0.0, "y": 0.0, "width": 160.0, "height": 64.0, "layer": 0})
        );
        // Zyklus: Fehler der Konfiguration, wie ohne `root`
        let mut broken = crate::beispiel();
        broken
            .edges
            .push(serde_json::from_value(json!({"from": "haus_4a", "to": "hk1_4a"})).unwrap());
        for e in run(&serde_json::to_string(&broken).unwrap(), f) {
            assert_eq!(e.unwrap_err().code, "invalid");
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
