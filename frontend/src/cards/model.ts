// Reine Logik der Karten: Zählungen, Leistung, Pfade (ohne DOM, Tests in model.test.ts).
import type { EnergyNode, General, HassEntityState, HomeAssistant, Site } from "../shared/types.ts";
import type { Resolved } from "./config.ts";

export type Hass = HomeAssistant & { formatEntityState?: (stateObj: HassEntityState, state?: string) => string };
type Entity = HomeAssistant["entities"][string];

const domain = (entityId: string) => entityId.slice(0, entityId.indexOf("."));

/** Zustände, die als „an“ zählen (Licht, Schalter, Abdeckung, Klima, Medien …). */
const ACTIVE = new Set(["on", "open", "opening", "closing", "unlocked", "unlocking", "playing", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"]);
const LOCK_OPEN = new Set(["unlocked", "unlocking", "open", "opening", "jammed"]);
/** device_class von Türen, Toren und Fenstern (binary_sensor und cover) */
const OPENINGS = new Set(["door", "garage_door", "opening", "window", "garage", "gate"]);

/** Bereich einer Entität wie `Registry::entity_area` (Rust): Entität, sonst Gerät, sonst übergeordnetes Gerät. */
export function entityArea(hass: Pick<HomeAssistant, "devices">, e: Entity): string | null {
  if (e.area_id) return e.area_id;
  const device = e.device_id ? hass.devices[e.device_id] : undefined;
  if (device?.area_id) return device.area_id;
  return (device?.parent_device_id && hass.devices[device.parent_device_id]?.area_id) || null;
}

/** Entitäten in diesen Bereichen ohne die ausgeschlossenen (Plan 5.2); hass.entities enthält keine deaktivierten. */
function entitiesIn(hass: HomeAssistant, areas: ReadonlySet<string>, hideLabel: string): Entity[] {
  return Object.values(hass.entities).filter(
    (e) => !e.hidden && !e.entity_category && !e.labels.includes(hideLabel) && areas.has(entityArea(hass, e) ?? ""),
  );
}

/** Warnung: Schloss nicht verriegelt, Tür, Tor oder Fenster offen. */
export function isOpen(s: HassEntityState | undefined): boolean {
  if (!s) return false;
  const d = domain(s.entity_id);
  if (d === "lock") return LOCK_OPEN.has(s.state);
  const opening = OPENINGS.has(String(s.attributes.device_class));
  if (d === "cover") return opening && (s.state === "open" || s.state === "opening");
  return d === "binary_sensor" && opening && s.state === "on";
}

/** Standort-Kachel: eingeschaltete Lichter und offene Entitäten in den Bereichen des Standorts (aus sites_resolve). */
export function siteSummary(hass: HomeAssistant, areas: string[], hideLabel: string): { lights: number; open: string[] } {
  const list = entitiesIn(hass, new Set(areas), hideLabel);
  return {
    lights: list.filter((e) => domain(e.entity_id) === "light" && hass.states[e.entity_id]?.state === "on").length,
    open: list.filter((e) => isOpen(hass.states[e.entity_id])).map((e) => e.entity_id),
  };
}

/** Etagen-Kachel: Räume der Etage, Geräte der Gerätelisten (Domains aus general) darin und wie viele davon an sind. */
export function floorSummary(hass: HomeAssistant, floor: string, general: Pick<General, "domains" | "hide_label">) {
  const rooms = Object.values(hass.areas).filter((a) => a.floor_id === floor).map((a) => a.area_id);
  const devices = entitiesIn(hass, new Set(rooms), general.hide_label).filter((e) => general.domains.includes(domain(e.entity_id)));
  return { rooms: rooms.length, devices: devices.length, on: devices.filter((e) => ACTIVE.has(hass.states[e.entity_id]?.state ?? "")).length };
}

/** Aktuelle Leistung eines Energieknotens (Sensor power, ggf. umgekehrt) als Text; undefined ohne Zahl. */
export function powerText(hass: Hass, node: EnergyNode | undefined): string | undefined {
  const s = node?.sensors.power ? hass.states[node.sensors.power] : undefined;
  if (!s || s.state.trim() === "" || Number.isNaN(Number(s.state))) return undefined;
  const value = node!.sensors.power_invert ? String(-Number(s.state)) : s.state;
  return hass.formatEntityState?.(s, value) ?? `${value} ${s.attributes.unit_of_measurement ?? ""}`.trim();
}

/** Startwert der Kartenauswahl: erster Standort bzw. erste Etage des ersten Standorts mit Etagen.
 * Entwürfe (`draft: true`) zählen nicht, die Strategie erzeugt für sie keinen View. */
export function stubFor(sites: Site[], resolved: Resolved, floor: boolean): { site?: string; floor?: string } {
  const live = sites.filter((s) => s.draft !== true);
  if (!floor) return live[0] ? { site: live[0].id } : {};
  const site = live.find((s) => resolved[s.id]?.floors.length);
  return site ? { site: site.id, floor: resolved[site.id].floors[0] } : {};
}

/** View einer Karte: `view`, sonst wie die Strategie `<site>` bzw. `<site>-<floor>`. */
export const cardView = (config: { site?: string; floor?: string; view?: string }): string =>
  config.view || (config.floor ? `${config.site}-${config.floor}` : (config.site ?? ""));

/** Pfad eines Views im aktuellen Dashboard: Dashboards haben in HA genau einen Pfadteil (`/<dashboard>/<view>`). */
export function viewPath(pathname: string, view: string): string {
  return `/${pathname.split("/").find(Boolean) ?? "lovelace"}/${view}`;
}

/** Wie navigate() im HA-Frontend: neuer Verlaufseintrag, dann location-changed am Fenster. Ohne `from` ginge der
 * Zurück-Pfeil des Dashboards nicht dorthin zurück, wo man herkam. */
export function navigate(path: string): void {
  history.pushState({ from: location.pathname + location.search }, "", path);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}

/** Ein Aufruf der Knöpfe „Panik“ und „Alles aus“ (aus der Strategie) */
export interface ActionCall {
  action: string;
  entity_id: string[];
}

/** supported_features je Aktion: Nennt man HA ein Gerät ohne diese Funktion, lehnt es den ganzen Aufruf ab. */
const NEEDS: Record<string, number> = { "cover.open_cover": 1, "siren.turn_on": 1, "siren.turn_off": 2, "fan.turn_off": 16, "media_player.turn_off": 256 };

/** Die Aufrufe mit den Geräten, die es gerade können; leere entfallen. */
export function runnable(hass: Pick<HomeAssistant, "states">, calls: ActionCall[]): ActionCall[] {
  const able = (action: string, id: string) => {
    const s = hass.states[id];
    const needs = NEEDS[action] ?? 0;
    return !!s && s.state !== "unavailable" && (Number(s.attributes.supported_features ?? 0) & needs) === needs;
  };
  return calls.map((c) => ({ ...c, entity_id: c.entity_id.filter((id) => able(c.action, id)) })).filter((c) => c.entity_id.length);
}

const OFF = new Set(["off", "standby", "unavailable", "unknown"]);
/** Wie viele Geräte „Alles aus“ noch ausschalten würde */
export const stillOn = (hass: Pick<HomeAssistant, "states">, calls: ActionCall[]): number =>
  runnable(hass, calls.filter((c) => !c.action.startsWith("script."))).flatMap((c) => c.entity_id).filter((id) => !OFF.has(hass.states[id].state)).length;
