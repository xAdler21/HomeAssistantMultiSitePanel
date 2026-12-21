// Einheiten der Energie-Karten: Leistung in W für energy_flow, Anzeige W/kW/MW und Wh/kWh/MWh bzw. m³ (Tests in units.test.ts).
import type { EnergyNode, HassEntityState } from "../../shared/types.ts";

/** Faktor nach W je Einheit (HA UnitOfPower). */
const POWER: Record<string, number> = { mW: 0.001, W: 1, kW: 1e3, MW: 1e6, GW: 1e9, "BTU/h": 0.29307107 };
/** Volumeneinheiten: der Recorder rechnet sie für die Bilanz in m³ um (energy.py UNITS). */
const VOLUME = new Set(["m³", "L", "mL", "ft³", "CCF", "MCF", "gal", "fl. oz."]);

/** Zahl eines Zustands; null bei unavailable, unknown, leer oder Text. */
export function numeric(state: string | undefined): number | null {
  if (state === undefined || state.trim() === "") return null;
  const value = Number(state);
  return Number.isFinite(value) ? value : null;
}

/** Leistung eines Sensors in W (ohne Einheit: W); null ohne Zahl oder bei unbekannter Einheit. */
export function toWatts(s: Pick<HassEntityState, "state" | "attributes"> | undefined): number | null {
  const value = numeric(s?.state);
  if (value === null) return null;
  const unit = s!.attributes.unit_of_measurement;
  const factor = unit === undefined || unit === null || unit === "" ? 1 : POWER[String(unit)];
  return factor === undefined ? null : value * factor;
}

/** Leistungssensoren der Knoten eines Mediums (Rest und Bilanz rechnen über das ganze Medium). */
export function powerSensors(nodes: EnergyNode[], medium: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const n of nodes) if (n.medium === medium && n.sensors?.power) result[n.id] = n.sensors.power;
  return result;
}

/** Eingabe `values` für energy_flow: rohe Leistung in W je Knoten, power_invert dreht erst der Kern. */
export function powerValues(sensors: Record<string, string>, states: Record<string, HassEntityState>): Record<string, number | null> {
  return Object.fromEntries(Object.entries(sensors).map(([id, entity]) => [id, toWatts(states[entity])]));
}

/** Hat sich einer der Sensoren geändert? HA ersetzt das Zustandsobjekt bei jeder Änderung. */
export const sensorsChanged = (sensors: Record<string, string>, before: Record<string, unknown> | undefined, after: Record<string, unknown>): boolean =>
  !before || Object.values(sensors).some((id) => before[id] !== after[id]);

const number = (lang: string, value: number, digits: number) =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);

/** 850 W, 2,35 kW, 12,4 kW, 1,25 MW */
export function formatPower(watts: number, lang: string): string {
  const abs = Math.abs(watts);
  if (abs < 1000) return `${number(lang, Math.round(watts), 0)} W`;
  if (abs < 10_000) return `${number(lang, watts / 1e3, 2)} kW`;
  if (abs < 1e6) return `${number(lang, watts / 1e3, 1)} kW`;
  return `${number(lang, watts / 1e6, 2)} MW`;
}

/** Einheit der Bilanzsummen eines Knotens: m³ bei Volumen-Zählern (Gas, Wasser), sonst kWh. */
export function balanceUnit(node: EnergyNode | undefined, states: Record<string, HassEntityState>): "kWh" | "m³" {
  const id = node?.sensors.energy_in || node?.sensors.energy_out;
  return VOLUME.has(String((id && states[id]?.attributes.unit_of_measurement) ?? "")) ? "m³" : "kWh";
}

/** 350 Wh, 12,3 kWh, 1.234 kWh, 12,3 MWh; m³ mit 2/1/0 Nachkommastellen. */
export function formatEnergy(value: number, unit: "kWh" | "m³", lang: string): string {
  const abs = Math.abs(value);
  if (unit === "m³") return `${number(lang, value, abs < 10 ? 2 : abs < 100 ? 1 : 0)} m³`;
  if (abs < 1) return `${number(lang, value * 1e3, 0)} Wh`;
  if (abs < 100) return `${number(lang, value, 1)} kWh`;
  if (abs < 10_000) return `${number(lang, value, 0)} kWh`;
  return `${number(lang, value / 1e3, 1)} MWh`;
}

/** Sprache für Intl aus hass (wie i18n.t). */
export const langOf = (hass: { locale?: { language: string }; language?: string } | undefined): string => hass?.locale?.language ?? hass?.language ?? "de";
