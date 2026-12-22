// Texte der Hülle der Lageplan-Karte (werden mit multisite.js auf jeder Seite geladen, darum knapp).
import { addTexts, t, type TextKey } from "../../shared/i18n.ts";
import type { HomeAssistant } from "../../shared/types.ts";

const de = {
  "plan.card.name": "Multi-Site: Lageplan",
  "plan.card.description": "Lageplan mit Punkten zum Schalten, mit zwei Fingern zoombar.",
  "plan.card.need_plan": "Bitte einen Lageplan wählen (plan).",
} as const;

export type PlanShellKey = keyof typeof de;

const en: Record<PlanShellKey, string> = {
  "plan.card.name": "Multi-Site: floor plan",
  "plan.card.description": "Floor plan with markers to switch devices, pinch to zoom.",
  "plan.card.need_plan": "Please choose a floor plan (plan).",
};

addTexts("de", de);
addTexts("en", en);

export const tps = (hass: Pick<HomeAssistant, "language">, key: PlanShellKey): string => t(hass, key as unknown as TextKey);
