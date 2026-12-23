//! Heizanlagen: Vorlagen `ems_esp` und `generic` (Plan 7.4) und Vorschläge für die EMS-ESP-Zuordnung.
//!
//! Namensschema der EMS-ESP-Entitäten (MQTT-Discovery, Quelle: emsesp/EMS-ESP32 `src/core/mqtt.cpp`,
//! `docs/dump_entities.csv`): `<präfix>_<gerät>[_<tag>]_<wert>`.
//! - Präfix: leer (Einzelinstanz) oder der MQTT-Basisname, Standard `ems-esp` (HA macht `ems_esp` daraus).
//! - Gerät: `boiler`, `thermostat`, `mixer`, `heatsource`; Tag: `hc1`… für Heizkreise, `dhw` für Warmwasser, `ahs1`…
//!   für den alternativen Wärmeerzeuger (AWE-Modul AM200: Kachelofen, Holzkessel); der Tag zählt beim Erkennen nicht.
//! - Alles, was die Vorlage nicht kennt, zeigt die Karte unter „Alle Werte“ (alle Entitäten der EMS-Geräte).
//! - Wert: Kurzname (`curflowtemp`, Standard) oder langer Name (`current_flow_temperature`, Format „v3.4“).
//! - Warmwasser: bis 3.6 und im Format „3.6-kompatibel“ `ww…` ohne Tag (`boiler_wwcurtemp`), seit 3.7
//!   `dhw_…` (`boiler_dhw_curtemp`); lange Namen immer `boiler_dhw_…`. Ein eigenes Warmwassermodul meldet sich als
//!   Gerät `water` (`water_dhw_temp`, bis 3.6 `mixer_wwc1_wwtemp`) und geht dem Kessel vor.
//!
//! Erkannt wird am Objektteil der Entitäts-ID (klein, alles außer a–z/0–9 wird `_`). Je Präfix entsteht eine
//! Anlage; Heizkreise je Nummer `hcN`. Kandidaten müssen Domain und (falls beide bekannt) Einheit erfüllen;
//! bei mehreren gewinnt das frühere Muster, dann die kleinere Entitäts-ID.
//! `score` = gefundene Werte / erwartete Werte (Anlagenwerte + Heizkreiswerte × gefundene Heizkreise; der zweite
//! Wärmeerzeuger nur, wenn etwas von ihm da ist).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Ein Wert einer Vorlage.
pub struct ValueDef {
    pub key: &'static str,
    pub de: &'static str,
    pub en: &'static str,
    /// erwartete Domains (die erste ist die übliche)
    pub domains: &'static [&'static str],
    /// erwartete Einheit
    pub unit: Option<&'static str>,
    /// EMS-ESP-Muster (Objekt-ID ohne Präfix, `hc#` = Heizkreisnummer), in Vorzugsreihenfolge
    pub ems: &'static [&'static str],
}

const TEMP: &[&str] = &["sensor", "number", "input_number"];
const ON_OFF: &[&str] = &["binary_sensor", "switch", "input_boolean"];
const C: Option<&str> = Some("°C");
const PERCENT: Option<&str> = Some("%");
const SENSOR: &[&str] = &["sensor"];
const SWITCH: &[&str] = &["switch", "input_boolean"];

const fn def(
    key: &'static str,
    [de, en]: [&'static str; 2],
    domains: &'static [&'static str],
    unit: Option<&'static str>,
    ems: &'static [&'static str],
) -> ValueDef {
    ValueDef {
        key,
        de,
        en,
        domains,
        unit,
        ems,
    }
}

/// Werte der Anlage (Kessel, Warmwasser, zweiter Wärmeerzeuger, Außentemperatur).
pub const SYSTEM_VALUES: &[ValueDef] = &[
    ValueDef {
        key: "boiler.burner",
        de: "Brenner",
        en: "Burner",
        domains: ON_OFF,
        unit: None,
        ems: &["boiler_burngas", "boiler_gas"],
    },
    ValueDef {
        key: "boiler.modulation",
        de: "Modulation",
        en: "Modulation",
        domains: &["sensor"],
        unit: Some("%"),
        ems: &["boiler_curburnpow", "boiler_burner_current_power"],
    },
    ValueDef {
        key: "boiler.flow_temp",
        de: "Vorlauf",
        en: "Flow temperature",
        domains: TEMP,
        unit: C,
        ems: &["boiler_curflowtemp", "boiler_current_flow_temperature"],
    },
    ValueDef {
        key: "boiler.flow_temp_set",
        de: "Vorlauf soll",
        en: "Flow temperature setpoint",
        domains: TEMP,
        unit: C,
        ems: &["boiler_selflowtemp", "boiler_selected_flow_temperature"],
    },
    ValueDef {
        key: "boiler.return_temp",
        de: "Rücklauf",
        en: "Return temperature",
        domains: TEMP,
        unit: C,
        ems: &["boiler_rettemp", "boiler_return_temperature"],
    },
    ValueDef {
        key: "boiler.pump",
        de: "Kesselpumpe",
        en: "Boiler pump",
        domains: ON_OFF,
        unit: None,
        ems: &["boiler_heatingpump", "boiler_heating_pump"],
    },
    def(
        "boiler.pump_mod",
        ["Pumpenleistung", "Pump power"],
        SENSOR,
        PERCENT,
        &["boiler_heatingpumpmod", "boiler_heating_pump_modulation"],
    ),
    def(
        "boiler.pressure",
        ["Druck", "Pressure"],
        SENSOR,
        Some("bar"),
        &["boiler_syspress", "boiler_system_pressure"],
    ),
    def(
        "boiler.exhaust_temp",
        ["Abgas", "Exhaust"],
        SENSOR,
        C,
        &["boiler_exhausttemp", "boiler_exhaust_temperature"],
    ),
    def(
        "boiler.status",
        ["Statuscode", "Status code"],
        SENSOR,
        None,
        &["boiler_servicecode", "boiler_service_code"],
    ),
    def(
        "boiler.enabled",
        ["Heizbetrieb", "Heating"],
        SWITCH,
        None,
        &["boiler_heatingactivated", "boiler_heating_activated"],
    ),
    ValueDef {
        key: "dhw.temp",
        de: "Warmwasser",
        en: "Hot water temperature",
        domains: TEMP,
        unit: C,
        ems: &[
            "water_dhw_temp",
            "water_dhw_wwtemp",
            "water_dhw_current_temperature",
            "boiler_dhw_curtemp",
            "boiler_wwcurtemp",
            "boiler_dhw_current_intern_temperature",
        ],
    },
    ValueDef {
        key: "dhw.temp_set",
        de: "Warmwasser soll",
        en: "Hot water setpoint",
        domains: TEMP,
        unit: C,
        ems: &[
            "water_dhw_seltemp",
            "water_dhw_selected_temperature",
            "boiler_dhw_settemp",
            "boiler_wwsettemp",
            "boiler_dhw_set_temperature",
            "boiler_dhw_seltemp",
            "boiler_wwseltemp",
            "boiler_dhw_selected_temperature",
        ],
    },
    ValueDef {
        key: "dhw.charge_pump",
        de: "Ladepumpe",
        en: "Charge pump",
        domains: ON_OFF,
        unit: None,
        // ohne Ladepumpe (Kombitherme): „Laden“ als Ersatz
        ems: &[
            "water_dhw_pump",
            "water_dhw_pumpstatus",
            "boiler_dhw_chargepump",
            "boiler_wwchargepump",
            "boiler_dhw_charge_pump",
            "boiler_dhw_charging",
            "boiler_wwcharging",
        ],
    },
    def(
        "dhw.circulation",
        ["Zirkulation", "Circulation"],
        ON_OFF,
        None,
        &[
            "water_dhw_circ",
            "water_dhw_circulation_active",
            "boiler_dhw_circ",
            "boiler_wwcirc",
            "boiler_dhw_circulation_active",
        ],
    ),
    def(
        "dhw.once",
        ["Einmal laden", "Charge once"],
        SWITCH,
        None,
        &[
            "boiler_dhw_onetime",
            "boiler_wwonetime",
            "boiler_dhw_one_time_charging",
        ],
    ),
    def(
        "dhw.enabled",
        ["Warmwasserbereitung", "Hot water heating"],
        SWITCH,
        None,
        &["boiler_dhw_activated", "boiler_wwactivated"],
    ),
    def(
        "source.flow_temp",
        ["Vorlauf", "Flow temperature"],
        TEMP,
        C,
        &[
            "heatsource_altflowtemp",
            "heatsource_aflowtemp",
            "heatsource_alternative_hs_flow_temperature",
        ],
    ),
    def(
        "source.return_temp",
        ["Rücklauf", "Return temperature"],
        TEMP,
        C,
        &[
            "heatsource_altrettemp",
            "heatsource_arettemp",
            "heatsource_alternative_hs_return_temperature",
        ],
    ),
    def(
        "source.pump",
        ["Pumpe", "Pump"],
        ON_OFF,
        None,
        &["heatsource_apump", "heatsource_alternative_hs_pump"],
    ),
    def(
        "source.pump_mod",
        ["Pumpenleistung", "Pump power"],
        SENSOR,
        PERCENT,
        &[
            "heatsource_apumpmod",
            "heatsource_alternative_hs_pump_modulation",
        ],
    ),
    def(
        "source.buffer_top",
        ["Puffer oben", "Buffer top"],
        TEMP,
        C,
        &[
            "heatsource_cyltoptemp",
            "heatsource_acyltoptemp",
            "heatsource_cylinder_top_temperature",
        ],
    ),
    def(
        "source.buffer_center",
        ["Puffer Mitte", "Buffer center"],
        TEMP,
        C,
        &[
            "heatsource_cylcentertemp",
            "heatsource_acylcentertemp",
            "heatsource_cylinder_center_temperature",
        ],
    ),
    def(
        "source.buffer_bottom",
        ["Puffer unten", "Buffer bottom"],
        TEMP,
        C,
        &[
            "heatsource_cylbottomtemp",
            "heatsource_acylbottomtemp",
            "heatsource_cylinder_bottom_temperature",
        ],
    ),
    def(
        "source.flue_temp",
        ["Abgas", "Flue gas"],
        SENSOR,
        C,
        &["heatsource_fluegastemp", "heatsource_flue_gas_temperature"],
    ),
    def(
        "source.enabled",
        ["Freigabe", "Enabled"],
        SWITCH,
        None,
        &[
            "heatsource_ahsactivated",
            "heatsource_alternate_heat_source_activation",
        ],
    ),
    ValueDef {
        key: "outdoor.temp",
        de: "Außentemperatur",
        en: "Outdoor temperature",
        domains: TEMP,
        unit: C,
        ems: &[
            "boiler_outdoortemp",
            "boiler_outside_temperature",
            "thermostat_dampedoutdoortemp",
            "thermostat_damped_outdoor_temperature",
        ],
    },
];

/// Werte eines Heizkreises (Schlüssel in `circuits[].mapping`).
pub const CIRCUIT_VALUES: &[ValueDef] = &[
    ValueDef {
        key: "flow_temp",
        de: "Vorlauf",
        en: "Flow temperature",
        domains: TEMP,
        unit: C,
        ems: &["mixer_hc#_flowtemphc", "mixer_hc#_flow_temperature_tc1"],
    },
    ValueDef {
        key: "flow_temp_set",
        de: "Vorlauf soll",
        en: "Flow temperature setpoint",
        domains: TEMP,
        unit: C,
        ems: &[
            "thermostat_hc#_targetflowtemp",
            "thermostat_hc#_target_flow_temperature",
        ],
    },
    ValueDef {
        key: "pump",
        de: "Pumpe",
        en: "Pump",
        domains: ON_OFF,
        unit: None,
        ems: &["mixer_hc#_pumpstatus", "mixer_hc#_pump_status_pc1"],
    },
    def(
        "valve",
        ["Mischer", "Mixing valve"],
        SENSOR,
        PERCENT,
        &[
            "mixer_hc#_valvestatus",
            "mixer_hc#_mixing_valve_actuator_vc1",
        ],
    ),
    ValueDef {
        key: "mode",
        de: "Modus",
        en: "Mode",
        domains: &["select", "sensor", "input_select"],
        unit: None,
        ems: &["thermostat_hc#_mode", "thermostat_hc#_operating_mode"],
    },
    ValueDef {
        key: "room_temp",
        de: "Raumtemperatur",
        en: "Room temperature",
        domains: TEMP,
        unit: C,
        ems: &[
            "thermostat_hc#_currtemp",
            "thermostat_hc#_current_room_temperature",
        ],
    },
    def(
        "room_temp_set",
        ["Raum soll", "Room setpoint"],
        TEMP,
        C,
        &[
            "thermostat_hc#_seltemp",
            "thermostat_hc#_selected_room_temperature",
        ],
    ),
];

/// Vorlage `generic`: Kessel-Grundwerte, dazu frei benannte Werte (Holz, Öl, Anlagen ohne Bus).
const GENERIC_SYSTEM: &[&str] = &[
    "boiler.burner",
    "boiler.flow_temp",
    "boiler.return_temp",
    "outdoor.temp",
];
const GENERIC_CIRCUIT: &[&str] = &["flow_temp", "pump"];

/// `{"ems_esp": Vorlage, "generic": Vorlage}`, Vorlage = `{"name", "values", "circuit_values", "free_values"}`.
pub fn templates() -> Value {
    let describe = |defs: &[ValueDef], only: Option<&[&str]>| -> Vec<Value> {
        defs.iter()
            .filter(|d| only.is_none_or(|keys| keys.contains(&d.key)))
            .map(|d| {
                json!({"key": d.key, "label": {"de": d.de, "en": d.en}, "domains": d.domains, "unit": d.unit})
            })
            .collect()
    };
    json!({
        "ems_esp": {
            "name": {"de": "EMS-ESP (Buderus, Bosch, Junkers …)", "en": "EMS-ESP (Buderus, Bosch, Junkers …)"},
            "values": describe(SYSTEM_VALUES, None),
            "circuit_values": describe(CIRCUIT_VALUES, None),
            "free_values": false
        },
        "generic": {
            "name": {"de": "Allgemein (Holz, Öl, ohne Bus)", "en": "Generic (wood, oil, no bus)"},
            "values": describe(SYSTEM_VALUES, Some(GENERIC_SYSTEM)),
            "circuit_values": describe(CIRCUIT_VALUES, Some(GENERIC_CIRCUIT)),
            "free_values": true
        }
    })
}

/// Eingabe für [`ems_suggest`]; `name` und `device_name` werden (noch) nicht ausgewertet.
#[derive(Debug, Clone, Deserialize)]
pub struct EntityInfo {
    pub entity_id: String,
    #[serde(default)]
    pub unit: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Suggestions {
    pub systems: Vec<SystemSuggestion>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SystemSuggestion {
    pub mapping: BTreeMap<String, String>,
    pub circuits: Vec<CircuitSuggestion>,
    pub score: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CircuitSuggestion {
    pub name: String,
    pub mapping: BTreeMap<String, String>,
}

/// Bester Treffer je Schlüssel: (Rang des Musters, entity_id).
type Found = BTreeMap<&'static str, (usize, String)>;

pub fn ems_suggest(entities: &[EntityInfo]) -> Suggestions {
    // Präfix → (Anlagenwerte, Heizkreis-Nr. → Werte)
    let mut by_prefix: BTreeMap<String, (Found, BTreeMap<u32, Found>)> = BTreeMap::new();
    for e in entities {
        let Some((domain, object)) = e.entity_id.split_once('.') else {
            continue;
        };
        let Some((prefix, pattern, hc)) = split(object) else {
            continue;
        };
        let defs = if hc.is_some() {
            CIRCUIT_VALUES
        } else {
            SYSTEM_VALUES
        };
        for d in defs {
            let Some(rank) = d.ems.iter().position(|p| *p == pattern) else {
                continue;
            };
            if !d.domains.contains(&domain) || !unit_ok(d.unit, e.unit.as_deref()) {
                continue;
            }
            let (system, circuits) = by_prefix.entry(prefix.clone()).or_default();
            let found = match hc {
                Some(n) => circuits.entry(n).or_default(),
                None => system,
            };
            let candidate = (rank, e.entity_id.clone());
            if found.get(d.key).is_none_or(|best| candidate < *best) {
                found.insert(d.key, candidate);
            }
        }
    }

    let ids = |found: Found| -> BTreeMap<String, String> {
        found
            .into_iter()
            .map(|(k, (_, id))| (k.to_string(), id))
            .collect()
    };
    let mut systems: Vec<SystemSuggestion> = by_prefix
        .into_values()
        .map(|(system, circuits)| {
            let found = system.len() + circuits.values().map(BTreeMap::len).sum::<usize>();
            // Einen zweiten Wärmeerzeuger haben die wenigsten, sein Fehlen zählt nicht als Lücke
            let second = |k: &str| k.starts_with("source.");
            let expected = (SYSTEM_VALUES.iter())
                .filter(|d| !second(d.key) || system.keys().any(|k| second(k)))
                .count()
                + CIRCUIT_VALUES.len() * circuits.len();
            SystemSuggestion {
                mapping: ids(system),
                circuits: circuits
                    .into_iter()
                    .map(|(n, m)| CircuitSuggestion {
                        name: format!("HK{n}"),
                        mapping: ids(m),
                    })
                    .collect(),
                score: found as f64 / expected as f64,
            }
        })
        .collect();
    systems.sort_by(|a, b| b.score.total_cmp(&a.score));
    Suggestions { systems }
}

/// Objekt-ID → (Präfix, Muster mit `hc#`, Heizkreis-Nr.), wenn ein EMS-ESP-Gerät darin vorkommt.
fn split(object: &str) -> Option<(String, String, Option<u32>)> {
    let clean: String = object
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    let mut tokens: Vec<&str> = clean.split('_').filter(|t| !t.is_empty()).collect();
    let water = |t: Option<&&str>| t.is_some_and(|t| numbered(t, "dhw") || numbered(t, "wwc"));
    let i = (0..tokens.len()).find(|&i| match tokens[i] {
        "boiler" | "thermostat" | "mixer" | "heatsource" => true,
        "water" => water(tokens.get(i + 1)),
        _ => false,
    })?;
    if matches!(tokens[i], "water" | "mixer") && water(tokens.get(i + 1)) {
        (tokens[i], tokens[i + 1]) = ("water", "dhw");
    }
    if tokens[i] == "heatsource" && tokens.get(i + 1).is_some_and(|t| numbered(t, "ahs")) {
        tokens.remove(i + 1);
    }
    let hc = tokens
        .get(i + 1)
        .and_then(|t| t.strip_prefix("hc")?.parse::<u32>().ok());
    if hc.is_some() {
        tokens[i + 1] = "hc#";
    }
    Some((tokens[..i].join("_"), tokens[i..].join("_"), hc))
}

/// `dhw`, `dhw1`, `ahs2` …
fn numbered(token: &str, tag: &str) -> bool {
    (token.strip_prefix(tag)).is_some_and(|n| n.chars().all(|c| c.is_ascii_digit()))
}

fn unit_ok(want: Option<&str>, have: Option<&str>) -> bool {
    let norm = |u: &str| u.replace('°', "").trim().to_lowercase();
    match (want, have.filter(|u| !u.trim().is_empty())) {
        (Some(w), Some(h)) => norm(w) == norm(h),
        _ => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entities(list: &[(&str, Option<&str>)]) -> Vec<EntityInfo> {
        list.iter()
            .map(|(id, unit)| EntityInfo {
                entity_id: id.to_string(),
                unit: unit.map(str::to_string),
            })
            .collect()
    }

    #[test]
    fn templates_have_labels_domains_units() {
        let t = templates();
        let ems = t["ems_esp"]["values"].as_array().unwrap();
        assert_eq!(ems.len(), SYSTEM_VALUES.len());
        let flow = ems.iter().find(|v| v["key"] == "boiler.flow_temp").unwrap();
        assert_eq!(flow["label"]["de"], "Vorlauf");
        assert_eq!(flow["unit"], "°C");
        assert_eq!(flow["domains"][0], "sensor");
        assert_eq!(
            t["ems_esp"]["circuit_values"].as_array().unwrap().len(),
            CIRCUIT_VALUES.len()
        );
        assert_eq!(
            t["generic"]["values"].as_array().unwrap().len(),
            GENERIC_SYSTEM.len()
        );
        assert_eq!(t["generic"]["free_values"], true);
        for key in [
            "boiler.burner",
            "dhw.temp",
            "dhw.charge_pump",
            "outdoor.temp",
        ] {
            assert!(ems.iter().any(|v| v["key"] == key), "{key}");
        }
    }

    #[test]
    fn short_names_with_prefix() {
        let s = ems_suggest(&entities(&[
            ("sensor.ems_esp_boiler_curflowtemp", Some("°C")),
            ("binary_sensor.ems_esp_boiler_burngas", None),
            ("sensor.ems_esp_boiler_curburnpow", Some("%")),
            ("sensor.ems_esp_boiler_dhw_curtemp", Some("°C")),
            ("number.ems_esp_boiler_dhw_seltemp", Some("°C")),
            ("sensor.ems_esp_boiler_dhw_settemp", Some("°C")),
            ("sensor.ems-esp_boiler_rettemp", Some("°C")),
            ("sensor.ems_esp_thermostat_hc1_currtemp", Some("°C")),
            ("select.ems_esp_thermostat_hc1_mode", None),
            ("switch.ems_esp_mixer_hc2_pumpstatus", None),
            ("sensor.wohnzimmer_temperatur", Some("°C")),
        ]));
        assert_eq!(s.systems.len(), 1);
        let sys = &s.systems[0];
        assert_eq!(
            sys.mapping["boiler.flow_temp"],
            "sensor.ems_esp_boiler_curflowtemp"
        );
        assert_eq!(
            sys.mapping["boiler.burner"],
            "binary_sensor.ems_esp_boiler_burngas"
        );
        assert_eq!(
            sys.mapping["boiler.return_temp"],
            "sensor.ems-esp_boiler_rettemp"
        );
        // settemp hat Vorrang vor seltemp
        assert_eq!(
            sys.mapping["dhw.temp_set"],
            "sensor.ems_esp_boiler_dhw_settemp"
        );
        assert_eq!(sys.circuits.len(), 2);
        assert_eq!(sys.circuits[0].name, "HK1");
        assert_eq!(
            sys.circuits[0].mapping["room_temp"],
            "sensor.ems_esp_thermostat_hc1_currtemp"
        );
        assert_eq!(
            sys.circuits[0].mapping["mode"],
            "select.ems_esp_thermostat_hc1_mode"
        );
        assert_eq!(
            sys.circuits[1].mapping["pump"],
            "switch.ems_esp_mixer_hc2_pumpstatus"
        );
        // 6 Anlagenwerte + 3 Heizkreiswerte von 18 + 2 × 7
        assert_eq!(sys.score, 9.0 / 32.0);
    }

    /// Kachelofen am AWE-Modul (AM200), kurze und lange Namen
    #[test]
    fn second_heat_source() {
        let s = ems_suggest(&entities(&[
            ("sensor.ems_esp_boiler_curflowtemp", Some("°C")),
            ("sensor.ems_esp_heatsource_ahs1_altflowtemp", Some("°C")),
            ("sensor.ems_esp_heatsource_ahs1_cyltoptemp", Some("°C")),
            ("binary_sensor.ems_esp_heatsource_ahs1_apump", None),
            ("switch.ems_esp_heatsource_ahs1_ahsactivated", None),
        ]));
        assert_eq!(s.systems.len(), 1);
        let m = &s.systems[0].mapping;
        assert_eq!(
            m["source.flow_temp"],
            "sensor.ems_esp_heatsource_ahs1_altflowtemp"
        );
        assert_eq!(
            m["source.buffer_top"],
            "sensor.ems_esp_heatsource_ahs1_cyltoptemp"
        );
        assert_eq!(
            m["source.pump"],
            "binary_sensor.ems_esp_heatsource_ahs1_apump"
        );
        assert_eq!(
            m["source.enabled"],
            "switch.ems_esp_heatsource_ahs1_ahsactivated"
        );
        let s = ems_suggest(&entities(&[(
            "sensor.heatsource_ahs1_alternative_hs_return_temperature",
            Some("°C"),
        )]));
        assert!(s.systems[0].mapping.contains_key("source.return_temp"));
    }

    #[test]
    fn hot_water_module_wins_over_the_boiler() {
        let s = ems_suggest(&entities(&[
            ("sensor.boiler_dhw_curtemp", Some("°C")),
            ("sensor.water_dhw_temp", Some("°C")),
            ("binary_sensor.water_dhw1_pump", None),
            ("sensor.hot_water_boiler_rettemp", Some("°C")),
        ]));
        assert_eq!(s.systems.len(), 2, "hot_water ist ein Präfix, kein Modul");
        let m = &s.systems[0].mapping;
        assert_eq!(m["dhw.temp"], "sensor.water_dhw_temp");
        assert_eq!(m["dhw.charge_pump"], "binary_sensor.water_dhw1_pump");
        let s = ems_suggest(&entities(&[("sensor.mixer_wwc1_wwtemp", Some("°C"))]));
        assert_eq!(s.systems[0].mapping["dhw.temp"], "sensor.mixer_wwc1_wwtemp");
    }

    #[test]
    fn long_and_old_names_without_prefix() {
        let s = ems_suggest(&entities(&[
            ("sensor.boiler_current_flow_temperature", Some("°C")),
            ("binary_sensor.boiler_gas", None),
            ("sensor.boiler_dhw_current_intern_temperature", Some("°C")),
            ("binary_sensor.boiler_wwcharging", None),
            ("sensor.boiler_outside_temperature", Some("°C")),
            ("sensor.mixer_hc1_flow_temperature_tc1", Some("°C")),
            ("switch.mixer_hc1_pump_status_pc1", None),
            ("select.thermostat_hc1_operating_mode", None),
            ("sensor.thermostat_hc1_current_room_temperature", Some("°C")),
        ]));
        let sys = &s.systems[0];
        assert_eq!(
            sys.mapping["boiler.flow_temp"],
            "sensor.boiler_current_flow_temperature"
        );
        assert_eq!(sys.mapping["boiler.burner"], "binary_sensor.boiler_gas");
        assert_eq!(
            sys.mapping["dhw.temp"],
            "sensor.boiler_dhw_current_intern_temperature"
        );
        assert_eq!(
            sys.mapping["dhw.charge_pump"],
            "binary_sensor.boiler_wwcharging"
        );
        assert_eq!(
            sys.mapping["outdoor.temp"],
            "sensor.boiler_outside_temperature"
        );
        let hc = &sys.circuits[0].mapping;
        assert_eq!(hc["flow_temp"], "sensor.mixer_hc1_flow_temperature_tc1");
        assert_eq!(hc["pump"], "switch.mixer_hc1_pump_status_pc1");
        assert_eq!(hc["mode"], "select.thermostat_hc1_operating_mode");
        assert_eq!(
            hc["room_temp"],
            "sensor.thermostat_hc1_current_room_temperature"
        );
        // alte Kurznamen (3.6) für Warmwasser, ohne und mit Präfix (Format „3.6, mehrere Instanzen“)
        let s = ems_suggest(&entities(&[("sensor.boiler_wwcurtemp", Some("°C"))]));
        assert_eq!(s.systems[0].mapping["dhw.temp"], "sensor.boiler_wwcurtemp");
        let s = ems_suggest(&entities(&[
            ("sensor.ems_esp_boiler_wwcurtemp", Some("°C")),
            ("binary_sensor.ems_esp_boiler_wwchargepump", None),
        ]));
        assert_eq!(s.systems.len(), 1);
        assert_eq!(
            s.systems[0].mapping["dhw.charge_pump"],
            "binary_sensor.ems_esp_boiler_wwchargepump"
        );
    }

    #[test]
    fn unit_and_domain_must_fit_and_prefixes_split_systems() {
        let s = ems_suggest(&entities(&[
            ("sensor.boiler_curflowtemp", Some("%")),
            ("switch.boiler_rettemp", Some("°C")),
        ]));
        assert!(s.systems.is_empty());
        let s = ems_suggest(&entities(&[
            ("sensor.boiler_curflowtemp", Some("C")),
            ("sensor.ems_esp2_boiler_curflowtemp", None),
            ("sensor.ems_esp2_boiler_rettemp", Some("°C")),
        ]));
        assert_eq!(s.systems.len(), 2);
        // mehr Treffer zuerst
        assert_eq!(
            s.systems[0].mapping["boiler.flow_temp"],
            "sensor.ems_esp2_boiler_curflowtemp"
        );
        assert_eq!(
            s.systems[1].mapping["boiler.flow_temp"],
            "sensor.boiler_curflowtemp"
        );
    }
}
