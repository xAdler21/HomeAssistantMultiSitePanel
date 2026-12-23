// Heizungsschema: Vorlage (heating_templates, Rust) + Zuordnung → Abschnitte; Zustände deuten (Tests in model.test.ts).
import type { EnergyConfig, HomeAssistant } from "../../shared/types.ts";
import { numeric } from "../energy-flow/units.ts";

export interface ValueDef {
  key: string;
  label: { de: string; en: string };
  domains: string[];
  unit: string | null;
}
export interface Template {
  name: { de: string; en: string };
  values: ValueDef[];
  circuit_values: ValueDef[];
  free_values: boolean;
}
export type HeatingSystem = EnergyConfig["heating_systems"][number];

export interface Item {
  key: string;
  label: string;
  entity: string;
}
export interface Schema {
  boiler: Item[];
  dhw: Item[];
  /** zweiter Wärmeerzeuger, z. B. Kachelofen am AWE-Modul */
  source: Item[];
  outdoor?: Item;
  /** frei benannte Werte (Vorlage mit free_values) */
  free: Item[];
  circuits: { name: string; items: Item[] }[];
}

/** Vorlage ohne bekannte Werte: alles aus der Zuordnung erscheint frei benannt. */
const FALLBACK: Template = { name: { de: "", en: "" }, values: [], circuit_values: [], free_values: true };

const label = (def: ValueDef, lang: string) => (lang.startsWith("en") ? def.label.en : def.label.de);

function items(defs: ValueDef[], mapping: Record<string, string>, lang: string): Item[] {
  return defs.filter((d) => mapping[d.key]).map((d) => ({ key: d.key, label: label(d, lang), entity: mapping[d.key] }));
}

/** Abschnitte in der Reihenfolge der Vorlage, nur zugeordnete Werte. */
export function schema(system: HeatingSystem, template: Template | undefined, lang: string): Schema {
  const t = template ?? FALLBACK;
  const mapping = system.mapping ?? {};
  const known = items(t.values, mapping, lang);
  const keys = new Set(t.values.map((d) => d.key));
  return {
    boiler: known.filter((i) => i.key.startsWith("boiler.")),
    dhw: known.filter((i) => i.key.startsWith("dhw.")),
    source: known.filter((i) => i.key.startsWith("source.")),
    outdoor: known.find((i) => i.key === "outdoor.temp"),
    free: t.free_values ? Object.entries(mapping).filter(([k, e]) => !keys.has(k) && e).map(([k, e]) => ({ key: k, label: k, entity: e })) : [],
    circuits: (system.circuits ?? []).map((c, i) => ({ name: c.name || `HK${i + 1}`, items: items(t.circuit_values, c.mapping ?? {}, lang) })),
  };
}

const ACTIVE = new Set(["on", "true", "heat", "heating", "running", "open"]);

/** Pumpe/Brenner an: on (binary_sensor, switch), sonst eine Zahl > 0 (z. B. Pumpenleistung in %). */
export function isActive(state: string | undefined): boolean {
  if (state === undefined) return false;
  if (ACTIVE.has(state.toLowerCase())) return true;
  return (numeric(state) ?? 0) > 0;
}

export type Tone = "hot" | "warm" | "cold" | "idle";

/** Farbe eines Rohrs nach Temperatur (°C): ab 45 heiß, ab 30 warm, darunter kalt, ohne Wert grau. */
export function tone(temp: number | null): Tone {
  if (temp === null) return "idle";
  return temp >= 45 ? "hot" : temp >= 30 ? "warm" : "cold";
}

const domain = (entity: string) => entity.split(".")[0];
/** Lässt sich damit etwas verstellen? Nur Messwerte bleiben auch gesperrt antippbar. */
export const controllable = (entity: string): boolean => !["sensor", "binary_sensor"].includes(domain(entity));
/** direkt schaltbar, alles andere öffnet den Dialog von HA */
export const toggles = (entity: string): boolean => ["switch", "input_boolean"].includes(domain(entity));

/** Alle zugeordneten Entitäten einer Anlage */
export const mapped = (system: HeatingSystem): string[] =>
  [...new Set([...Object.values(system.mapping ?? {}), ...(system.circuits ?? []).flatMap((c) => Object.values(c.mapping ?? {}))].filter(Boolean))];

/**
 * Alles, was EMS-ESP zu dieser Anlage meldet: die sichtbaren Entitäten aller Geräte am selben Gateway (via_device).
 * Maßgeblich ist das Gateway der meisten zugeordneten Werte, damit ein fremder Fühler nicht dessen Zentrale mitbringt.
 */
export function emsEntities(hass: Pick<HomeAssistant, "states" | "entities" | "devices">, system: HeatingSystem): string[] {
  if (system.template !== "ems_esp") return [];
  const count = new Map<string, number>();
  for (const id of mapped(system)) {
    const device = hass.entities[id]?.device_id;
    const hub = device && (hass.devices[device]?.via_device_id ?? device);
    if (hub) count.set(hub, (count.get(hub) ?? 0) + 1);
  }
  const [hub] = [...count].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!hub) return [];
  // ohne via_device (ältere Einrichtung): die Geräte der zugeordneten Werte selbst
  const own = (device: string) => hass.devices[device]?.via_device_id === hub || (device === hub && !Object.values(hass.devices).some((d) => d.via_device_id === hub));
  return Object.values(hass.entities)
    .filter((e) => e.device_id && !e.hidden && hass.states[e.entity_id] && own(e.device_id))
    .map((e) => e.entity_id);
}

/** Wozu ein EMS-ESP-Wert gehört; null = sonstiges Gerät */
export function emsPart(entity: string): `hc${number}` | "dhw" | "source" | "boiler" | null {
  const id = entity.split(".")[1] ?? "";
  const hc = /(?:^|_)hc(\d+)_/.exec(id);
  if (hc) return `hc${Number(hc[1])}`;
  if (/(?:^|_)(?:(?:dhw|wwc)\d*_|boiler_ww)/.test(id)) return "dhw";
  if (/(?:^|_)(?:heatsource|ahs\d+)_/.test(id)) return "source";
  return /(?:^|_)boiler_/.test(id) ? "boiler" : null;
}

/** „dhw circulation active“ → „Circulation active“: Der Abschnitt sagt schon, wozu der Wert gehört. */
export function valueName(name: string): string {
  const short = name.replace(/^(?:dhw|hc|hk|ahs|wwc)\d*\s+(?=\S)/i, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
}
