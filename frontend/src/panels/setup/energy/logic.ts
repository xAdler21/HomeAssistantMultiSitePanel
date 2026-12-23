// Reine Logik des Energie-Editors (ohne DOM): Umbenennen und Löschen von Knoten, Kanten, Hinweise je Feld,
// Sensor-Filter, Entwurf im Browser. Prüfen und Layout macht der Rust-Kern (WASM), nicht dieses Modul.
import type { EnergyConfig, EnergyNode, HassEntityState, Issue, Medium } from "../../../shared/types.ts";
import { same } from "../logic.ts";

export const MEDIA: readonly Medium[] = ["electricity", "heat", "gas", "oil", "wood", "water"];
export const KINDS = ["grid", "pv", "battery", "meter", "distribution", "building", "consumer", "generator", "boiler", "heating_circuit", "dhw", "fuel_store", "group"] as const;
export const MEASUREMENTS = ["full", "partial", "estimated", "none", "planned"] as const;
export const SENSOR_KEYS = ["power", "energy_in", "energy_out", "soc"] as const;
export type SensorKey = (typeof SENSOR_KEYS)[number];

export const MEDIUM_ICONS: Record<Medium, string> = {
  electricity: "mdi:lightning-bolt",
  heat: "mdi:fire",
  gas: "mdi:meter-gas",
  oil: "mdi:barrel",
  wood: "mdi:pine-tree",
  water: "mdi:water",
};

export const KIND_ICONS: Record<string, string> = {
  grid: "mdi:transmission-tower",
  pv: "mdi:solar-power-variant",
  battery: "mdi:home-battery",
  meter: "mdi:meter-electric",
  distribution: "mdi:source-branch",
  building: "mdi:home-city",
  consumer: "mdi:power-plug",
  generator: "mdi:engine",
  boiler: "mdi:water-boiler",
  heating_circuit: "mdi:heating-coil",
  dhw: "mdi:water-thermometer",
  fuel_store: "mdi:storage-tank",
  group: "mdi:select-group",
};

/** Reiter des Whiteboards; Heizung zeigt die Wärme samt Brennstoffen */
export const TABS = {
  electricity: { icon: "mdi:lightning-bolt", media: ["electricity"] },
  heating: { icon: "mdi:fire", media: ["heat", "gas", "oil", "wood"] },
  water: { icon: "mdi:water", media: ["water"] },
} as const satisfies Record<string, { icon: string; media: readonly Medium[] }>;
export type Tab = keyof typeof TABS;
export const tabOf = (medium: Medium): Tab => (Object.keys(TABS) as Tab[]).find((t) => (TABS[t].media as readonly Medium[]).includes(medium)) ?? "electricity";

/** Bausteine je Reiter: Textschlüssel → Art und Medium */
export const PARTS: Record<Tab, readonly (readonly [key: "grid" | "meter" | "pv" | "battery" | "distribution" | "consumer" | "gas_meter" | "oil_tank" | "wood_store" | "boiler" | "heating_circuit" | "dhw" | "water_mains" | "well", kind: string, medium: Medium])[]> = {
  electricity: [
    ["grid", "grid", "electricity"], ["meter", "meter", "electricity"], ["pv", "pv", "electricity"],
    ["battery", "battery", "electricity"], ["distribution", "distribution", "electricity"], ["consumer", "consumer", "electricity"],
  ],
  heating: [
    ["gas_meter", "meter", "gas"], ["oil_tank", "fuel_store", "oil"], ["wood_store", "fuel_store", "wood"], ["boiler", "boiler", "heat"],
    ["heating_circuit", "heating_circuit", "heat"], ["dhw", "dhw", "heat"], ["distribution", "distribution", "heat"],
  ],
  water: [
    ["water_mains", "grid", "water"], ["well", "generator", "water"], ["meter", "meter", "water"],
    ["distribution", "distribution", "water"], ["consumer", "consumer", "water"],
  ],
};

/** Arten, die auf einem Reiter Sinn ergeben */
export const kindsOf = (tab: Tab): string[] => KINDS.filter((k) => k === "building" || k === "group" || (tab === "electricity" && k === "generator") || PARTS[tab].some(([, kind]) => kind === k));

/** Wer etwas erzeugt, hat einen Zähler für das Erzeugte und keinen für Verbrauch */
export const produces = (kind: string): boolean => kind === "pv" || kind === "generator" || kind === "boiler";

/** Sensoren, die zu Art und Medium passen: Einspeisung gibt es nur bei Strom. Eingetragenes bleibt sichtbar. */
export function sensorKeys({ kind, medium, sensors }: Pick<EnergyNode, "kind" | "medium" | "sensors">): SensorKey[] {
  const fits: Record<SensorKey, boolean> = {
    power: true,
    energy_in: !produces(kind),
    energy_out: produces(kind) || (medium === "electricity" && kind !== "consumer"),
    soc: kind === "battery",
  };
  return SENSOR_KEYS.filter((k) => fits[k] || sensors[k]);
}

/** Sensoren ändern; „Messung“ folgt: mit dem ersten Sensor „vollständig“, ohne Sensoren wieder „ohne Messung“. */
export function withSensors(node: EnergyNode, patch: Partial<EnergyNode["sensors"]>): Partial<EnergyNode> {
  const sensors = { ...node.sensors, ...patch };
  const [had, has] = [node.sensors, sensors].map((s) => SENSOR_KEYS.some((k) => s[k]));
  const { measurement } = node;
  return { sensors, measurement: !had && has && measurement === "none" ? "full" : had && !has && measurement === "full" ? "none" : measurement };
}

/** Wovon ein Knoten versorgt werden kann: vom selben Reiter, ein Kessel auch von Strom (Heizstab, Wärmepumpe). */
export const suppliers = (cfg: EnergyConfig, node: EnergyNode): EnergyNode[] => {
  const parents = parentsOf(cfg, node.id);
  const fits = (n: EnergyNode) => tabOf(n.medium) === tabOf(node.medium) || (node.kind === "boiler" && n.medium === "electricity");
  return cfg.nodes.filter((n) => n.id !== node.id && (fits(n) || parents.includes(n.id)));
};

export const emptyEnergy = (): EnergyConfig => ({ nodes: [], edges: [], heating_systems: [] });

/** Neuer Knoten in der Form, die energy_normalize liefert (sonst gälte er nach dem Speichern als geändert). */
export const newNode = (id: string, name: string, medium: Medium): EnergyNode => ({
  id,
  medium,
  kind: "consumer",
  name,
  site: null,
  floor: null,
  measurement: "none",
  note: null,
  sensors: { power: null, power_invert: false, energy_in: null, energy_out: null, soc: null },
  position: null,
  review: false,
});

const unique = (cfg: EnergyConfig, index: number, id: string) => !cfg.nodes.some((n, k) => k !== index && n.id === id);

/**
 * Neue ID für den Knoten `index`; Kanten und `heating_systems[].node` ziehen mit. `null`, wenn die ID schon ein
 * anderer Knoten hat (sonst ließen sich die Kanten danach nicht mehr auseinanderhalten). War die alte ID doppelt,
 * bleiben Kanten und Heizanlagen beim anderen Knoten.
 */
export function renameNode(cfg: EnergyConfig, index: number, next: string): EnergyConfig | null {
  const old = cfg.nodes[index]?.id;
  if (old === undefined || !unique(cfg, index, next)) return null;
  if (old === next) return cfg;
  const move = unique(cfg, index, old);
  const id = (v: string) => (move && v === old ? next : v);
  return {
    ...cfg,
    nodes: cfg.nodes.map((n, k) => (k === index ? { ...n, id: next } : n)),
    edges: cfg.edges.map((e) => (id(e.from) !== e.from || id(e.to) !== e.to ? { ...e, from: id(e.from), to: id(e.to) } : e)),
    heating_systems: cfg.heating_systems.map((h) => (id(h.node) !== h.node ? { ...h, node: id(h.node) } : h)),
  };
}

/** Entfernt den Knoten und seine Kanten (nur bei eindeutiger ID). Was eine Gruppe versorgt, versorgt danach ihre Mitglieder ohne eigene Leitung. Heizanlagen bleiben; die Prüfung meldet den fehlenden Kessel. */
export function removeNode(cfg: EnergyConfig, index: number): EnergyConfig {
  const id = cfg.nodes[index]?.id;
  if (id === undefined) return cfg;
  const drop = unique(cfg, index, id);
  if (drop && cfg.nodes[index].kind === "group") {
    const parents = parentsOf(cfg, id);
    const wired = (child: string) => parentsOf(cfg, child).some((p) => cfg.nodes.some((n) => n.id === p && n.kind !== "group"));
    cfg = childrenOf(cfg, id).filter((child) => !wired(child)).reduce((c, child) => setParents(c, child, [...parentsOf(c, child), ...parents]), cfg);
  }
  return { ...cfg, nodes: cfg.nodes.filter((_, k) => k !== index), edges: drop ? cfg.edges.filter((e) => e.from !== id && e.to !== id) : cfg.edges };
}

/** Aus den Dashboards ausblenden oder wieder zeigen; ein Rahmen nimmt seine Mitglieder mit. */
export function setHidden(cfg: EnergyConfig, id: string, hidden: boolean): EnergyConfig {
  const frame = cfg.nodes.some((n) => n.id === id && n.kind === "group");
  const all = new Set([id, ...(frame ? childrenOf(cfg, id) : [])]);
  // undefined: Der Kern speichert nur „ausgeblendet“
  return { ...cfg, nodes: cfg.nodes.map((n) => (all.has(n.id) ? { ...n, hidden: hidden || undefined } : n)) };
}

export const parentsOf = (cfg: EnergyConfig, id: string): string[] => [...new Set(cfg.edges.filter((e) => e.to === id).map((e) => e.from))];
export const childrenOf = (cfg: EnergyConfig, id: string): string[] => [...new Set(cfg.edges.filter((e) => e.from === id).map((e) => e.to))];

/** Setzt die Eltern von `id`; vorhandene Kanten behalten ihre zusätzlichen Schlüssel, neue kommen ans Ende. */
export function setParents(cfg: EnergyConfig, id: string, parents: readonly string[]): EnergyConfig {
  const kept = cfg.edges.filter((e) => e.to !== id || parents.includes(e.from));
  const added = parents.filter((from) => !kept.some((e) => e.to === id && e.from === from)).map((from) => ({ from, to: id }));
  return { ...cfg, edges: [...kept, ...added] };
}

// --- Hinweise an den Feldern ----------------------------------------------------------------------

const NODE_FIELDS = /^(id|name|medium|kind|site|floor|measurement|note|sensors\.(power|energy_in|energy_out|soc)|parents)$/;

/**
 * Feld eines Hinweises im Knoten-Formular: `nodes[i].<feld>`; Kanten (`edges[j]…`) und Zyklen (`edges` mit `node`)
 * gehören zu den Eltern des Ziel- bzw. genannten Knotens. Sonst `null` (Liste oben). Heizanlagen: `null`.
 */
export function nodeIssue(cfg: EnergyConfig, issue: Issue): { index: number; field: string } | null {
  const node = /^nodes\[(\d+)\]\.(.+)$/.exec(issue.path);
  if (node) {
    const index = Number(node[1]);
    return index < cfg.nodes.length && NODE_FIELDS.test(node[2]) ? { index, field: node[2] } : null;
  }
  const edge = /^edges\[(\d+)\](\.(from|to))?$/.exec(issue.path);
  const target = edge ? cfg.edges[Number(edge[1])]?.to : issue.path === "edges" ? issue.node : undefined;
  const index = target == null ? -1 : cfg.nodes.findIndex((n) => n.id === target);
  return index >= 0 ? { index, field: "parents" } : null;
}

export const isHeatingIssue = (issue: Issue): boolean => issue.path.startsWith("heating_systems");

// --- Sensor-Filter --------------------------------------------------------------------------------

const ENERGY_UNITS = ["Wh", "kWh", "MWh", "GJ"];
const FUEL_UNITS = ["L", "m³", "kg", "t", "rm"];

/** Passt die Entität zum Sensor-Feld (nach device_class oder Einheit)? Nur sensor und input_number (Eingabe-Helfer). */
export function sensorMatches(entityId: string, state: Pick<HassEntityState, "attributes"> | undefined, key: SensorKey, medium: Medium): boolean {
  if (!/^(sensor|input_number)\./.test(entityId)) return false;
  const dc = state?.attributes.device_class;
  const unit = String(state?.attributes.unit_of_measurement ?? "");
  const fluid = medium === "gas" || medium === "water";
  switch (key) {
    case "power":
      return dc === "power" || ["W", "kW", "MW"].includes(unit) || (fluid && dc === "volume_flow_rate");
    case "soc":
      return dc === "battery" || (!dc && unit === "%");
    default: // energy_in, energy_out
      return (
        dc === "energy" ||
        ENERGY_UNITS.includes(unit) ||
        (medium === "gas" && dc === "gas") ||
        (medium === "water" && dc === "water") ||
        ((medium === "oil" || medium === "wood") && (FUEL_UNITS.includes(unit) || dc === "volume" || dc === "volume_storage" || dc === "weight"))
      );
  }
}

// --- Entwurf im Browser (je Benutzer) -------------------------------------------------------------

export interface StoredEnergyDraft {
  draft: EnergyConfig;
  /** gespeicherter Stand, von dem der Entwurf ausgeht */
  base: EnergyConfig;
  at: number;
}

export const energyDraftKey = (userId: string) => `multisite-setup-energy-draft:${userId}`;

export function readEnergyDraft(storage: Pick<Storage, "getItem">, userId: string): StoredEnergyDraft | null {
  try {
    const value = JSON.parse(storage.getItem(energyDraftKey(userId)) ?? "null") as StoredEnergyDraft | null;
    const d = value?.draft as Partial<EnergyConfig> | undefined;
    return d && Array.isArray(d.nodes) && Array.isArray(d.edges) && Array.isArray(d.heating_systems) && typeof value?.at === "number" ? value : null;
  } catch {
    return null; // kaputter Eintrag: wie kein Entwurf
  }
}

/** Speichert den Entwurf, solange er vom gespeicherten Stand abweicht; sonst wird er entfernt. */
export function writeEnergyDraft(storage: Pick<Storage, "setItem" | "removeItem">, userId: string, draft: EnergyConfig, saved: EnergyConfig, now = Date.now()): void {
  try {
    if (same(draft, saved)) storage.removeItem(energyDraftKey(userId));
    else storage.setItem(energyDraftKey(userId), JSON.stringify({ draft, base: saved, at: now }));
  } catch {
    // Speicher voll oder gesperrt: der Entwurf bleibt nur bis zum Neuladen erhalten
  }
}
