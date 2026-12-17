// Texte der Oberfläche: Deutsch führend, Englisch als Ausweichsprache.
import type { HomeAssistant } from "./types.ts";

const de = {
  "common.save": "Speichern",
  "common.cancel": "Abbrechen",
  "common.undo": "Rückgängig",
  "common.redo": "Wiederholen",
  "common.loading": "Lädt …",
  "common.error": "Fehler",
  "common.saved": "Gespeichert",
} as const;

export type TextKey = keyof typeof de;

const en: Record<TextKey, string> = {
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.undo": "Undo",
  "common.redo": "Redo",
  "common.loading": "Loading …",
  "common.error": "Error",
  "common.saved": "Saved",
};

const tables: Record<string, Record<string, string>> = { de, en };

/** Text in der Sprache des Benutzers; {name} wird ersetzt. Unbekannte Sprache → Deutsch. */
export function t(hass: Pick<HomeAssistant, "language" | "locale"> | undefined, key: TextKey, vars?: Record<string, string | number>): string {
  const lang = (hass?.locale?.language ?? hass?.language ?? "de").split("-")[0];
  const text = (tables[lang] ?? de)[key] ?? de[key];
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

/** Erweitert die Tabellen (z. B. pro Panel), damit Texte bei ihrem Bereich stehen. */
export function addTexts(lang: "de" | "en", texts: Record<string, string>): void {
  Object.assign((tables[lang] ??= {}), texts);
}
