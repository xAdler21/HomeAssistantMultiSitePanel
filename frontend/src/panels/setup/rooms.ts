// Reine Logik der Seite „Räume zuordnen“: was es zuzuordnen gibt und wo es liegt (ohne DOM, Tests in rooms.test.ts).
import type { HomeAssistant } from "../../shared/types.ts";
import { entityArea } from "../../cards/model.ts";
import { entityName, type registryFromHass } from "./logic.ts";

export interface Part {
  id: string;
  name: string;
  /** Raum, in dem die Entität erscheint: ihr eigener, sonst der des Geräts */
  area: string | null;
  own: string | null;
  /** darf einen eigenen Raum haben; ohne eigenen Namen erlaubt HA nur den des Geräts */
  solo: boolean;
}

/** Ein Gerät mit seinen Entitäten oder eine Entität ohne Gerät */
export interface Thing {
  key: string;
  device: string | null;
  name: string;
  area: string | null;
  /** Raum kommt vom übergeordneten Gerät (Child Devices ab HA 2026.11) */
  inherited: boolean;
  parts: Part[];
}

/** Eine Zeile in einem Raum: das ganze Gerät (`whole`) oder nur die Entitäten, die ausdrücklich dorthin gehören */
export interface Entry {
  thing: Thing;
  parts: Part[];
  whole: boolean;
}

/** Vorschlag aus dem Kern (`assign_suggest`) */
export interface Suggestion {
  device: string | null;
  entity: string | null;
  area: string;
  also: string[];
}

type Hass = Parameters<typeof registryFromHass>[0];
export const domainOf = (id: string): string => id.slice(0, id.indexOf("."));

// Steht in keinem Raum oder gehört zu HA selbst
const NEVER = new Set(["automation", "person", "zone", "sun", "update", "tts", "stt", "conversation", "ai_task", "tag"]);

export function things(hass: Hass): Thing[] {
  const out = new Map<string, Thing>();
  for (const e of Object.values(hass.entities)) {
    if (e.hidden || e.entity_category || NEVER.has(domainOf(e.entity_id))) continue;
    const device = e.device_id ? hass.devices[e.device_id] : undefined;
    const name = entityName(hass, e.entity_id);
    const area = entityArea(hass, e);
    const part: Part = { id: e.entity_id, name, area, own: e.area_id ?? null, solo: !device || !!e.name };
    if (!device) {
      out.set(e.entity_id, { key: e.entity_id, device: null, name, area, inherited: false, parts: [part] });
      continue;
    }
    const known = out.get(device.id);
    if (known) known.parts.push(part);
    else {
      const parent = device.area_id ? null : device.parent_device_id && hass.devices[device.parent_device_id]?.area_id;
      out.set(device.id, { key: device.id, device: device.id, name: device.name_by_user || device.name || device.id, area: device.area_id || parent || null, inherited: !!parent, parts: [part] });
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  for (const t of out.values()) t.parts.sort(byName);
  return [...out.values()].sort(byName);
}

/** Was in einem Raum liegt. Ein Gerät steht auch dann da, wenn alle seine Entitäten in anderen Räumen sind. */
export const inRoom = (list: readonly Thing[], area: string): Entry[] =>
  list.flatMap((thing): Entry[] => {
    if (thing.area === area) return [{ thing, parts: thing.parts, whole: true }];
    const parts = thing.parts.filter((p) => p.area === area);
    return parts.length ? [{ thing, parts, whole: false }] : [];
  });

/** Auswahl „Art“: eine Domain, bei Sensoren auch `sensor:<device_class>` */
export const isKind = (hass: Pick<HomeAssistant, "states">, id: string, kind: string): boolean => {
  const [domain, cls] = kind.split(":");
  return !kind || (domainOf(id) === domain && (!cls || hass.states[id]?.attributes.device_class === cls));
};

/** Was noch in den Raum könnte: nach Suche und Art, auf Wunsch nur, was noch keinen Raum hat */
export function candidates(hass: Pick<HomeAssistant, "states" | "areas">, list: readonly Thing[], area: string, filter: { q: string; kind: string; open: boolean }): Thing[] {
  const tokens = filter.q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (t.area === area || t.parts.every((p) => p.area === area)) return false;
    if (filter.open && !t.parts.some((p) => !p.area)) return false;
    if (!t.parts.some((p) => isKind(hass, p.id, filter.kind))) return false;
    if (!tokens.length) return true;
    const text = [t.name, t.area ? hass.areas[t.area]?.name : "", ...t.parts.flatMap((p) => [p.name, p.id])].join(" ").toLowerCase();
    return tokens.every((x) => text.includes(x));
  });
}

/** Vorschläge je Raum. Passt ein Name auf mehrere Räume, steht er bei jedem davon (`also` nennt die anderen). */
export function suggestionsByRoom(list: readonly Thing[], found: readonly Suggestion[]): Map<string, { entry: Entry; also: string[] }[]> {
  const out = new Map<string, { entry: Entry; also: string[] }[]>();
  for (const s of found) {
    const thing = list.find((t) => (s.device ? t.device === s.device : t.parts.some((p) => p.id === s.entity)));
    if (!thing) continue; // Art, die in keinen Raum gehört
    const entry: Entry = { thing, parts: s.device ? thing.parts : thing.parts.filter((p) => p.id === s.entity), whole: !!s.device || !thing.device };
    const rooms = [s.area, ...s.also];
    for (const room of rooms) out.set(room, [...(out.get(room) ?? []), { entry, also: rooms.filter((r) => r !== room) }]);
  }
  return out;
}
