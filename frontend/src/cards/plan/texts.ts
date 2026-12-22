// Texte des Lageplans (Karte, Ansicht, Karteneditor); lazy mit der Karte bzw. dem Einrichtungs-Panel geladen.
import { addTexts, t, type TextKey } from "../../shared/i18n.ts";
import type { HomeAssistant } from "../../shared/types.ts";

const de = {
  "plan.missing": "Lageplan „{id}“ nicht gefunden",
  "plan.draft": "Dieser Lageplan ist noch ein Entwurf. Freigeben lässt er sich in der Einrichtung unter „Lagepläne“.",
  "plan.no_config": "Multi-Site-Konfiguration nicht geladen",
  "plan.no_image": "Dieser Lageplan hat noch kein Bild. Hochladen lässt es sich in der Einrichtung unter „Lagepläne“.",
  "plan.image_failed": "Das Bild lässt sich nicht laden. Ist Home Assistant erreichbar und die Bilddatei noch vorhanden?",
  "plan.zoom_in": "Vergrößern (auch mit zwei Fingern oder Strg + Mausrad)",
  "plan.zoom_out": "Verkleinern (Doppeltippen zeigt den ganzen Plan)",
  "plan.entity_missing": "gibt es nicht",
  "plan.editor.plan": "Lageplan",
} as const;

export type PlanKey = keyof typeof de;

const en: Record<PlanKey, string> = {
  "plan.missing": "Floor plan “{id}” not found",
  "plan.draft": "This floor plan is still a draft. Publish it in the setup panel under “Floor plans”.",
  "plan.no_config": "Multi-Site configuration not loaded",
  "plan.no_image": "This floor plan has no image yet. Upload one in the setup panel under “Floor plans”.",
  "plan.image_failed": "The image cannot be loaded. Is Home Assistant reachable and does the image file still exist?",
  "plan.zoom_in": "Zoom in (also pinch or Ctrl + mouse wheel)",
  "plan.zoom_out": "Zoom out (double tap shows the whole plan)",
  "plan.entity_missing": "does not exist",
  "plan.editor.plan": "Floor plan",
};

addTexts("de", de);
addTexts("en", en);

export const tp = (hass: Pick<HomeAssistant, "language" | "locale"> | undefined, key: PlanKey, vars?: Record<string, string | number>): string =>
  t(hass, key as unknown as TextKey, vars);
