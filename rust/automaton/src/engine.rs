//! Laufzeit des Automaton (Vertrag 2.3, Festlegungen 1–11; Plan 8.4).
//!
//! Ereignisgesteuert: gerechnet wird nur in `load/upsert/set_enabled/state_changed/press/advance`. Jeder
//! betroffene Schaltplan wird dann in einem Durchgang in topologischer Reihenfolge neu berechnet (ohne
//! Glitches); erst danach werden die Ausgänge mit ihrem vorigen Wert verglichen. Zeit kommt nur als `now`.

use crate::catalog;
use crate::model::{
    Block, Circuit, EntityCfg, EntityMode, EntityState, GateMode, NotifyEdge, OnStart,
    OnUnavailable, Target, TimerCfg, TimerMode,
};
use crate::validate::{topo_order, validate};
use msp_common::{ApiError, ApiResult, Issue, Level};
use msp_time::Env;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Zustände, die im Modus `on_like` als „an“ gelten.
pub const ON_LIKE: &[&str] = &[
    "on",
    "open",
    "opening",
    "home",
    "playing",
    "unlocked",
    "heat",
    "cool",
    "heat_cool",
    "auto",
    "dry",
    "fan_only",
    "active",
    "detected",
    "true",
];
/// Zustände ohne Aussage: `on_unavailable` greift, Taster ignorieren Wechsel von/zu ihnen (Ausnahme siehe
/// [`PRESS_DOMAINS`]).
pub const UNAVAILABLE: &[&str] = &["unavailable", "unknown"];
/// Domains, deren Zustand der Zeitpunkt des letzten Drucks ist; vor dem ersten Druck `unknown`, darum zählt bei
/// ihnen auch der Wechsel von `unknown` auf einen Wert als Druck.
pub const PRESS_DOMAINS: &[&str] = &["event", "button", "input_button"];
pub const SNAPSHOT_VERSION: u32 = 1;
/// So weit sucht `sun` den nächsten Durchgang; ohne Treffer (Polartag/-nacht) wird danach neu gesucht.
/// Liegt ein berechneter Durchgang knapp zu früh, findet die Suche beim Wecken den Rest (immer > now).
const SUN_HORIZON_MS: i64 = 2 * 86_400_000;
/// Findet `window_next_change` (8 Tage) keinen Wechsel, wird danach neu gerechnet (Sonnenereignisse am Polarkreis).
const WINDOW_HORIZON_MS: i64 = 8 * 86_400_000;

/// `{entity_id: {"state","attributes"} | null}`
pub type States = HashMap<String, Option<EntityState>>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Action {
    pub circuit: String,
    pub node: String,
    pub value: bool,
    pub service: String,
    pub target: Target,
    pub exclude: Vec<String>,
    pub data: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Change {
    pub circuit: String,
    pub node: String,
    pub value: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RunError {
    pub circuit: String,
    pub node: Option<String>,
    pub code: String,
    pub message: String,
}

impl RunError {
    fn new(circuit: &str, node: Option<&str>, code: &str, message: impl Into<String>) -> Self {
        Self {
            circuit: circuit.into(),
            node: node.map(Into::into),
            code: code.into(),
            message: message.into(),
        }
    }
    fn from_issue(circuit: &str, i: Issue) -> Self {
        Self {
            circuit: circuit.into(),
            node: i.node,
            code: i.code,
            message: i.message,
        }
    }
}

/// Rückgabe jeder Engine-Methode.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Output {
    pub actions: Vec<Action>,
    /// Ausgangssignale (binary_sensor); nach `load`/`upsert` für alle Ausgänge des Schaltplans
    pub changes: Vec<Change>,
    /// Schaltpläne mit geänderten Live-Werten
    pub dirty: Vec<String>,
    pub errors: Vec<RunError>,
    /// nächster Zeitpunkt, zu dem `advance` gerufen werden muss; kann direkt nach dem Laden in der
    /// Vergangenheit liegen (verpasste Timer-Deadline) – dann sofort `advance(now)`
    pub next_wakeup: Option<i64>,
}

impl Output {
    pub(crate) fn merge(&mut self, o: Output) {
        self.actions.extend(o.actions);
        self.changes.extend(o.changes);
        self.dirty.extend(o.dirty);
        self.errors.extend(o.errors);
        self.next_wakeup = o.next_wakeup;
    }
}

/// Live-Werte eines Schaltplans (`values`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Values {
    pub enabled: bool,
    pub nodes: BTreeMap<String, bool>,
    pub edges: BTreeMap<String, bool>,
    pub errors: Vec<RunError>,
}

/// Zu speichernder Zustand: je Schaltplan die `latch`- und `timer`-Knoten und Entitäten mit Hystereseband.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Snapshot {
    pub version: u32,
    #[serde(default)]
    pub circuits: BTreeMap<String, BTreeMap<String, NodeSnap>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NodeSnap {
    #[serde(rename = "type")]
    pub kind: String,
    pub value: bool,
    /// letzte Eingangswerte (Bezug für Flanken): timer `[in]`, latch `[set, reset, toggle]`; fehlt bei entity
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub inputs: Vec<bool>,
    /// laufender Timer: anstehende Wechsel mit Deadline (ms)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pending: Vec<Pending>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pending {
    pub t: i64,
    pub value: bool,
}

type CircuitSnap = BTreeMap<String, NodeSnap>;

pub struct Engine {
    env: Env,
    states: HashMap<String, EntityState>,
    slots: BTreeMap<String, Slot>,
}

struct Slot {
    circuit: Circuit,
    run: Option<Run>,
    /// Prüffehler (dann ist `run` leer)
    errors: Vec<RunError>,
    /// Zustand eines nicht ladbaren Schaltplans, bleibt für den nächsten Snapshot erhalten
    kept: Option<CircuitSnap>,
}

impl Slot {
    fn snapshot(&self) -> Option<CircuitSnap> {
        self.run
            .as_ref()
            .map(Run::snapshot)
            .or_else(|| self.kept.clone())
    }
}

struct Run {
    /// topologisch sortiert, ohne Notizen
    nodes: Vec<RNode>,
    /// (Leitungs-ID, Index der Quelle)
    edges: Vec<(String, usize)>,
    entities: BTreeSet<String>,
    wakeup: Option<i64>,
}

struct RNode {
    id: String,
    kind: String,
    block: Block,
    /// je Eingangsport (Reihenfolge wie im Katalog) die Indizes der Quellen
    inputs: Vec<Vec<usize>>,
    /// sichtbarer Wert (ggf. erzwungen)
    value: bool,
    /// nur Probelauf
    forced: Option<bool>,
    st: St,
}

#[derive(Default)]
struct St {
    /// berechneter Wert (Timer-/Speicherausgang, letzter Entitätswert für Hysterese und `keep`)
    value: bool,
    /// letzte Eingangswerte für Flanken; `None` = noch kein Bezug (erster Start)
    prev: Option<Vec<bool>>,
    pending: Vec<(i64, bool)>,
    pulse_until: Option<i64>,
}

impl Engine {
    pub fn new(env: Env) -> ApiResult<Self> {
        msp_time::validate_env(&env).map_err(|m| ApiError::new("invalid_env", m))?;
        Ok(Self {
            env,
            states: HashMap::new(),
            slots: BTreeMap::new(),
        })
    }

    /// Alle Schaltpläne laden (ersetzt alles). Ein Schaltplan, der sich nicht lesen oder prüfen lässt,
    /// wird nicht geladen (Fehler in `errors`); die anderen laufen.
    pub fn load(
        &mut self,
        circuits: Vec<Value>,
        snapshot: Option<Value>,
        states: States,
        now: i64,
    ) -> Output {
        let mut out = Output::default();
        self.slots.clear();
        self.states.clear();
        self.merge_states(states);
        let mut snap = match snapshot
            .filter(|v| !v.is_null())
            .map(serde_json::from_value::<Snapshot>)
        {
            None => Snapshot::default(),
            Some(Ok(s)) if s.version == SNAPSHOT_VERSION => s,
            Some(_) => {
                out.errors.push(RunError::new(
                    "",
                    None,
                    "snapshot_invalid",
                    "Gespeicherter Zustand unlesbar, Start ohne ihn",
                ));
                Snapshot::default()
            }
        };
        for (i, raw) in circuits.into_iter().enumerate() {
            let name = raw
                .get("id")
                .and_then(Value::as_str)
                .map_or_else(|| format!("circuits[{i}]"), Into::into);
            match serde_json::from_value::<Circuit>(raw) {
                Ok(c) if self.slots.contains_key(&c.id) => out.errors.push(RunError::new(
                    &c.id,
                    None,
                    "duplicate_id",
                    "Schaltplan-ID doppelt, der zweite wird ignoriert",
                )),
                Ok(c) => {
                    let s = snap.circuits.remove(&c.id);
                    self.install(c, s, now, &mut out);
                }
                Err(e) => out.errors.push(RunError::new(
                    &name,
                    None,
                    "bad_json",
                    format!("Schaltplan unlesbar: {e}"),
                )),
            }
        }
        self.finish(out)
    }

    /// Einen Schaltplan neu laden oder hinzufügen; Speicher und laufende Timer gleicher Knoten (ID und Typ)
    /// bleiben, der Wert einer Entität mit Hysterese nur bei unveränderter Konfiguration.
    pub fn upsert(&mut self, circuit: Circuit, states: States, now: i64) -> Output {
        let mut out = Output::default();
        self.merge_states(states);
        let snap = self.slots.remove(&circuit.id).and_then(|old| {
            let mut snap = old.snapshot()?;
            snap.retain(|id, n| n.kind != "entity" || same_block(&old.circuit, &circuit, id));
            Some(snap)
        });
        self.install(circuit, snap, now, &mut out);
        self.finish(out)
    }

    pub fn remove(&mut self, id: &str, _now: i64) -> ApiResult<Output> {
        self.slots.remove(id).ok_or_else(|| not_found(id))?;
        Ok(self.finish(Output {
            dirty: vec![id.into()],
            ..Default::default()
        }))
    }

    /// Aktivieren wirkt für Ausgänge mit `on_start: sync` wie ein Start (einmal passende Aktion).
    pub fn set_enabled(&mut self, id: &str, enabled: bool, _now: i64) -> ApiResult<Output> {
        let slot = self.slots.get_mut(id).ok_or_else(|| not_found(id))?;
        let mut out = Output::default();
        if slot.circuit.enabled != enabled {
            slot.circuit.enabled = enabled;
            out.dirty.push(id.into());
            if let (true, Some(run)) = (enabled, &slot.run) {
                out.actions = run.start_actions(id);
            }
        }
        Ok(self.finish(out))
    }

    /// Zustandswechsel einer Entität (`None` = Entität entfernt).
    pub fn state_changed(
        &mut self,
        entity_id: &str,
        state: Option<EntityState>,
        now: i64,
    ) -> Output {
        let pulse = is_press(entity_id, self.states.get(entity_id), state.as_ref());
        let removed = state.is_none();
        match state {
            Some(s) => self.states.insert(entity_id.into(), s),
            None => self.states.remove(entity_id),
        };
        let mut out = Output::default();
        for slot in self.slots.values_mut() {
            let Some(run) = &mut slot.run else { continue };
            if !run.entities.contains(entity_id) {
                continue;
            }
            if pulse {
                for n in &mut run.nodes {
                    if let Block::Button(c) = &n.block
                        && c.entity_id.as_deref() == Some(entity_id)
                    {
                        n.st.pulse_until = Some(now.saturating_add(pulse_ms(c.duration_s)));
                    }
                }
            }
            if removed {
                out.errors
                    .extend(run.missing(&slot.circuit.id, &self.states));
            }
            step(slot, &self.env, &self.states, now, &mut out);
        }
        self.finish(out)
    }

    /// Virtueller Tastendruck auf einen `button`-Block.
    pub fn press(&mut self, circuit_id: &str, node_id: &str, now: i64) -> ApiResult<Output> {
        let slot = self
            .slots
            .get_mut(circuit_id)
            .ok_or_else(|| not_found(circuit_id))?;
        let node = slot
            .run
            .as_mut()
            .and_then(|r| r.nodes.iter_mut().find(|n| n.id == node_id))
            .ok_or_else(|| not_found(node_id))?;
        let Block::Button(c) = &node.block else {
            return Err(ApiError::new(
                "not_a_button",
                format!("Block „{node_id}“ ist kein Taster"),
            ));
        };
        node.st.pulse_until = Some(now.saturating_add(pulse_ms(c.duration_s)));
        let mut out = Output::default();
        step(slot, &self.env, &self.states, now, &mut out);
        Ok(self.finish(out))
    }

    /// Fällige Zeitpunkte abarbeiten (Timer, Zeitfenster, Sonne, Impulsende).
    pub fn advance(&mut self, now: i64) -> Output {
        let mut out = Output::default();
        for slot in self.slots.values_mut() {
            if slot
                .run
                .as_ref()
                .and_then(|r| r.wakeup)
                .is_some_and(|w| w <= now)
            {
                step(slot, &self.env, &self.states, now, &mut out);
            }
        }
        self.finish(out)
    }

    /// Entitäten, deren Zustände das Backend melden muss (sortiert).
    pub fn entities(&self) -> Vec<String> {
        let all: BTreeSet<&String> = self
            .slots
            .values()
            .filter_map(|s| s.run.as_ref())
            .flat_map(|r| &r.entities)
            .collect();
        all.into_iter().cloned().collect()
    }

    pub fn snapshot(&self) -> Snapshot {
        let circuits = self
            .slots
            .iter()
            .filter_map(|(id, s)| Some((id.clone(), s.snapshot()?)))
            .filter(|(_, m)| !m.is_empty())
            .collect();
        Snapshot {
            version: SNAPSHOT_VERSION,
            circuits,
        }
    }

    pub fn values(&self, id: &str) -> ApiResult<Values> {
        let slot = self.slots.get(id).ok_or_else(|| not_found(id))?;
        let mut v = Values {
            enabled: slot.circuit.enabled,
            nodes: BTreeMap::new(),
            edges: BTreeMap::new(),
            errors: slot.errors.clone(),
        };
        if let Some(run) = &slot.run {
            v.errors.extend(run.missing(id, &self.states));
            v.nodes = run.nodes.iter().map(|n| (n.id.clone(), n.value)).collect();
            v.edges = run
                .edges
                .iter()
                .map(|(e, s)| (e.clone(), run.nodes[*s].value))
                .collect();
        }
        Ok(v)
    }

    pub fn next_wakeup(&self) -> Option<i64> {
        self.slots
            .values()
            .filter_map(|s| s.run.as_ref()?.wakeup)
            .min()
    }

    /// Probelauf: Knotenwert erzwingen (`None` hebt den Zwang auf).
    pub(crate) fn force(
        &mut self,
        circuit_id: &str,
        node_id: &str,
        value: Option<bool>,
        now: i64,
    ) -> ApiResult<Output> {
        let slot = self
            .slots
            .get_mut(circuit_id)
            .ok_or_else(|| not_found(circuit_id))?;
        let node = slot
            .run
            .as_mut()
            .and_then(|r| r.nodes.iter_mut().find(|n| n.id == node_id))
            .ok_or_else(|| not_found(node_id))?;
        node.forced = value;
        let mut out = Output::default();
        step(slot, &self.env, &self.states, now, &mut out);
        Ok(self.finish(out))
    }

    fn merge_states(&mut self, states: States) {
        for (id, s) in states {
            match s {
                Some(s) => self.states.insert(id, s),
                None => self.states.remove(&id),
            };
        }
    }

    /// Prüfen, kompilieren, ersten Durchgang rechnen. Ausgänge übernehmen den Wert still (`on_start: none`)
    /// oder schalten einmal passend (`sync`).
    fn install(&mut self, c: Circuit, snap: Option<CircuitSnap>, now: i64, out: &mut Output) {
        out.dirty.push(c.id.clone());
        let mut errors: Vec<RunError> = validate(&c)
            .into_iter()
            .filter(|i| i.level == Level::Error)
            .map(|i| RunError::from_issue(&c.id, i))
            .collect();
        if errors.is_empty() {
            match Run::compile(&c, snap.as_ref()) {
                Ok(mut run) => {
                    run.pass(&self.env, &self.states, now, true);
                    let outputs = run.nodes.iter().filter(|n| n.block.is_output());
                    out.changes.extend(outputs.map(|n| Change {
                        circuit: c.id.clone(),
                        node: n.id.clone(),
                        value: n.value,
                    }));
                    if c.enabled {
                        out.actions.extend(run.start_actions(&c.id));
                    }
                    out.errors.extend(run.missing(&c.id, &self.states));
                    self.slots.insert(
                        c.id.clone(),
                        Slot {
                            circuit: c,
                            run: Some(run),
                            errors,
                            kept: None,
                        },
                    );
                    return;
                }
                Err(e) => errors.push(RunError::new(&c.id, None, "invalid_config", e)),
            }
        }
        out.errors.extend(errors.iter().cloned());
        self.slots.insert(
            c.id.clone(),
            Slot {
                circuit: c,
                run: None,
                errors,
                kept: snap,
            },
        );
    }

    fn finish(&self, mut out: Output) -> Output {
        let mut seen = BTreeSet::new();
        out.dirty.retain(|id| seen.insert(id.clone()));
        out.next_wakeup = self.next_wakeup();
        out
    }
}

fn not_found(id: &str) -> ApiError {
    ApiError::new("not_found", format!("„{id}“ nicht gefunden"))
}

fn ms(seconds: f64) -> i64 {
    (seconds * 1000.0).round() as i64
}

/// Impulsdauer (Taster, Timer `pulse`) in ms, mindestens [`catalog::MIN_PULSE_S`] (auch nicht normalisiert
/// gespeicherte Schaltpläne).
fn pulse_ms(seconds: f64) -> i64 {
    ms(seconds.max(catalog::MIN_PULSE_S))
}

/// Ist der Zustandswechsel ein Tastendruck? Jeder Wechsel zwischen zwei Werten; von `unknown` auf einen Wert
/// nur bei [`PRESS_DOMAINS`] (erster Druck); von oder zu `unavailable` und zu `unknown` nie.
fn is_press(entity_id: &str, old: Option<&EntityState>, new: Option<&EntityState>) -> bool {
    let (Some(old), Some(new)) = (old, new) else {
        return false;
    };
    let (old, new) = (old.state.as_str(), new.state.as_str());
    let first_press = old == "unknown"
        && entity_id
            .split_once('.')
            .is_some_and(|(domain, _)| PRESS_DOMAINS.contains(&domain));
    old != new && !UNAVAILABLE.contains(&new) && (first_press || !UNAVAILABLE.contains(&old))
}

/// Knoten mit Zustand im Snapshot: Speicher, Timer und Entitäten mit Hystereseband (`above`/`below`,
/// Hysterese > 0; dort hängt der Wert vom vorigen ab).
fn stateful(block: &Block) -> bool {
    match block {
        Block::Latch(_) | Block::Timer(_) => true,
        Block::Entity(c) => {
            matches!(c.mode, EntityMode::Above | EntityMode::Below) && c.hysteresis > 0.0
        }
        _ => false,
    }
}

/// Hat der Knoten `id` in beiden Schaltplänen denselben Typ und dieselbe Konfiguration (nach Standardwerten)?
fn same_block(a: &Circuit, b: &Circuit, id: &str) -> bool {
    let block = |c: &Circuit| {
        let n = c.nodes.iter().find(|n| n.id == id)?;
        Block::parse(&n.kind, &n.config).ok()
    };
    block(a).is_some_and(|x| block(b) == Some(x))
}

/// Ein Durchgang nach einem Ereignis; geänderte Ausgänge melden und (wenn aktiv) handeln.
fn step(
    slot: &mut Slot,
    env: &Env,
    states: &HashMap<String, EntityState>,
    now: i64,
    out: &mut Output,
) {
    let Some(run) = &mut slot.run else { return };
    let (changed, dirty) = run.pass(env, states, now, false);
    let id = &slot.circuit.id;
    if dirty {
        out.dirty.push(id.clone());
    }
    for i in changed {
        let n = &run.nodes[i];
        out.changes.push(Change {
            circuit: id.clone(),
            node: n.id.clone(),
            value: n.value,
        });
        if slot.circuit.enabled {
            out.actions.extend(actions(id, n));
        }
    }
}

impl Run {
    fn compile(c: &Circuit, snap: Option<&CircuitSnap>) -> Result<Run, String> {
        let order = topo_order(c).map_err(|_| "Rückkopplung im Schaltplan".to_string())?;
        let mut pos: HashMap<&str, usize> = HashMap::new();
        let mut nodes: Vec<RNode> = Vec::new();
        for i in order {
            let node = &c.nodes[i];
            let block = Block::parse(&node.kind, &node.config)?;
            let def = catalog::block(&node.kind).ok_or("unbekannter Blocktyp")?;
            if matches!(block, Block::Comment(_)) {
                continue;
            }
            let inputs: Vec<Vec<usize>> = def
                .inputs
                .iter()
                .map(|p| {
                    let feeds = c
                        .edges
                        .iter()
                        .filter(|e| e.target == node.id && e.target_port == p.name);
                    feeds
                        .filter_map(|e| pos.get(e.source.as_str()).copied())
                        .collect()
                })
                .collect();
            let mut st = St {
                value: matches!(&block, Block::Latch(l) if l.initial),
                ..St::default()
            };
            if let Some(s) = snap
                .and_then(|s| s.get(&node.id))
                .filter(|s| s.kind == node.kind && stateful(&block))
            {
                st.value = s.value;
                st.prev = Some(s.inputs.clone()).filter(|p| p.len() == inputs.len());
                st.pending = s.pending.iter().map(|p| (p.t, p.value)).collect();
            }
            pos.insert(node.id.as_str(), nodes.len());
            nodes.push(RNode {
                id: node.id.clone(),
                kind: node.kind.clone(),
                block,
                inputs,
                value: st.value,
                forced: None,
                st,
            });
        }
        let edges = c
            .edges
            .iter()
            .filter_map(|e| Some((e.id.clone(), *pos.get(e.source.as_str())?)))
            .collect();
        let entities = nodes
            .iter()
            .filter_map(|n| n.block.entity())
            .map(String::from)
            .collect();
        Ok(Run {
            nodes,
            edges,
            entities,
            wakeup: None,
        })
    }

    /// Alle Knoten in topologischer Reihenfolge neu rechnen. Rückgabe: Ausgänge mit geändertem Signal,
    /// und ob sich irgendein Live-Wert geändert hat.
    fn pass(
        &mut self,
        env: &Env,
        states: &HashMap<String, EntityState>,
        now: i64,
        initial: bool,
    ) -> (Vec<usize>, bool) {
        let (mut changed, mut dirty) = (Vec::new(), false);
        for i in 0..self.nodes.len() {
            let ins: Vec<Vec<bool>> = self.nodes[i]
                .inputs
                .iter()
                .map(|src| src.iter().map(|&j| self.nodes[j].value).collect())
                .collect();
            let n = &mut self.nodes[i];
            n.st.value = eval(n, &ins, env, states, now, initial);
            let v = n.forced.unwrap_or(n.st.value);
            if v != n.value {
                n.value = v;
                dirty = true;
                if n.block.is_output() {
                    changed.push(i);
                }
            }
        }
        self.wakeup = self.nodes.iter().filter_map(|n| n.wakeup(env, now)).min();
        (changed, dirty)
    }

    fn start_actions(&self, circuit: &str) -> Vec<Action> {
        self.nodes
            .iter()
            .filter(|n| n.block.on_start() == OnStart::Sync)
            .flat_map(|n| actions(circuit, n))
            .collect()
    }

    /// `entity_missing` für jeden Knoten, dessen Entität keinen Zustand hat.
    fn missing(&self, circuit: &str, states: &HashMap<String, EntityState>) -> Vec<RunError> {
        let missing = self
            .nodes
            .iter()
            .filter_map(|n| Some((n, n.block.entity()?)))
            .filter(|(_, e)| !states.contains_key(*e));
        missing
            .map(|(n, e)| {
                RunError::new(
                    circuit,
                    Some(&n.id),
                    "entity_missing",
                    format!("Entität {e} fehlt"),
                )
            })
            .collect()
    }

    fn snapshot(&self) -> CircuitSnap {
        self.nodes
            .iter()
            .filter(|n| stateful(&n.block))
            .map(|n| {
                let pending =
                    n.st.pending
                        .iter()
                        .map(|&(t, value)| Pending { t, value })
                        .collect();
                let snap = NodeSnap {
                    kind: n.kind.clone(),
                    value: n.st.value,
                    inputs: n.st.prev.clone().unwrap_or_default(),
                    pending,
                };
                (n.id.clone(), snap)
            })
            .collect()
    }
}

impl RNode {
    fn wakeup(&self, env: &Env, now: i64) -> Option<i64> {
        match &self.block {
            Block::TimeWindow(w) => Some(
                msp_time::window_next_change(w, env, now)
                    .unwrap_or(now.saturating_add(WINDOW_HORIZON_MS)),
            ),
            Block::Sun(c) => Some(
                msp_time::next_elevation_crossing(env, now, c.elevation, SUN_HORIZON_MS)
                    .unwrap_or(now.saturating_add(SUN_HORIZON_MS)),
            ),
            Block::Button(_) => self.st.pulse_until.filter(|&u| u > now),
            // nach dem Laden auch in der Vergangenheit möglich (verpasste Deadline)
            Block::Timer(_) => self.st.pending.first().map(|p| p.0),
            _ => None,
        }
    }
}

fn eval(
    n: &mut RNode,
    ins: &[Vec<bool>],
    env: &Env,
    states: &HashMap<String, EntityState>,
    now: i64,
    initial: bool,
) -> bool {
    let any = |k: usize| ins.get(k).is_some_and(|v| v.contains(&true));
    let st = &mut n.st;
    match &n.block {
        Block::Entity(c) => entity_value(c, states.get(&c.entity_id), st.value),
        Block::Button(_) => st.pulse_until.is_some_and(|u| now < u),
        Block::TimeWindow(w) => msp_time::window_is_on(w, env, now),
        Block::Sun(c) => {
            // genau auf der Schwelle zählt als „unter“ (wie next_elevation_crossing)
            let above = msp_time::sun_elevation(env, now) > c.elevation;
            above == c.above
        }
        Block::Constant(c) => c.value,
        Block::Gate(c) => gate(c.mode, ins.first().map_or(&[][..], Vec::as_slice)),
        Block::Not(_) => ins
            .first()
            .is_some_and(|v| !v.is_empty() && !v.contains(&true)),
        Block::Timer(c) => timer(c, st, any(0), now, initial),
        Block::Latch(_) => latch(st, [any(0), any(1), any(2)]),
        Block::SwitchOut(_) | Block::SceneOut(_) | Block::NotifyOut(_) | Block::ClimateOut(_) => {
            any(0)
        }
        Block::Comment(_) => false,
    }
}

/// Ohne Eingang aus (alle Modi); `xor` = ungerade Anzahl an, `xnor` = gerade.
fn gate(mode: GateMode, ins: &[bool]) -> bool {
    let (n, on) = (ins.len(), ins.iter().filter(|&&b| b).count());
    n > 0
        && match mode {
            GateMode::And => on == n,
            GateMode::Or => on > 0,
            GateMode::Xor => on % 2 == 1,
            GateMode::Nand => on < n,
            GateMode::Nor => on == 0,
            GateMode::Xnor => on % 2 == 0,
        }
}

fn timer(c: &TimerCfg, st: &mut St, x: bool, now: i64, initial: bool) -> bool {
    let due = now.saturating_add(match c.mode {
        TimerMode::Pulse => pulse_ms(c.duration_s),
        _ => ms(c.duration_s),
    });
    match st.prev.as_deref() {
        // erster Start ohne Snapshot: der Eingang gilt als schon lange stabil
        None => {
            st.value = x && c.mode != TimerMode::Pulse;
            st.pending.clear();
        }
        Some(&[p]) if p != x => match c.mode {
            TimerMode::Delay => st.pending.push((due, x)),
            TimerMode::OnDelay if x => st.pending = vec![(due, true)],
            TimerMode::OffDelay if !x => st.pending = vec![(due, false)],
            TimerMode::OnDelay | TimerMode::OffDelay => {
                st.pending.clear();
                st.value = x;
            }
            TimerMode::Pulse if x => {
                st.value = true;
                st.pending = vec![(due, false)];
            }
            TimerMode::Pulse => {}
        },
        _ => {}
    }
    st.prev = Some(vec![x]);
    // beim Laden nichts Fälliges anwenden: eine verpasste Deadline feuert erst bei `advance` (mit Aktion)
    while !initial
        && let Some(&(t, v)) = st.pending.first()
        && t <= now
    {
        st.value = v;
        st.pending.remove(0);
    }
    st.value
}

/// Steigende Flanke: `reset` → aus (gewinnt), sonst `set` → an, sonst `toggle` → umschalten.
fn latch(st: &mut St, ins: [bool; 3]) -> bool {
    if let Some(p) = &st.prev {
        let rise = |k: usize| ins[k] && !p.get(k).copied().unwrap_or(false);
        if rise(1) {
            st.value = false;
        } else if rise(0) {
            st.value = true;
        } else if rise(2) {
            st.value = !st.value;
        }
    }
    st.prev = Some(ins.to_vec());
    st.value
}

fn entity_value(c: &EntityCfg, s: Option<&EntityState>, old: bool) -> bool {
    let fallback = match c.on_unavailable {
        OnUnavailable::Keep => old,
        OnUnavailable::Off => false,
    };
    let Some(s) = s.filter(|s| !UNAVAILABLE.contains(&s.state.as_str())) else {
        return fallback;
    };
    if c.mode == EntityMode::OnLike {
        return ON_LIKE.contains(&s.state.as_str());
    }
    let raw = match c.attribute.as_deref().filter(|a| !a.is_empty()) {
        Some(a) => s.attributes.get(a).filter(|v| !v.is_null()).cloned(),
        None => Some(Value::String(s.state.clone())),
    };
    let Some(raw) = raw else { return fallback };
    if c.mode == EntityMode::Equals {
        let text = raw.as_str().map_or_else(|| raw.to_string(), Into::into);
        let want = c.value.as_deref().unwrap_or_default();
        // Zahlen numerisch: Attribut 21.0 trifft den Wert „21“
        return text == want
            || matches!((text.trim().parse::<f64>(), want.trim().parse::<f64>()), (Ok(a), Ok(b)) if a == b);
    }
    let number = match &raw {
        Value::String(s) => s.trim().parse::<f64>().ok(),
        v => v.as_f64(),
    };
    let (Some(v), Some(t)) = (number.filter(|v| v.is_finite()), c.threshold) else {
        return fallback;
    };
    let h = c.hysteresis;
    match c.mode {
        EntityMode::Above if v > t => true,
        EntityMode::Above if v <= t - h => false,
        EntityMode::Below if v < t => true,
        EntityMode::Below if v >= t + h => false,
        _ => old,
    }
}

/// Aktionen eines Ausgangs für seinen aktuellen Wert (nur bei Wechsel bzw. `on_start: sync`).
fn actions(circuit: &str, n: &RNode) -> Vec<Action> {
    let v = n.value;
    let act =
        |service: &str, target: Target, exclude: Vec<String>, data: Map<String, Value>| Action {
            circuit: circuit.into(),
            node: n.id.clone(),
            value: v,
            service: service.into(),
            target,
            exclude,
            data,
        };
    match &n.block {
        Block::SwitchOut(c) => {
            let (action, data) = if v {
                (c.on_action, c.data.clone())
            } else {
                (c.off_action, Map::new())
            };
            action
                .service()
                .map(|s| act(s, c.target.clone(), c.exclude.clone(), data))
                .into_iter()
                .collect()
        }
        Block::SceneOut(c) => {
            let entity = if v {
                Some(&c.on_entity)
            } else {
                c.off_entity.as_ref()
            };
            let entity = entity.filter(|e| !e.is_empty());
            let domain = |e: &str| e.split('.').next().unwrap_or("scene").to_string();
            entity
                .map(|e| {
                    act(
                        &format!("{}.turn_on", domain(e)),
                        Target::entity(e),
                        vec![],
                        Map::new(),
                    )
                })
                .into_iter()
                .collect()
        }
        Block::NotifyOut(c) => {
            let fire = match c.edge {
                NotifyEdge::Rising => v,
                NotifyEdge::Falling => !v,
                NotifyEdge::Both => true,
            };
            let mut data = Map::new();
            data.insert("message".into(), c.message.clone().into());
            if !c.title.is_empty() {
                data.insert("title".into(), c.title.clone().into());
            }
            if fire {
                vec![act(&c.service, Target::default(), vec![], data)]
            } else {
                vec![]
            }
        }
        Block::ClimateOut(c) => {
            let s = if v { &c.on } else { &c.off };
            let mut data = Map::new();
            if let Some(m) = s.hvac_mode.as_deref().filter(|m| !m.is_empty()) {
                data.insert("hvac_mode".into(), m.into());
            }
            match s.temperature {
                // set_temperature nimmt die Betriebsart mit (ein Aufruf statt zwei)
                Some(t) => {
                    data.insert("temperature".into(), t.into());
                    vec![act(
                        "climate.set_temperature",
                        c.target.clone(),
                        vec![],
                        data,
                    )]
                }
                None if !data.is_empty() => {
                    vec![act("climate.set_hvac_mode", c.target.clone(), vec![], data)]
                }
                None => vec![],
            }
        }
        _ => vec![],
    }
}
