//! JSON-Schnittstelle für die Hüllen `rust/py` und `rust/wasm` (docs/architektur.md 2.1): JSON-Text rein,
//! JSON-Text raus, Fehler als `ApiError`.

use msp_common::{ApiError, ApiResult, Issue, has_errors, parse, to_json};
use serde_json::json;

use crate::model::SitesConfig;
use crate::plans::PlansConfig;

/// Normalisierte `SitesConfig`; bei Hinweisen der Stufe `error` ein Fehler `invalid` mit allen Hinweisen.
pub fn sites_normalize(config: &str) -> ApiResult<String> {
    Ok(to_json(&checked(config)?.0))
}

/// `{"config": SitesConfig, "issues": [Issue]}`: wie `sites_normalize`, dazu die Warnungen.
pub fn sites_check(config: &str) -> ApiResult<String> {
    let (config, issues) = checked(config)?;
    Ok(to_json(&json!({"config": config, "issues": issues})))
}

fn checked(config: &str) -> ApiResult<(SitesConfig, Vec<Issue>)> {
    let (config, issues) = crate::normalize::normalize(parse("SitesConfig", config)?);
    if has_errors(&issues) {
        return Err(ApiError::invalid(issues));
    }
    Ok((config, issues))
}

/// `{site_id: {"floors": [..], "areas": [..], "extra_areas": [..]}}`
pub fn sites_resolve(config: &str, registry: &str) -> ApiResult<String> {
    let config: SitesConfig = parse("SitesConfig", config)?;
    Ok(to_json(&crate::resolve::resolve(
        &config,
        &parse("Registry", registry)?,
    )))
}

/// `[Issue]`
pub fn sites_diagnose(config: &str, registry: &str) -> ApiResult<String> {
    let config: SitesConfig = parse("SitesConfig", config)?;
    Ok(to_json(&crate::diagnose::diagnose(
        &config,
        &parse("Registry", registry)?,
    )))
}

/// `[{"device", "entity", "area", "also"}]`: Raumvorschläge nach Namen; `own` sind die Entitäten mit eigenem Namen.
pub fn assign_suggest(config: &str, registry: &str, own: &str) -> ApiResult<String> {
    let config: SitesConfig = parse("SitesConfig", config)?;
    Ok(to_json(&crate::suggest::suggest(
        &config,
        &parse("Registry", registry)?,
        &parse("own", own)?,
    )))
}

/// Normalisierte `PlansConfig`; bei Hinweisen der Stufe `error` ein Fehler `invalid` mit allen Hinweisen.
pub fn plans_normalize(config: &str) -> ApiResult<String> {
    let (config, issues) = crate::plans::normalize(parse("PlansConfig", config)?, None);
    if has_errors(&issues) {
        return Err(ApiError::invalid(issues));
    }
    Ok(to_json(&config))
}

/// `[Issue]` der Lagepläne (Fehler und Warnungen, auch zu Standort und Etage)
pub fn plans_diagnose(config: &str, sites: &str) -> ApiResult<String> {
    let sites: SitesConfig = parse("SitesConfig", sites)?;
    let config: PlansConfig = parse("PlansConfig", config)?;
    Ok(to_json(&crate::plans::normalize(config, Some(&sites)).1))
}

/// `{"sites": SitesConfig, "energy": EnergyConfig, "plans": [..], "issues": [Issue]}`
pub fn migrate_v04(old: &str, registry: &str) -> ApiResult<String> {
    let old = parse("Konfiguration 0.4", old)?;
    Ok(to_json(&crate::migrate::migrate_v04(
        old,
        &parse("Registry", registry)?,
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn value(s: &str) -> Value {
        serde_json::from_str(s).unwrap()
    }

    const REGISTRY: &str = r#"{"floors": [{"floor_id": "eg", "name": "EG"}],
        "areas": [{"area_id": "kueche", "name": "Küche", "floor_id": "eg"}, {"area_id": "hof", "name": "Hof"}]}"#;

    #[test]
    fn normalize_ok_and_invalid() {
        let out = value(&sites_normalize(r#"{"sites": [{"id": " a ", "name": "A"}]}"#).unwrap());
        assert_eq!(out["sites"][0]["id"], json!("a"));
        assert_eq!(out["sites"][0]["icon"], json!("mdi:home"));
        assert_eq!(out["general"]["domains"].as_array().unwrap().len(), 12);

        // nur Warnungen: trotzdem gültig
        assert!(
            sites_normalize(r#"{"sites": [{"id": "a", "name": "A", "icon": "home"}]}"#).is_ok()
        );

        let err = sites_normalize(r#"{"sites": [{"id": "A", "name": ""}]}"#).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert_eq!(err.issues.len(), 2);
        let err = value(&err.to_json());
        assert_eq!(err["issues"][0]["level"], json!("error"));
        assert_eq!(err["issues"][0]["path"], json!("sites[0].id"));

        assert_eq!(sites_normalize("{kaputt").unwrap_err().code, "bad_json");
    }

    #[test]
    fn check_returns_warnings() {
        let config =
            r#"{"sites": [{"id": " a ", "name": "A", "icon": "home", "floors": ["eg", "eg"]}]}"#;
        let out = value(&sites_check(config).unwrap());
        assert_eq!(out["config"], value(&sites_normalize(config).unwrap()));
        let codes: Vec<_> = (out["issues"].as_array().unwrap().iter())
            .map(|i| (i["level"].as_str(), i["code"].as_str(), i["path"].as_str()))
            .collect();
        assert_eq!(
            codes,
            [
                (Some("warning"), Some("icon_prefix"), Some("sites[0].icon")),
                (
                    Some("warning"),
                    Some("duplicate_floor"),
                    Some("sites[0].floors[1]")
                ),
            ]
        );
        assert_eq!(value(&sites_check("{}").unwrap())["issues"], json!([]));
        // Fehler wie bei sites_normalize
        for bad in [
            r#"{"sites": [{"id": "A", "name": "", "icon": "home"}]}"#,
            "{kaputt",
        ] {
            assert_eq!(
                sites_check(bad).unwrap_err(),
                sites_normalize(bad).unwrap_err()
            );
        }
    }

    #[test]
    fn plans_format() {
        let out = value(
            &plans_normalize(
                r#"{"plans": [{"name": "Hof", "image": "plan-0123456789abcdef.png"}]}"#,
            )
            .unwrap(),
        );
        assert_eq!(
            out,
            json!({"plans": [{"id": "hof", "name": "Hof", "site": null, "floor": null,
                              "image": "plan-0123456789abcdef.png", "width": null, "height": null, "markers": []}]})
        );
        let err =
            plans_normalize(r#"{"plans": [{"name": "Hof", "image": "../x.png"}]}"#).unwrap_err();
        assert_eq!(
            (err.code.as_str(), err.issues[0].path.as_str()),
            ("invalid", "plans[0].image")
        );
        let issues =
            value(&plans_diagnose(r#"{"plans": [{"name": "Hof", "site": "weg"}]}"#, "{}").unwrap());
        assert_eq!(issues[0]["code"], json!("unknown_site"));
        assert_eq!(
            plans_normalize(r#"{"plans": [{"width": -1}]}"#)
                .unwrap_err()
                .code,
            "bad_json"
        );
    }

    #[test]
    fn resolve_format() {
        let out = sites_resolve(
            r#"{"sites": [{"id": "a", "name": "A", "floors": ["eg"], "areas": ["hof"]}]}"#,
            REGISTRY,
        );
        assert_eq!(
            value(&out.unwrap()),
            json!({"a": {"floors": ["eg"], "areas": ["kueche", "hof"], "extra_areas": ["hof"]}})
        );
        assert_eq!(
            sites_resolve("{}", r#"{"floors": 5}"#).unwrap_err().code,
            "bad_json"
        );
    }

    #[test]
    fn diagnose_format() {
        let out = value(
            &sites_diagnose(
                r#"{"sites": [{"id": "a", "name": "A", "areas": ["teich"]}]}"#,
                REGISTRY,
            )
            .unwrap(),
        );
        let issues = out.as_array().unwrap();
        assert_eq!(
            issues[0],
            json!({"level": "warning", "code": "unknown_area", "path": "sites[0].areas[0]",
            "message": "Bereich „teich“ gibt es in Home Assistant nicht", "node": null})
        );
    }

    /// Keine Panik über die Schnittstelle: jede Eingabe ergibt ein Ergebnis oder einen Fehler.
    #[test]
    fn odd_input_never_panics() {
        let deep = format!("{}{}", "[".repeat(5000), "]".repeat(5000));
        let configs = [
            "null",
            "[]",
            "\"x\"",
            "1e400",
            "{}",
            deep.as_str(),
            r#"{"sites": null}"#,
            r#"{"sites": [null, 1, {"id": 5}]}"#,
            r#"{"sites": [{"id": "a", "name": "A", "floors": ["eg", "eg"], "areas": ["eg", "hof"], "mode": "direct"},
                          {"id": "a", "name": "", "floors": ["eg"], "users": ["u", "u"]}], "general": {"domains": []}}"#,
        ];
        let registries = [
            "{}",
            "null",
            REGISTRY,
            r#"{"entities": [{"entity_id": "x"}], "devices": [{"id": "d", "parent_device_id": "d"}],
                "floors": [{"floor_id": "eg", "name": "EG", "level": 99999999999}]}"#,
        ];
        for config in configs {
            let _ = sites_normalize(config);
            let _ = plans_normalize(config);
            let _ = plans_diagnose(config, config);
            for registry in registries {
                let _ = sites_resolve(config, registry);
                let _ = sites_diagnose(config, registry);
                let _ = migrate_v04(config, registry);
                let _ = assign_suggest(config, registry, "[]");
            }
        }
        // 0.4: jede Form an jeder Stelle
        for v in [
            json!(null),
            json!(true),
            json!(-1.5),
            json!("x"),
            json!([]),
            json!({}),
            json!([null, 1, "a", {}, [[]]]),
        ] {
            let old = json!({
                "wetter": v, "aussentemperatur": v, "favoriten_label": v, "plaene": [v, {"id": v, "name": v, "standort": v,
                    "bild": v, "breite": v, "hoehe": v, "entwurf": v, "punkte": [v, {"entity": v, "x": v, "y": v, "name": v, "icon": v, "entwurf": v}]}],
                "standorte": [v, {"id": v, "name": v, "icon": v, "etagen": v, "bereiche": v, "bereiche_titel": v, "entwurf": v},
                              {"etagen": [v, {"id": v, "name": v}], "bereiche": [v]}],
                "benutzer": [v, {"id": v, "name": v, "standorte": v, "entwurf": v}, {"name": "x", "standorte": [v]}],
                "versorgung": [v, {"id": v, "art": "strom", "name": v, "standorte": v, "messung": v, "geplant": v,
                                   "netz": v, "netz_umkehren": v, "leistung": v, "solar": v, "solar_heute": v,
                                   "verbrauch_heute": v, "bezug_heute": v, "einspeisung_heute": v, "versorgt": v},
                               {"art": v, "standorte": [v], "versorgt": [v, {"standort": v, "name": v, "leistung": v}]}]
            });
            let registry = r#"{"users": [{"id": "u", "name": null}, {"id": "x", "name": "X"}]}"#;
            assert!(migrate_v04(&old.to_string(), registry).is_ok(), "{old}");
            assert!(migrate_v04(&old.to_string(), REGISTRY).is_ok(), "{old}");
        }
    }

    #[test]
    fn migrate_format() {
        let out = value(
            &migrate_v04(
                r#"{"standorte": [{"id": "a", "name": "A", "etagen": ["eg"]}]}"#,
                REGISTRY,
            )
            .unwrap(),
        );
        assert_eq!(out["sites"]["sites"][0]["floors"], json!(["eg"]));
        assert_eq!(
            out["energy"],
            json!({"nodes": [], "edges": [], "heating_systems": []})
        );
        assert_eq!(out["plans"], json!([]));
        assert!(out["issues"].is_array());
    }
}
