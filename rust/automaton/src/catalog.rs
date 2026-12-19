//! Blockkatalog v1 (Plan 8.3): Typen, Kategorie, Ports, Formularfelder und Texte (de/en).
//!
//! Einzige Quelle für Editor (Formulare), Prüfung (Pflichtfelder, Typen) und Normalisieren
//! (Standardwerte). Feldschlüssel mit Punkt sind verschachtelt: `on.hvac_mode` = `config.on.hvac_mode`.

use serde::Serialize;
use serde_json::{Map, Value, json};
use std::sync::OnceLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BlockCategory {
    Input,
    Logic,
    Memory,
    Output,
    Note,
}

/// Feldtypen des Formulars.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FieldType {
    /// `domain.object_id`; mit `multiple` eine Liste
    Entity,
    /// HA-Target `{entity_id, area_id, floor_id, label_id}`, je Text oder Liste
    Target,
    /// einer der Werte aus `options`
    Select,
    Number,
    /// Sekunden (Zahl ≥ 0)
    DurationS,
    /// `{"kind":"time","time":"HH:MM"}` oder `{"kind":"sun","event":…,"offset_min":n}`
    TimePoint,
    /// Liste 0 = Montag … 6 = Sonntag
    Weekdays,
    Text,
    Boolean,
    /// Dienst `domain.service`
    Service,
    /// beliebiges Objekt
    Json,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Text {
    pub de: &'static str,
    pub en: &'static str,
}

const fn t(de: &'static str, en: &'static str) -> Text {
    Text { de, en }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Port {
    pub name: &'static str,
    pub label: Text,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Opt {
    pub value: &'static str,
    pub label: Text,
}

/// Feld nur sichtbar (und nur dann Pflicht), wenn das Feld `key` einen der `values` hat.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct When {
    pub key: &'static str,
    pub values: &'static [&'static str],
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Field {
    pub key: &'static str,
    #[serde(rename = "type")]
    pub kind: FieldType,
    pub label: Text,
    pub required: bool,
    /// Fehlt der Schlüssel, wird dieser Wert eingesetzt (auch `null`); ohne `default` bleibt er weg.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<Opt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub when: Option<When>,
    /// erlaubte Domains bei `entity`/`target` (leer = alle)
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    pub domains: &'static [&'static str],
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub multiple: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BlockDef {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub category: BlockCategory,
    pub label: Text,
    pub description: Text,
    pub inputs: Vec<Port>,
    pub outputs: Vec<Port>,
    pub fields: Vec<Field>,
}

/// Alle Blocktypen in Palettenreihenfolge.
pub fn catalog() -> &'static [BlockDef] {
    static CATALOG: OnceLock<Vec<BlockDef>> = OnceLock::new();
    CATALOG.get_or_init(build)
}

pub fn block(kind: &str) -> Option<&'static BlockDef> {
    catalog().iter().find(|b| b.kind == kind)
}

/// Wert eines (ggf. verschachtelten) Feldes.
pub fn get<'a>(cfg: &'a Value, key: &str) -> Option<&'a Value> {
    key.split('.').try_fold(cfg, |v, k| v.get(k))
}

/// Fehlende Felder mit den Standardwerten des Katalogs ergänzen (idempotent, Vorhandenes bleibt).
pub fn fill_defaults(kind: &str, cfg: &mut Map<String, Value>) {
    for f in block(kind).map_or(&[][..], |b| &b.fields) {
        if let Some(d) = &f.default {
            set_default(cfg, f.key, d);
        }
    }
}

fn set_default(cfg: &mut Map<String, Value>, key: &str, value: &Value) {
    match key.split_once('.') {
        Some((head, rest)) => {
            if let Value::Object(m) = cfg.entry(head).or_insert_with(|| Value::Object(Map::new())) {
                set_default(m, rest, value);
            }
        }
        None => {
            cfg.entry(key).or_insert_with(|| value.clone());
        }
    }
}

fn field(key: &'static str, kind: FieldType, label: Text) -> Field {
    Field {
        key,
        kind,
        label,
        required: false,
        default: None,
        options: Vec::new(),
        when: None,
        domains: &[],
        multiple: false,
        min: None,
        max: None,
    }
}

impl Field {
    fn required(mut self) -> Self {
        self.required = true;
        self
    }
    fn default(mut self, v: Value) -> Self {
        self.default = Some(v);
        self
    }
    fn options(mut self, o: &[(&'static str, Text)]) -> Self {
        self.options = o
            .iter()
            .map(|&(value, label)| Opt { value, label })
            .collect();
        self
    }
    fn when(mut self, key: &'static str, values: &'static [&'static str]) -> Self {
        self.when = Some(When { key, values });
        self
    }
    fn domains(mut self, d: &'static [&'static str]) -> Self {
        self.domains = d;
        self
    }
    fn multiple(mut self) -> Self {
        self.multiple = true;
        self
    }
    fn range(mut self, min: Option<f64>, max: Option<f64>) -> Self {
        self.min = min;
        self.max = max;
        self
    }
}

/// Obergrenze für Dauern (1 Jahr, großzügig): riesige Werte liefen als ms über i64 hinaus oder ergäben Weckzeiten,
/// die das Backend nicht planen kann (Python-datetime endet im Jahr 9999).
pub const MAX_DURATION_S: f64 = 365.0 * 86_400.0;

/// Kürzeste Impulsdauer (Taster, Timer `pulse`): ein kürzerer Impuls (auch 0) endete im selben Durchgang und
/// wäre wegen der Glitch-Freiheit nie sichtbar. Kürzere Werte: Warnung, Normalisieren hebt an, die Engine rechnet
/// mit dem Minimum.
pub const MIN_PULSE_S: f64 = 0.1;

/// Ist `duration_s` dieses Blocks eine Impulsdauer (Taster, Timer `pulse`)?
pub fn is_pulse(kind: &str, cfg: &Map<String, Value>) -> bool {
    kind == "button"
        || (kind == "timer" && cfg.get("mode").and_then(Value::as_str) == Some("pulse"))
}

const IN: Port = Port {
    name: "in",
    label: t("Eingang", "Input"),
};
const OUT: Port = Port {
    name: "out",
    label: t("Ausgang", "Output"),
};

fn def(
    kind: &'static str,
    category: BlockCategory,
    label: Text,
    description: Text,
    fields: Vec<Field>,
) -> BlockDef {
    use BlockCategory::*;
    let (inputs, outputs) = match category {
        Input => (vec![], vec![OUT]),
        Logic | Memory => (vec![IN], vec![OUT]),
        Output => (vec![IN], vec![]),
        Note => (vec![], vec![]),
    };
    BlockDef {
        kind,
        category,
        label,
        description,
        inputs,
        outputs,
        fields,
    }
}

fn on_start() -> Field {
    field("on_start", FieldType::Select, t("Beim Start", "On start"))
        .default(json!("none"))
        .options(&[
            ("none", t("Nichts tun", "Do nothing")),
            ("sync", t("Einmal passend schalten", "Sync once")),
        ])
}

fn target(domains: &'static [&'static str]) -> Field {
    field("target", FieldType::Target, t("Ziel", "Target"))
        .required()
        .default(json!({"entity_id": [], "area_id": [], "floor_id": [], "label_id": []}))
        .domains(domains)
}

fn hvac_mode(key: &'static str, default: Value, label: Text) -> Field {
    field(key, FieldType::Select, label)
        .default(default)
        .options(&[
            ("off", t("Aus", "Off")),
            ("heat", t("Heizen", "Heat")),
            ("cool", t("Kühlen", "Cool")),
            ("heat_cool", t("Heizen/Kühlen", "Heat/cool")),
            ("auto", t("Automatisch", "Auto")),
            ("dry", t("Entfeuchten", "Dry")),
            ("fan_only", t("Nur Lüfter", "Fan only")),
        ])
}

fn build() -> Vec<BlockDef> {
    use BlockCategory::*;
    use FieldType as F;
    let threshold_modes: &'static [&'static str] = &["above", "below"];
    let mut latch = def(
        "latch",
        Memory,
        t("Speicher", "Latch"),
        t(
            "Merkt sich an/aus: Flanke an Setzen → an, an Rücksetzen → aus, an Umschalten → umschalten. \
             Rücksetzen gewinnt. Übersteht Neustarts.",
            "Remembers on/off: rising edge on set → on, reset → off, toggle → flip. Reset wins. \
             Survives restarts.",
        ),
        vec![field("initial", F::Boolean, t("Anfangswert", "Initial value")).default(json!(false))],
    );
    latch.inputs = vec![
        Port {
            name: "set",
            label: t("Setzen", "Set"),
        },
        Port {
            name: "reset",
            label: t("Rücksetzen", "Reset"),
        },
        Port {
            name: "toggle",
            label: t("Umschalten", "Toggle"),
        },
    ];
    vec![
        def(
            "entity",
            Input,
            t("Entität", "Entity"),
            t(
                "An, wenn der Zustand passt: ein-artig (on, open, home …), gleich einem Wert oder Zahl über/unter \
                 einer Schwelle mit Hysterese.",
                "On when the state matches: on-like (on, open, home …), equal to a value, or a number \
                 above/below a threshold with hysteresis.",
            ),
            vec![
                field("entity_id", F::Entity, t("Entität", "Entity")).required(),
                field("mode", F::Select, t("Bedingung", "Condition"))
                    .default(json!("on_like"))
                    .options(&[
                        ("on_like", t("Ist an (ein-artig)", "Is on (on-like)")),
                        ("equals", t("Gleich Wert", "Equals value")),
                        ("above", t("Über Schwelle", "Above threshold")),
                        ("below", t("Unter Schwelle", "Below threshold")),
                    ]),
                field("value", F::Text, t("Wert", "Value"))
                    .required()
                    .default(Value::Null)
                    .when("mode", &["equals"]),
                field("threshold", F::Number, t("Schwelle", "Threshold"))
                    .required()
                    .default(Value::Null)
                    .when("mode", threshold_modes),
                field("hysteresis", F::Number, t("Hysterese", "Hysteresis"))
                    .default(json!(0))
                    .range(Some(0.0), None)
                    .when("mode", threshold_modes),
                field(
                    "attribute",
                    F::Text,
                    t("Attribut (statt Zustand)", "Attribute (instead of state)"),
                )
                .default(Value::Null)
                .when("mode", &["equals", "above", "below"]),
                field(
                    "on_unavailable",
                    F::Select,
                    t("Wenn nicht verfügbar", "When unavailable"),
                )
                .default(json!("keep"))
                .options(&[
                    ("keep", t("Letzten Wert halten", "Keep last value")),
                    ("off", t("Aus", "Off")),
                ]),
            ],
        ),
        def(
            "button",
            Input,
            t("Taster", "Button"),
            t(
                "Impuls bei jedem Zustandswechsel der Entität (z. B. event- oder button-Entität) oder bei einem \
                 virtuellen Tastendruck.",
                "Pulse on every state change of the entity (e.g. an event or button entity) or on a virtual press.",
            ),
            vec![
                field(
                    "entity_id",
                    F::Entity,
                    t("Entität (optional)", "Entity (optional)"),
                )
                .default(Value::Null),
                field(
                    "duration_s",
                    F::DurationS,
                    t("Impulsdauer (s)", "Pulse length (s)"),
                )
                .default(json!(1))
                .range(Some(0.0), Some(MAX_DURATION_S)),
            ],
        ),
        def(
            "time_window",
            Input,
            t("Zeitfenster", "Time window"),
            t(
                "An zwischen Start und Ende (Uhrzeit oder Sonnenereignis ± Minuten) an den gewählten Wochentagen. \
                 Ende vor Start = über Mitternacht (Sonnenzeiten wie am 20. März).",
                "On between start and end (time of day or sun event ± minutes) on the selected weekdays. \
                 End before start = across midnight (sun times as on 20 March).",
            ),
            vec![
                field("start", F::TimePoint, t("Start", "Start"))
                    .required()
                    .default(json!({"kind": "sun", "event": "sunset", "offset_min": 0})),
                field("end", F::TimePoint, t("Ende", "End"))
                    .required()
                    .default(json!({"kind": "time", "time": "23:00"})),
                field(
                    "weekdays",
                    F::Weekdays,
                    t("Wochentage (Tag des Starts)", "Weekdays (day of start)"),
                )
                .default(json!([0, 1, 2, 3, 4, 5, 6])),
            ],
        ),
        def(
            "sun",
            Input,
            t("Sonnenstand", "Sun elevation"),
            t(
                "An, wenn die Sonne über bzw. unter der gewählten Höhe steht.",
                "On when the sun is above or below the given elevation.",
            ),
            vec![
                field(
                    "elevation",
                    F::Number,
                    t("Höhe (Grad)", "Elevation (degrees)"),
                )
                .default(json!(0))
                .range(Some(-90.0), Some(90.0)),
                field("above", F::Boolean, t("An, wenn darüber", "On when above"))
                    .default(json!(true)),
            ],
        ),
        def(
            "constant",
            Input,
            t("Konstante", "Constant"),
            t(
                "Fest an oder aus (zum Testen und Überbrücken).",
                "Always on or off (for testing and bridging).",
            ),
            vec![field("value", F::Boolean, t("An", "On")).default(json!(false))],
        ),
        def(
            "gate",
            Logic,
            t("Logikgatter", "Logic gate"),
            t(
                "Verknüpft beliebig viele Eingänge. XOR = ungerade Anzahl an, XNOR = gerade. Ohne Eingang aus.",
                "Combines any number of inputs. XOR = odd number on, XNOR = even. Off without inputs.",
            ),
            vec![
                field("mode", F::Select, t("Modus", "Mode"))
                    .default(json!("and"))
                    .options(&[
                        ("and", t("UND", "AND")),
                        ("or", t("ODER", "OR")),
                        ("xor", t("XOR", "XOR")),
                        ("nand", t("NAND", "NAND")),
                        ("nor", t("NOR", "NOR")),
                        ("xnor", t("XNOR", "XNOR")),
                    ]),
            ],
        ),
        def(
            "not",
            Logic,
            t("Nicht", "Not"),
            t(
                "Kehrt den Eingang um (mehrere Eingänge: an, wenn keiner an ist). Ohne Eingang aus.",
                "Inverts the input (several inputs: on when none is on). Off without inputs.",
            ),
            vec![],
        ),
        def(
            "timer",
            Memory,
            t("Timer", "Timer"),
            t(
                "Verzögern (jeder Wechsel um die Dauer später), Einschalt- oder Ausschaltverzögerung oder Impuls \
                 (steigende Flanke → Dauer lang an, erneute Flanke verlängert).",
                "Delay (every change later by the duration), on delay, off delay, or pulse \
                 (rising edge → on for the duration, a new edge extends).",
            ),
            vec![
                field("mode", F::Select, t("Modus", "Mode"))
                    .default(json!("delay"))
                    .options(&[
                        ("delay", t("Verzögern", "Delay")),
                        ("on_delay", t("Einschaltverzögerung", "On delay")),
                        ("off_delay", t("Nachlauf", "Off delay")),
                        ("pulse", t("Impuls", "Pulse")),
                    ]),
                field("duration_s", F::DurationS, t("Dauer (s)", "Duration (s)"))
                    .default(json!(60))
                    .range(Some(0.0), Some(MAX_DURATION_S)),
            ],
        ),
        latch,
        def(
            "switch_out",
            Output,
            t("Schalten", "Switch"),
            t(
                "Schaltet das Ziel beim Wechsel auf an bzw. aus (homeassistant.turn_on/turn_off/toggle).",
                "Switches the target when the signal turns on or off (homeassistant.turn_on/turn_off/toggle).",
            ),
            vec![
                target(&[]),
                field("exclude", F::Entity, t("Ausnehmen", "Exclude"))
                    .default(json!([]))
                    .multiple(),
                field("on_action", F::Select, t("Bei an", "When on"))
                    .default(json!("turn_on"))
                    .options(&[
                        ("turn_on", t("Einschalten", "Turn on")),
                        ("turn_off", t("Ausschalten", "Turn off")),
                        ("toggle", t("Umschalten", "Toggle")),
                        ("none", t("Nichts", "Nothing")),
                    ]),
                field("off_action", F::Select, t("Bei aus", "When off"))
                    .default(json!("turn_off"))
                    .options(&[
                        ("turn_on", t("Einschalten", "Turn on")),
                        ("turn_off", t("Ausschalten", "Turn off")),
                        ("toggle", t("Umschalten", "Toggle")),
                        ("none", t("Nichts", "Nothing")),
                    ]),
                on_start(),
                field(
                    "data",
                    F::Json,
                    t("Zusatzdaten beim Einschalten", "Extra data when on"),
                )
                .default(json!({})),
            ],
        ),
        def(
            "scene_out",
            Output,
            t("Szene/Skript", "Scene/script"),
            t(
                "Startet bei an eine Szene oder ein Skript, bei aus optional ein anderes.",
                "Activates a scene or script when on, optionally another one when off.",
            ),
            vec![
                field("on_entity", F::Entity, t("Bei an", "When on"))
                    .required()
                    .domains(&["scene", "script"]),
                field(
                    "off_entity",
                    F::Entity,
                    t("Bei aus (optional)", "When off (optional)"),
                )
                .default(Value::Null)
                .domains(&["scene", "script"]),
                on_start(),
            ],
        ),
        def(
            "notify_out",
            Output,
            t("Benachrichtigung", "Notification"),
            t(
                "Sendet bei einer Flanke eine Benachrichtigung.",
                "Sends a notification on an edge.",
            ),
            vec![
                field(
                    "service",
                    F::Service,
                    t("Dienst (notify.…)", "Service (notify.…)"),
                )
                .required(),
                field("title", F::Text, t("Titel", "Title")).default(json!("")),
                field("message", F::Text, t("Nachricht", "Message")).required(),
                field("edge", F::Select, t("Wann", "When"))
                    .default(json!("rising"))
                    .options(&[
                        ("rising", t("Beim Einschalten", "On rising edge")),
                        ("falling", t("Beim Ausschalten", "On falling edge")),
                        ("both", t("Bei beiden", "On both")),
                    ]),
            ],
        ),
        def(
            "climate_out",
            Output,
            t("Heizung/Klima", "Climate"),
            t(
                "Setzt bei an bzw. aus Betriebsart und/oder Solltemperatur (leer = unverändert).",
                "Sets HVAC mode and/or target temperature when on or off (empty = unchanged).",
            ),
            vec![
                target(&["climate"]),
                hvac_mode(
                    "on.hvac_mode",
                    json!("heat"),
                    t("Bei an: Betriebsart", "When on: mode"),
                ),
                field(
                    "on.temperature",
                    F::Number,
                    t("Bei an: Solltemperatur", "When on: temperature"),
                )
                .default(Value::Null),
                hvac_mode(
                    "off.hvac_mode",
                    json!("off"),
                    t("Bei aus: Betriebsart", "When off: mode"),
                ),
                field(
                    "off.temperature",
                    F::Number,
                    t("Bei aus: Solltemperatur", "When off: temperature"),
                )
                .default(Value::Null),
                on_start(),
            ],
        ),
        def(
            "comment",
            Note,
            t("Notiz", "Note"),
            t(
                "Notizzettel auf der Leinwand, ohne Anschlüsse.",
                "Sticky note on the canvas, without ports.",
            ),
            vec![field("text", F::Text, t("Text", "Text")).default(json!(""))],
        ),
    ]
}
