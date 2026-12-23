//! Tests mit erfundenem Register: Firma (Am Feld 1, nur für `chef`), Lindenstraße 4, Gartenhaus (direct).

use serde_json::{Value, json};

use crate::NAVBAR_STYLES;
use crate::api::strategy_generate;

fn input() -> Value {
    json!({
        "config": {
            "sites": [
                {"id": "firma", "name": "Firma", "icon": "mdi:domain", "floors": ["werkstatt", "halle"],
                 "areas": ["hof"], "important_label": "wichtig", "users": ["chef"]},
                {"id": "linden", "name": "Lindenstraße 4", "floors": ["eg", "og", "fehlt"], "areas": ["garten"],
                 "areas_title": "Garten", "important_label": null},
                {"id": "gartenhaus", "name": "Gartenhaus", "mode": "direct", "areas": ["gartenhaus_raum", "schuppen"]}
            ],
            "general": {"favorite_label": "favorit", "hide_label": "ausblenden"}
        },
        "registry": {
            "floors": [
                {"floor_id": "werkstatt", "name": "Werkstatt"}, {"floor_id": "halle", "name": "Halle"},
                {"floor_id": "eg", "name": "EG", "level": 0}, {"floor_id": "og", "name": "OG", "level": 1},
                {"floor_id": "keller", "name": "Keller"}
            ],
            "areas": [
                {"area_id": "werkbank", "name": "Werkbank", "floor_id": "werkstatt"},
                {"area_id": "lager", "name": "Lager", "floor_id": "werkstatt"},
                {"area_id": "halle_raum", "name": "Halle", "floor_id": "halle"},
                {"area_id": "hof", "name": "Hof", "icon": "mdi:road-variant"},
                {"area_id": "wohnzimmer", "name": "Wohnzimmer", "floor_id": "eg"},
                {"area_id": "kueche", "name": "Küche", "floor_id": "eg", "icon": "mdi:stove"},
                {"area_id": "bad", "name": "Bad", "floor_id": "og"},
                {"area_id": "garten", "name": "Garten", "labels": ["ausblenden"]},
                {"area_id": "gartenhaus_raum", "name": "Gartenhaus"},
                {"area_id": "schuppen", "name": "Schuppen"}
            ],
            "devices": [
                {"id": "d_lampe", "area_id": "kueche", "name": "Deckenlampe"},
                {"id": "d_tisch", "area_id": "bad", "name": "Esstischlampe"},
                {"id": "d_druckluft", "area_id": "werkbank", "name": "Druckluft"},
                {"id": "d_kompressor", "parent_device_id": "d_druckluft", "name": "Kompressor"},
                {"id": "d_hub", "area_id": "wohnzimmer", "name": "Funk-Hub"},
                {"id": "d_funk", "via_device_id": "d_hub", "name": "Funklicht"}
            ],
            "entities": [
                {"entity_id": "switch.kaffeemaschine", "area_id": "kueche", "name": "Kaffeemaschine", "labels": ["favorit"]},
                {"entity_id": "cover.kueche_rollladen", "area_id": "kueche", "name": "Rollladen"},
                {"entity_id": "light.kueche_decke", "device_id": "d_lampe", "name": "Deckenlicht"},
                {"entity_id": "light.esstisch", "device_id": "d_tisch", "area_id": "kueche", "name": "Esstisch"},
                {"entity_id": "binary_sensor.haustuer", "area_id": "kueche", "name": "Haustür"},
                {"entity_id": "light.wohnzimmer_stehlampe", "area_id": "wohnzimmer", "name": "stehlampe"},
                {"entity_id": "light.wohnzimmer_decke", "area_id": "wohnzimmer", "name": "Decke"},
                {"entity_id": "scene.wohnzimmer_abend", "area_id": "wohnzimmer", "name": "Abend"},
                {"entity_id": "fan.bad_luefter", "area_id": "bad", "name": "Lüfter"},
                {"entity_id": "light.bad_spiegel", "area_id": "bad", "hidden": true},
                {"entity_id": "switch.bad_heizluefter", "area_id": "bad", "disabled": true},
                {"entity_id": "switch.bad_kindersicherung", "area_id": "bad", "entity_category": "config"},
                {"entity_id": "button.bad_neustart", "area_id": "bad", "entity_category": "diagnostic"},
                {"entity_id": "light.bad_decke", "area_id": "bad", "labels": ["ausblenden"]},
                {"entity_id": "lock.bad_tuer", "area_id": "bad", "labels": ["ausblenden"]},
                {"entity_id": "sensor.bad_temperatur", "area_id": "bad"},
                {"entity_id": "switch.kompressor", "device_id": "d_kompressor", "name": "Kompressor", "labels": ["wichtig"]},
                {"entity_id": "light.werkbank", "area_id": "werkbank", "name": "Werkbank", "labels": ["wichtig"]},
                {"entity_id": "light.halle_strahler", "area_id": "halle_raum", "name": "Strahler"},
                {"entity_id": "lock.hoftor", "area_id": "hof", "name": "Hoftor", "labels": ["favorit"]},
                {"entity_id": "light.hof_laterne", "area_id": "hof", "name": "Laterne"},
                {"entity_id": "light.funklicht", "device_id": "d_funk", "name": "Funklicht", "labels": ["favorit"]},
                {"entity_id": "cover.garage", "area_id": "garten", "name": "Garage"},
                {"entity_id": "light.gartenhaus", "area_id": "gartenhaus_raum", "name": "Gartenhaus Licht"},
                {"entity_id": "switch.schuppen_pumpe", "area_id": "schuppen", "name": "Pumpe"}
            ]
        },
        "user": {"id": "chef", "is_admin": false},
        "energy": {
            "nodes": [
                {"id": "netz", "medium": "electricity", "kind": "grid",
                 "sensors": {"power": "sensor.netz_leistung", "energy_in": "sensor.netz_bezug", "energy_out": "sensor.netz_einspeisung"}},
                {"id": "pv", "medium": "electricity", "kind": "pv", "sensors": {"power": "sensor.pv_leistung", "energy_out": ""}},
                {"id": "gas", "medium": "gas", "kind": "meter", "sensors": {"energy_in": "sensor.gas_zaehler"}},
                {"id": "kessel", "medium": "heat", "kind": "boiler"}
            ],
            "edges": [{"from": "gas", "to": "kessel"}],
            "heating_systems": [{"id": "therme_4a", "node": "kessel", "template": "ems_esp"}]
        }
    })
}

fn generate(input: &Value) -> Value {
    serde_json::from_str(&strategy_generate(&input.to_string()).unwrap()).unwrap()
}

fn view<'v>(out: &'v Value, path: &str) -> &'v Value {
    out["views"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["path"] == path)
        .unwrap_or_else(|| panic!("View {path}"))
}

fn paths(out: &Value) -> Vec<&str> {
    out["views"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["path"].as_str().unwrap())
        .collect()
}

/// Alle Karten eines Views (über alle Sektionen) als kurze Texte: `heading:Küche`, `tile:light.x`, …
fn cards(view: &Value) -> Vec<Vec<String>> {
    let short = |c: &Value| match c["type"].as_str().unwrap() {
        "heading" => format!("heading:{}", c["heading"].as_str().unwrap()),
        "tile" => format!("tile:{}", c["entity"].as_str().unwrap()),
        other => other.to_string(),
    };
    view["sections"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["cards"].as_array().unwrap().iter().map(short).collect())
        .collect()
}

#[test]
fn draft_sites_are_hidden() {
    let mut inp = input();
    inp["config"]["sites"][1]["draft"] = json!(true);
    let out = generate(&inp);
    assert!(!paths(&out).iter().any(|p| p.starts_with("linden")));
    assert!(!out.to_string().contains("\"site\":\"linden\""));
}

#[test]
fn views_and_paths() {
    let out = generate(&input());
    assert_eq!(
        paths(&out),
        [
            "start",
            "orte",
            "firma",
            "firma-werkstatt",
            "firma-halle",
            "linden",
            "linden-eg",
            "linden-og",
            "gartenhaus",
            "strom",
            "waerme"
        ]
    );
    for v in out["views"].as_array().unwrap() {
        assert_eq!(v["type"], "sections");
        for s in v["sections"].as_array().unwrap() {
            assert_eq!(s["type"], "grid");
        }
    }
    let sub = view(&out, "linden-eg");
    assert_eq!(sub["title"], "EG");
    assert_eq!(sub["subview"], true);
    assert_eq!(sub["back_path"], "linden");
    assert_eq!(view(&out, "linden")["subview"], Value::Null);
    // Feste View-Pfade sind als Standort-ID verboten (normalize: reserved_id), sonst gäbe es sie doppelt
    let sites = ["firma", "linden", "gartenhaus"];
    for path in paths(&out) {
        if !path.contains('-') && !sites.contains(&path) {
            assert!(msp_sites::normalize::is_reserved(path), "{path}");
        }
    }
}

#[test]
fn german_sort() {
    // ohne Groß/Klein, Umlaute wie Grundbuchstaben, ß wie ss; Gleichstand: Originaltext, dann Entitäts-ID
    let names = [
        ("light.zaun", "Zaun"),
        ("light.oel", "Öl"),
        ("light.baum_klein", "äpfelbaum"),
        ("light.baum", "Äpfelbaum"),
        ("light.apfel", "Apfel"),
        ("light.strasse_b", "Strasse B"),
        ("light.strasse", "Straße"),
        ("light.zaun_2", "Zaun"),
        ("light.ohne_namen", ""),
    ];
    let entities: Vec<Value> = names
        .iter()
        .map(|(id, name)| json!({"entity_id": id, "area_id": "garten", "name": name}))
        .chain([
            json!({"entity_id": "light.aerger", "area_id": "garten"}),
            json!({"entity_id": "switch.aal", "area_id": "garten", "name": "Aal"}),
        ])
        .collect();
    let out = generate(&json!({
        "config": {"sites": [{"id": "haus", "name": "Haus", "mode": "direct", "areas": ["garten"]}]},
        "registry": {"areas": [{"area_id": "garten", "name": "Garten"}], "entities": entities}
    }));
    assert_eq!(
        cards(view(&out, "haus")),
        [vec![
            "heading:Garten",
            "tile:light.aerger",
            "tile:light.apfel",
            "tile:light.baum",
            "tile:light.baum_klein",
            // leerer Name wie fehlender: Teil der Entitäts-ID
            "tile:light.ohne_namen",
            "tile:light.oel",
            "tile:light.strasse",
            "tile:light.strasse_b",
            "tile:light.zaun",
            "tile:light.zaun_2",
            "tile:switch.aal",
        ]]
    );
}

/// Keine Panik über die Schnittstelle: jede Eingabe ergibt ein Ergebnis oder einen Fehler.
#[test]
fn odd_input_never_panics() {
    let deep = format!("{}{}", "[".repeat(5000), "]".repeat(5000));
    for text in ["null", "[]", "1e400", "\"x\"", deep.as_str()] {
        let _ = strategy_generate(text);
    }
    let base = input();
    for v in [
        json!(null),
        json!(1),
        json!("x"),
        json!([]),
        json!({}),
        json!([null, {}]),
    ] {
        for key in [
            "config", "registry", "user", "options", "energy", "language", "plans",
        ] {
            let mut input = base.clone();
            input[key] = v.clone();
            let _ = strategy_generate(&input.to_string());
        }
        // Standorte und Register mit kaputten oder widersprüchlichen Einträgen
        let mut input = base.clone();
        input["config"]["sites"] = json!([
            {"id": "a", "users": ["u", "u"], "floors": ["eg", "eg"], "areas": ["eg", "hof"]},
            {"id": "a", "mode": "direct"}, {"id": "", "name": ""}
        ]);
        input["registry"]["devices"] =
            json!([{"id": "d", "parent_device_id": "d"}, {"id": "e", "parent_device_id": "fehlt"}]);
        input["registry"]["entities"] = json!([
            {"entity_id": "ohnepunkt", "device_id": "e", "labels": ["favorit"]},
            {"entity_id": ".", "device_id": "d"}, {"entity_id": "light.", "area_id": "hof", "name": ""}
        ]);
        input["config"]["general"]["domains"] = json!(["", "light", "light"]);
        input["energy"]["heating_systems"] = json!([{"id": ""}, {}]);
        assert!(strategy_generate(&input.to_string()).is_ok());
    }
}

#[test]
fn device_list_rules() {
    let out = generate(&input());
    // Domain-Reihenfolge (light, switch, cover), dann Name ohne Groß/Klein; binary_sensor ist keine Listen-Domain.
    // Gerät mit Bereich: Deckenlicht; eigener Bereich schlägt den des Geräts: Esstisch.
    assert_eq!(
        cards(view(&out, "linden-eg")),
        [
            vec![
                "heading:Wohnzimmer",
                "tile:light.wohnzimmer_decke",
                "tile:light.wohnzimmer_stehlampe",
                "tile:scene.wohnzimmer_abend"
            ],
            vec![
                "heading:Küche",
                "tile:light.kueche_decke",
                "tile:light.esstisch",
                "tile:switch.kaffeemaschine",
                "tile:cover.kueche_rollladen"
            ],
        ]
    );
    assert_eq!(
        view(&out, "linden-eg")["sections"][1]["cards"][0]["icon"],
        "mdi:stove"
    );
    // versteckt, deaktiviert, config, diagnostic, Label ausblenden, fremde Domain: alle raus
    assert_eq!(
        cards(view(&out, "linden-og")),
        [vec!["heading:Bad", "tile:fan.bad_luefter"]]
    );
}

#[test]
fn area_inheritance() {
    let out = generate(&input());
    // Child Device erbt den Bereich des übergeordneten Geräts; leerer Bereich (Lager) entfällt
    assert_eq!(
        cards(view(&out, "firma-werkstatt")),
        [vec![
            "heading:Werkbank",
            "tile:light.werkbank",
            "tile:switch.kompressor"
        ]]
    );
    // Gerät hinter einem Hub (via_device_id) erbt keinen Bereich: in keiner Bereichsliste, aber Favorit
    let text = out.to_string();
    assert_eq!(text.matches("light.funklicht").count(), 1);
    assert!(cards(view(&out, "start"))[1].contains(&"tile:light.funklicht".to_string()));
}

#[test]
fn site_view_floors_mode() {
    let out = generate(&input());
    let firma = view(&out, "firma");
    assert_eq!(firma["title"], "Firma");
    assert_eq!(
        cards(firma),
        [
            vec![
                "heading:Wichtig",
                "tile:light.werkbank",
                "tile:switch.kompressor"
            ],
            vec![
                "heading:Gebäude und Etagen",
                "custom:multisite-floor-card",
                "custom:multisite-floor-card"
            ],
            vec![
                "heading:Außen",
                "heading:Hof",
                "tile:light.hof_laterne",
                "tile:lock.hoftor"
            ],
        ]
    );
    assert_eq!(
        firma["sections"][1]["cards"][2],
        json!({"type": "custom:multisite-floor-card", "site": "firma", "floor": "halle", "view": "firma-halle"})
    );
    assert_eq!(
        firma["sections"][2]["cards"][1]["heading_style"],
        "subtitle"
    );
    // important_label null: keine Sektion „Wichtig“; Label am Bereich blendet nichts aus
    assert_eq!(
        cards(view(&out, "linden")),
        [
            vec![
                "heading:Gebäude und Etagen",
                "custom:multisite-floor-card",
                "custom:multisite-floor-card"
            ],
            vec!["heading:Garten", "heading:Garten", "tile:cover.garage"],
        ]
    );
}

#[test]
fn plan_cards() {
    let mut inp = input();
    inp["plans"] = json!([
        {"id": "hof", "name": "Hof", "site": "firma"},
        {"id": "halle", "name": "Halle", "site": "firma", "floor": "halle"},
        {"id": "keller", "name": "Keller", "site": "linden", "floor": "keller"},
        {"id": "garten", "name": "Garten", "site": "gartenhaus", "floor": "eg"},
        {"id": "alt", "name": "Alt", "site": "firma", "draft": true},
        {"id": "ohne", "name": "Ohne Standort"},
        {"id": "weg", "name": "Weg", "site": "weg"}
    ]);
    for plan in inp["plans"].as_array_mut().unwrap() {
        plan["image"] = json!("plan-0123456789abcdef.jpg");
    }
    let no_image = json!({"id": "leer", "name": "Leer", "site": "firma"});
    inp["plans"].as_array_mut().unwrap().push(no_image);
    let out = generate(&inp);
    let last = |path: &str| cards(view(&out, path)).pop().unwrap();
    let plan_section = vec!["heading:Lageplan", "custom:multisite-plan-card"];
    // Standort-View: Sektion am Ende; mit Etage in deren Subview; Etage fremd oder Modus direct → Standort-View
    assert_eq!(last("firma"), plan_section);
    assert_eq!(
        view(&out, "firma")["sections"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["cards"][1],
        json!({"type": "custom:multisite-plan-card", "plan": "hof"})
    );
    assert_eq!(last("firma-halle"), plan_section);
    assert_eq!(
        view(&out, "firma-halle")["sections"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["cards"][1]["plan"],
        "halle"
    );
    assert_ne!(last("firma-werkstatt"), plan_section);
    assert_eq!(last("linden"), plan_section);
    assert_eq!(last("gartenhaus"), plan_section);
    // Entwürfe, Pläne ohne Bild, ohne oder mit unbekanntem Standort erscheinen nicht
    let text = out.to_string();
    for id in ["alt", "ohne", "weg", "leer"] {
        assert!(!text.contains(&format!("\"plan\":\"{id}\"")), "{id}");
    }
    assert_eq!(text.matches("multisite-plan-card").count(), 4);
    // ohne Pläne keine Sektion
    assert!(
        !generate(&input())
            .to_string()
            .contains("multisite-plan-card")
    );
}

#[test]
fn site_view_direct_mode() {
    let out = generate(&input());
    assert_eq!(
        cards(view(&out, "gartenhaus")),
        [
            vec!["heading:Gartenhaus", "tile:light.gartenhaus"],
            vec!["heading:Schuppen", "tile:switch.schuppen_pumpe"]
        ]
    );
    assert!(!paths(&out).iter().any(|p| p.starts_with("gartenhaus-")));
}

#[test]
fn user_visibility() {
    let out = generate(&input());
    for path in ["firma", "firma-werkstatt", "firma-halle"] {
        assert_eq!(
            view(&out, path)["visible"],
            json!([{"user": "chef"}]),
            "{path}"
        );
    }
    assert_eq!(view(&out, "linden")["visible"], Value::Null);
    let start = view(&out, "start");
    let firma_card = &start["sections"][0]["cards"][1];
    assert_eq!(firma_card["site"], "firma");
    assert_eq!(firma_card["view"], "firma");
    assert_eq!(
        firma_card["visibility"],
        json!([{"condition": "user", "users": ["chef"]}])
    );
    assert_eq!(start["sections"][0]["cards"][2]["visibility"], Value::Null);
    // Favorit im Hof (Firma) nur für chef, Favorit ohne Bereich für alle
    let favorites = start["sections"][1]["cards"].as_array().unwrap();
    let hoftor = favorites
        .iter()
        .find(|c| c["entity"] == "lock.hoftor")
        .unwrap();
    assert_eq!(
        hoftor["visibility"],
        json!([{"condition": "user", "users": ["chef"]}])
    );
    let funk = favorites
        .iter()
        .find(|c| c["entity"] == "light.funklicht")
        .unwrap();
    assert_eq!(funk["visibility"], Value::Null);
}

#[test]
fn start_view() {
    let mut input = input();
    input["config"]["general"]["weather"] = json!("weather.forecast_home");
    let out = generate(&input);
    let start = view(&out, "start");
    assert_eq!(start["header"]["card"]["content"], "## Hallo {{ user }}");
    assert_eq!(
        start["sections"][0]["cards"][0],
        json!({"type": "weather-forecast", "entity": "weather.forecast_home", "forecast_type": "daily"})
    );
    assert_eq!(
        cards(start)[2],
        [
            "heading:Favoriten",
            "tile:light.funklicht",
            "tile:switch.kaffeemaschine",
            "tile:lock.hoftor"
        ]
    );
    // Hinweise: Schlösser, Abdeckungen, Tür-Sensoren; ausgeblendete nicht; kein repairs ohne Admin
    let hints = start["sections"][3]["cards"].as_array().unwrap();
    assert_eq!(hints.len(), 1);
    assert_eq!(hints[0]["type"], "entity-filter");
    assert_eq!(hints[0]["show_empty"], false);
    let entities: Vec<&str> = hints[0]["entities"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["entity"].as_str().unwrap())
        .collect();
    assert_eq!(
        entities,
        [
            "lock.hoftor",
            "cover.garage",
            "cover.kueche_rollladen",
            "binary_sensor.haustuer"
        ]
    );
    assert_eq!(
        hints[0]["entities"][0]["conditions"][0],
        json!({"condition": "user", "users": ["chef"]})
    );
    assert_eq!(
        hints[0]["entities"][1]["conditions"],
        json!([{"condition": "state", "state": ["open", "opening"]}])
    );

    input["user"]["is_admin"] = json!(true);
    let out = generate(&input);
    let hints = view(&out, "start")["sections"][3]["cards"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(hints[1]["type"], "repairs");
    assert_eq!(hints[1]["hide_empty"], true);
}

#[test]
fn start_view_without_sites() {
    // nur ein Entwurf zählt wie kein Standort
    let mut input =
        json!({"config": {"sites": [{"id": "birkenweg", "name": "Birkenweg 7", "draft": true}]}});
    let first = |input: &Value| view(&generate(input), "start")["sections"][0]["cards"][0].clone();
    let card = |text: &str| json!({"type": "markdown", "content": text});
    assert_eq!(
        first(&input),
        card(
            "Hier gibt es noch nichts zu sehen. Ein Administrator muss zuerst Standorte einrichten."
        )
    );
    input["user"] = json!({"id": "chef", "is_admin": true});
    assert_eq!(
        first(&input),
        card(
            "Noch keine Standorte eingerichtet – Einrichtung über **Multi-Site** in der Seitenleiste."
        )
    );
    input["language"] = json!("en");
    assert_eq!(
        first(&input),
        card("No sites set up yet – set them up via **Multi-Site** in the sidebar.")
    );
    input["user"]["is_admin"] = json!(false);
    assert_eq!(
        first(&input),
        card("There is nothing to see here yet. An administrator has to set up sites first.")
    );
    // mit Standorten keine Karte
    let start = view(&generate(&self::input()), "start")["sections"].to_string();
    assert!(!start.contains("markdown"));
}

#[test]
fn energy_views() {
    let out = generate(&input());
    let strom = view(&out, "strom");
    assert_eq!(
        strom["sections"][0]["cards"][0],
        json!({"type": "custom:multisite-energy-flow-card", "medium": "electricity"})
    );
    assert_eq!(
        strom["sections"][1]["cards"][0],
        json!({"type": "custom:multisite-energy-balance-card", "medium": "electricity"})
    );
    assert_eq!(strom["sections"][2]["cards"][1]["type"], "statistics-graph");
    assert_eq!(
        strom["sections"][2]["cards"][1]["entities"],
        json!(["sensor.netz_leistung", "sensor.pv_leistung"])
    );
    assert_eq!(
        strom["sections"][3]["cards"][1]["entities"],
        json!(["sensor.netz_bezug", "sensor.netz_einspeisung"])
    );
    assert_eq!(
        strom["sections"][3]["cards"][1]["stat_types"],
        json!(["change"])
    );

    let waerme = view(&out, "waerme");
    assert_eq!(
        waerme["sections"][0]["cards"][0],
        json!({"type": "custom:multisite-heating-card", "system": "therme_4a"})
    );
    let media: Vec<&Value> = waerme["sections"][1]["cards"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| &c["medium"])
        .collect();
    assert_eq!(media, [&json!("heat"), &json!("gas")]);
    assert_eq!(
        cards(waerme).len(),
        3,
        "kein Leistungsgraph ohne Leistungssensor"
    );
    assert_eq!(
        waerme["sections"][2]["cards"][1]["entities"],
        json!(["sensor.gas_zaehler"])
    );

    // nur Strom-Knoten → kein waerme; ohne Energie oder mit options.energy=false → keiner
    let mut only_power = input();
    only_power["energy"]["nodes"] =
        json!([{"id": "netz", "medium": "electricity", "kind": "grid"}]);
    only_power["energy"]["heating_systems"] = json!([]);
    assert!(paths(&generate(&only_power)).ends_with(&["gartenhaus", "strom"]));
    let mut none = input();
    none["energy"] = Value::Null;
    assert!(paths(&generate(&none)).ends_with(&["gartenhaus"]));
    let mut off = input();
    off["options"] = json!({"energy": false});
    assert!(paths(&generate(&off)).ends_with(&["gartenhaus"]));
}

#[test]
fn navbar() {
    let mut input = input();
    input["options"] = json!({"navbar": true});
    let out = generate(&input);
    let expected = json!({"type": "custom:navbar-card", "routes": [
        {"url": "start", "label": "Start", "icon": "mdi:home"},
        {"url": "orte", "label": "Orte", "icon": "mdi:map-marker-multiple"},
        {"url": "strom", "label": "Strom", "icon": "mdi:flash"},
        {"url": "waerme", "label": "Wärme", "icon": "mdi:fire"},
        {"label": "Menü", "icon": "mdi:dots-horizontal", "tap_action": {"action": "toggle-menu"},
         "hidden": "[[[ return navbar.isDesktop; ]]]"}
    ], "styles": NAVBAR_STYLES, "mobile": {"mode": "floating", "safe_area": true, "show_labels": false},
       "desktop": {"show_labels": false}, "layout": {"auto_padding": {"mobile_px": 64}}});
    let header = json!({"type": "custom:multisite-header-card"});
    for v in out["views"].as_array().unwrap() {
        let last = v["sections"].as_array().unwrap().last().unwrap();
        // Subviews behalten die Kopfleiste mit dem Zurück-Pfeil
        let cards = if v["subview"] == json!(true) {
            json!([expected])
        } else {
            json!([expected, header])
        };
        assert_eq!(last["cards"], cards, "{}", v["path"]);
    }
    // ohne Kopfleiste steht der Name des Standorts im View
    let site = view(&out, "firma");
    assert_eq!(site["header"]["card"]["heading"], site["title"]);
    input["energy"] = Value::Null;
    let out = generate(&input);
    let routes = &view(&out, "start")["sections"]
        .as_array()
        .unwrap()
        .last()
        .unwrap()["cards"][0]["routes"];
    assert_eq!(routes.as_array().unwrap().len(), 3);
    // ohne navbar keine Karte
    assert!(!generate(&self::input()).to_string().contains("navbar-card"));
}

/// Zwei Dashboards, das zweite am Handy anders als am PC
#[test]
fn dashboards_per_device() {
    let mut inp = input();
    inp["options"] = json!({"navbar": true});
    inp["config"]["dashboards"] = json!([
        {"id": "zuhause", "name": "Zuhause"},
        {"id": "licht", "name": "Licht", "phone": {
            "pages": ["alle-lichter", "linden", "alle-zugaenge", "weg", "strom"], "sites": ["linden"],
            "start": ["favorites", "electricity", "plans"], "labels": true},
         "desktop": {"pages": ["waerme", "start"], "bar": false}}
    ]);
    inp["plans"] = json!([
        {"id": "hof", "name": "Hof", "site": "firma", "image": "plan-0123456789abcdef.jpg"},
        {"id": "garten", "name": "Garten", "site": "linden", "image": "plan-0123456789abcdef.jpg"}
    ]);
    inp["registry"]["entities"].as_array_mut().unwrap().extend([
        json!({"entity_id": "binary_sensor.fenster", "area_id": "kueche", "device_class": "window"}),
        json!({"entity_id": "binary_sensor.tuer", "area_id": "kueche", "device_class": "door"}),
        json!({"entity_id": "lock.haustuer", "area_id": "kueche"}),
    ]);
    // ohne Angabe das erste Dashboard, also alles
    assert_eq!(paths(&generate(&inp))[..3], ["start", "orte", "firma"]);

    inp["dashboard"] = json!("licht");
    inp["device"] = json!("phone");
    let out = generate(&inp);
    let tabs = |out: &Value| -> Vec<String> {
        (out["views"].as_array().unwrap().iter())
            .filter(|v| v["visible"] != json!(false) && v["subview"].is_null())
            .map(|v| v["path"].as_str().unwrap().to_string())
            .collect()
    };
    assert_eq!(
        tabs(&out),
        ["alle-lichter", "linden", "alle-zugaenge", "strom"]
    );
    // Rest erreichbar, aber ohne Reiter; auch die Unteransichten der anderen Standorte
    for path in ["start", "orte", "waerme", "firma", "firma-halle"] {
        assert_eq!(view(&out, path)["visible"], false, "{path}");
    }
    assert_eq!(
        cards(view(&out, "alle-lichter"))[0],
        [
            "heading:Lindenstraße 4",
            "heading:Wohnzimmer",
            "tile:light.wohnzimmer_decke",
            "tile:light.wohnzimmer_stehlampe",
            "heading:Küche",
            "tile:light.kueche_decke",
            "tile:light.esstisch"
        ]
    );
    assert_eq!(
        cards(view(&out, "alle-zugaenge"))[0],
        [
            "heading:Lindenstraße 4",
            "heading:Küche",
            "tile:lock.haustuer",
            "tile:binary_sensor.tuer"
        ]
    );
    let bar = view(&out, "strom")["sections"]
        .as_array()
        .unwrap()
        .last()
        .unwrap()["cards"][0]
        .clone();
    let urls: Vec<&Value> = (bar["routes"].as_array().unwrap().iter())
        .map(|r| &r["url"])
        .collect();
    assert_eq!(
        urls,
        [
            &json!("alle-lichter"),
            &json!("linden"),
            &json!("alle-zugaenge"),
            &json!("strom"),
            &Value::Null
        ]
    );
    assert_eq!(bar["mobile"]["show_labels"], true);
    // Startseite: Favoriten nur aus dem gewählten Standort (und ohne Bereich), Pläne ebenso, keine Begrüßung
    let start = view(&out, "start");
    assert!(start["header"].is_null());
    assert_eq!(
        cards(start)[..3],
        [
            vec![
                "heading:Favoriten",
                "tile:light.funklicht",
                "tile:switch.kaffeemaschine"
            ],
            vec!["custom:multisite-energy-flow-card"],
            vec!["heading:Lageplan", "custom:multisite-plan-card"]
        ]
    );
    assert_eq!(start["sections"][2]["cards"][1]["plan"], "garten");

    // PC: andere Reihenfolge, alle Standorte als Reiter, keine Leiste
    inp["device"] = json!("desktop");
    let out = generate(&inp);
    assert_eq!(
        tabs(&out),
        ["waerme", "start", "firma", "linden", "gartenhaus"]
    );
    assert!(!out.to_string().contains("navbar-card"));

    // gelöscht, aber in HA noch da: wie ohne Einstellungen; nichts Passendes gewählt: Startseite
    inp["dashboard"] = json!("fehlt");
    assert_eq!(tabs(&generate(&inp))[..2], ["start", "orte"]);
    inp["dashboard"] = json!("licht");
    inp["config"]["dashboards"][1]["desktop"]["pages"] = json!(["weg"]);
    assert_eq!(tabs(&generate(&inp))[0], "start");
}

/// Eine Seite in der Leiste, die der Benutzer nicht sehen darf, fehlt dort
#[test]
fn navbar_respects_site_users() {
    let mut inp = input();
    inp["options"] = json!({"navbar": true});
    inp["config"]["dashboards"] =
        json!([{"id": "a", "name": "A", "desktop": {"pages": ["start", "firma"]}}]);
    let routes = |inp: &Value| {
        let out = generate(inp);
        let bar = view(&out, "start")["sections"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["cards"][0]
            .clone();
        bar["routes"].as_array().unwrap().len()
    };
    assert_eq!(routes(&inp), 3);
    inp["user"]["id"] = json!("gast");
    assert_eq!(routes(&inp), 2);
}

/// Ein Dashboard nur mit einem Standort, den der Benutzer nicht sehen darf: Startseite statt leerer Seite,
/// und dort keine Knöpfe oder Überschriften, unter denen nichts steht
#[test]
fn dashboard_for_a_site_the_user_may_not_see() {
    let mut inp = input();
    inp["options"] = json!({"navbar": true});
    inp["config"]["dashboards"] = json!([{"id": "a", "name": "A", "desktop": {
        "pages": ["firma", "alle-lichter", "alle-zugaenge"], "sites": ["firma"], "start": ["sites", "favorites", "plans"]}}]);
    inp["plans"] = json!([{"id": "hof", "name": "Hof", "site": "firma", "image": "plan-0123456789abcdef.jpg"}]);
    let tabs = |inp: &Value| -> Vec<String> {
        (generate(inp)["views"].as_array().unwrap().iter())
            .filter(|v| v["visible"].is_null())
            .map(|v| v["path"].as_str().unwrap().to_string())
            .collect()
    };
    assert_eq!(tabs(&inp), ["alle-lichter", "alle-zugaenge"]);
    assert_eq!(cards(view(&generate(&inp), "start")).len(), 4);
    inp["user"]["id"] = json!("gast");
    assert_eq!(tabs(&inp), ["start"]);
    // Favoriten bleiben: einer hat keinen Bereich
    let start = cards(view(&generate(&inp), "start"));
    assert_eq!(start.len(), 2);
    assert_eq!(start[0][0], "heading:Favoriten");
}

/// Ein Entwurf darf nicht auf einem Dashboard auftauchen, das ihn gar nicht ausgewählt hat
#[test]
fn drafts_stay_out_of_limited_dashboards() {
    let mut inp = input();
    inp["config"]["dashboards"] = json!([{"id": "a", "name": "A", "desktop": {"sites": ["linden"], "start": ["favorites", "alerts"]}}]);
    let shows_gate = |inp: &Value| {
        view(&generate(inp), "start")
            .to_string()
            .contains("lock.hoftor")
    };
    assert!(!shows_gate(&inp));
    inp["config"]["sites"][0]["draft"] = json!(true);
    assert!(!shows_gate(&inp));
}

#[test]
fn english_headings() {
    let mut input = input();
    input["language"] = json!("en-GB");
    let out = generate(&input);
    assert_eq!(view(&out, "start")["title"], "Home");
    assert_eq!(view(&out, "orte")["title"], "Places");
    assert_eq!(view(&out, "strom")["title"], "Electricity");
    assert_eq!(cards(view(&out, "firma"))[0][0], "heading:Important");
    assert_eq!(
        view(&out, "start")["header"]["card"]["content"],
        "## Hello {{ user }}"
    );
}

#[test]
fn minimal_input_and_errors() {
    // alles optional: leere Eingabe ergibt Start und Orte
    assert_eq!(paths(&generate(&json!({}))), ["start", "orte"]);
    let err = strategy_generate("{").unwrap_err();
    assert_eq!(err.code, "bad_json");
    // gleiche Eingabe → gleiche Ausgabe
    assert_eq!(
        strategy_generate(&input().to_string()).unwrap(),
        strategy_generate(&input().to_string()).unwrap()
    );
}
