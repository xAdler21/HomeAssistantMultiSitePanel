// Nachgebautes hass-Objekt für die lokale Vorschau: Zustände, Register und die Websocket-API der Integration
// (docs/architektur.md 3). Die Logik kommt wie im Backend aus dem Rust-Kern (WASM), gespeichert wird im localStorage.
// URL-Parameter: ?reset (Demodaten), ?user=gast (kein Admin), ?dark, ?lang=en.
import type * as Core from "../src/wasm/pkg/msp_wasm.js";
import type { ConfigPayload, EnergyConfig, HassEntityState, HomeAssistant, Issue, SitesConfig } from "../src/shared/types.ts";
import { apiError, type PlansConfig } from "../src/shared/ws.ts";
import * as demo from "./demo-data.ts";
import { stateText } from "./texts.ts";

type Msg = Record<string, unknown>;
type Circuit = Record<string, unknown> & { id: string; enabled?: boolean; nodes?: { id: string; type: string; config?: Record<string, unknown> }[] };
type Values = { enabled: boolean; nodes: Record<string, boolean>; edges: Record<string, boolean>; errors?: unknown[] };
type Listener = (event: unknown) => void;

interface Store {
  sites: SitesConfig;
  energy: EnergyConfig;
  plans: unknown[];
  circuits: Circuit[];
  registry: demo.Registry;
  /** Dashboards in HA mit ihrer Konfiguration */
  dashboards: { id: string; url_path: string; title: string; icon: string; mode: string; config?: unknown }[];
}

export type MockHass = HomeAssistant & {
  user: { id: string; name: string; is_admin: boolean; is_owner: boolean };
  locale: { language: string; number_format: string; time_format: string; date_format: string; first_weekday: string; time_zone: string };
  config: HomeAssistant["config"] & { location_name: string; version: string; currency: string; country: string; unit_system: Record<string, string>; components: string[] };
  themes: { darkMode: boolean; theme: string; themes: Record<string, unknown> };
  selectedTheme: null;
  panels: Record<string, unknown>;
  localize: (key: string) => string;
  formatEntityName: (stateObj: HassEntityState, name?: unknown) => string;
  formatEntityState: (stateObj: HassEntityState, state?: string) => string;
  hassUrl: (path?: string) => string;
  fetchWithAuth: (path: string, init?: RequestInit) => Promise<Response>;
  auth: { accessToken: string; expired: boolean; refreshAccessToken: () => Promise<void> };
};

const KEY = "msp-dev-store";
const PREFIX = "multisite_panel/";
const SITE_LABEL = "standort_";
const SWITCH = "switch.automaton_";
const ADMIN = new Set([
  ...["sites/save", "diagnose", "energy/save", "plans/save", "energy/ems_suggest", "automaton/list", "automaton/get", "automaton/save",
    "automaton/set_enabled", "automaton/delete", "automaton/subscribe", "export", "import"].map((c) => PREFIX + c),
  "config/entity_registry/update", "config/device_registry/update", "config/area_registry/create", "config/area_registry/update",
  "config/floor_registry/create", "config/label_registry/create", "config/auth/list",
  "lovelace/dashboards/create", "lovelace/dashboards/update", "lovelace/dashboards/delete", "lovelace/config/save",
]);
const EMS_DOMAINS = ["sensor", "binary_sensor", "switch", "number", "select", "climate", "water_heater"];
const SWITCHABLE = ["light", "switch", "cover", "fan", "input_boolean", "siren", "media_player"];

// Fehler wie im Backend: send_error(code, message); Fehler des Kerns tragen das ApiError-JSON in message
const wsError = (code: string, message: string) => ({ code, message });
const coreError = (code: string, message: string, issues: Issue[] = []) => wsError(code, JSON.stringify({ code, message, issues }));
const toWsError = (err: unknown) => {
  if (!(err instanceof Error)) return err;
  const { code } = apiError(err);
  return code === "error" ? coreError("core_error", err.message) : wsError(code, err.message);
};

const field = <T>(msg: Msg, key: string): T => {
  if (msg[key] === undefined) throw wsError("invalid_format", `required key not provided @ data['${key}']`);
  return msg[key] as T;
};
const slug = (name: string) =>
  name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "unbenannt";
const freeId = (taken: string[], base: string) => {
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}_${n}`;
  return id;
};
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function freshStore(): Store {
  const entities = demo.entities.map((e): demo.EntityEntry => ({
    entity_id: e.entity_id, name: e.name === undefined ? String(e.attributes.friendly_name) : e.name, device_id: e.device_id ?? null,
    area_id: e.area_id ?? null, labels: e.labels ?? [], hidden: e.hidden ?? false, disabled: e.disabled ?? false,
    entity_category: e.entity_category ?? null, platform: "demo",
  }));
  const { floors, areas, labels, devices, sites, energy, plans, circuits } = demo;
  const dashboards = [{ id: "zuhause", url_path: "zuhause", title: "Zuhause", icon: "mdi:home", mode: "storage", config: { strategy: { type: "custom:multisite" } } }];
  return structuredClone({ sites, energy, plans, circuits: circuits as Circuit[], registry: { floors, areas, labels, devices, entities }, dashboards });
}

/** hass-Objekt wie in HA; bei jeder Änderung entsteht ein neues Objekt, das onChange bekommt. */
export function createMockHass(core: typeof Core, onChange: (hass: MockHass) => void, { ticking = true } = {}): MockHass {
  const params = new URLSearchParams(globalThis.location?.search);
  if (params.has("reset")) {
    localStorage.removeItem(KEY);
    params.delete("reset");
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  }
  const lang = params.get("lang") === "en" ? "en" : "de";
  const dark = params.has("dark");
  const admin = params.get("user") !== "gast";
  const loadStore = (): Store => {
    try {
      return { ...freshStore(), ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; // ältere Speicher ergänzen
    } catch {
      return freshStore(); // kaputter Speicher: Demodaten
    }
  };
  let store = loadStore();
  store.sites = JSON.parse(core.sites_normalize(JSON.stringify(store.sites))) as SitesConfig; // wie das Backend beim Laden
  const persist = () => localStorage.setItem(KEY, JSON.stringify(store));

  // --- Rust-Kern: JSON hin, JSON zurück; fehlt eine Funktion im WASM, kommt ein Fehler wie vom Backend
  const call = <T>(name: string, ...args: unknown[]): T => {
    const fn = (core as unknown as Record<string, unknown>)[name];
    if (typeof fn !== "function") throw coreError("not_supported", `Der WASM-Kern kennt ${name} nicht (rust/wasm/src/lib.rs).`);
    return JSON.parse((fn as (...a: string[]) => string)(...args.map((a) => JSON.stringify(a)))) as T;
  };
  const outputTypes = new Set(call<{ type: string; category: string }[]>("automaton_catalog").filter((b) => b.category === "output").map((b) => b.type));

  // --- Zustände
  const stamp = new Date().toISOString();
  const makeState = (entity_id: string, state: string, attributes: Record<string, unknown>, at = stamp) =>
    ({ entity_id, state, attributes: Object.fromEntries(Object.entries(attributes).filter(([, v]) => v != null)), last_changed: at, last_updated: at,
      context: { id: entity_id, parent_id: null, user_id: null } }) as HassEntityState;
  let states: Record<string, HassEntityState> = Object.fromEntries(
    demo.entities.filter((e) => !e.disabled).map((e) => [e.entity_id, makeState(e.entity_id, e.state, e.attributes)]),
  );
  const setState = (id: string, state: string, attributes: Record<string, unknown> = {}) => {
    const old = states[id];
    const at = new Date().toISOString();
    states = { ...states, [id]: { ...makeState(id, state, { ...old.attributes, ...attributes }, at), last_changed: state === old.state ? old.last_changed : at } };
  };

  // --- hass-Objekt (Register-Teile behalten ihre Identität, solange sich die Register nicht ändern)
  const registryParts = () => {
    const r = store.registry;
    return {
      entities: Object.fromEntries(r.entities.filter((e) => !e.disabled).map((e) => [e.entity_id, {
        entity_id: e.entity_id, name: e.name, device_id: e.device_id, area_id: e.area_id, labels: e.labels, hidden: e.hidden,
        entity_category: e.entity_category, platform: e.platform, has_entity_name: e.device_id !== null,
      }])),
      devices: Object.fromEntries(r.devices.map((d) => [d.id, d])),
      areas: Object.fromEntries(r.areas.map((a) => [a.area_id, a])),
      floors: Object.fromEntries(r.floors.map((f) => [f.floor_id, f])),
    };
  };
  let hass: MockHass;
  const publish = (patch: Partial<MockHass>) => {
    hass = { ...hass, ...patch };
    onChange(hass);
    refreshAutomaton();
  };
  const registryChanged = () => {
    persist();
    publish(registryParts());
  };

  // Ereignisbus (subscribe_events), hier nur label_registry_updated
  const busListeners = new Map<string, Set<Listener>>();
  const fire = (event_type: string) => busListeners.get(event_type)?.forEach((cb) => cb({ event_type, data: {} }));

  // --- Integration: Konfiguration
  const configListeners = new Set<Listener>();
  const payload = (): ConfigPayload => ({ sites: store.sites, energy: store.energy, plans: store.plans, version: core.version() });
  const configSaved = () => {
    persist();
    configListeners.forEach((cb) => cb(payload()));
  };

  // Labels standort_<id> an den Bereichen jedes Standorts abgleichen (wie sites.py)
  const syncSiteLabels = () => {
    const resolved = call<Record<string, { areas: string[] }>>("sites_resolve", store.sites, store.registry);
    const r = store.registry;
    r.labels = [
      ...r.labels.filter((l) => !l.label_id.startsWith(SITE_LABEL)),
      ...store.sites.sites.map((s) => ({ label_id: SITE_LABEL + s.id, name: `Standort ${s.name}`, icon: s.icon, color: null, description: "Vom Multi-Site Panel verwaltet" })),
    ];
    r.areas = r.areas.map((a) => ({
      ...a,
      labels: [...a.labels.filter((l) => !l.startsWith(SITE_LABEL)), ...store.sites.sites.filter((s) => resolved[s.id]?.areas.includes(a.area_id)).map((s) => SITE_LABEL + s.id)],
    }));
  };
  const saveSites = (config: unknown): SitesConfig => {
    store.sites = call<SitesConfig>("sites_normalize", config);
    syncSiteLabels();
    configSaved();
    registryChanged();
    fire("label_registry_updated");
    return store.sites;
  };

  const prefixed = (issues: Issue[], prefix: string) => issues.map((i) => ({ ...i, path: i.path ? `${prefix}.${i.path}` : prefix }));
  const energySensors = (kind: "energy_in" | "energy_out") => store.energy.nodes.map((n) => n.sensors?.[kind]).filter((id): id is string => !!id);
  const diagnose = (): Issue[] => {
    const issues = [...prefixed(call<Issue[]>("sites_diagnose", store.sites, store.registry), "sites"), ...prefixed(call<Issue[]>("energy_diagnose", store.energy), "energy")];
    for (const node of store.energy.nodes) {
      for (const [key, id] of Object.entries(node.sensors ?? {})) {
        if (typeof id === "string" && id && !states[id]) {
          issues.push({ level: "warning", code: "unknown_entity", path: `energy.nodes.${node.id}.sensors.${key}`, message: `Entität ${id} gibt es nicht`, node: node.id });
        }
      }
    }
    // Ersatz für die Recorder-Metadaten: ohne state_class keine Langzeitstatistik
    for (const id of new Set([...energySensors("energy_in"), ...energySensors("energy_out")])) {
      if (states[id] && !states[id].attributes.state_class) {
        issues.push({ level: "warning", code: "no_statistics", path: "energy", message: `${id} hat keine Langzeitstatistik (state_class fehlt?), die Bilanz bleibt leer`, node: null });
      }
    }
    issues.push(...prefixed(call<Issue[]>("plans_diagnose", { plans: store.plans }, store.sites), "plans"));
    for (const c of store.circuits) issues.push(...prefixed(call<Issue[]>("automaton_validate", c), `automaton.${c.id}`));
    return issues;
  };

  // --- Energie: Zeitraum in Ortszeit des Browsers, Summen erfunden (aus der aktuellen Leistung bzw. dem Namen)
  // shortcut: Zeitraum nach Browser- statt HA-Zeitzone; reicht, solange beide gleich sind
  const periodRange = (period: string, offset: number): [Date, Date] => {
    const now = new Date();
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    if (period === "day") return [new Date(y, m, d + offset), new Date(y, m, d + offset + 1)];
    if (period === "week") {
      const monday = d - ((now.getDay() + 6) % 7) + 7 * offset;
      return [new Date(y, m, monday), new Date(y, m, monday + 7)];
    }
    if (period === "month") return [new Date(y, m + offset, 1), new Date(y, m + offset + 1, 1)];
    return [new Date(y + offset, 0, 1), new Date(y + offset + 1, 0, 1)];
  };
  const watts = (id: string | null | undefined) => {
    const st = id ? states[id] : undefined;
    return st ? Math.abs(Number(st.state)) * (st.attributes.unit_of_measurement === "kW" ? 1000 : 1) : undefined;
  };
  const inventedSums = (period: string, offset: number) => {
    const days = ({ day: 1, week: 7, month: 30, year: 365 } as Record<string, number>)[period] ?? 1;
    const sums: Record<string, { in: number | null; out: number | null }> = {};
    for (const node of store.energy.nodes) {
      const { energy_in, energy_out, power } = node.sensors ?? {};
      if (!energy_in && !energy_out) continue;
      const perDay = ((watts(power) ?? 200 + (hash(node.id) % 1500)) * 24) / 1000;
      const kwh = perDay * days * (1 + 0.15 * Math.sin(offset * 1.7 + hash(node.id)));
      sums[node.id] = { in: energy_in ? Math.round(kwh * 10) / 10 : null, out: energy_out ? Math.round(kwh * 5) / 10 : null };
    }
    return sums;
  };
  const balance = (msg: Msg) => {
    const medium = field<string>(msg, "medium");
    const period = field<string>(msg, "period");
    const offset = msg.offset ?? 0;
    if (!["day", "week", "month", "year"].includes(period)) throw wsError("invalid_format", `value must be one of ['day', 'month', 'week', 'year'] @ data['period']`);
    if (!Number.isInteger(offset) || (offset as number) > 0 || (offset as number) < -1000) throw wsError("invalid_format", `value must be between -1000 and 0 @ data['offset']`);
    const [start, end] = periodRange(period, offset as number);
    const filter = msg.site ? { medium, site: msg.site } : { medium };
    const result = call("energy_balance", store.energy, inventedSums(period, offset as number), inventedSums(period, (offset as number) - 1), filter);
    return { start: start.toISOString(), end: end.toISOString(), balance: result };
  };
  const emsEntities = () =>
    store.registry.entities.filter((e) => !e.disabled && EMS_DOMAINS.includes(e.entity_id.split(".")[0])).map((e) => {
      const device = store.registry.devices.find((d) => d.id === e.device_id);
      return { entity_id: e.entity_id, name: e.name, device_name: device ? (device.name_by_user ?? device.name) : null, unit: states[e.entity_id]?.attributes.unit_of_measurement ?? null };
    });

  // --- Automaton: Live-Werte über automaton_simulate zum aktuellen Zeitpunkt
  // shortcut: ohne Gedächtnis (Latch, laufende Timer starten bei jeder Berechnung neu); Engine nutzen, sobald das WASM sie exportiert
  const env = () => ({ time_zone: hass.config.time_zone, latitude: hass.config.latitude, longitude: hass.config.longitude, elevation: hass.config.elevation });
  const live = new Map<string, { listeners: Set<Listener>; values?: Values; log: unknown[] }>();
  const liveEntry = (id: string) => {
    if (!live.has(id)) live.set(id, { listeners: new Set(), log: [] });
    return live.get(id)!;
  };
  const findCircuit = (id: string) => store.circuits.find((c) => c.id === id);
  const pressed = new Map<string, string>(); // Schaltplan → Taster, solange sein Impuls läuft
  const values = (c: Circuit | undefined): Values => {
    if (!c) return { enabled: false, nodes: {}, edges: {} };
    const ids = new Set(JSON.stringify(c.nodes ?? []).match(/"[a-z0-9_]+\.[a-z0-9_]+"/g)?.map((s) => s.slice(1, -1)));
    const scenarioStates = Object.fromEntries([...ids].filter((id) => states[id]).map((id) => [id, { state: states[id].state, attributes: states[id].attributes }]));
    const now = Date.now();
    const press = pressed.get(c.id);
    try {
      const steps = call<{ nodes: Record<string, boolean>; edges: Record<string, boolean> }[]>("automaton_simulate", c, { start: now, end: now, states: scenarioStates, presses: press ? [{ t: now, node: press }] : [] }, env());
      const last = steps.at(-1);
      return { enabled: c.enabled !== false, nodes: last?.nodes ?? {}, edges: last?.edges ?? {}, errors: [] };
    } catch (err) {
      const { code, message } = apiError(err);
      return { enabled: c.enabled !== false, nodes: {}, edges: {}, errors: [{ circuit: c.id, node: null, code, message }] };
    }
  };
  function refreshCircuit(id: string) {
    const entry = liveEntry(id);
    if (!entry.listeners.size) return;
    const c = findCircuit(id);
    const next = values(c);
    if (JSON.stringify(next) === JSON.stringify(entry.values)) return;
    const changes = (c?.nodes ?? []).filter((n) => outputTypes.has(n.type) && entry.values?.nodes[n.id] !== undefined && entry.values.nodes[n.id] !== next.nodes[n.id]);
    const log = changes.map((n) => ({ t: Date.now(), kind: "change", node: n.id, value: next.nodes[n.id] }));
    entry.values = next;
    entry.log.push(...log);
    entry.listeners.forEach((cb) => cb(log.length ? { values: next, log } : { values: next }));
  }
  function refreshAutomaton() {
    for (const id of live.keys()) refreshCircuit(id);
  }

  // Schalter je Schaltplan wie switch.py; liefert, ob sich das Register geändert hat
  const switchId = (c: Circuit) => SWITCH + slug(c.id);
  const syncSwitches = (): boolean => {
    const r = store.registry;
    const ids = store.circuits.map(switchId);
    const known = r.entities.filter((e) => e.entity_id.startsWith(SWITCH)).map((e) => e.entity_id);
    r.entities = r.entities.filter((e) => !known.includes(e.entity_id) || ids.includes(e.entity_id));
    states = Object.fromEntries(Object.entries(states).filter(([id]) => !id.startsWith(SWITCH) || ids.includes(id)));
    for (const c of store.circuits) {
      const id = switchId(c);
      const attributes = { friendly_name: c.name, icon: "mdi:gate-and" };
      if (!known.includes(id)) {
        r.entities.push({ entity_id: id, name: String(c.name), device_id: null, area_id: null, labels: [], hidden: false, disabled: false, entity_category: null, platform: "multisite_panel" });
      }
      states[id] ??= makeState(id, "", attributes);
      setState(id, c.enabled === false ? "off" : "on", attributes);
    }
    return known.length !== ids.length || ids.some((id) => !known.includes(id));
  };
  const circuitsChanged = () => {
    const registry = syncSwitches();
    persist();
    publish(registry ? { ...registryParts(), states } : { states });
  };
  const setEnabled = (id: string, enabled: boolean) => {
    if (!findCircuit(id)) throw wsError("not_found", "Schaltplan nicht gefunden");
    store.circuits = store.circuits.map((c) => (c.id === id ? { ...c, enabled } : c));
    circuitsChanged(); // meldet zuerst die Werte, danach wie im Backend das Log
    const log = [{ t: Date.now(), kind: "enabled", value: enabled }];
    const entry = liveEntry(id);
    entry.log.push(...log);
    entry.listeners.forEach((cb) => cb({ log }));
  };
  const triggerButton = (id: string, node: unknown) => {
    const button = findCircuit(id)?.nodes?.find((n) => n.id === node && n.type === "button");
    if (!button) throw wsError("service_validation_error", `Im Schaltplan ${id} gibt es keinen Taster ${node}.`);
    pressed.set(id, button.id);
    refreshCircuit(id);
    setTimeout(() => {
      pressed.delete(id);
      refreshCircuit(id);
    }, Number(button.config?.duration_s ?? 0) * 1000);
  };
  const saveCircuit = (input: unknown): Circuit => {
    const circuit = call<Circuit>("automaton_normalize", input);
    const issues = call<Issue[]>("automaton_validate", circuit);
    if (issues.some((i) => i.level === "error")) throw coreError("invalid", `${issues.length} Hinweise im Schaltplan`, issues);
    const index = store.circuits.findIndex((c) => c.id === circuit.id);
    if (index < 0) store.circuits.push(circuit);
    else store.circuits[index] = circuit;
    circuitsChanged();
    return circuit;
  };

  const importConfig = (msg: Msg) => {
    const text = field<string>(msg, "text");
    let content: Record<string, unknown>;
    try {
      // shortcut: nur JSON (YAML bräuchte eine Bibliothek); JSON ist gültiges YAML, der Export liefert JSON
      content = JSON.parse(text);
    } catch (err) {
      throw wsError("invalid_format", `Die Vorschau liest nur JSON: ${(err as Error).message}`);
    }
    if (!content || typeof content !== "object" || Array.isArray(content)) throw wsError("invalid_format", "Erwartet wird ein Objekt mit Schlüsseln.");
    let issues: Issue[] = [];
    if (msg.source === "v04") {
      const result = call<Record<string, unknown>>("migrate_v04", content.config ?? content, store.registry);
      issues = (result.issues as Issue[]) ?? [];
      content = { ...result, automaton: [] };
    }
    const energy = call<EnergyConfig>("energy_normalize", content.energy ?? {});
    const sites = (content.sites ?? {}) as Partial<SitesConfig>;
    saveSites(msg.source === "v04" || !sites.dashboards ? { ...sites, dashboards: store.sites.dashboards } : sites);
    store.energy = energy;
    if (Array.isArray(content.plans)) store.plans = call<PlansConfig>("plans_normalize", { plans: content.plans }).plans;
    for (const circuit of (content.automaton as unknown[]) ?? []) {
      try {
        saveCircuit(circuit);
      } catch (err) {
        issues.push(...apiError(err).issues);
      }
    }
    configSaved();
    return { issues };
  };

  // --- HA-Register
  const entry = <T>(list: T[], match: (x: T) => boolean, what: string): T => {
    const found = list.find(match);
    if (!found) throw wsError("not_found", `${what} not found`);
    return found;
  };
  const assign = (target: object, msg: Msg, keys: string[]) => {
    for (const k of keys) if (k in msg) (target as Msg)[k] = msg[k] ?? null;
  };
  const uniqueName = (names: string[], name: string) => {
    if (names.some((n) => n.toLowerCase() === name.toLowerCase())) throw wsError("invalid_info", `The name ${name} is already in use`);
    return name;
  };
  const entityEntry = (e: demo.EntityEntry) => ({ ...e, id: e.entity_id, hidden_by: e.hidden ? "user" : null, disabled_by: e.disabled ? "user" : null });

  const handlers: Record<string, (msg: Msg) => unknown> = {
    [`${PREFIX}sites/save`]: (msg) => ({ config: saveSites(field(msg, "config")) }),
    [`${PREFIX}sites/diagnose`]: () => ({ issues: call("sites_diagnose", store.sites, store.registry) }),
    [`${PREFIX}diagnose`]: () => ({ issues: diagnose() }),
    [`${PREFIX}energy/save`]: (msg) => {
      store.energy = call<EnergyConfig>("energy_normalize", field(msg, "config"));
      configSaved();
      return { config: store.energy };
    },
    [`${PREFIX}plans/save`]: (msg) => {
      const config = call<PlansConfig>("plans_normalize", field(msg, "config"));
      store.plans = config.plans;
      configSaved();
      return { config };
    },
    [`${PREFIX}energy/balance`]: balance,
    [`${PREFIX}energy/ems_suggest`]: () => ({ suggestions: call("ems_suggest", emsEntities()), templates: call("heating_templates") }),
    [`${PREFIX}automaton/list`]: () => ({
      circuits: store.circuits.map((c) => ({ id: c.id, name: c.name, site: c.site, category: c.category, enabled: c.enabled, nodes: c.nodes?.length ?? 0 })),
      catalog: call("automaton_catalog"),
    }),
    [`${PREFIX}automaton/get`]: (msg) => {
      const circuit = findCircuit(field(msg, "circuit_id"));
      if (!circuit) throw wsError("not_found", "Schaltplan nicht gefunden");
      return { circuit, issues: call("automaton_validate", circuit) };
    },
    [`${PREFIX}automaton/save`]: (msg) => {
      const circuit = saveCircuit(field(msg, "circuit"));
      return { circuit, issues: call("automaton_validate", circuit) };
    },
    [`${PREFIX}automaton/set_enabled`]: (msg) => {
      setEnabled(field(msg, "circuit_id"), field(msg, "enabled"));
      return null;
    },
    [`${PREFIX}automaton/delete`]: (msg) => {
      const id = field<string>(msg, "circuit_id");
      store.circuits = store.circuits.filter((c) => c.id !== id);
      live.get(id)?.log.splice(0);
      circuitsChanged();
      return null;
    },
    // shortcut: format yaml liefert ebenfalls JSON (gültiges YAML), damit der Import es wieder liest
    [`${PREFIX}export`]: () => ({
      text: JSON.stringify({ version: core.version(), sites: store.sites, energy: store.energy, automaton: store.circuits, plans: store.plans }, null, 2),
    }),
    [`${PREFIX}import`]: importConfig,
    "lovelace/dashboards/list": () => store.dashboards.map((d) => ({ ...d, config: undefined })),
    "lovelace/dashboards/create": (msg) => {
      const url_path = field<string>(msg, "url_path");
      if (!url_path.includes("-")) throw wsError("invalid_format", "Url path needs to contain a hyphen (-)");
      if (store.dashboards.some((d) => d.url_path === url_path)) throw wsError("home_assistant_error", "url_already_exists");
      const made = { id: url_path.replaceAll("-", "_"), url_path, title: field<string>(msg, "title"), icon: msg.icon as string, mode: "storage" };
      store.dashboards.push(made);
      persist();
      return made;
    },
    "lovelace/dashboards/update": (msg) => {
      const d = entry(store.dashboards, (x) => x.id === field(msg, "dashboard_id"), "Dashboard");
      assign(d, msg, ["title", "icon"]);
      persist();
      return d;
    },
    "lovelace/dashboards/delete": (msg) => {
      store.dashboards = store.dashboards.filter((x) => x.id !== field(msg, "dashboard_id"));
      persist();
      return null;
    },
    "lovelace/config": (msg) => {
      const config = store.dashboards.find((d) => d.url_path === msg.url_path)?.config;
      if (!config) throw wsError("config_not_found", "No config found.");
      return config;
    },
    "lovelace/config/save": (msg) => {
      entry(store.dashboards, (x) => x.url_path === field(msg, "url_path"), "Dashboard").config = field(msg, "config");
      persist();
      return null;
    },
    "config/entity_registry/list": () => store.registry.entities.map(entityEntry),
    "config/entity_registry/update": (msg) => {
      const e = entry(store.registry.entities, (x) => x.entity_id === field(msg, "entity_id"), "Entity");
      if (msg.area_id && e.device_id && !e.name && !msg.name)
        throw wsError("invalid_info", "An entity without a name of its own cannot have an area of its own, set the area on its device instead"); // wie HA ab 2026.11
      assign(e, msg, ["area_id", "labels", "name"]);
      if ("hidden_by" in msg) e.hidden = msg.hidden_by != null;
      if ("disabled_by" in msg) e.disabled = msg.disabled_by != null;
      registryChanged();
      return { entity_entry: entityEntry(e) };
    },
    "config/device_registry/list": () => store.registry.devices,
    "config/device_registry/update": (msg) => {
      const d = entry(store.registry.devices, (x) => x.id === field(msg, "device_id"), "Device");
      assign(d, msg, ["area_id", "name_by_user", "labels"]);
      registryChanged();
      return d;
    },
    "config/area_registry/list": () => store.registry.areas,
    "config/area_registry/create": (msg) => {
      const areas = store.registry.areas;
      const name = uniqueName(areas.map((a) => a.name), field(msg, "name"));
      const area: demo.AreaEntry = { area_id: freeId(areas.map((a) => a.area_id), slug(name)), name, floor_id: null, icon: null, labels: [], aliases: [] };
      assign(area, msg, ["floor_id", "icon", "labels", "aliases"]);
      areas.push(area);
      setTimeout(registryChanged, 100); // wie HA: Die Antwort kommt vor der neuen Liste der Bereiche
      return area;
    },
    "config/area_registry/update": (msg) => {
      const area = entry(store.registry.areas, (a) => a.area_id === field(msg, "area_id"), "Area");
      assign(area, msg, ["name", "floor_id", "icon", "labels", "aliases"]);
      registryChanged();
      return area;
    },
    "config/floor_registry/list": () => store.registry.floors,
    "config/floor_registry/create": (msg) => {
      const floors = store.registry.floors;
      const name = uniqueName(floors.map((f) => f.name), field(msg, "name"));
      const floor: demo.FloorEntry = { floor_id: freeId(floors.map((f) => f.floor_id), slug(name)), name, level: null, icon: null, aliases: [] };
      assign(floor, msg, ["level", "icon", "aliases"]);
      floors.push(floor);
      registryChanged();
      return floor;
    },
    "config/label_registry/list": () => store.registry.labels,
    "config/label_registry/create": (msg) => {
      const labels = store.registry.labels;
      const name = uniqueName(labels.map((l) => l.name), field(msg, "name"));
      const label: demo.LabelEntry = { label_id: freeId(labels.map((l) => l.label_id), slug(name)), name, icon: null, color: null, description: null };
      assign(label, msg, ["icon", "color", "description"]);
      labels.push(label);
      persist();
      fire("label_registry_updated");
      return label;
    },
    "config/auth/list": () => demo.users,
  };

  const allowed = (type: string) => {
    if (ADMIN.has(type) && !admin) throw wsError("unauthorized", "Unauthorized");
  };
  const callWS = async <T>(msg: Msg): Promise<T> => {
    await delay(30);
    const type = String(msg.type);
    const handler = handlers[type];
    if (!handler) throw wsError("unknown_command", `Unknown command: ${type}`);
    allowed(type);
    try {
      return handler(msg) as T;
    } catch (err) {
      throw toWsError(err);
    }
  };

  const subscriptions: Record<string, (cb: Listener, msg: Msg) => () => void> = {
    [`${PREFIX}config/subscribe`]: (cb) => {
      configListeners.add(cb);
      setTimeout(() => cb(payload()), 0);
      return () => configListeners.delete(cb);
    },
    [`${PREFIX}automaton/subscribe`]: (cb, msg) => {
      const id = field<string>(msg, "circuit_id");
      const entry = liveEntry(id);
      entry.listeners.add(cb);
      entry.values = values(findCircuit(id));
      setTimeout(() => cb({ values: entry.values, log: entry.log }), 0);
      return () => entry.listeners.delete(cb);
    },
    subscribe_events: (cb, msg) => {
      const type = field<string>(msg, "event_type");
      const listeners = busListeners.get(type) ?? new Set<Listener>();
      busListeners.set(type, listeners.add(cb));
      return () => listeners.delete(cb);
    },
  };
  const subscribeMessage = async <T>(callback: (msg: T) => void, msg: Msg): Promise<() => void> => {
    await delay(30);
    const type = String(msg.type);
    const subscribe = subscriptions[type];
    if (!subscribe) throw wsError("unknown_command", `Unknown command: ${type}`);
    allowed(type);
    try {
      return subscribe(callback as Listener, msg);
    } catch (err) {
      throw toWsError(err);
    }
  };

  // --- Dienste: Schalten ändert Zustände und löst die Abonnenten aus
  const callService = async (domain: string, service: string, data: Msg = {}, target: Msg = {}) => {
    await delay(100);
    if (domain === "multisite_panel" && service === "automaton_trigger_button") triggerButton(String(data.circuit), data.node);
    const ids = [data.entity_id, target.entity_id].flat().filter((id): id is string => typeof id === "string" && !!states[id]);
    for (const id of ids) {
      const st = states[id];
      const d = id.split(".")[0];
      if (!SWITCHABLE.includes(d) || (domain !== "homeassistant" && domain !== d)) continue;
      const cover = d === "cover";
      const isOn = cover ? st.state !== "closed" : st.state === "on";
      if (service === "set_cover_position") {
        setState(id, Number(data.position) > 0 ? "open" : "closed", { current_position: Number(data.position) });
        continue;
      }
      const on = ({ toggle: !isOn, turn_on: true, open_cover: true, turn_off: false, close_cover: false } as Record<string, boolean>)[service];
      if (on === undefined) continue;
      const circuit = store.circuits.find((c) => switchId(c) === id);
      if (circuit) {
        setEnabled(circuit.id, on);
        continue;
      }
      const attributes: Msg = {};
      if (d === "light") {
        const pct = data.brightness_pct === undefined ? undefined : Math.round(Number(data.brightness_pct) * 2.55);
        attributes.brightness = on ? (data.brightness ?? pct ?? st.attributes.brightness ?? 255) : null;
        attributes.color_mode = on ? "brightness" : null;
      }
      if (cover && "current_position" in st.attributes) attributes.current_position = on ? 100 : 0;
      setState(id, cover ? (on ? "open" : "closed") : on ? "on" : "off", attributes);
    }
    publish({ states });
    return { context: { id: "dev", parent_id: null, user_id: hass.user.id }, response: null };
  };

  const formatEntityState = (stateObj: HassEntityState, state?: string) => {
    const value = state ?? stateObj.state;
    const unit = stateObj.attributes.unit_of_measurement;
    const number = value.trim() === "" ? NaN : Number(value);
    if (!Number.isNaN(number)) return `${new Intl.NumberFormat(lang).format(number)}${unit ? ` ${unit}` : ""}`;
    return stateText(hass, value) ?? value;
  };

  if (!localStorage.getItem(KEY)) syncSiteLabels(); // wie nach dem ersten Speichern
  syncSwitches();
  hass = {
    ...registryParts(),
    states,
    user: admin ? { id: "dev-admin", name: "Admin", is_admin: true, is_owner: true } : { id: "dev-gast", name: "Gast", is_admin: false, is_owner: false },
    language: lang,
    locale: { language: lang, number_format: "language", time_format: "language", date_format: "language", first_weekday: "language", time_zone: "local" },
    config: {
      time_zone: "Europe/Berlin", latitude: 48.14, longitude: 11.58, elevation: 520, location_name: "Demo", version: "2026.12.2",
      currency: "EUR", country: "DE", unit_system: { length: "km", mass: "kg", temperature: "°C", volume: "L" }, components: ["multisite_panel"],
    },
    themes: { darkMode: dark, theme: "default", themes: {} },
    selectedTheme: null,
    panels: {},
    connection: { subscribeMessage, addEventListener: () => {}, removeEventListener: () => {} },
    callWS,
    callService,
    localize: () => "",
    formatEntityName: (stateObj: HassEntityState, name?: unknown) => (typeof name === "string" ? name : String(stateObj.attributes.friendly_name ?? stateObj.entity_id)),
    formatEntityState,
    hassUrl: (path = "") => path,
    fetchWithAuth: (path, init) => fetch(path, { ...init, headers: { ...init?.headers, authorization: `Bearer ${hass.auth.accessToken}` } }),
    auth: { accessToken: admin ? "dev-admin" : "dev-gast", expired: false, refreshAccessToken: async () => {} },
  };

  // Änderungen aus einem anderen Tab (z. B. Einrichtung neben dem Dashboard) übernehmen
  globalThis.addEventListener?.("storage", (event) => {
    if (event.key !== KEY) return;
    store = loadStore();
    syncSwitches();
    configListeners.forEach((cb) => cb(payload()));
    publish({ ...registryParts(), states });
    fire("label_registry_updated");
  });
  if (ticking) {
    // Leistung schwankt leicht, Zähler laufen weiter: Flussbilder und Karten bleiben lebendig
    setInterval(() => {
      for (const id of demo.fluctuating) {
        const st = states[id];
        const kw = st.attributes.unit_of_measurement === "kW";
        const next = Math.max(0, Number(st.state) * (0.95 + Math.random() * 0.1));
        setState(id, kw ? next.toFixed(2) : String(Math.round(next)));
      }
      for (const st of Object.values(states)) {
        if (st.attributes.state_class === "total_increasing") setState(st.entity_id, (Number(st.state) + 0.01).toFixed(2));
      }
      publish({ states });
    }, 3000);
  }
  return hass;
}
