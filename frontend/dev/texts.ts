// Texte der lokalen Vorschau (Seiten und nachgebildete Zustandstexte von HA).
import { addTexts, t, type TextKey } from "../src/shared/i18n.ts";
import type { HomeAssistant } from "../src/shared/types.ts";

const de = {
  "dev.title": "Multi-Site Vorschau",
  "dev.intro": "Lokale Vorschau ohne Home Assistant mit erfundenen Demodaten. Gespeichertes liegt im localStorage dieses Browsers.",
  "dev.setup": "Einrichtung (Panel /multisite)",
  "dev.automaton": "Automaton (Panel /automaton)",
  "dev.dashboard": "Dashboard „Zuhause“ (Strategie custom:multisite)",
  "dev.params": "URL-Parameter",
  "dev.param.reset": "Demodaten wiederherstellen",
  "dev.param.user": "als Benutzer ohne Admin-Rechte",
  "dev.param.dark": "dunkles Thema",
  "dev.param.lang": "Englisch",
  "dev.param.narrow": "schmale Ansicht (Panels)",
  "dev.param.view": "Ansicht des Dashboards",
  "dev.no_strategy": "Die Strategie ll-strategy-dashboard-multisite ist noch nicht registriert (src/multisite.ts).",
  "dev.strategy_error": "Strategie fehlgeschlagen",
  "dev.no_views": "Die Strategie hat keine Ansichten erzeugt.",
  "dev.card_error": "Karte fehlgeschlagen",
  "dev.card_missing": "Karte nicht registriert",
  "dev.state.on": "An",
  "dev.state.off": "Aus",
  "dev.state.open": "Offen",
  "dev.state.closed": "Geschlossen",
  "dev.state.locked": "Verriegelt",
  "dev.state.unlocked": "Entriegelt",
  "dev.state.heat": "Heizen",
  "dev.state.auto": "Automatisch",
  "dev.state.unavailable": "Nicht verfügbar",
  "dev.state.unknown": "Unbekannt",
  "dev.state.partlycloudy": "Teilweise bewölkt",
} as const;

type DevKey = keyof typeof de;

const en: Record<DevKey, string> = {
  "dev.title": "Multi-Site preview",
  "dev.intro": "Local preview without Home Assistant, with made-up demo data. Saved data lives in this browser's localStorage.",
  "dev.setup": "Setup (panel /multisite)",
  "dev.automaton": "Automaton (panel /automaton)",
  "dev.dashboard": "Dashboard “Home” (strategy custom:multisite)",
  "dev.params": "URL parameters",
  "dev.param.reset": "restore the demo data",
  "dev.param.user": "as a user without admin rights",
  "dev.param.dark": "dark theme",
  "dev.param.lang": "English",
  "dev.param.narrow": "narrow layout (panels)",
  "dev.param.view": "dashboard view",
  "dev.no_strategy": "The strategy ll-strategy-dashboard-multisite is not registered yet (src/multisite.ts).",
  "dev.strategy_error": "Strategy failed",
  "dev.no_views": "The strategy produced no views.",
  "dev.card_error": "Card failed",
  "dev.card_missing": "Card not registered",
  "dev.state.on": "On",
  "dev.state.off": "Off",
  "dev.state.open": "Open",
  "dev.state.closed": "Closed",
  "dev.state.locked": "Locked",
  "dev.state.unlocked": "Unlocked",
  "dev.state.heat": "Heat",
  "dev.state.auto": "Auto",
  "dev.state.unavailable": "Unavailable",
  "dev.state.unknown": "Unknown",
  "dev.state.partlycloudy": "Partly cloudy",
};

addTexts("de", de);
addTexts("en", en);

export const tx = (hass: Pick<HomeAssistant, "language" | "locale"> | undefined, key: DevKey): string => t(hass, key as unknown as TextKey);

/** Zustandstext wie hass.formatEntityState, falls es dafür einen Text gibt. */
export const stateText = (hass: Pick<HomeAssistant, "language" | "locale">, state: string): string | undefined =>
  `dev.state.${state}` in de ? tx(hass, `dev.state.${state}` as DevKey) : undefined;
