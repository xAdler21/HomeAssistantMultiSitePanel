// Texte der Bilanzkarte; lazy mit der Karte geladen.
import { addTexts, t, type TextKey } from "../../shared/i18n.ts";
import type { HomeAssistant } from "../../shared/types.ts";

const de = {
  "balance.title": "Bilanz {medium}",
  "balance.period.day": "Tag",
  "balance.period.week": "Woche",
  "balance.period.month": "Monat",
  "balance.period.year": "Jahr",
  "balance.previous": "Vorheriger Zeitraum",
  "balance.next": "Nächster Zeitraum",
  "balance.node": "Knoten",
  "balance.table": "Als Tabelle",
  "balance.in": "Verbrauch",
  "balance.out": "Erzeugung",
  "balance.untracked": "nicht erfasst",
  "balance.change": "zum Vorzeitraum",
  "balance.rest_of": "{name}: nicht erfasst",
  "balance.no_data": "Keine Messwerte in diesem Zeitraum. Haben die Knoten Energiesensoren mit Langzeitstatistik?",
  "balance.incomplete": "Unvollständig: Bei {names} wird nicht jeder Abnehmer gemessen, „nicht erfasst“ fehlt dort.",
  "balance.failed": "Bilanz konnte nicht geladen werden",
} as const;

export type BalanceKey = keyof typeof de;

const en: Record<BalanceKey, string> = {
  "balance.title": "Balance {medium}",
  "balance.period.day": "Day",
  "balance.period.week": "Week",
  "balance.period.month": "Month",
  "balance.period.year": "Year",
  "balance.previous": "Previous period",
  "balance.next": "Next period",
  "balance.node": "Node",
  "balance.table": "As a table",
  "balance.in": "Consumption",
  "balance.out": "Production",
  "balance.untracked": "untracked",
  "balance.change": "vs. previous",
  "balance.rest_of": "{name}: untracked",
  "balance.no_data": "No readings in this period. Do the nodes have energy sensors with long-term statistics?",
  "balance.incomplete": "Incomplete: not every consumer of {names} is measured, so “untracked” is missing there.",
  "balance.failed": "Could not load the balance",
};

addTexts("de", de);
addTexts("en", en);

export const tb = (hass: Pick<HomeAssistant, "language" | "locale"> | undefined, key: BalanceKey, vars?: Record<string, string | number>): string =>
  t(hass, key as unknown as TextKey, vars);
