//! Multi-Site Panel: Energie-Topologie (reine Logik, ohne Home Assistant).
//!
//! Modell und Prüfung (`model`, `normalize`), Live-Fluss (`flow`), Layout des Flussbilds (`layout`),
//! Whiteboard der Einrichtung (`board`), Bilanz (`balance`), Heizanlagen-Vorlagen und EMS-ESP-Vorschläge (`heating`). Die JSON-Schnittstelle
//! für die Hüllen steht in `api` (docs/architektur.md 2.2), die Festlegungen in docs/energie.md.

pub mod api;
pub mod balance;
pub mod board;
pub mod flow;
pub mod graph;
pub mod heating;
pub mod layout;
pub mod model;
pub mod normalize;

/// Erfundenes Beispiel für die Tests: Zähler Birkenweg (Strom, versorgt zwei Standorte) und eine
/// Gastherme in der Lindenstraße 4a.
#[cfg(test)]
pub(crate) fn beispiel() -> model::EnergyConfig {
    serde_json::from_value(serde_json::json!({
        "nodes": [
            {"id": "netz", "medium": "electricity", "kind": "grid", "name": "Netz"},
            {"id": "zaehler_birkenweg", "medium": "electricity", "kind": "meter", "name": "Zähler Birkenweg",
             "site": "birkenweg", "measurement": "full", "sensors": {"power": "sensor.zaehler_birkenweg_leistung"}},
            {"id": "gaestehaus", "medium": "electricity", "kind": "building", "name": "Gästehaus",
             "site": "birkenweg", "measurement": "full", "sensors": {"power": "sensor.gaestehaus_leistung"}},
            {"id": "werkstatt", "medium": "electricity", "kind": "building", "name": "Werkstatt", "site": "am_feld"},
            {"id": "pv_halle", "medium": "electricity", "kind": "pv", "name": "PV Halle", "site": "am_feld",
             "measurement": "full", "sensors": {"power": "sensor.pv_halle_leistung", "power_invert": true}},
            {"id": "wallbox", "medium": "electricity", "kind": "consumer", "name": "Wallbox",
             "site": "birkenweg", "measurement": "planned"},
            {"id": "gaszaehler", "medium": "gas", "kind": "meter", "name": "Gaszähler", "site": "lindenstrasse"},
            {"id": "kessel_4a", "medium": "heat", "kind": "boiler", "name": "Therme 4a", "site": "lindenstrasse",
             "measurement": "partial"},
            {"id": "hk1_4a", "medium": "heat", "kind": "heating_circuit", "name": "HK1 Fußboden"},
            {"id": "haus_4a", "medium": "heat", "kind": "building", "name": "Lindenstraße 4a", "site": "lindenstrasse"},
            {"id": "ww_4a", "medium": "heat", "kind": "dhw", "name": "Warmwasser 4a"}
        ],
        "edges": [
            {"from": "netz", "to": "zaehler_birkenweg"},
            {"from": "zaehler_birkenweg", "to": "gaestehaus"},
            {"from": "zaehler_birkenweg", "to": "werkstatt"},
            {"from": "zaehler_birkenweg", "to": "pv_halle"},
            {"from": "gaestehaus", "to": "wallbox"},
            {"from": "gaszaehler", "to": "kessel_4a"},
            {"from": "kessel_4a", "to": "hk1_4a"},
            {"from": "kessel_4a", "to": "ww_4a"},
            {"from": "hk1_4a", "to": "haus_4a"}
        ],
        "heating_systems": [
            {"id": "therme_4a", "name": "Therme 4a", "node": "kessel_4a", "template": "ems_esp",
             "mapping": {"boiler.flow_temp": "sensor.boiler_curflowtemp"},
             "circuits": [{"name": "HK1 Fußboden", "mapping": {"room_temp": "sensor.thermostat_hc1_currtemp"}}]}
        ]
    }))
    .expect("Beispiel passt zum Modell")
}
