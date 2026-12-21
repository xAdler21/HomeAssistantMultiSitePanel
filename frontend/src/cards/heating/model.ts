// Heizungsschema: Vorlage (heating_templates, Rust) + Zuordnung → Abschnitte; Zustände deuten (Tests in model.test.ts).
import type { EnergyConfig } from "../../shared/types.ts";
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
