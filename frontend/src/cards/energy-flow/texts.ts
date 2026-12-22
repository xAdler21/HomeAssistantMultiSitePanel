// Texte der Energie-Karten (Fluss, gemeinsame Teile, Editor); lazy mit den Karten geladen.
import { addTexts, t, type TextKey } from "../../shared/i18n.ts";
import type { HomeAssistant } from "../../shared/types.ts";

const de = {
  "energy.medium.electricity": "Strom",
  "energy.medium.heat": "Wärme",
  "energy.medium.gas": "Gas",
  "energy.medium.oil": "Öl",
  "energy.medium.wood": "Holz",
  "energy.medium.water": "Wasser",
  "energy.no_config": "Multi-Site-Konfiguration nicht geladen",
  "energy.error": "Energie-Topologie fehlerhaft",
  "energy.empty": "Keine Energie-Knoten für diese Auswahl. Die Topologie wird in der Einrichtung unter „Energie“ angelegt.",
  "energy.site_missing": "Standort „{id}“ nicht gefunden",
  "energy.status.none": "nicht gemessen",
  "energy.status.planned": "geplant",
  "energy.status.unavailable": "nicht verfügbar",
  "energy.status.partial": "teilweise",
  "energy.status.estimated": "geschätzt",
  "energy.no_power_sensor": "kein Leistungssensor",
  "energy.untracked": "nicht erfasst",
  "energy.unmeasured": "Ohne Messwert: {names}",
  "energy.root_missing": "Startknoten „{id}“ gibt es im Medium {medium} nicht.",
  "energy.editor.medium": "Medium",
  "energy.editor.site": "Standort",
  "energy.editor.all_sites": "Alle Standorte",
  "energy.editor.system": "Heizanlage",
} as const;

export type EnergyKey = keyof typeof de;

const en: Record<EnergyKey, string> = {
  "energy.medium.electricity": "Electricity",
  "energy.medium.heat": "Heat",
  "energy.medium.gas": "Gas",
  "energy.medium.oil": "Oil",
  "energy.medium.wood": "Wood",
  "energy.medium.water": "Water",
  "energy.no_config": "Multi-Site configuration not loaded",
  "energy.error": "Energy topology has errors",
  "energy.empty": "No energy nodes for this selection. Create the topology in the setup panel under “Energy”.",
  "energy.site_missing": "Site “{id}” not found",
  "energy.status.none": "not measured",
  "energy.status.planned": "planned",
  "energy.status.unavailable": "unavailable",
  "energy.status.partial": "partial",
  "energy.status.estimated": "estimated",
  "energy.no_power_sensor": "no power sensor",
  "energy.untracked": "untracked",
  "energy.unmeasured": "No reading: {names}",
  "energy.root_missing": "Start node “{id}” does not exist for the medium {medium}.",
  "energy.editor.medium": "Medium",
  "energy.editor.site": "Site",
  "energy.editor.all_sites": "All sites",
  "energy.editor.system": "Heating system",
};

addTexts("de", de);
addTexts("en", en);

type Lang = Pick<HomeAssistant, "language" | "locale"> | undefined;

export const te = (hass: Lang, key: EnergyKey, vars?: Record<string, string | number>): string => t(hass, key as unknown as TextKey, vars);

/** Name eines Mediums; unbekannt: der Schlüssel selbst. */
export const mediumName = (hass: Lang, medium: string): string =>
  `energy.medium.${medium}` in de ? te(hass, `energy.medium.${medium}` as EnergyKey) : medium;
