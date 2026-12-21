// Reine Logik der Heizanlagen (ohne DOM): Werte-Filter der Vorlagen, frei benannte Werte, Übernahme eines EMS-Vorschlags.
// Vorlagen und Vorschläge kommen aus dem Rust-Kern (heating_templates, ems_suggest; docs/energie.md „Heizung“).
import type { EnergyConfig, HassEntityState } from "../../../shared/types.ts";

export type HeatingSystem = EnergyConfig["heating_systems"][number];
export type HeatingCircuit = HeatingSystem["circuits"][number];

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

export type Templates = Record<string, Template>;

export interface Suggestion {
  mapping: Record<string, string>;
  circuits: { name: string; mapping: Record<string, string> }[];
  score: number;
}

const unitKey = (u: string) => u.replace("°", "").trim();

/** Passt die Entität zum Wert der Vorlage: Domain und, wenn beide bekannt sind, die Einheit (°C = C) wie ems_suggest. */
export function valueMatches(entityId: string, state: Pick<HassEntityState, "attributes"> | undefined, def: Pick<ValueDef, "domains" | "unit">): boolean {
  if (!def.domains.includes(entityId.split(".")[0])) return false;
  const unit = state?.attributes.unit_of_measurement;
  return !def.unit || typeof unit !== "string" || !unit || unitKey(unit) === unitKey(def.unit);
}

/** Schlüssel der Zuordnung, die die Vorlage nicht kennt: frei benannte Werte (generic) oder Reste nach Vorlagenwechsel. */
export const freeKeys = (mapping: Record<string, string>, defs: readonly ValueDef[]): string[] => Object.keys(mapping).filter((k) => !defs.some((d) => d.key === k));

/** Zuordnung ändern; leere Entität entfernt den Schlüssel (der Kern speichert keine leeren Werte). */
export function setMapping(mapping: Record<string, string>, key: string, entity: string): Record<string, string> {
  const next = { ...mapping };
  if (entity) next[key] = entity;
  else delete next[key];
  return next;
}

/**
 * Übernimmt einen Vorschlag in eine Anlage: Vorlage ems_esp, gefundene Werte überschreiben, übrige bleiben.
 * Ein Heizkreis des Vorschlags („HK2“) geht in den vorhandenen gleichen Namens bzw. mit diesem Namen am Anfang
 * („HK2 Fußboden“), sonst kommt er neu dazu.
 */
export function applySuggestion(system: HeatingSystem, s: Suggestion): HeatingSystem {
  const circuits = [...system.circuits];
  for (const c of s.circuits) {
    const k = circuits.findIndex((x) => x.name === c.name || x.name.startsWith(`${c.name} `));
    if (k >= 0) circuits[k] = { ...circuits[k], mapping: { ...circuits[k].mapping, ...c.mapping } };
    else circuits.push({ name: c.name, mapping: { ...c.mapping } });
  }
  return { ...system, template: "ems_esp", mapping: { ...system.mapping, ...s.mapping }, circuits };
}

/** Neue Anlage; Kessel = erster Kessel-Knoten ohne Anlage (sonst leer, die Prüfung meldet es). */
export function newSystem(cfg: EnergyConfig, id: string, name: string): HeatingSystem {
  const used = new Set(cfg.heating_systems.map((h) => h.node));
  const boilers = cfg.nodes.filter((n) => n.kind === "boiler");
  const node = (boilers.find((n) => !used.has(n.id)) ?? boilers[0])?.id ?? "";
  return { id, name, node, template: "generic", mapping: {}, circuits: [] };
}
