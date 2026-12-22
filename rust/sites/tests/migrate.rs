//! Import aus 0.4 (Plan Phase 1): die Beispielkonfiguration von 0.4 (Tag `v0.4.0`, `beispiel/`) wird korrekt in die
//! neuen Stores übersetzt. Alle Daten sind erfunden.

use msp_common::{Issue, Level};
use msp_sites::migrate::{MigrateResult, migrate_v04};
use msp_sites::normalize::{is_id, normalize};
use msp_sites::plans::{self, PlansConfig};
use msp_sites::registry::Registry;
use serde_json::{Value, json};

fn registry() -> Registry {
    serde_json::from_str(include_str!("fixtures/registry.json")).unwrap()
}

fn run(old: Value) -> MigrateResult {
    migrate_v04(old, &registry())
}

fn codes(issues: &[Issue]) -> Vec<(&str, &str)> {
    issues
        .iter()
        .map(|i| (i.code.as_str(), i.path.as_str()))
        .collect()
}

fn node<'a>(r: &'a MigrateResult, id: &str) -> &'a Value {
    r.energy["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"] == id)
        .unwrap_or_else(|| panic!("Knoten {id}"))
}

/// Das Ergebnis muss die Prüfungen der neuen Stores bestehen (sonst scheitert der Start der Integration).
fn assert_valid(r: &MigrateResult) {
    let (again, issues) = normalize(r.sites.clone());
    assert!(
        !issues.iter().any(|i| i.level == Level::Error),
        "{issues:?}"
    );
    assert_eq!(again, r.sites, "normalize ist idempotent");
    let config = PlansConfig {
        plans: r.plans.clone(),
        ..Default::default()
    };
    let (again, issues) = plans::normalize(config, Some(&r.sites));
    assert!(
        !issues.iter().any(|i| i.level == Level::Error),
        "{issues:?}"
    );
    assert_eq!(again.plans, r.plans, "Lagepläne normalisiert");
    assert!(
        !r.issues.iter().any(|i| i.level == Level::Error),
        "{:?}",
        r.issues
    );
    let nodes = r.energy["nodes"].as_array().unwrap();
    let ids: Vec<&str> = nodes.iter().map(|n| n["id"].as_str().unwrap()).collect();
    for (i, id) in ids.iter().enumerate() {
        assert!(is_id(id) && !ids[..i].contains(id), "Knoten-ID {id}");
    }
    for n in nodes {
        assert_eq!(n["review"], json!(true), "{n}");
        if let Some(site) = n["site"].as_str() {
            assert!(
                r.sites.sites.iter().any(|s| s.id == site),
                "Standort {site}"
            );
        }
    }
    for e in r.energy["edges"].as_array().unwrap() {
        let medium = |id: &Value| {
            nodes
                .iter()
                .find(|n| &n["id"] == id)
                .expect("Kante auf bekannten Knoten")["medium"]
                .clone()
        };
        assert_eq!(medium(&e["from"]), medium(&e["to"]), "{e}");
    }
}

#[test]
fn beispiel_konfiguration() {
    let old: Value = serde_json::from_str(include_str!("fixtures/v04_beispiel.json")).unwrap();
    let r = run(old);
    assert_valid(&r);

    let sites = serde_json::to_value(&r.sites).unwrap();
    let site = |id: &str| {
        sites["sites"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == id)
            .unwrap()
            .clone()
    };
    assert_eq!(
        site("firma"),
        json!({"id": "firma", "name": "Lindenstraße 4", "icon": "mdi:office-building", "image": null, "mode": "floors",
               "floors": ["werkstatt", "buero", "neue_halle"], "areas": ["hof"], "areas_title": "Außen",
               "important_label": "favorit", "users": [], "energy_node": null})
    );
    assert_eq!(site("haus")["floors"], json!(["og", "eg", "keller"]));
    assert_eq!(site("haus")["areas"], json!(["aussen"]));
    assert_eq!(site("birke")["floors"], json!(["birkenweg"]));
    assert_eq!(site("birke")["icon"], json!("mdi:home-variant"));
    // Etagen als Objekt {id, name}; „Feld Halle“ passt ohne Leerzeichen auf „FeldHalle“
    assert_eq!(
        site("feld")["floors"],
        json!(["feld_wohnhaus", "feld_halle"])
    );
    assert_eq!(sites["sites"].as_array().unwrap().len(), 4);
    assert_eq!(sites["general"]["weather"], json!("weather.forecast_home"));
    assert_eq!(
        sites["general"]["outdoor_temperature"],
        json!("sensor.THERME_AUSSENTEMPERATUR")
    );
    assert_eq!(sites["general"]["favorite_label"], json!("favorit"));

    let ids: Vec<&str> = r.energy["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids,
        [
            "strom1",
            "strom1_werkstatt",
            "strom1_buero",
            "strom1_neue_halle",
            "strom1_wallbox",
            "strom2",
            "strom2_gaestehaus",
            "strom2_wohnhaus_4a",
            "strom2_am_feld",
            "gas1",
            "gas1_haus",
            "holz",
            "holz_firma",
            "holz_birke",
            "oel",
            "oel_birke",
            "brunnen",
            "brunnen_firma",
            "brunnen_haus",
            "brunnen_feld",
        ]
    );
    assert_eq!(
        node(&r, "strom1"),
        &json!({"id": "strom1", "medium": "electricity", "kind": "meter", "name": "Strom · Zähler 1", "site": "firma",
                "floor": null, "measurement": "full", "note": "Geplant: Zweite PV-Anlage, Stromspeicher",
                "sensors": {"power": null, "power_invert": false, "energy_in": null, "energy_out": null, "soc": null},
                "position": null, "review": true})
    );
    assert_eq!(node(&r, "strom1_werkstatt")["kind"], json!("building"));
    assert_eq!(node(&r, "strom1_werkstatt")["site"], json!("firma"));
    assert_eq!(node(&r, "strom2")["site"], json!(null));
    assert_eq!(node(&r, "strom2")["measurement"], json!("partial"));
    assert_eq!(node(&r, "strom2_wohnhaus_4a")["site"], json!("haus"));
    assert_eq!(node(&r, "gas1")["medium"], json!("gas"));
    assert_eq!(node(&r, "gas1")["measurement"], json!("estimated"));
    assert_eq!(node(&r, "gas1_haus")["name"], json!("Lindenstraße 4a"));
    assert_eq!(node(&r, "holz")["medium"], json!("wood"));
    assert_eq!(node(&r, "holz")["draft"], json!(true));
    assert_eq!(
        node(&r, "holz")["note"],
        json!("Büro, Wohnung · im Winter auch Birkenweg 7")
    );
    assert_eq!(node(&r, "oel")["medium"], json!("oil"));
    assert_eq!(node(&r, "oel")["measurement"], json!("none"));
    assert_eq!(node(&r, "brunnen")["medium"], json!("water"));
    assert_eq!(node(&r, "brunnen")["measurement"], json!("planned"));
    let edges = r.energy["edges"].as_array().unwrap();
    assert_eq!(edges.len(), 14);
    assert_eq!(
        edges[0],
        json!({"from": "strom1", "to": "strom1_werkstatt"})
    );
    assert!(edges.contains(&json!({"from": "brunnen", "to": "brunnen_feld"})));
    assert_eq!(r.energy["heating_systems"], json!([]));
    assert!(r.plans.is_empty());

    assert_eq!(
        codes(&r.issues),
        [
            ("unknown_floor", "standorte[0].etagen[3]"),
            ("dropped_keys", "standorte"),
            ("draft", "versorgung[3]"),
            ("supply_skipped", "versorgung[6]"),
            ("dropped_keys", "versorgung"),
        ]
    );
    assert!(r.issues.iter().all(|i| i.level == Level::Warning));
    assert_eq!(
        r.issues[0].message,
        "Etage „Stadel“ gibt es in Home Assistant nicht: nicht übernommen"
    );
    assert!(
        r.issues[1]
            .message
            .ends_with("etagen.name, kuerzel, kurz, rolle"),
        "{}",
        r.issues[1].message
    );
    assert!(r.issues[3].message.contains("Internet"));
    assert!(
        r.issues[4].message.ends_with("ort, werte_titel"),
        "{}",
        r.issues[4].message
    );
}

#[test]
fn sensoren_aus_den_werten() {
    let r = run(json!({
        "standorte": [{"id": "firma", "name": "Firma"}, {"id": "haus", "name": "Haus"}],
        "versorgung": [
            {"id": "strom1", "art": "strom", "name": "Zähler", "standorte": ["firma", "haus", "firma"],
             "netz": "sensor.netz", "netz_umkehren": "ja", "leistung": "sensor.last", "solar": "sensor.pv",
             "solar_heute": "sensor.pv_heute", "verbrauch_heute": "sensor.verbrauch", "einspeisung_heute": "sensor.einspeisung",
             "versorgt": [
                {"name": "Halle", "standort": "firma", "leistung": "sensor.halle", "energie_heute": "sensor.halle_heute",
                 "hinweis": "Winter", "entwurf": true},
                {"name": "Halle", "standort": "firma"},
                {"name": "Schuppen", "standort": "fehlt"}
             ]},
            {"art": "waermepumpe", "name": "Wärmepumpe", "leistung": "sensor.wp"},
            {"art": "Wasser", "name": "Wasser", "messung": "keine", "verbrauch_heute": "sensor.wasser"},
            {"name": "Ohne Art"},
            {"id": 7, "art": "gas", "name": "Gas", "standorte": "haus", "status": "binary_sensor.x"},
            "kaputt"
        ]
    }));
    assert_valid(&r);
    // `verbrauch_heute` enthält mit PV den Eigenverbrauch: kein Bezug, nicht übernommen
    assert_eq!(
        node(&r, "strom1")["sensors"],
        json!({"power": "sensor.netz", "power_invert": true, "energy_in": null,
               "energy_out": "sensor.einspeisung", "soc": null})
    );
    assert_eq!(node(&r, "strom1")["measurement"], json!("full"));
    assert_eq!(node(&r, "strom1")["site"], json!(null));
    let pv = node(&r, "strom1_pv");
    assert_eq!(
        (pv["kind"].clone(), pv["sensors"]["power"].clone()),
        (json!("pv"), json!("sensor.pv"))
    );
    assert_eq!(pv["sensors"]["energy_out"], json!("sensor.pv_heute"));
    // PV hängt wie im Energiemodell hinter dem Zähler und speist ein (Erzeugung positiv → umkehren)
    assert_eq!(pv["sensors"]["power_invert"], json!(true));
    let halle = node(&r, "strom1_halle");
    assert_eq!(halle["sensors"]["power"], json!("sensor.halle"));
    assert_eq!(halle["sensors"]["energy_in"], json!("sensor.halle_heute"));
    assert_eq!(
        (halle["note"].clone(), halle["draft"].clone()),
        (json!("Winter"), json!(true))
    );
    assert_eq!(halle["measurement"], json!("full"));
    assert_eq!(node(&r, "strom1_halle_2")["measurement"], json!("none"));
    assert_eq!(node(&r, "strom1_schuppen")["site"], json!(null));
    // „haus“ hat kein eigenes Gebäude in `versorgt` → Knoten nach dem Standort
    assert_eq!(node(&r, "strom1_haus")["name"], json!("Haus"));
    assert!(
        r.energy["edges"]
            .as_array()
            .unwrap()
            .contains(&json!({"from": "strom1", "to": "strom1_pv"}))
    );
    // Netz mit Vorzeichenumkehr ersetzt die Gesamtleistung
    assert!(!r.energy.to_string().contains("sensor.last"));

    let wp = node(&r, "anschluss_2");
    assert_eq!(
        (wp["medium"].clone(), wp["measurement"].clone()),
        (json!("heat"), json!("full"))
    );
    assert_eq!(wp["sensors"]["power"], json!("sensor.wp"));
    let wasser = node(&r, "anschluss_3");
    assert_eq!(
        (wasser["medium"].clone(), wasser["measurement"].clone()),
        (json!("water"), json!("none"))
    );
    assert_eq!(wasser["sensors"]["energy_in"], json!("sensor.wasser"));
    assert_eq!(node(&r, "7")["site"], json!("haus"));
    assert_eq!(node(&r, "7_haus")["medium"], json!("gas"));

    assert_eq!(
        codes(&r.issues),
        [
            ("sensor_skipped", "versorgung[0]"),
            ("draft", "versorgung[0].versorgt[0]"),
            ("unknown_site", "versorgung[0].versorgt[2].standort"),
            ("supply_skipped", "versorgung[3]"),
            ("invalid_entry", "versorgung[5]"),
            ("dropped_keys", "versorgung"),
        ]
    );
    assert!(r.issues[0].message.contains("sensor.verbrauch"));
    assert!(
        r.issues[5].message.ends_with(": status"),
        "{}",
        r.issues[5].message
    );
}

#[test]
fn standorte_ids_etagen_bereiche_entwuerfe() {
    let r = run(json!({
        "standorte": [
            {"id": "Haus-1", "name": "Haus", "etagen": ["ERDGESCHOSS", "eg", "keller"], "bereiche": ["hof", "Außen", "Teich"],
             "entwurf": "ja"},
            {"id": "haus_1", "etagen": ["Keller", {"name": "1. Stock"}], "icon": "home"},
            {"name": "Ohne ID", "bereiche": "Hof"},
            {"id": "", "name": "Leer"},
            {"id": "·", "name": "Zeichen"},
            3
        ],
        "versorgung": [{"id": "gas", "art": "gas", "standorte": ["Haus-1", "haus_1"]}]
    }));
    assert_valid(&r);
    let s = &r.sites.sites;
    let ids: Vec<&str> = s.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "haus_1",
            "haus_1_2",
            "standort_3",
            "standort_4",
            "standort_5"
        ]
    );
    assert_eq!(s[0].floors, ["eg", "keller"]);
    assert_eq!(s[0].areas, ["hof", "aussen"]);
    // ohne bereiche_titel zeigte 0.4 „Weitere Bereiche“; ohne Bereiche gilt der Standard von 1.0
    assert_eq!(s[0].areas_title, "Weitere Bereiche");
    assert_eq!(s[1].areas_title, "Außen");
    assert_eq!(s[0].extra["draft"], json!(true));
    assert_eq!(s[1].name, "haus_1");
    assert_eq!(s[1].floors, ["og"]);
    assert_eq!(s[2].areas, ["hof"]);
    // Verweise folgen der neuen ID
    assert_eq!(node(&r, "gas_haus_1")["site"], json!("haus_1"));
    assert_eq!(node(&r, "gas_haus_1_2")["site"], json!("haus_1_2"));
    assert_eq!(
        codes(&r.issues),
        [
            ("site_id_changed", "standorte[0].id"),
            ("unknown_area", "standorte[0].bereiche[2]"),
            ("draft", "standorte[0]"),
            ("site_id_changed", "standorte[1].id"),
            ("floor_in_two_sites", "standorte[1].etagen[0]"),
            ("site_id_changed", "standorte[4].id"),
            ("invalid_entry", "standorte[5]"),
            ("icon_prefix", "sites[1].icon"),
        ]
    );
    assert!(r.issues[4].message.contains("„Haus“"));
}

#[test]
fn sichtfilter_und_verworfenes() {
    let r = run(json!({
        "standorte": [{"id": "firma", "name": "Firma"}, {"id": "haus", "name": "Haus"}],
        "benutzer": [
            {"id": "u1", "name": "Erika Beispiel", "standorte": ["firma", "haus"], "menue_knopf": "nein"},
            {"id": "u2", "standorte": "firma"},
            {"name": "Ohne ID", "standorte": ["haus"]},
            {"id": "u3", "standorte": ["haus"], "entwurf": true},
            {"id": "u4", "menue_knopf": "ja"},
            {"id": "u5", "standorte": ["weg"]}
        ],
        "geraete": [{"name": "Waschmaschine"}],
        "szenen": [],
        "menue_knopf": "admins",
        "ausblenden": ["light.x"]
    }));
    assert_valid(&r);
    assert_eq!(r.sites.sites[0].users, ["u1", "u2"]);
    assert_eq!(r.sites.sites[1].users, ["u1"]);
    assert_eq!(
        codes(&r.issues),
        [
            ("user_without_id", "benutzer[2]"),
            ("draft", "benutzer[3]"),
            ("unknown_site", "benutzer[5].standorte[0]"),
            ("users_review", "benutzer"),
            ("dropped_keys", "benutzer"),
            ("dropped_keys", ""),
        ]
    );
    assert!(r.issues[0].message.contains("„Ohne ID“"));
    assert_eq!(
        r.issues[5].message,
        "In 1.0 nicht mehr vorhanden, nicht übernommen: ausblenden, geraete, menue_knopf, szenen"
    );
}

#[test]
fn leere_oder_kaputte_eingabe() {
    for old in [json!(null), json!([]), json!("x"), json!({})] {
        let r = run(old);
        assert_valid(&r);
        assert!(r.sites.sites.is_empty() && r.plans.is_empty() && r.issues.is_empty());
        assert_eq!(
            r.energy,
            json!({"nodes": [], "edges": [], "heating_systems": []})
        );
    }
    // Einzelwert statt Liste wie in 0.4 (`arr()`)
    let r = run(json!({"standorte": {"id": "a", "name": "A"}, "favoriten_label": "Wichtig"}));
    assert_eq!(r.sites.sites[0].id, "a");
    assert_eq!(r.sites.general.favorite_label, "wichtig");
    // „Wichtig“ im Standort nutzt dasselbe Label wie die Favoriten (wie die Standardwerte)
    assert_eq!(r.sites.sites[0].important_label.as_deref(), Some("wichtig"));
}

#[test]
fn reservierte_ids() {
    // Pfade fester Views und reine Ziffern sind als Standort-ID verboten: umbenennen, Verweise folgen
    let r = run(json!({
        "standorte": [{"id": "start", "name": "Start"}, {"id": "Orte"}, {"id": 7, "name": "Sieben"}],
        "versorgung": [{"id": "gas", "art": "gas", "standorte": ["start", 7]}],
        "benutzer": [{"id": "u1", "standorte": ["Orte"]}]
    }));
    assert_valid(&r);
    let ids: Vec<&str> = r.sites.sites.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(ids, ["standort_start", "standort_orte", "standort_7"]);
    assert_eq!(r.sites.sites[1].name, "Orte");
    assert_eq!(r.sites.sites[1].users, ["u1"]);
    assert_eq!(
        node(&r, "gas_standort_start")["site"],
        json!("standort_start")
    );
    assert_eq!(node(&r, "gas_standort_7")["site"], json!("standort_7"));
    assert_eq!(
        codes(&r.issues),
        [
            ("site_id_changed", "standorte[0].id"),
            ("site_id_changed", "standorte[1].id"),
            ("site_id_changed", "standorte[2].id"),
            ("users_review", "benutzer"),
        ]
    );
    assert_eq!(
        r.issues[0].message,
        "ID „start“ wird zu „standort_start“ (nur a–z, 0–9 und _, eindeutig, nicht reserviert)"
    );
}

#[test]
fn pv_hinter_dem_zaehler() {
    // Ohne Netzleistung ist `leistung` (bzw. `verbrauch_heute`) bei PV der Verbrauch samt Eigenverbrauch und
    // passt nicht als Zählerwert; ohne PV ist es dasselbe wie der Bezug und bleibt.
    let r = run(json!({"versorgung": [
        {"id": "halle", "art": "strom", "name": "Halle", "leistung": "sensor.halle_last", "solar": "sensor.halle_pv",
         "verbrauch_heute": "sensor.halle_verbrauch", "einspeisung_heute": "sensor.halle_einspeisung"},
        {"id": "schuppen", "art": "strom", "name": "Schuppen", "leistung": "sensor.schuppen_last",
         "verbrauch_heute": "sensor.schuppen_verbrauch"},
        {"id": "dach", "art": "strom", "name": "Dach", "netz": "sensor.dach_netz", "leistung": "sensor.dach_last",
         "solar_heute": "sensor.dach_pv_heute", "bezug_heute": "sensor.dach_bezug", "verbrauch_heute": "sensor.dach_verbrauch"}
    ]}));
    assert_valid(&r);
    assert_eq!(
        node(&r, "halle")["sensors"],
        json!({"power": null, "power_invert": false, "energy_in": null,
               "energy_out": "sensor.halle_einspeisung", "soc": null})
    );
    assert_eq!(
        node(&r, "halle_pv")["sensors"],
        json!({"power": "sensor.halle_pv", "power_invert": true, "energy_in": null, "energy_out": null, "soc": null})
    );
    assert_eq!(
        node(&r, "schuppen")["sensors"]["power"],
        json!("sensor.schuppen_last")
    );
    assert_eq!(
        node(&r, "schuppen")["sensors"]["energy_in"],
        json!("sensor.schuppen_verbrauch")
    );
    assert_eq!(
        node(&r, "dach")["sensors"]["power"],
        json!("sensor.dach_netz")
    );
    assert_eq!(
        node(&r, "dach")["sensors"]["energy_in"],
        json!("sensor.dach_bezug")
    );
    // PV nur mit Tageswert: keine Leistung, also nichts umzukehren
    assert_eq!(
        node(&r, "dach_pv")["sensors"],
        json!({"power": null, "power_invert": false, "energy_in": null, "energy_out": "sensor.dach_pv_heute", "soc": null})
    );
    assert_eq!(
        r.energy["edges"],
        json!([{"from": "halle", "to": "halle_pv"}, {"from": "dach", "to": "dach_pv"}])
    );
    assert_eq!(codes(&r.issues), [("sensor_skipped", "versorgung[0]")]);
    assert_eq!(
        r.issues[0].message,
        "Anschluss „Halle“: sensor.halle_last, sensor.halle_verbrauch zählen mit PV den Eigenverbrauch mit \
         und passen nicht zum Zähler: nicht übernommen, bitte Netzleistung und Bezug eintragen"
    );
}

#[test]
fn sichtfilter_mit_benutzerliste() {
    // 0.4: eine Regel mit Standorten beschränkt ihren Benutzer, alle anderen sehen alles; erkannt wurde der
    // Benutzer an der ID oder am Namen (das Beispiel von 0.4 nutzt nur den Namen), die erste Regel gilt.
    let mut registry = registry();
    registry.users = serde_json::from_value(json!([
        {"id": "u_erika", "name": "Erika Beispiel"}, {"id": "u_max", "name": "Max Mustermann"},
        {"id": "u_gast", "name": null}
    ]))
    .unwrap();
    let r = migrate_v04(
        json!({
            "standorte": [{"id": "firma", "name": "Firma"}, {"id": "haus", "name": "Haus"}, {"id": "birke", "name": "Birke"}],
            "benutzer": [
                {"name": "max mustermann", "standorte": ["firma"]},
                {"id": "u_gast", "standorte": ["firma", "birke"]},
                {"name": "Max Mustermann", "standorte": ["haus"]},
                {"name": "Unbekannt", "standorte": ["haus"]},
                {"id": "u_alt", "standorte": ["haus"]}
            ]
        }),
        &registry,
    );
    assert_valid(&r);
    let users: Vec<&[String]> = r.sites.sites.iter().map(|s| s.users.as_slice()).collect();
    assert_eq!(
        users,
        [
            &[][..],
            &["u_erika".to_string()][..],
            &["u_erika".to_string(), "u_gast".to_string()][..]
        ]
    );
    assert_eq!(
        codes(&r.issues),
        [
            ("user_without_id", "benutzer[3]"),
            ("users_review", "benutzer")
        ]
    );
    assert!(r.issues[0].message.contains("„Unbekannt“"));
}

#[test]
fn lageplaene() {
    // 0.4: x/y in Prozent des Bilds, `breite`/`hoehe` in Pixeln, Standort per alter ID, Entwürfe ausgeblendet
    let r = run(json!({
        "standorte": [{"id": "Haus-1", "name": "Haus"}],
        "plaene": [
            {"id": "areal", "name": "Areal", "standort": "Haus-1", "bild": "plan-0123456789abcdef.jpg",
             "breite": 4000, "hoehe": "3000", "entwurf": true, "zoom": 2,
             "punkte": [{"entity": "light.hof", "x": 48.5, "y": 61.2},
                        {"entity": "switch.pumpe", "x": "120", "y": 5, "name": "Pumpe", "icon": "mdi:pump",
                         "entwurf": true, "farbe": "blau"},
                        {"x": 1, "y": 2}, "light.x"]},
            {"name": "Areal", "bild": "../geheim.jpg", "standort": "fehlt", "breite": -5},
            {"id": "Areal", "punkte": "kaputt"},
            5
        ]
    }));
    assert_valid(&r);
    let plans = serde_json::to_value(&r.plans).unwrap();
    assert_eq!(
        plans[0],
        json!({"id": "areal", "name": "Areal", "site": "haus_1", "floor": null, "image": "plan-0123456789abcdef.jpg",
        "width": 4000, "height": 3000, "draft": true, "markers": [
            {"entity_id": "light.hof", "x": 48.5, "y": 61.2, "name": null, "icon": null},
            {"entity_id": "switch.pumpe", "x": 120.0, "y": 5.0, "name": "Pumpe", "icon": "mdi:pump", "draft": true}
        ]})
    );
    assert_eq!(
        plans[1],
        json!({"id": "areal_2", "name": "Areal", "site": null, "floor": null, "image": null,
               "width": null, "height": null, "markers": []})
    );
    assert_eq!(plans[2]["id"], json!("areal_3"));
    assert_eq!(plans[2]["name"], json!("Lageplan"));
    assert_eq!(plans.as_array().unwrap().len(), 3);
    assert_eq!(
        codes(&r.issues),
        [
            ("site_id_changed", "standorte[0].id"),
            ("draft", "plaene[0].punkte[1]"),
            ("invalid_entry", "plaene[0].punkte[2]"),
            ("invalid_entry", "plaene[0].punkte[3]"),
            ("draft", "plaene[0]"),
            ("unknown_site", "plaene[1].standort"),
            ("invalid_image", "plaene[1].bild"),
            ("plan_id_changed", "plaene[2].id"),
            ("invalid_entry", "plaene[2].punkte[0]"),
            ("invalid_entry", "plaene[3]"),
            ("dropped_keys", "plaene"),
            ("marker_outside", "plans[0].markers[1]"),
        ]
    );
    assert!(r.issues.iter().all(|i| i.level == Level::Warning));
    assert!(
        r.issues[10].message.ends_with(": punkte.farbe, zoom"),
        "{}",
        r.issues[10].message
    );
    assert_eq!(
        r.issues[7].message,
        "ID „Areal“ wird zu „areal_3“ (nur a–z, 0–9 und _, eindeutig)"
    );
}
