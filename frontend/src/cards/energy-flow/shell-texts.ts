// Texte der Hüllen der Energie-Karten (werden mit multisite.js auf jeder Seite geladen, darum knapp).
import { addTexts, t, type TextKey } from "../../shared/i18n.ts";
import type { HomeAssistant } from "../../shared/types.ts";

const de = {
  "energy.flow.name": "Multi-Site: Energiefluss",
  "energy.flow.description": "Live-Flussbild eines Mediums mit Leistung je Knoten.",
  "energy.balance.name": "Multi-Site: Energiebilanz",
  "energy.balance.description": "Verbrauch und Erzeugung je Zeitraum mit Vergleich zum Vorzeitraum.",
  "energy.heating.name": "Multi-Site: Heizung",
  "energy.heating.description": "Heizungsschema einer Anlage mit Kessel, Warmwasser und Heizkreisen.",
  "energy.need_medium": "Bitte ein Medium wählen (medium: electricity, heat, gas, oil, wood oder water).",
  "energy.need_system": "Bitte eine Heizanlage wählen (system).",
} as const;

export type ShellKey = keyof typeof de;

const en: Record<ShellKey, string> = {
  "energy.flow.name": "Multi-Site: energy flow",
  "energy.flow.description": "Live flow diagram of one medium with the power of each node.",
  "energy.balance.name": "Multi-Site: energy balance",
  "energy.balance.description": "Consumption and production per period compared with the previous period.",
  "energy.heating.name": "Multi-Site: heating",
  "energy.heating.description": "Heating diagram of a system with boiler, hot water and heating circuits.",
  "energy.need_medium": "Please choose a medium (medium: electricity, heat, gas, oil, wood or water).",
  "energy.need_system": "Please choose a heating system (system).",
};

addTexts("de", de);
addTexts("en", en);

export const ts = (hass: Pick<HomeAssistant, "language" | "locale"> | { language: string } | undefined, key: ShellKey): string =>
  t(hass as Pick<HomeAssistant, "language">, key as unknown as TextKey);
