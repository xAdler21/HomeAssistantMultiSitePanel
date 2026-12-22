// Reine Logik der Lageplan-Karte (ohne DOM): Zoom-Rechnung, Zustand und Antippen der Punkte, Bild als Blob-URL.
import type { HassEntityState } from "../../shared/types.ts";
import type { PlanMarker } from "../../shared/ws.ts";

// --- Zoom -----------------------------------------------------------------------------------------

/** Ausschnitt: Bild `s`-fach so groß wie der Rahmen, linke obere Ecke bei x/y. Alles in Anteilen des Rahmens (0–1). */
export interface View {
  s: number;
  x: number;
  y: number;
}
export interface Point {
  x: number;
  y: number;
}

export const HOME: View = { s: 1, x: 0, y: 0 };
export const MAX_ZOOM = 8;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Das Bild deckt immer den ganzen Rahmen. */
const fit = ({ s, x, y }: View): View => ({ s, x: clamp(x, 1 - s, 0), y: clamp(y, 1 - s, 0) });

export const pan = (v: View, dx: number, dy: number): View => fit({ s: v.s, x: v.x + dx, y: v.y + dy });

/** Zoomt um `factor`; der Bildpunkt unter `at` bleibt stehen. */
export function zoomAt(v: View, at: Point, factor: number): View {
  const s = clamp(v.s * factor, 1, MAX_ZOOM);
  const k = s / v.s;
  return fit({ s, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k });
}

/** Zwei Finger: einer geht von `from` nach `to`, der andere liegt bei `other`; `size` = Rahmen in Pixeln. */
export function pinch(v: View, other: Point, from: Point, to: Point, size: { w: number; h: number }): View {
  const dist = (p: Point) => Math.max(1, Math.hypot((p.x - other.x) * size.w, (p.y - other.y) * size.h));
  const mid = { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 };
  return zoomAt(pan(v, (to.x - from.x) / 2, (to.y - from.y) / 2), mid, dist(to) / dist(from));
}

/** Zoomfaktor eines Rad-Ereignisses; Zeilen (Firefox) statt Pixel, große Sprünge begrenzt. */
export const wheelFactor = (e: Pick<WheelEvent, "deltaY" | "deltaMode">): number => Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -25, 25) / 100);

/** Stelle im Rahmen → Prozent des Bilds (0–100, zwei Nachkommastellen). */
export const toPercent = (v: View, at: Point): Point => ({ x: percent(((at.x - v.x) / v.s) * 100), y: percent(((at.y - v.y) / v.s) * 100) });
export const percent = (value: number): number => Math.round(clamp(value, 0, 100) * 100) / 100;

// --- Punkte ---------------------------------------------------------------------------------------

export type Tone = "on" | "off" | "unavailable";

const domainOf = (entityId: string) => entityId.split(".")[0];
const ON = new Set([
  "on", "open", "opening", "closing", "unlocked", "unlocking", "jammed", "playing", "home", "heat", "cool", "heat_cool", "auto", "dry", "fan_only",
  "cleaning", "returning", "mowing", "streaming", "recording", "triggered", "arming", "pending",
]);

/** Aussehen eines Punkts; Werte ohne an/aus (Sensoren, Szenen) sind neutral wie „aus“. */
export function tone(state: Pick<HassEntityState, "state"> | undefined): Tone {
  if (!state || state.state === "unavailable") return "unavailable";
  return ON.has(state.state) || state.state.startsWith("armed") ? "on" : "off";
}

const TOGGLE = new Set(["light", "switch", "fan", "input_boolean", "humidifier"]);
/** Nur ausdrücklich harmlose Abdeckungen: ein Tor ohne device_class soll sich nie mit einem Tipp öffnen. */
const HARMLESS_COVERS = new Set(["awning", "blind", "curtain", "shade", "shutter"]);

/** Schaltet Antippen direkt (homeassistant.toggle)? Schlösser, Alarmanlagen, Tore, Ventile usw. öffnen nur „Weitere Infos“. */
export function tapToggles(entityId: string, state: Pick<HassEntityState, "state" | "attributes"> | undefined): boolean {
  if (tone(state) === "unavailable") return false;
  const domain = domainOf(entityId);
  return TOGGLE.has(domain) || (domain === "cover" && HARMLESS_COVERS.has(String(state!.attributes.device_class)));
}

const ICONS: Record<string, [off: string, on?: string]> = {
  light: ["mdi:lightbulb-outline", "mdi:lightbulb-on"],
  switch: ["mdi:toggle-switch-off-outline", "mdi:toggle-switch"],
  input_boolean: ["mdi:toggle-switch-off-outline", "mdi:toggle-switch"],
  cover: ["mdi:window-shutter", "mdi:window-shutter-open"],
  lock: ["mdi:lock", "mdi:lock-open-variant"],
  binary_sensor: ["mdi:radiobox-blank", "mdi:checkbox-marked-circle"],
  alarm_control_panel: ["mdi:shield-off", "mdi:shield-home"],
  climate: ["mdi:thermostat"],
  fan: ["mdi:fan-off", "mdi:fan"],
  sensor: ["mdi:eye"],
  camera: ["mdi:video"],
  valve: ["mdi:valve-closed", "mdi:valve-open"],
  media_player: ["mdi:cast"],
  scene: ["mdi:palette"],
  script: ["mdi:script-text"],
  button: ["mdi:gesture-tap-button"],
};
const GATES: [off: string, on: string] = ["mdi:garage-variant", "mdi:garage-open-variant"];

/** Icon: am Punkt, sonst in HA eingestellt (Register, Attribut), sonst nach Domain. */
export function markerIcon(marker: Pick<PlanMarker, "entity_id" | "icon">, state: HassEntityState | undefined, registryIcon?: string | null): string {
  const set = marker.icon || registryIcon || state?.attributes.icon;
  if (set) return String(set);
  const domain = domainOf(marker.entity_id);
  const [off, on] = domain === "cover" && ["garage", "gate"].includes(String(state?.attributes.device_class)) ? GATES : (ICONS[domain] ?? ["mdi:map-marker"]);
  return tone(state) === "on" ? (on ?? off) : off;
}

export const isPlaced = (m: PlanMarker): m is PlanMarker & Point => m.x !== null && m.y !== null;

// --- Bild -----------------------------------------------------------------------------------------

/** Blob-URL genau eines Bilds: `load` ersetzt das vorige, `clear` gibt es frei; Antworten eines ersetzten Abrufs verfallen. */
export class BlobImage {
  #show: (url: string | undefined, error?: unknown) => void;
  #url?: string;
  #request?: AbortController;

  constructor(show: (url: string | undefined, error?: unknown) => void) {
    this.#show = show;
  }

  async load(get: (signal: AbortSignal) => Promise<Blob>): Promise<void> {
    this.clear();
    const { signal } = (this.#request = new AbortController());
    try {
      const blob = await get(signal);
      if (!signal.aborted) this.#show((this.#url = URL.createObjectURL(blob)));
    } catch (err) {
      if (!signal.aborted) this.#show(undefined, err);
    }
  }

  clear(): void {
    this.#request?.abort();
    if (this.#url) URL.revokeObjectURL(this.#url);
    this.#url = undefined;
    this.#show(undefined);
  }
}
