// Texte des Dashboards „Zuhause“: Strategie, Karten und ihre Editoren.
import { addTexts, t, type TextKey } from "../shared/i18n.ts";
import type { HomeAssistant } from "../shared/types.ts";

const de = {
  "dash.site.name": "Multi-Site: Standort",
  "dash.site.description": "Kachel eines Standorts mit eingeschalteten Lichtern, Leistung und offenen Türen. Antippen öffnet den Standort.",
  "dash.floor.name": "Multi-Site: Etage",
  "dash.floor.description": "Kachel einer Etage mit Räumen, Geräten und was davon an ist. Antippen öffnet die Etage.",
  "dash.lights_on.one": "1 Licht an",
  "dash.lights_on.other": "{n} Lichter an",
  "dash.lights_off": "Lichter aus",
  "dash.rooms.one": "1 Raum",
  "dash.rooms.other": "{n} Räume",
  "dash.devices.one": "1 Gerät",
  "dash.devices.other": "{n} Geräte",
  "dash.on": "{n} an",
  "dash.open": "Offen: {names}",
  "dash.action.panic": "Panik",
  "dash.action.hold": "Gedrückt halten",
  "dash.action.off": "Alles aus",
  "dash.action.on.one": "1 Gerät an",
  "dash.action.on.other": "{n} Geräte an",
  "dash.action.all_off": "Alles ist aus",
  "dash.action.running": "Läuft …",
  "dash.action.done": "Erledigt",
  "dash.action.failed": "Nicht alles hat geklappt",
  "dash.site_missing": "Standort „{id}“ nicht gefunden",
  "dash.floor_missing": "Etage „{id}“ nicht gefunden",
  "dash.need_site": "Bitte einen Standort wählen (site).",
  "dash.need_floor": "Bitte eine Etage wählen (floor).",
  "dash.no_config": "Multi-Site-Konfiguration nicht geladen",
  "dash.editor.site": "Standort",
  "dash.editor.floor": "Etage",
  "dash.editor.view": "Ansicht (Pfad im Dashboard)",
  "dash.editor.navbar": "Navigationsleiste (navbar-card, wenn installiert)",
  "dash.editor.energy": "Ansichten Strom und Wärme",
  "dash.error.title": "Das Dashboard „Multi-Site“ konnte nicht erzeugt werden.",
  "dash.error.setup": "Ist die Integration „Multi-Site Panel“ eingerichtet (Einstellungen → Geräte & Dienste)?",
  "dash.error.console": "Einzelheiten stehen in der Konsole des Browsers.",
} as const;

export type DashKey = keyof typeof de;

const en: Record<DashKey, string> = {
  "dash.site.name": "Multi-Site: site",
  "dash.site.description": "Tile of a site with lights on, power and open doors. Tap to open the site.",
  "dash.floor.name": "Multi-Site: floor",
  "dash.floor.description": "Tile of a floor with rooms, devices and how many are on. Tap to open the floor.",
  "dash.lights_on.one": "1 light on",
  "dash.lights_on.other": "{n} lights on",
  "dash.lights_off": "Lights off",
  "dash.rooms.one": "1 room",
  "dash.rooms.other": "{n} rooms",
  "dash.devices.one": "1 device",
  "dash.devices.other": "{n} devices",
  "dash.on": "{n} on",
  "dash.open": "Open: {names}",
  "dash.action.panic": "Panic",
  "dash.action.hold": "Press and hold",
  "dash.action.off": "All off",
  "dash.action.on.one": "1 device on",
  "dash.action.on.other": "{n} devices on",
  "dash.action.all_off": "Everything is off",
  "dash.action.running": "Running …",
  "dash.action.done": "Done",
  "dash.action.failed": "Not everything worked",
  "dash.site_missing": "Site “{id}” not found",
  "dash.floor_missing": "Floor “{id}” not found",
  "dash.need_site": "Please choose a site (site).",
  "dash.need_floor": "Please choose a floor (floor).",
  "dash.no_config": "Multi-Site configuration not loaded",
  "dash.editor.site": "Site",
  "dash.editor.floor": "Floor",
  "dash.editor.view": "View (path in the dashboard)",
  "dash.editor.navbar": "Navigation bar (navbar-card, if installed)",
  "dash.editor.energy": "Electricity and heat views",
  "dash.error.title": "The “Multi-Site” dashboard could not be generated.",
  "dash.error.setup": "Is the “Multi-Site Panel” integration set up (Settings → Devices & services)?",
  "dash.error.console": "Details are in the browser console.",
};

addTexts("de", de);
addTexts("en", en);

type Lang = Pick<HomeAssistant, "language" | "locale"> | undefined;

/** Sprache der Seite, wenn (noch) kein hass da ist: HA setzt <html lang> auf die Sprache des Benutzers. */
export const pageLang = (): { language: string } => ({ language: document.documentElement.lang || navigator.language });

export const td = (hass: Lang, key: DashKey, vars?: Record<string, string | number>): string => t(hass, key as unknown as TextKey, vars);

/** Einzahl/Mehrzahl: Schlüssel `<key>.one` bzw. `<key>.other`. */
export const tn = (hass: Lang, key: "dash.lights_on" | "dash.rooms" | "dash.devices" | "dash.action.on", n: number): string =>
  td(hass, `${key}.${n === 1 ? "one" : "other"}`, { n });
