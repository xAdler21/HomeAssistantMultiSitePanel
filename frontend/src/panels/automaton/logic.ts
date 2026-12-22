// Reine Hilfen des Automaton-Editors (ohne DOM, getestet mit node --test). Semantik, Prüfung und Probelauf
// kommen aus dem Rust-Kern (WASM); hier steht nur, was die Oberfläche zum Bearbeiten und Anzeigen braucht.
import type { Issue } from "../../shared/types.ts";

export type Lang = "de" | "en";
export type Text = Record<Lang, string>;
export type Category = "light" | "heating" | "security" | "other";
export const CATEGORIES: Category[] = ["light", "heating", "security", "other"];

export interface Port {
  name: string;
  label: Text;
}

export interface FieldDef {
  key: string;
  type: "entity" | "target" | "select" | "number" | "duration_s" | "time_point" | "weekdays" | "text" | "boolean" | "service" | "json";
  label: Text;
  required: boolean;
  default?: unknown;
  options?: { value: string; label: Text }[];
  when?: { key: string; values: unknown[] };
  min?: number;
  max?: number;
  multiple?: boolean;
  domains?: string[];
}

export interface BlockDef {
  type: string;
  category: "input" | "logic" | "memory" | "output" | "note";
  label: Text;
  description: Text;
  inputs: Port[];
  outputs: Port[];
  fields: FieldDef[];
}

export interface CircuitNode {
  id: string;
  type: string;
  position: [number, number];
  config: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface CircuitEdge {
  id: string;
  source: string;
  source_port: string;
  target: string;
  target_port: string;
  [extra: string]: unknown;
}

export interface Circuit {
  id: string;
  name: string;
  site: string;
  category: Category;
  enabled: boolean;
  nodes: CircuitNode[];
  edges: CircuitEdge[];
  notes: unknown[];
  [extra: string]: unknown;
}

/** Kurzfassung aus automaton/list */
export interface Summary {
  id: string;
  name: string;
  site: string;
  category: Category;
  enabled: boolean;
  nodes: number;
}

export interface Values {
  enabled: boolean;
  nodes: Record<string, boolean>;
  edges: Record<string, boolean>;
  errors?: { circuit: string; node: string | null; code: string; message: string }[];
}

export interface LogEntry {
  t: number;
  kind: "change" | "action" | "error" | "enabled";
  node?: string | null;
  value?: boolean;
  service?: string;
  code?: string;
  message?: string;
}

export interface Action {
  node: string;
  value: boolean;
  service: string;
  target: Record<string, string[]>;
  data: Record<string, unknown>;
}

export interface Step {
  t: number;
  nodes: Record<string, boolean>;
  edges: Record<string, boolean>;
  actions: Action[];
}

export interface Forced {
  t: number;
  node: string;
  value: boolean | null;
}

export interface TimePoint {
  kind: "time" | "sun";
  time?: string;
  event?: string;
  offset_min?: number;
}

/** Datentyp beim Ziehen aus der Palette */
export const BLOCK_MIME = "application/x-msp-block";

// --- Darstellung der Blöcke ------------------------------------------------------------------

export const BLOCK_ICONS: Record<string, string> = {
  entity: "mdi:toggle-switch-outline",
  button: "mdi:gesture-tap-button",
  time_window: "mdi:clock-outline",
  sun: "mdi:weather-sunset",
  constant: "mdi:numeric",
  gate: "mdi:gate-and",
  not: "mdi:gate-not",
  timer: "mdi:timer-outline",
  latch: "mdi:memory",
  switch_out: "mdi:power",
  scene_out: "mdi:palette-outline",
  notify_out: "mdi:bell-ring-outline",
  climate_out: "mdi:thermostat",
  comment: "mdi:note-text-outline",
};

export const CATEGORY_ICONS: Record<Category, string> = {
  light: "mdi:lightbulb-outline",
  heating: "mdi:radiator",
  security: "mdi:shield-home-outline",
  other: "mdi:dots-horizontal-circle-outline",
};

// Kürzel nach IEC 61131 (Timer) bzw. Speicher; Gatter zeigen ihr MDI-Symbol
const TIMER_SHORT: Record<string, string> = { delay: "DLY", on_delay: "TON", off_delay: "TOF", pulse: "TP" };

/** Großes Symbol in der Mitte des Blocks */
export function symbol(node: CircuitNode, def: BlockDef | undefined): { icon?: string; text?: string } {
  const mode = String(fieldValue(node.config, def?.fields.find((f) => f.key === "mode")) ?? "");
  if (node.type === "gate") return { icon: `mdi:gate-${mode || "and"}` };
  if (node.type === "timer") return { text: TIMER_SHORT[mode] ?? "T" };
  if (node.type === "latch") return { text: "SR" };
  if (node.type === "constant") return { text: node.config.value ? "1" : "0" };
  return { icon: BLOCK_ICONS[node.type] ?? "mdi:help-box" };
}

// --- Felder ------------------------------------------------------------------------------------

/** Wert an einem Schlüssel mit Punkt (`on.hvac_mode` = config.on.hvac_mode) */
export function getPath(obj: Record<string, unknown>, key: string): unknown {
  let cur: unknown = obj;
  for (const part of key.split(".")) cur = cur && typeof cur === "object" ? (cur as Record<string, unknown>)[part] : undefined;
  return cur;
}

/** Kopie mit gesetztem Wert; `undefined` entfernt den Schlüssel. */
export function setPath(obj: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
  const [head, ...rest] = key.split(".");
  const next = { ...obj };
  if (rest.length) {
    const inner = obj[head];
    next[head] = setPath(inner && typeof inner === "object" && !Array.isArray(inner) ? (inner as Record<string, unknown>) : {}, rest.join("."), value);
  } else if (value === undefined) delete next[head];
  else next[head] = value;
  return next;
}

export const fieldValue = (config: Record<string, unknown>, field: FieldDef | undefined): unknown =>
  field ? (getPath(config, field.key) ?? field.default ?? null) : undefined;

/** Felder mit `when` sind nur sichtbar, wenn das genannte Feld einen der Werte hat. */
export function visible(field: FieldDef, config: Record<string, unknown>, fields: FieldDef[]): boolean {
  if (!field.when) return true;
  return field.when.values.includes(fieldValue(config, fields.find((f) => f.key === field.when!.key)));
}

/** Entitäten, die ein Block nennt (Entitätsfelder und entity_id eines Ziels) */
export function entityRefs(node: CircuitNode, def: BlockDef): string[] {
  const out: string[] = [];
  for (const f of def.fields) {
    const v = getPath(node.config, f.key);
    if (f.type === "entity") out.push(...[v].flat().filter((x): x is string => typeof x === "string" && x !== ""));
    if (f.type === "target" && v && typeof v === "object") out.push(...[(v as Record<string, unknown>).entity_id].flat().filter((x): x is string => typeof x === "string"));
  }
  return out;
}

/** Entitäten der Blöcke, die HA nicht kennt (Hinweis im Editor, das Backend meldet sie erst zur Laufzeit) */
export function unknownEntities(circuit: Circuit, catalog: Map<string, BlockDef>, states: Record<string, unknown>): { node: string; entity: string }[] {
  return circuit.nodes.flatMap((n) => {
    const def = catalog.get(n.type);
    return def ? entityRefs(n, def).filter((e) => !(e in states)).map((entity) => ({ node: n.id, entity })) : [];
  });
}

export const nextOption = (current: unknown, options: { value: string }[]): string => {
  const k = options.findIndex((o) => o.value === current);
  return options[(k + 1) % options.length].value;
};

// --- IDs ---------------------------------------------------------------------------------------

/** Kleinbuchstaben, Ziffern, Unterstrich; Umlaute wie im Deutschen */
export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  const root = base.replace(/_\d+$/, "") || "x";
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${root}_${n}`)) return `${root}_${n}`;
}

export const circuitId = (name: string, taken: ReadonlySet<string>) => uniqueId(slug(name) || "schaltplan", taken);

// --- Bearbeiten (immer neue Objekte, damit Rückgängig funktioniert) ------------------------------

export const snap = (v: number, grid = 20) => Math.round(v / grid) * grid;

export function addNode(c: Circuit, node: CircuitNode): Circuit {
  return { ...c, nodes: [...c.nodes, node] };
}

export function moveNodes(c: Circuit, positions: Record<string, [number, number]>): Circuit {
  return { ...c, nodes: c.nodes.map((n) => (positions[n.id] ? { ...n, position: positions[n.id] } : n)) };
}

export function setConfig(c: Circuit, nodeId: string, key: string, value: unknown): Circuit {
  return { ...c, nodes: c.nodes.map((n) => (n.id === nodeId ? { ...n, config: setPath(n.config, key, value) } : n)) };
}

export function removeElements(c: Circuit, nodeIds: Iterable<string>, edgeIds: Iterable<string> = []): Circuit {
  const nodes = new Set(nodeIds);
  const edges = new Set(edgeIds);
  return {
    ...c,
    nodes: c.nodes.filter((n) => !nodes.has(n.id)),
    edges: c.edges.filter((e) => !edges.has(e.id) && !nodes.has(e.source) && !nodes.has(e.target)),
  };
}

export interface Link {
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

/** Neue Leitung; doppelte und Schleifen auf denselben Block werden ignoriert (Zyklen meldet die Prüfung). */
export function connect(c: Circuit, link: Link): Circuit {
  const edge = { source: link.source, source_port: link.sourceHandle || "out", target: link.target, target_port: link.targetHandle || "in" };
  if (edge.source === edge.target) return c;
  if (c.edges.some((e) => e.source === edge.source && e.source_port === edge.source_port && e.target === edge.target && e.target_port === edge.target_port)) return c;
  const id = uniqueId(`${edge.source}_${edge.target}`, new Set(c.edges.map((e) => e.id)));
  return { ...c, edges: [...c.edges, { id, ...edge }] };
}

export interface Clip {
  nodes: CircuitNode[];
  edges: CircuitEdge[];
}

/** Ausgewählte Blöcke mit den Leitungen zwischen ihnen */
export function copy(c: Circuit, nodeIds: Iterable<string>): Clip {
  const ids = new Set(nodeIds);
  return { nodes: c.nodes.filter((n) => ids.has(n.id)), edges: c.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}

/** Fügt eine Kopie mit neuen IDs versetzt ein; gibt die neuen Block-IDs zurück. */
export function paste(c: Circuit, clip: Clip, offset = 40): { circuit: Circuit; ids: string[] } {
  const taken = new Set(c.nodes.map((n) => n.id));
  const map = new Map<string, string>();
  const nodes = clip.nodes.map((n) => {
    const id = uniqueId(n.id, taken);
    taken.add(id);
    map.set(n.id, id);
    return { ...structuredClone(n), id, position: [n.position[0] + offset, n.position[1] + offset] as [number, number] };
  });
  const edgeIds = new Set(c.edges.map((e) => e.id));
  const edges = clip.edges.map((e) => {
    const id = uniqueId(e.id, edgeIds);
    edgeIds.add(id);
    return { ...e, id, source: map.get(e.source)!, target: map.get(e.target)! };
  });
  return { circuit: { ...c, nodes: [...c.nodes, ...nodes], edges: [...c.edges, ...edges] }, ids: nodes.map((n) => n.id) };
}

// --- Rückgängig/Wiederholen --------------------------------------------------------------------

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  key?: string;
}

export const history = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** Neuer Stand; gleicher `key` hintereinander (Tippen, Ziehen) bleibt ein Schritt. */
export function record<T>(h: History<T>, next: T, key?: string): History<T> {
  if (next === h.present) return h;
  if (key && key === h.key) return { ...h, present: next, future: [] };
  return { past: [...h.past, h.present].slice(-100), present: next, future: [], key };
}

export const undo = <T>(h: History<T>): History<T> =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;

export const redo = <T>(h: History<T>): History<T> =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;

/** Aktiv-Schalter außerhalb des Entwurfs umgelegt: der ganze Verlauf zieht mit, sonst drehten Speichern oder Rückgängig ihn zurück. */
export function withEnabled(h: History<Circuit>, enabled: boolean): History<Circuit> {
  const set = (c: Circuit) => ({ ...c, enabled });
  return { ...h, past: h.past.map(set), present: set(h.present), future: h.future.map(set) };
}

// --- Entwürfe im Browser ---------------------------------------------------------------------

export const DRAFTS_KEY = "msp-automaton-drafts";
export interface Draft {
  circuit: Circuit;
  at: number;
  /** noch nie gespeichert */
  isNew: boolean;
  /** `enabled` des gespeicherten Stands, von dem der Entwurf ausgeht */
  base?: boolean;
}

/** Der Entwurf behält seinen Aktiv-Schalter nur, solange der gespeicherte nicht umgelegt wurde (auch: Entwurf ohne `base`). */
export const rebaseDraft = (d: Draft, saved: Circuit): Circuit => (d.base === saved.enabled ? d.circuit : { ...d.circuit, enabled: saved.enabled });

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

export function readDrafts(storage: Storage): Record<string, Draft> {
  try {
    const value = JSON.parse(storage.getItem(DRAFTS_KEY) ?? "{}") as unknown;
    return value && typeof value === "object" ? (value as Record<string, Draft>) : {};
  } catch {
    return {};
  }
}

export function writeDraft(storage: Storage, id: string, draft: Draft | null): void {
  const drafts = readDrafts(storage);
  if (draft) drafts[id] = draft;
  else if (id in drafts) delete drafts[id];
  else return;
  storage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
}

// --- Übersicht ---------------------------------------------------------------------------------

export interface Group<T> {
  site: string;
  categories: { category: Category; items: T[] }[];
}

/** Standort → Kategorie, Standorte in der Reihenfolge der Konfiguration; Suche über Name und ID */
export function groupCircuits<T extends { id: string; name: string; site: string; category: Category }>(items: T[], siteOrder: string[], query: string): Group<T>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = items.filter((c) => words.every((w) => `${c.name} ${c.id}`.toLowerCase().includes(w)));
  const rank = (site: string) => (siteOrder.includes(site) ? siteOrder.indexOf(site) : siteOrder.length);
  const sites = [...new Set(hits.map((c) => c.site))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return sites.map((site) => ({
    site,
    categories: CATEGORIES.map((category) => ({
      category,
      items: hits.filter((c) => c.site === site && (CATEGORIES.includes(c.category) ? c.category : "other") === category).sort((a, b) => a.name.localeCompare(b.name, "de")),
    })).filter((g) => g.items.length),
  }));
}

/** Letzter Schaltvorgang (Signalwechsel eines Ausgangs oder ausgeführte Aktion) */
export const lastSwitch = (log: LogEntry[]): LogEntry | undefined => log.findLast((e) => e.kind === "change" || e.kind === "action");

/** Abo-Ereignis einarbeiten: das erste ist vollständig, danach kommen nur Änderungen. Nach einem Reconnect
 *  schickt HA das ganze Log erneut, darum werden bekannte Einträge übersprungen. */
export function applyLive(prev: { values?: Values; log: LogEntry[] } | undefined, event: { values?: Values; log?: LogEntry[] }, first: boolean, max = 500) {
  const known = new Set((first ? [] : (prev?.log ?? [])).map((e) => JSON.stringify(e)));
  const log = first ? (event.log ?? []) : [...(prev?.log ?? []), ...(event.log ?? []).filter((e) => !known.has(JSON.stringify(e)))];
  return { values: event.values ?? prev?.values, log: log.slice(-max) };
}

// --- Probelauf ---------------------------------------------------------------------------------

/** Szenario für automaton_simulate: Zustände der genannten Entitäten bleiben über den Lauf fest. */
export function scenario(c: Circuit, catalog: Map<string, BlockDef>, states: Record<string, { state: string; attributes: Record<string, unknown> }>, start: number, end: number, forced: Forced[], presses: { t: number; node: string }[]) {
  const ids = new Set(c.nodes.flatMap((n) => (catalog.has(n.type) ? entityRefs(n, catalog.get(n.type)!) : [])));
  const used = [...ids].filter((id) => states[id]).map((id) => [id, { state: states[id].state, attributes: states[id].attributes }]);
  return { start, end, states: Object.fromEntries(used), forced, presses };
}

/** Zwang eines Blocks zum Zeitpunkt t (undefined = nie gesetzt, null = aufgehoben) */
export const forcedAt = (forced: Forced[], node: string, t: number) => forced.findLast((f) => f.node === node && f.t <= t)?.value;

/** Antippen im Probelauf: frei → an → aus → frei, ab dem Zeitpunkt t */
export function cycleForce(forced: Forced[], node: string, t: number): Forced[] {
  const cur = forcedAt(forced, node, t) ?? null;
  const value = cur === null ? true : cur ? false : null;
  return [...forced.filter((f) => !(f.node === node && f.t === t)), { t, node, value }].sort((a, b) => a.t - b.t);
}

/** Letzter Schritt der Zeitleiste, der zum Zeitpunkt t gilt */
export function stepIndex(timeline: { t: number }[], t: number): number {
  let k = 0;
  timeline.forEach((s, i) => {
    if (s.t <= t) k = i;
  });
  return k;
}

// --- Zeit (immer in der Zeitzone von HA, nicht der des Browsers) ---------------------------------

const partsCache = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, tz: string): Record<string, string> {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" });
    partsCache.set(tz, f);
  }
  return Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value]));
}

/** Wert für <input type="datetime-local"> */
export function localInput(ms: number, tz: string): string {
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Ortszeit (YYYY-MM-DDTHH:MM) in der Zeitzone → ms; Lücken der Sommerzeit verschieben sich um die Stunde. */
export function fromLocalInput(value: string, tz: string): number {
  const wall = Date.parse(`${value}:00Z`);
  const offset = (ms: number) => {
    const p = parts(ms, tz);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  };
  return wall - offset(wall - offset(wall));
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Wochenvorschau: je Tag (Ortszeit) die Fenster, die dort beginnen; Tage ohne Fenster bleiben als leere Zeile. */
export function weekRows(windows: { on: number; off: number }[], from: number, days: number, tz: string) {
  const rows: { day: string; weekday: number; windows: { on: number; off: number }[] }[] = [];
  for (let ms = from; rows.length < days; ms += 6 * 3600_000) {
    const day = localInput(ms, tz).slice(0, 10);
    if (!rows.some((r) => r.day === day)) rows.push({ day, weekday: WEEKDAYS.indexOf(parts(ms, tz).weekday), windows: [] });
  }
  for (const w of windows) {
    const day = localInput(w.on, tz).slice(0, 10);
    (rows.find((r) => r.day === day) ?? (day < rows[0].day ? rows[0] : undefined))?.windows.push(w);
  }
  return rows;
}

export function formatDuration(s: number, lang: Lang): string {
  const num = (v: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v);
  if (!Number.isFinite(s)) return "";
  if (s < 60) return `${num(s)} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : "", r ? `${num(r)} s` : ""].filter(Boolean).join(" ");
}

/** Prüfhinweise je Block */
export function issuesByNode(issues: Issue[]): Map<string, Issue[]> {
  const out = new Map<string, Issue[]>();
  for (const i of issues) if (i.node) out.set(i.node, [...(out.get(i.node) ?? []), i]);
  return out;
}

export const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
