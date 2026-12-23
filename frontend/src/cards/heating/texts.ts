// Texte der Heizungskarte; lazy mit der Karte geladen.
import { addTexts, t, type TextKey } from "../../shared/i18n.ts";
import type { HomeAssistant } from "../../shared/types.ts";

const de = {
  "heating.boiler": "Kessel",
  "heating.dhw": "Warmwasser",
  "heating.source": "Zweiter Wärmeerzeuger",
  "heating.set": "soll {value}",
  "heating.locked": "Gesperrt",
  "heating.unlocked": "Bedienung an",
  "heating.lock_help": "Hauptschalter: Erst wenn die Bedienung an ist, lässt sich hier etwas schalten oder verstellen.",
  "heating.locked_note": "Gesperrt. Zum Schalten oben rechts auf „Gesperrt“ tippen.",
  "heating.unlocked_note": "Antippen schaltet jetzt die echte Heizung. Nach 5 Minuten ist wieder gesperrt.",
  "heating.all": "Alle Werte",
  "heating.circuit": "Heizkreis {n}",
  "heating.other": "Sonstiges",
  "heating.missing_entity": "fehlt",
  "heating.no_values": "Keine Werte zugeordnet. Die Zuordnung steht in der Einrichtung unter „Heizanlagen“.",
  "heating.none": "Keine Heizanlage eingerichtet. Anlagen werden in der Einrichtung unter „Heizanlagen“ angelegt.",
  "heating.system_missing": "Heizanlage „{id}“ nicht gefunden",
  "heating.pump_on": "Pumpe läuft",
  "heating.pump_off": "Pumpe aus",
} as const;

export type HeatingKey = keyof typeof de;

const en: Record<HeatingKey, string> = {
  "heating.boiler": "Boiler",
  "heating.dhw": "Hot water",
  "heating.source": "Second heat source",
  "heating.set": "set {value}",
  "heating.locked": "Locked",
  "heating.unlocked": "Control on",
  "heating.lock_help": "Main switch: nothing can be switched or changed here until control is on.",
  "heating.locked_note": "Locked. To switch something, tap “Locked” at the top right.",
  "heating.unlocked_note": "Tapping now switches the real heating system. It locks again after 5 minutes.",
  "heating.all": "All values",
  "heating.circuit": "Heating circuit {n}",
  "heating.other": "Other",
  "heating.missing_entity": "missing",
  "heating.no_values": "No values assigned. Assign them in the setup panel under “Heating systems”.",
  "heating.none": "No heating system set up. Create one in the setup panel under “Heating systems”.",
  "heating.system_missing": "Heating system “{id}” not found",
  "heating.pump_on": "Pump running",
  "heating.pump_off": "Pump off",
};

addTexts("de", de);
addTexts("en", en);

export const th = (hass: Pick<HomeAssistant, "language" | "locale"> | undefined, key: HeatingKey, vars?: Record<string, string | number>): string =>
  t(hass, key as unknown as TextKey, vars);
