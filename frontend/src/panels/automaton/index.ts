// Automaton-Panel /automaton (Plan 8.6, Phase 5): Übersicht und Editor als Lit-Hülle, die Leinwand ist eine
// React-Insel (canvas.tsx, erst beim Öffnen geladen). Prüfung, Probelauf, Katalog und Wochenvorschau rechnet der
// Rust-Kern im Browser (WASM); gespeichert und ausgeführt wird im Backend.
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { loadCore } from "../../shared/core.ts";
import type { HomeAssistant, Issue, Site } from "../../shared/types.ts";
import { apiError, subscribeConfig } from "../../shared/ws.ts";
import { deleteCircuit, getCircuit, listCircuits, listLabels, pressButton, saveCircuit, setCircuitEnabled, subscribeCircuit } from "./api.ts";
import type { CanvasHandle, CanvasProps, NodeView } from "./canvas.tsx";
import { entityName, messages, renderInspector } from "./inspector.ts";
import {
  BLOCK_ICONS, BLOCK_MIME, CATEGORIES, CATEGORY_ICONS, addNode, applyLive, circuitId, connect, copy, cycleForce, fieldValue, forcedAt, formatDuration,
  fromLocalInput, groupCircuits, history, issuesByNode, lastSwitch, localInput, moveNodes, nextOption, paste, readDrafts, rebaseDraft, record, redo, removeElements,
  sameJson, scenario, setConfig, snap, stepIndex, symbol, undo, uniqueId, unknownEntities, withEnabled, writeDraft,
  type BlockDef, type Category, type Circuit, type CircuitNode, type Clip, type Draft, type Forced, type History, type Lang, type Link, type LogEntry,
  type Step, type Summary, type TimePoint, type Values,
} from "./logic.ts";
import { styles } from "./styles.ts";
import { TEMPLATES, type Template } from "./templates.ts";
import { tx } from "./texts.ts";

type Core = Awaited<ReturnType<typeof loadCore>>;
type Live = { values?: Values; log: LogEntry[] };
type Tab = "block" | "issues" | "log" | "sim";
type Row = Summary & { draft?: Draft };
interface Sim {
  start: number;
  span: number;
  /** Zeitpunkt der Anzeige; Eingriffe gelten ab hier */
  at: number;
  forced: Forced[];
  presses: { t: number; node: string }[];
  playing: boolean;
}

const SPANS = { "1h": 3_600_000, "6h": 21_600_000, "24h": 86_400_000, "7d": 604_800_000 } as const;
const GROUPS = ["input", "logic", "memory", "output", "note"] as const;
const NO_SELECTION = { nodes: [] as string[], edges: [] as string[] };
let clipboard: Clip | undefined; // bleibt beim Wechsel zwischen Schaltplänen erhalten

const iconButton = (icon: string, label: string, onClick: () => void, disabled = false, active = false) =>
  html`<button class="icon-btn ${active ? "active" : ""}" title=${label} aria-label=${label} aria-pressed=${active ? "true" : nothing} ?disabled=${disabled} @click=${onClick}>
    <ha-icon .icon=${icon}></ha-icon>
  </button>`;

export class AutomatonPanel extends LitElement {
  static properties = {
    hass: { attribute: false },
    narrow: { type: Boolean },
    route: { attribute: false },
    panel: { attribute: false },
    catalog: { state: true },
    circuits: { state: true },
    sites: { state: true },
    live: { state: true },
    failed: { state: true },
    query: { state: true },
    choosing: { state: true },
    confirm: { state: true },
    hist: { state: true },
    saved: { state: true },
    restoredAt: { state: true },
    saving: { state: true },
    sel: { state: true },
    tab: { state: true },
    selectMode: { state: true },
    picker: { state: true },
    labels: { state: true },
    sim: { state: true },
    note: { state: true },
  };

  declare hass: HomeAssistant;
  declare narrow: boolean;
  declare route: unknown;
  declare panel: unknown;
  declare catalog: BlockDef[];
  declare circuits: Summary[] | undefined;
  declare sites: Site[];
  declare live: Record<string, Live>;
  declare failed: { code: string; message: string } | undefined;
  declare query: string;
  declare choosing: boolean;
  declare confirm: { kind: "delete"; id: string; name: string } | { kind: "leave" } | undefined;
  /** gesetzt = Editor offen */
  declare hist: History<Circuit> | undefined;
  /** gespeicherter Stand; undefined = noch nie gespeichert */
  declare saved: Circuit | undefined;
  declare restoredAt: number | undefined;
  declare saving: boolean;
  declare sel: { nodes: string[]; edges: string[] };
  declare tab: Tab;
  declare selectMode: boolean;
  declare picker: { key: string; query: string } | undefined;
  declare labels: { label_id: string; name: string }[];
  declare sim: Sim | undefined;
  declare note: { text: string; error: boolean } | undefined;

  private core?: Core;
  private catalogMap = new Map<string, BlockDef>();
  private started = false;
  private subs = new Map<string, Promise<() => void>>();
  private configUnsub?: Promise<() => void>;
  private canvas?: CanvasHandle;
  private canvasHost?: Element;
  private canvasLoading = false;
  private session = 0;
  private playTimer?: ReturnType<typeof setInterval>;
  private noteTimer?: ReturnType<typeof setTimeout>;
  private memo: { validate?: { c: Circuit; states: unknown; issues: Issue[] }; dirty?: { c: Circuit; saved?: Circuit; value: boolean }; sim?: { deps: unknown[]; timeline: Step[]; error?: string } } = {};

  constructor() {
    super();
    this.catalog = [];
    this.sites = [];
    this.live = {};
    this.query = "";
    this.choosing = false;
    this.saving = false;
    this.sel = NO_SELECTION;
    this.tab = "block";
    this.selectMode = false;
    this.labels = [];
  }

  static styles = styles;

  // --- Lebenszyklus --------------------------------------------------------------------------------

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("beforeunload", this.onUnload);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("beforeunload", this.onUnload);
    this.started = false;
    this.syncSubs();
    void this.configUnsub?.then((u) => u()).catch(() => undefined);
    this.configUnsub = undefined;
    this.stopPlay();
    this.unmountCanvas();
  }

  protected willUpdate(): void {
    if (this.hass && !this.started) {
      this.started = true;
      void this.start();
    }
  }

  private async start(): Promise<void> {
    try {
      this.core = await loadCore();
      this.catalog = JSON.parse(this.core.automaton_catalog()) as BlockDef[];
      this.catalogMap = new Map(this.catalog.map((b) => [b.type, b]));
      this.configUnsub = subscribeConfig(this.hass, (p) => (this.sites = p.sites.sites));
      this.configUnsub.catch(() => undefined);
      await this.reload();
    } catch (err) {
      this.failed = apiError(err);
    }
  }

  private async reload(): Promise<void> {
    this.circuits = (await listCircuits(this.hass)).circuits;
    this.failed = undefined;
    this.syncSubs();
  }

  /** Live-Abos: in der Übersicht alle Schaltpläne, im Editor nur der gespeicherte; beim Verlassen keins. */
  private syncSubs(): void {
    const want = new Set(!this.started ? [] : this.hist ? (this.saved ? [this.saved.id] : []) : (this.circuits ?? []).map((c) => c.id));
    for (const [id, unsub] of this.subs) {
      if (want.has(id)) continue;
      void unsub.then((u) => u()).catch(() => undefined);
      this.subs.delete(id);
    }
    for (const id of want) {
      if (this.subs.has(id)) continue;
      let first = true;
      const sub = subscribeCircuit(this.hass, id, (event) => {
        this.live = { ...this.live, [id]: applyLive(this.live[id], event, first) };
        first = false;
        // ohne `errors`: Schaltplan gelöscht oder Engine noch nicht gestartet, dann sagt `enabled` nichts
        if (event.values?.errors) this.applyEnabled(id, event.values.enabled);
      }).catch(() => () => undefined);
      this.subs.set(id, sub);
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    const host = this.hist ? this.renderRoot.querySelector(".canvas") : null;
    if (!host) return this.unmountCanvas();
    if (this.canvas && this.canvasHost === host) return this.canvas.update(this.canvasProps());
    if (this.canvasLoading) return;
    this.unmountCanvas();
    this.canvasLoading = true;
    // React und React Flow nur hier und erst beim Öffnen eines Schaltplans
    void import("./canvas.tsx").then(({ mountCanvas }) => {
      this.canvasLoading = false;
      const el = this.hist ? this.renderRoot.querySelector<HTMLElement>(".canvas") : null;
      if (!el) return;
      this.canvas = mountCanvas(el, this.canvasProps());
      this.canvasHost = el;
    });
  }

  private unmountCanvas(): void {
    this.canvas?.unmount();
    this.canvas = undefined;
    this.canvasHost = undefined;
  }

  // --- Abgeleitete Werte ---------------------------------------------------------------------------

  private get uiLang(): Lang {
    return (this.hass?.locale?.language ?? this.hass?.language ?? "de").startsWith("en") ? "en" : "de";
  }

  private get admin(): boolean {
    return this.hass?.user?.is_admin !== false;
  }

  private get env() {
    const { time_zone, latitude, longitude, elevation } = this.hass.config;
    return { time_zone, latitude, longitude, elevation };
  }

  private get dirty(): boolean {
    if (!this.hist) return false;
    const c = this.hist.present;
    const m = this.memo.dirty;
    if (!m || m.c !== c || m.saved !== this.saved) this.memo.dirty = { c, saved: this.saved, value: !this.saved || !sameJson(c, this.saved) };
    return this.memo.dirty!.value;
  }

  /** Prüfung des Entwurfs (Rust) und unbekannte Entitäten (gegen hass.states) */
  private get issues(): Issue[] {
    if (!this.hist || !this.core) return [];
    const c = this.hist.present;
    const m = this.memo.validate;
    if (m && m.c === c && m.states === this.hass.states) return m.issues;
    let issues: Issue[];
    try {
      issues = JSON.parse(this.core.automaton_validate(JSON.stringify(c))) as Issue[];
    } catch (err) {
      const e = apiError(err);
      issues = e.issues.length ? e.issues : [{ level: "error", code: e.code, path: "", message: e.message }];
    }
    const unknown = unknownEntities(c, this.catalogMap, this.hass.states).map(
      (u): Issue => ({ level: "warning", code: "entity_unknown", path: "", node: u.node, message: tx(this.hass, "automaton.entity_unknown", { entity: u.entity }) }),
    );
    this.memo.validate = { c, states: this.hass.states, issues: [...issues, ...unknown] };
    return this.memo.validate.issues;
  }

  private get hasErrors(): boolean {
    return this.issues.some((i) => i.level === "error");
  }

  private simulation(): { timeline: Step[]; error?: string } {
    const s = this.sim!;
    const c = this.hist!.present;
    const deps = [c, s.start, s.span, s.forced, s.presses];
    if (!this.memo.sim || deps.some((d, k) => d !== this.memo.sim!.deps[k])) {
      try {
        const sc = scenario(c, this.catalogMap, this.hass.states, s.start, s.start + s.span, s.forced, s.presses);
        this.memo.sim = { deps, timeline: JSON.parse(this.core!.automaton_simulate(JSON.stringify(c), JSON.stringify(sc), JSON.stringify(this.env))) as Step[] };
      } catch (err) {
        const e = apiError(err);
        this.memo.sim = { deps, timeline: [], error: e.issues.length ? e.issues.map((i) => i.message).join(" · ") : e.message };
      }
    }
    return this.memo.sim;
  }

  private fmt(ms: number, opts: Intl.DateTimeFormatOptions = { weekday: "short", hour: "2-digit", minute: "2-digit" }): string {
    return new Intl.DateTimeFormat(this.uiLang, { timeZone: this.hass.config.time_zone, ...opts }).format(ms);
  }

  private onOff = (value: boolean | undefined) => tx(this.hass, value ? "automaton.on" : "automaton.off");

  private siteName(id: string): string {
    return this.sites.find((s) => s.id === id)?.name ?? (id || tx(this.hass, "automaton.no_site"));
  }

  /** Kurztext unter dem Symbol eines Blocks */
  private caption(n: CircuitNode, def: BlockDef | undefined): string {
    const f = (key: string) => fieldValue(n.config, def?.fields.find((x) => x.key === key));
    const name = (id: unknown) => (typeof id === "string" && id ? entityName(this.hass, id) : "");
    const point = (tp: TimePoint | null) =>
      !tp ? "" : tp.kind === "sun" ? `${tx(this.hass, `automaton.sun_short.${tp.event as "sunset"}`)}${tp.offset_min ? `${tp.offset_min > 0 ? "+" : ""}${tp.offset_min}` : ""}` : (tp.time ?? "");
    switch (n.type) {
      case "entity":
      case "button":
      case "scene_out":
        return name(f(n.type === "scene_out" ? "on_entity" : "entity_id"));
      case "time_window":
        return `${point(f("start") as TimePoint)}–${point(f("end") as TimePoint)}`;
      case "sun":
        return `${f("above") ? ">" : "≤"} ${f("elevation")}°`;
      case "timer":
        return formatDuration(Number(f("duration_s")), this.uiLang);
      case "switch_out":
      case "climate_out": {
        const t = (f("target") ?? {}) as Record<string, string[]>;
        const items = [
          ...(t.entity_id ?? []).map(name),
          ...(t.area_id ?? []).map((a) => this.hass.areas[a]?.name ?? a),
          ...(t.floor_id ?? []).map((fl) => this.hass.floors[fl]?.name ?? fl),
          ...(t.label_id ?? []).map((l) => this.labels.find((x) => x.label_id === l)?.name ?? l),
        ];
        return items.length > 1 ? `${items[0]} +${items.length - 1}` : (items[0] ?? "");
      }
      case "notify_out":
        return String(f("service") ?? "");
      case "comment":
        return String(f("text") ?? "");
      default:
        return "";
    }
  }

  private blockName(id: string | null | undefined): string {
    const n = this.hist?.present.nodes.find((x) => x.id === id);
    if (!n) return id ?? "–";
    const def = this.catalogMap.get(n.type);
    return this.caption(n, def) || def?.label[this.uiLang] || n.id;
  }

  private canvasProps(): CanvasProps {
    const c = this.hist!.present;
    const step = this.sim ? this.simulation().timeline[stepIndex(this.simulation().timeline, this.sim.at)] : undefined;
    const values = this.sim ? step : this.saved ? this.live[this.saved.id]?.values : undefined;
    const byNode = issuesByNode(this.issues);
    const lang = this.uiLang;
    const views: Record<string, NodeView> = {};
    for (const n of c.nodes) {
      const def = this.catalogMap.get(n.type);
      const issues = byNode.get(n.id) ?? [];
      views[n.id] = {
        category: def?.category ?? "logic",
        label: def?.label[lang] ?? n.type,
        symbol: symbol(n, def),
        caption: this.caption(n, def),
        inputs: (def?.inputs ?? []).map((p) => ({ name: p.name, short: p.label[lang].charAt(0), title: p.label[lang] })),
        outputs: (def?.outputs ?? []).map((p) => ({ name: p.name, title: p.label[lang] })),
        on: values?.nodes[n.id],
        level: issues.some((i) => i.level === "error") ? "error" : issues.length ? "warning" : undefined,
        open: issues.some((i) => i.code === "input_open"),
        forced: this.sim ? forcedAt(this.sim.forced, n.id, this.sim.at) : undefined,
      };
    }
    const live = this.saved && !this.sim ? this.live[this.saved.id]?.values : undefined;
    return {
      session: this.session,
      circuit: c,
      views,
      edgesOn: values?.edges ?? {},
      dim: !this.sim && !(live ? live.enabled : c.enabled),
      readonly: this.narrow || !!this.sim,
      selectMode: this.selectMode,
      selection: this.sel,
      onMove: this.onMove,
      onSelect: this.onSelect,
      onConnect: this.onConnect,
      onDelete: this.onDelete,
      onTap: this.onTap,
      onDrop: this.onDrop,
    };
  }

  // --- Übersicht: Aktionen ---------------------------------------------------------------------------

  private takenIds(): Set<string> {
    return new Set([...(this.circuits ?? []).map((c) => c.id), ...Object.keys(readDrafts(localStorage))]);
  }

  private async open(id: string): Promise<void> {
    try {
      const { circuit } = await getCircuit(this.hass, id);
      // Auf dem Handy wird nur angezeigt, was läuft; sonst holt ein Entwurf im Browser die Arbeit zurück
      const stored = this.narrow ? undefined : readDrafts(localStorage)[id];
      const draft = stored && !stored.isNew ? { ...stored, circuit: rebaseDraft(stored, circuit) } : undefined;
      const changed = !!draft && !sameJson(draft.circuit, circuit);
      if (draft && !changed) writeDraft(localStorage, id, null);
      this.enter(circuit, circuit, changed ? draft : undefined);
    } catch (err) {
      this.toast(tx(this.hass, "automaton.load_failed", { message: apiError(err).message }), true);
    }
  }

  private enter(saved: Circuit | undefined, circuit: Circuit, draft?: Draft): void {
    this.saved = saved;
    this.hist = draft ? record(history(circuit), draft.circuit) : history(circuit);
    this.restoredAt = draft?.at;
    this.sel = NO_SELECTION;
    this.tab = "block";
    this.sim = undefined;
    this.confirm = undefined;
    this.choosing = false;
    this.picker = undefined;
    this.session++;
    this.syncSubs();
    if (!this.labels.length) void listLabels(this.hass).then((labels) => (this.labels = labels)).catch(() => undefined);
  }

  /** Neuer Schaltplan, leer oder aus einer Vorlage; Standardwerte ergänzt der Rust-Kern. */
  private create(tpl?: Template): void {
    const name = tx(this.hass, tpl ? `automaton.tpl.${tpl.key}` : "automaton.new_name");
    const raw = {
      id: circuitId(name, this.takenIds()), name, site: this.sites[0]?.id ?? "", category: tpl?.category ?? "other", enabled: true,
      nodes: structuredClone(tpl?.nodes ?? []), edges: structuredClone(tpl?.edges ?? []), notes: [],
    };
    this.enter(undefined, JSON.parse(this.core!.automaton_normalize(JSON.stringify(raw))) as Circuit);
    this.persistDraft();
  }

  private async duplicate(id: string): Promise<void> {
    try {
      const { circuit } = await getCircuit(this.hass, id);
      const name = `${circuit.name} (${tx(this.hass, "automaton.copy_suffix")})`;
      // Kopie startet inaktiv, damit nicht zwei Schaltpläne dieselben Lichter schalten
      this.enter(undefined, { ...structuredClone(circuit), id: circuitId(name, this.takenIds()), name, enabled: false });
      this.persistDraft();
    } catch (err) {
      this.toast(tx(this.hass, "automaton.load_failed", { message: apiError(err).message }), true);
    }
  }

  private async removeCircuit(id: string): Promise<void> {
    this.confirm = undefined;
    try {
      if (this.circuits?.some((c) => c.id === id)) await deleteCircuit(this.hass, id);
      writeDraft(localStorage, id, null);
      this.toast(tx(this.hass, "automaton.deleted"));
      await this.reload();
    } catch (err) {
      this.toast(apiError(err).message, true);
    }
  }

  /** Aktiv-Schalter der Übersicht und der Handy-Ansicht: wirkt sofort auf den gespeicherten Stand. */
  private async setEnabled(id: string, enabled: boolean): Promise<void> {
    try {
      await setCircuitEnabled(this.hass, id, enabled);
      this.applyEnabled(id, enabled);
      await this.reload();
    } catch (err) {
      this.toast(tx(this.hass, "automaton.toggle_failed", { message: apiError(err).message }), true);
      this.requestUpdate();
    }
  }

  /** Gespeicherter Aktiv-Schalter umgelegt (hier, über switch.automaton_<id> oder anderswo): offenen Schaltplan nachziehen. */
  private applyEnabled(id: string, enabled: boolean): void {
    // während des Speicherns kommt der eigene Stand zurück, den übernimmt save()
    if (!this.hist || this.saving || this.saved?.id !== id || this.saved.enabled === enabled) return;
    this.saved = { ...this.saved, enabled };
    this.hist = withEnabled(this.hist, enabled);
    this.persistDraft();
  }

  // --- Editor: Bearbeiten ----------------------------------------------------------------------------

  private edit(next: Circuit, key?: string): void {
    if (!this.hist || this.narrow) return;
    this.hist = record(this.hist, next, key);
    this.persistDraft();
  }

  private persistDraft(): void {
    if (!this.hist || this.narrow) return;
    const c = this.hist.present;
    writeDraft(localStorage, c.id, this.dirty ? { circuit: c, at: Date.now(), isNew: !this.saved, base: this.saved?.enabled } : null);
  }

  private undo(): void {
    if (!this.hist) return;
    this.hist = undo(this.hist);
    this.persistDraft();
  }

  private redo(): void {
    if (!this.hist) return;
    this.hist = redo(this.hist);
    this.persistDraft();
  }

  private setField(nodeId: string, key: string, value: unknown, typing = false): void {
    if (this.hist) this.edit(setConfig(this.hist.present, nodeId, key, value), typing ? `${nodeId}.${key}` : undefined);
  }

  private addBlock(type: string, x?: number, y?: number): void {
    if (!this.hist || this.sim) return;
    const c = this.hist.present;
    const at = x === undefined || y === undefined ? (this.canvas?.center() ?? { x: 0, y: 0 }) : { x, y };
    const id = uniqueId(type, new Set(c.nodes.map((n) => n.id)));
    let node: CircuitNode = { id, type, position: [snap(at.x - 40), snap(at.y - 40)], config: {} };
    try {
      node = (JSON.parse(this.core!.automaton_normalize(JSON.stringify({ ...c, nodes: [node], edges: [] }))) as Circuit).nodes[0];
    } catch {
      // ohne Standardwerte; die Prüfung zeigt, was fehlt
    }
    this.edit(addNode(c, node));
    this.sel = { nodes: [id], edges: [] };
    this.tab = "block";
  }

  private copySelection(): void {
    if (this.hist && this.sel.nodes.length) clipboard = copy(this.hist.present, this.sel.nodes);
  }

  private pasteClipboard(): void {
    if (!this.hist || !clipboard?.nodes.length || this.sim) return;
    const { circuit, ids } = paste(this.hist.present, clipboard);
    this.edit(circuit);
    this.sel = { nodes: ids, edges: [] };
  }

  private deleteSelection(): void {
    if (!this.hist || this.sim) return;
    this.edit(removeElements(this.hist.present, this.sel.nodes, this.sel.edges));
    this.sel = NO_SELECTION;
  }

  // Rückmeldungen der Leinwand (feste Funktionen, damit React sie nicht ständig neu bekommt)
  private onMove = (positions: Record<string, [number, number]>, drag: number) => this.hist && this.edit(moveNodes(this.hist.present, positions), `move:${drag}`);
  private onSelect = (nodes: string[], edges: string[]) => {
    this.sel = { nodes, edges };
    if (nodes.length || edges.length) this.tab = this.sim ? this.tab : "block";
  };
  private onConnect = (link: Link) => this.hist && this.edit(connect(this.hist.present, link));
  private onDelete = (nodes: string[], edges: string[]) => {
    if (!this.hist) return;
    this.edit(removeElements(this.hist.present, nodes, edges));
    this.sel = NO_SELECTION;
  };
  private onDrop = (type: string, x: number, y: number) => this.addBlock(type, x, y);
  /** Antippen: im Probelauf Eingang erzwingen bzw. Taster drücken; ein ausgewähltes Gatter schaltet den Modus weiter */
  private onTap = (id: string, wasSelected: boolean) => {
    const n = this.hist?.present.nodes.find((x) => x.id === id);
    const def = n && this.catalogMap.get(n.type);
    if (!this.hist || !n || !def) return;
    if (this.sim) {
      if (n.type === "button") this.sim = { ...this.sim, presses: [...this.sim.presses, { t: this.sim.at, node: id }] };
      else if (def.category === "input") this.sim = { ...this.sim, forced: cycleForce(this.sim.forced, id, this.sim.at) };
      return;
    }
    const mode = def.fields.find((f) => f.key === "mode");
    if (n.type === "gate" && wasSelected && mode?.options) this.setField(id, "mode", nextOption(fieldValue(n.config, mode), mode.options));
  };

  private async save(): Promise<void> {
    if (!this.hist || this.saving || !this.dirty || this.narrow) return;
    if (this.hasErrors) {
      this.tab = "issues";
      return this.toast(tx(this.hass, "automaton.save_blocked"), true);
    }
    this.saving = true;
    let circuit = this.hist.present;
    const draftId = circuit.id;
    if (!this.saved) {
      // Erste Speicherung: die ID folgt dem Namen (Entitäten switch.automaton_<id>), danach bleibt sie fest;
      // andere ungespeicherte Entwürfe zählen mit, sonst überschriebe der eine den anderen
      const id = circuitId(circuit.name, new Set([...this.takenIds()].filter((x) => x !== draftId)));
      if (id !== circuit.id) circuit = { ...circuit, id };
    }
    try {
      const result = await saveCircuit(this.hass, circuit);
      writeDraft(localStorage, draftId, null); // erst nach Erfolg, sonst ginge der Entwurf verloren
      const id = result.circuit.id;
      const h = this.hist;
      this.saved = result.circuit;
      this.hist = { past: h.past.map((c) => ({ ...c, id })), present: result.circuit, future: h.future.map((c) => ({ ...c, id })) };
      this.restoredAt = undefined;
      this.toast(tx(this.hass, "common.saved"));
      await this.reload();
    } catch (err) {
      const e = apiError(err);
      if (e.issues.length) this.tab = "issues";
      this.toast(tx(this.hass, "automaton.save_failed", { message: e.message }), true);
    } finally {
      this.saving = false;
    }
  }

  private back(): void {
    if (this.dirty && !this.narrow) this.confirm = { kind: "leave" };
    else this.leave();
  }

  private leave(discard = false): void {
    if (discard && this.hist) writeDraft(localStorage, this.hist.present.id, null);
    this.hist = undefined;
    this.saved = undefined;
    this.sim = undefined;
    this.confirm = undefined;
    this.restoredAt = undefined;
    this.selectMode = false;
    this.stopPlay();
    void this.reload().catch((err: unknown) => (this.failed = apiError(err)));
  }

  private discardDraft(): void {
    if (this.hist && this.saved) this.edit(this.saved); // bleibt rückgängig zu machen
    this.restoredAt = undefined;
  }

  // --- Probelauf -------------------------------------------------------------------------------------

  private toggleSim(): void {
    this.stopPlay();
    if (this.sim) {
      this.sim = undefined;
      this.tab = "block";
      return;
    }
    const start = Math.floor(Date.now() / 60_000) * 60_000;
    this.sim = { start, span: SPANS["24h"], at: start, forced: [], presses: [], playing: false };
    this.sel = NO_SELECTION;
    this.selectMode = false;
    this.tab = "sim";
  }

  private seek(delta: number | "first"): void {
    if (!this.sim) return;
    const timeline = this.simulation().timeline;
    if (!timeline.length) return;
    const k = delta === "first" ? 0 : Math.min(timeline.length - 1, Math.max(0, stepIndex(timeline, this.sim.at) + delta));
    this.sim = { ...this.sim, at: delta === "first" ? this.sim.start : timeline[k].t };
  }

  private play(): void {
    if (!this.sim) return;
    if (this.sim.playing) return this.stopPlay();
    this.sim = { ...this.sim, playing: true };
    this.playTimer = setInterval(() => {
      const timeline = this.sim ? this.simulation().timeline : [];
      if (!this.sim || stepIndex(timeline, this.sim.at) >= timeline.length - 1) return this.stopPlay();
      this.seek(1);
    }, 700);
  }

  private stopPlay(): void {
    clearInterval(this.playTimer);
    this.playTimer = undefined;
    if (this.sim?.playing) this.sim = { ...this.sim, playing: false };
  }

  // --- Tastatur und Verlassen ------------------------------------------------------------------------

  private onKey = (e: KeyboardEvent): void => {
    if (!this.hist || this.narrow || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "s") {
      e.preventDefault();
      void this.save();
      return;
    }
    const target = e.composedPath()[0];
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
    if (key === "z" || key === "y") {
      e.preventDefault();
      if (key === "y" || e.shiftKey) this.redo();
      else this.undo();
    } else if (key === "c") this.copySelection();
    else if (key === "v") this.pasteClipboard();
  };

  private onUnload = (e: BeforeUnloadEvent): void => {
    if (!this.hist || !this.dirty || this.narrow) return;
    e.preventDefault();
    e.returnValue = ""; // Safari
  };

  private toast(text: string, error = false): void {
    this.note = { text, error };
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => (this.note = undefined), error ? 8000 : 3000);
  }

  private toggleMenu(): void {
    this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true, detail: {} }));
  }

  // --- Darstellung -----------------------------------------------------------------------------------

  render() {
    if (!this.hass) return nothing;
    const h = this.hass;
    const toast = this.note ? html`<div class="toast ${this.note.error ? "error" : ""}" role="status">${this.note.text}</div>` : nothing;
    if (!this.admin || this.failed?.code === "unauthorized") {
      return html`<div class="shell">${this.header(html`<h1>${tx(h, "automaton.title")}</h1>`)}
        <div class="page"><div class="card empty"><ha-icon icon="mdi:shield-account"></ha-icon><p>${tx(h, "automaton.admin_only")}</p></div></div></div>`;
    }
    return html`<div class="shell">${this.hist ? this.renderEditor() : this.renderOverview()}</div>${toast}`;
  }

  private header(content: TemplateResult, cls = "") {
    return html`<header class="${cls} ${this.narrow ? "narrow" : ""}">
      ${this.narrow && !this.hist ? iconButton("mdi:menu", tx(this.hass, "automaton.menu"), () => this.toggleMenu()) : nothing}${content}
    </header>`;
  }

  private renderOverview() {
    const h = this.hass;
    const drafts = readDrafts(localStorage);
    const rows: Row[] = [
      ...(this.circuits ?? []).map((c) => ({ ...c, draft: drafts[c.id] })),
      ...Object.entries(drafts)
        .filter(([id, d]) => d.isNew && !this.circuits?.some((c) => c.id === id))
        .map(([id, d]) => ({ id, name: d.circuit.name, site: d.circuit.site, category: d.circuit.category, enabled: d.circuit.enabled, nodes: d.circuit.nodes.length, draft: d })),
    ];
    const groups = groupCircuits(rows, this.sites.map((s) => s.id), this.query);
    return html`
      ${this.header(html`<h1 class="grow">${tx(h, "automaton.title")}</h1>
        ${this.narrow || !this.circuits ? nothing : html`<button class="btn primary" @click=${() => (this.choosing = true)}><ha-icon icon="mdi:plus"></ha-icon>${tx(h, "automaton.new")}</button>`}`)}
      <div class="page ${this.narrow ? "narrow" : ""}">
        ${this.failed
          ? html`<div class="card"><span class="msg error">${tx(h, "automaton.load_failed", { message: this.failed.message })}</span></div>`
          : !this.circuits
            ? html`<div class="card empty">${tx(h, "common.loading")}</div>`
            : html`
                <div class="searchbar">
                  <input type="search" aria-label=${tx(h, "automaton.search")} placeholder=${tx(h, "automaton.search")} .value=${live(this.query)}
                    @input=${(e: Event) => (this.query = (e.target as HTMLInputElement).value)} />
                </div>
                ${!rows.length
                  ? html`<div class="card empty">${tx(h, "automaton.none")}</div>`
                  : !groups.length
                    ? html`<div class="card empty">${tx(h, "automaton.no_hits")}</div>`
                    : groups.map(
                        (g) => html`<h2>${this.siteName(g.site)}</h2>
                          ${g.categories.map(
                            (cat) => html`<h3><ha-icon .icon=${CATEGORY_ICONS[cat.category]}></ha-icon>${tx(h, `automaton.cat.${cat.category}`)}</h3>
                              <div class="list">${cat.items.map((row) => this.renderRow(row))}</div>`,
                          )}`,
                      )}
              `}
      </div>
      ${this.choosing ? this.renderChooser() : nothing}
      ${this.confirm?.kind === "delete" ? this.renderDeleteDialog(this.confirm) : nothing}
    `;
  }

  private renderRow(row: Row) {
    const h = this.hass;
    const isNew = !!row.draft?.isNew && !this.circuits?.some((c) => c.id === row.id);
    const state = this.live[row.id];
    const errors = state?.values?.errors?.length ?? 0;
    const last = state ? lastSwitch(state.log) : undefined;
    const open = () => (isNew ? this.enter(undefined, row.draft!.circuit) : void this.open(row.id));
    return html`<div class="item ${row.enabled ? "" : "disabled"}">
      <button class="item-main" @click=${open}>
        <span class="item-icon"><ha-icon .icon=${CATEGORY_ICONS[row.category] ?? CATEGORY_ICONS.other}></ha-icon></span>
        <div>
          <b>${row.name}</b>
          <span class="status">
            ${isNew
              ? html`<span class="tag warning">${tx(h, "automaton.draft_new")}</span>`
              : html`${row.enabled ? nothing : html`<span class="tag">${tx(h, "automaton.inactive")}</span>`}
                  ${errors ? html`<span class="tag error" title=${state!.values!.errors!.map((e) => e.message).join("\n")}>${tx(h, "automaton.errors", { n: errors })}</span>` : nothing}
                  ${row.draft ? html`<span class="tag warning">${tx(h, "automaton.draft_changed")}</span>` : nothing}
                  <span>${last ? tx(h, "automaton.last", { value: this.onOff(last.value), time: this.fmt(last.t, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) }) : tx(h, "automaton.never")}</span>`}
          </span>
        </div>
      </button>
      ${isNew
        ? nothing
        : html`<label class="switch" title=${tx(h, "automaton.active")}>
            <input type="checkbox" role="switch" aria-label=${`${tx(h, "automaton.active")}: ${row.name}`} .checked=${live(row.enabled)}
              @change=${(e: Event) => this.setEnabled(row.id, (e.target as HTMLInputElement).checked)} /><span></span>
          </label>`}
      ${this.narrow
        ? nothing
        : html`${isNew ? nothing : iconButton("mdi:content-copy", tx(h, "automaton.duplicate"), () => void this.duplicate(row.id))}
            ${iconButton("mdi:delete-outline", tx(h, "automaton.delete"), () => (this.confirm = { kind: "delete", id: row.id, name: row.name }))}`}
    </div>`;
  }

  private renderChooser() {
    const h = this.hass;
    const choice = (icon: string, title: string, desc: string, onClick: () => void) =>
      html`<button class="choice" @click=${onClick}><span class="item-icon"><ha-icon .icon=${icon}></ha-icon></span><span><b>${title}</b><small>${desc}</small></span></button>`;
    return html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && (this.choosing = false)}>
      <div class="dialog" role="dialog" aria-modal="true" aria-label=${tx(h, "automaton.templates")}>
        <h2>${tx(h, "automaton.templates")}</h2>
        ${choice("mdi:file-outline", tx(h, "automaton.empty_circuit"), tx(h, "automaton.empty_desc"), () => this.create())}
        ${TEMPLATES.map((tpl) => choice(tpl.icon, tx(h, `automaton.tpl.${tpl.key}`), tx(h, `automaton.tpl_desc.${tpl.key}`), () => this.create(tpl)))}
        <div class="actions"><button class="btn" @click=${() => (this.choosing = false)}>${tx(h, "common.cancel")}</button></div>
      </div>
    </div>`;
  }

  private renderDeleteDialog(c: { id: string; name: string }) {
    const h = this.hass;
    return html`<div class="scrim">
      <div class="dialog" role="alertdialog" aria-modal="true">
        <p>${tx(h, "automaton.delete_confirm", { name: c.name })}</p>
        <div class="actions">
          <button class="btn" @click=${() => (this.confirm = undefined)}>${tx(h, "common.cancel")}</button>
          <button class="btn danger" @click=${() => this.removeCircuit(c.id)}>${tx(h, "automaton.delete")}</button>
        </div>
      </div>
    </div>`;
  }

  private renderEditor() {
    const h = this.hass;
    const c = this.hist!.present;
    const back = iconButton("mdi:arrow-left", tx(h, "automaton.back"), () => this.back());
    if (this.narrow) {
      // Handy: nur Ansicht und Aktiv-Schalter (wirkt sofort auf den gespeicherten Stand)
      return html`${this.header(
          html`${back}<h1 class="grow">${c.name}</h1>
            ${this.saved
              ? html`<label class="switch" title=${tx(h, "automaton.active")}>
                  <input type="checkbox" role="switch" aria-label=${tx(h, "automaton.active")} .checked=${live(this.saved.enabled)}
                    @change=${(e: Event) => this.setEnabled(this.saved!.id, (e.target as HTMLInputElement).checked)} /><span></span>
                </label>`
              : nothing}`,
          "edit-head",
        )}
        <div class="banner">${tx(h, "automaton.view_only")}</div>
        <div class="editor narrow"><div class="canvas"></div></div>`;
    }
    const dirty = this.dirty;
    const errors = this.issues.filter((i) => i.level === "error").length;
    const sel = this.sel;
    return html`
      ${this.header(
        html`${back}
          <input class="name" type="text" aria-label=${tx(h, "automaton.name")} .value=${live(c.name)} @input=${(e: Event) => this.edit({ ...c, name: (e.target as HTMLInputElement).value }, "name")} />
          ${dirty ? html`<span class="unsaved"><ha-icon icon="mdi:circle-medium"></ha-icon>${tx(h, errors ? "automaton.save_blocked" : "automaton.unsaved")}</span>` : nothing}
          <span class="grow"></span>
          ${iconButton("mdi:undo", tx(h, "common.undo"), () => this.undo(), !this.hist!.past.length)}
          ${iconButton("mdi:redo", tx(h, "common.redo"), () => this.redo(), !this.hist!.future.length)}
          ${iconButton(this.sim ? "mdi:stop-circle-outline" : "mdi:play-circle-outline", tx(h, "automaton.sim"), () => this.toggleSim(), false, !!this.sim)}
          <button class="btn primary" ?disabled=${!dirty || this.saving || errors > 0} @click=${() => this.save()}>${tx(h, "common.save")}</button>`,
        "edit-head",
      )}
      <div class="toolbar">
        <select aria-label=${tx(h, "automaton.site")} title=${tx(h, "automaton.site")} @change=${(e: Event) => this.edit({ ...c, site: (e.target as HTMLSelectElement).value })}>
          ${[...this.sites.map((s) => [s.id, s.name] as const), ...(this.sites.some((s) => s.id === c.site) ? [] : [[c.site, this.siteName(c.site)] as const])].map(
            ([id, name]) => html`<option value=${id} .selected=${live(id === c.site)}>${name}</option>`,
          )}
        </select>
        <select aria-label=${tx(h, "automaton.category")} title=${tx(h, "automaton.category")} @change=${(e: Event) => this.edit({ ...c, category: (e.target as HTMLSelectElement).value as Category })}>
          ${CATEGORIES.map((cat) => html`<option value=${cat} .selected=${live(cat === c.category)}>${tx(h, `automaton.cat.${cat}`)}</option>`)}
        </select>
        <label class="with-label">
          <span class="switch"><input type="checkbox" role="switch" .checked=${live(c.enabled)} @change=${(e: Event) => this.edit({ ...c, enabled: (e.target as HTMLInputElement).checked })} /><span></span></span>
          ${tx(h, "automaton.active")}
        </label>
        <span class="grow"></span>
        ${iconButton("mdi:content-copy", tx(h, "automaton.copy"), () => this.copySelection(), !sel.nodes.length)}
        ${iconButton("mdi:content-paste", tx(h, "automaton.paste"), () => this.pasteClipboard(), !clipboard?.nodes.length || !!this.sim)}
        ${iconButton("mdi:delete-outline", tx(h, "automaton.delete_sel"), () => this.deleteSelection(), (!sel.nodes.length && !sel.edges.length) || !!this.sim)}
        ${iconButton("mdi:selection-drag", tx(h, "automaton.select_mode"), () => (this.selectMode = !this.selectMode), !!this.sim, this.selectMode)}
      </div>
      ${this.confirm?.kind === "leave"
        ? html`<div class="banner" role="alert">
            <span class="grow">${tx(h, "automaton.leave")}</span>
            <button class="btn primary" ?disabled=${errors > 0} @click=${async () => {
              await this.save();
              if (!this.dirty) this.leave();
            }}>${tx(h, "common.save")}</button>
            <button class="btn danger" @click=${() => this.leave(true)}>${tx(h, "automaton.discard")}</button>
            <button class="btn" @click=${() => this.leave()}>${tx(h, "automaton.keep")}</button>
            <button class="btn" @click=${() => (this.confirm = undefined)}>${tx(h, "common.cancel")}</button>
          </div>`
        : nothing}
      ${this.restoredAt
        ? html`<div class="banner" role="status">
            <span class="grow">${tx(h, "automaton.restored", { time: this.fmt(this.restoredAt, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) })}</span>
            <button class="btn" @click=${() => this.discardDraft()}>${tx(h, "automaton.restored_discard")}</button>
            <button class="btn" @click=${() => (this.restoredAt = undefined)}>${tx(h, "automaton.dismiss")}</button>
          </div>`
        : nothing}
      <div class="editor">
        ${this.renderPalette()}
        <div class="canvas"></div>
        ${this.renderSide()}
      </div>
    `;
  }

  private renderPalette() {
    const h = this.hass;
    const lang = this.uiLang;
    return html`<aside class="palette">
      <h2>${tx(h, "automaton.palette")}</h2>
      <small>${tx(h, "automaton.palette_help")}</small>
      ${GROUPS.map(
        (g) => html`<h3>${tx(h, `automaton.group.${g}`)}</h3>
          ${this.catalog
            .filter((b) => b.category === g)
            .map(
              (b) => html`<button class="pal ${b.category}" draggable="true" title=${b.description[lang]} ?disabled=${!!this.sim}
                @dragstart=${(e: DragEvent) => {
                  e.dataTransfer?.setData(BLOCK_MIME, b.type);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
                }}
                @click=${() => this.addBlock(b.type)}>
                <span class="pal-icon"><ha-icon .icon=${BLOCK_ICONS[b.type] ?? "mdi:help-box"}></ha-icon></span>${b.label[lang]}
              </button>`,
            )}`,
      )}
    </aside>`;
  }

  private renderSide() {
    const h = this.hass;
    const issues = this.issues;
    const errors = issues.filter((i) => i.level === "error").length;
    const tabs: Tab[] = this.sim ? ["sim", "block", "issues", "log"] : ["block", "issues", "log"];
    const tab = tabs.includes(this.tab) ? this.tab : "block";
    const badge = issues.length ? html`<span class="badge ${errors ? "" : "warning"}">${issues.length}</span>` : nothing;
    return html`<aside class="side">
      <div class="tabs" role="tablist">
        ${tabs.map((t) => html`<button class="tab ${t === tab ? "active" : ""}" role="tab" aria-selected=${t === tab} @click=${() => (this.tab = t)}>
          ${tx(h, `automaton.tab.${t}`)}${t === "issues" ? badge : nothing}
        </button>`)}
      </div>
      <div class="pane" role="tabpanel">
        ${tab === "sim" ? this.renderSim() : tab === "issues" ? this.renderIssues(issues) : tab === "log" ? this.renderLog() : this.renderBlock()}
      </div>
    </aside>`;
  }

  private renderBlock() {
    const h = this.hass;
    const c = this.hist!.present;
    const { nodes, edges } = this.sel;
    const live = this.saved ? this.live[this.saved.id]?.values : undefined;
    const disabled = live ? !live.enabled : !c.enabled;
    if (nodes.length === 1) {
      const node = c.nodes.find((n) => n.id === nodes[0]);
      const def = node && this.catalogMap.get(node.type);
      if (node && def) {
        const savedNode = this.saved?.nodes.find((n) => n.id === node.id && n.type === "button");
        return renderInspector({
          hass: h,
          lang: this.uiLang,
          node,
          def,
          issues: issuesByNode(this.issues).get(node.id) ?? [],
          labels: this.labels,
          picker: this.picker,
          setPicker: (p) => (this.picker = p),
          set: (key, value, typing) => this.setField(node.id, key, value, typing),
          preview: (config, from) => JSON.parse(this.core!.time_window_preview(JSON.stringify(config), JSON.stringify(this.env), from, 7)) as { on: number; off: number }[],
          press: savedNode
            ? () =>
                void pressButton(h, this.saved!.id, node.id)
                  .then(() => this.toast(tx(h, "automaton.pressed")))
                  .catch((err: unknown) => this.toast(apiError(err).message, true))
            : undefined,
        });
      }
    }
    if (nodes.length > 1) return html`<p>${tx(h, "automaton.multi", { n: nodes.length })}</p>`;
    if (edges.length === 1) {
      const e = c.edges.find((x) => x.id === edges[0]);
      if (e) return html`<p>${tx(h, "automaton.edge", { source: this.blockName(e.source), target: this.blockName(e.target) })}</p>`;
    }
    return html`<p class="help">${tx(h, "automaton.nothing_selected")}</p>${disabled ? html`<p class="msg warning">${tx(h, "automaton.disabled_hint")}</p>` : nothing}`;
  }

  private renderIssues(issues: Issue[]) {
    const h = this.hass;
    if (!issues.length) return html`<p class="help">${tx(h, "automaton.no_issues")}</p>`;
    return html`<ul class="issues">
      ${issues.map((i) => html`<li>
        <button @click=${() => {
          if (!i.node) return;
          this.sel = { nodes: [i.node], edges: [] };
          this.tab = "block";
        }}>
          ${i.node ? html`<b>${this.blockName(i.node)}</b>` : nothing}${messages([i])}
        </button>
      </li>`)}
    </ul>`;
  }

  private logText(e: LogEntry): string {
    const h = this.hass;
    const node = this.blockName(e.node);
    switch (e.kind) {
      case "change":
        return tx(h, "automaton.log.change", { node, value: this.onOff(e.value) });
      case "action":
        return tx(h, "automaton.log.action", { node, service: e.service ?? "", value: this.onOff(e.value) });
      case "enabled":
        return tx(h, "automaton.log.enabled", { value: tx(h, e.value ? "automaton.enabled_on" : "automaton.enabled_off") });
      default:
        return tx(h, "automaton.log.error", { node, message: e.message ?? e.code ?? "" });
    }
  }

  private renderLog() {
    const h = this.hass;
    if (!this.saved) return html`<p class="help">${tx(h, "automaton.log_unsaved")}</p>`;
    const log = this.live[this.saved.id]?.log ?? [];
    if (!log.length) return html`<p class="help">${tx(h, "automaton.log_empty")}</p>`;
    const opts = { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" } as const;
    return html`<ul class="log">
      ${[...log].reverse().map((e) => html`<li class=${e.kind}><time>${this.fmt(e.t, opts)}</time><span>${this.logText(e)}</span></li>`)}
    </ul>`;
  }

  private renderSim() {
    const h = this.hass;
    const s = this.sim!;
    const tz = h.config.time_zone;
    const { timeline, error } = this.simulation();
    const k = stepIndex(timeline, s.at);
    const actions = timeline.flatMap((step) => step.actions.map((a) => ({ t: step.t, a })));
    const span = (Object.keys(SPANS) as (keyof typeof SPANS)[]).find((key) => SPANS[key] === s.span) ?? "24h";
    return html`
      <p class="help">${tx(h, "automaton.sim_help")}</p>
      <div class="row wrap">
        <label class="field grow"><span class="label">${tx(h, "automaton.sim.start")}</span>
          <input type="datetime-local" .value=${live(localInput(s.start, tz))}
            @change=${(e: Event) => {
              const v = (e.target as HTMLInputElement).value;
              const start = v ? fromLocalInput(v, tz) : NaN;
              if (Number.isFinite(start)) this.sim = { ...s, start, at: start, forced: [], presses: [] };
            }} />
        </label>
        <label class="field"><span class="label">${tx(h, "automaton.sim.span")}</span>
          <select @change=${(e: Event) => (this.sim = { ...s, span: SPANS[(e.target as HTMLSelectElement).value as keyof typeof SPANS] })}>
            ${(Object.keys(SPANS) as (keyof typeof SPANS)[]).map((key) => html`<option value=${key} .selected=${live(key === span)}>${tx(h, `automaton.sim.span.${key}`)}</option>`)}
          </select>
        </label>
      </div>
      ${error
        ? html`<span class="msg error">${tx(h, "automaton.sim.failed", { message: error })}</span>`
        : html`
            <div class="sim-controls">
              ${iconButton("mdi:skip-previous", tx(h, "automaton.sim.first"), () => this.seek("first"))}
              ${iconButton("mdi:step-backward", tx(h, "automaton.sim.prev"), () => this.seek(-1), k === 0)}
              ${iconButton(s.playing ? "mdi:pause" : "mdi:play", tx(h, s.playing ? "automaton.sim.pause" : "automaton.sim.play"), () => this.play(), k >= timeline.length - 1 && !s.playing)}
              ${iconButton("mdi:step-forward", tx(h, "automaton.sim.next"), () => this.seek(1), k >= timeline.length - 1)}
              <span class="grow"></span>
              <b>${this.fmt(s.at, { weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</b>
            </div>
            <input type="range" min="0" max=${Math.max(0, timeline.length - 1)} .value=${live(String(k))} aria-label=${tx(h, "automaton.sim.timeline")}
              @input=${(e: Event) => (this.sim = { ...s, at: timeline[Number((e.target as HTMLInputElement).value)]?.t ?? s.at })} />
            <small>${tx(h, "automaton.sim.step", { i: k + 1, n: timeline.length })}</small>
            ${s.forced.length || s.presses.length
              ? html`<h4>${tx(h, "automaton.sim.forced")}</h4>
                  <ul class="actions-list">
                    ${[...s.forced.map((f) => ({ t: f.t, text: `${this.blockName(f.node)}: ${f.value === null ? tx(h, "automaton.sim.free") : this.onOff(f.value)}` })), ...s.presses.map((p) => ({ t: p.t, text: `${this.blockName(p.node)}: ${tx(h, "automaton.sim.press")}` }))]
                      .sort((a, b) => a.t - b.t)
                      .map((x) => html`<li><time>${this.fmt(x.t)}</time><span>${x.text}</span></li>`)}
                  </ul>
                  <button class="btn" @click=${() => (this.sim = { ...s, forced: [], presses: [] })}>${tx(h, "automaton.sim.reset")}</button>`
              : nothing}
            <h4>${tx(h, "automaton.sim.actions")}</h4>
            ${actions.length
              ? html`<ul class="actions-list">
                  ${actions.map(({ t, a }) => html`<li class=${t > s.at ? "future" : ""}><time>${this.fmt(t)}</time><span>${this.blockName(a.node)}: ${a.service} (${this.onOff(a.value)})</span></li>`)}
                </ul>`
              : html`<p class="help">${tx(h, "automaton.sim.no_actions")}</p>`}
          `}
    `;
  }
}

customElements.define("multisite-automaton-panel", AutomatonPanel);
