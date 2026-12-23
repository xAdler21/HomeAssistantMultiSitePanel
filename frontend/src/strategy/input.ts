// Reine Logik der Strategie: StrategyInput aus hass + Konfiguration, Fehler-Dashboard (Tests in input.test.ts).
import type { ApiError, ConfigPayload, Device, HassEntityState, HomeAssistant } from "../shared/types.ts";
import { td } from "../cards/texts.ts";

/** Konfiguration im Dashboard: `strategy: {type: custom:multisite, dashboard?, navbar?, energy?}` (docs/dashboard.md). */
export interface StrategyConfig {
  type: string;
  /** ID aus der Einrichtung (Seite „Dashboards“); ohne Angabe das erste */
  dashboard?: string;
  /** false: nie; sonst, wenn navbar-card installiert ist */
  navbar?: boolean;
  /** false: keine Views strom/waerme */
  energy?: boolean;
  [extra: string]: unknown;
}

type Hass = Pick<HomeAssistant, "entities" | "devices" | "areas" | "floors" | "states" | "user" | "language" | "locale" | "formatEntityName">;

/** Registry im Format des Rust-Kerns (docs/architektur.md 2.1) aus hass.entities/devices/areas/floors.
 * Name wie die Tile ohne `name` (hass.formatEntityName), sonst der Registername. */
export function registrySnapshot(hass: Hass) {
  return {
    entities: Object.values(hass.entities).map((e) => {
      const state: HassEntityState | undefined = hass.states[e.entity_id];
      const device_class = state?.attributes.device_class;
      return {
        entity_id: e.entity_id, device_id: e.device_id ?? null, area_id: e.area_id ?? null, labels: e.labels ?? [],
        hidden: e.hidden ?? false, disabled: false, entity_category: e.entity_category ?? null,
        name: (state && hass.formatEntityName?.(state)) || e.name || null,
        ...(typeof device_class === "string" && { device_class }),
      };
    }),
    devices: Object.values(hass.devices).map((d) => ({
      id: d.id, area_id: d.area_id ?? null, via_device_id: d.via_device_id ?? null, parent_device_id: d.parent_device_id ?? null,
      name: d.name_by_user || d.name || null,
    })),
    areas: Object.values(hass.areas).map((a) => ({
      area_id: a.area_id, name: a.name, floor_id: a.floor_id ?? null, labels: a.labels ?? [], icon: a.icon ?? null,
      ...(a.temperature_entity_id && { temperature_entity_id: a.temperature_entity_id }), ...(a.humidity_entity_id && { humidity_entity_id: a.humidity_entity_id }),
    })),
    floors: Object.values(hass.floors).map((f) => ({ floor_id: f.floor_id, name: f.name, level: f.level ?? null, icon: f.icon ?? null })),
  };
}

/** Handy oder PC? Unter 768 px wie navbar-card; ein Handy im Querformat ist breiter, bleibt aber ein Handy. */
export const deviceOf = (width: number, touch: boolean, screenSide: number): Device => (width < 768 || (touch && screenSide < 600) ? "phone" : "desktop");

export function strategyInput(payload: ConfigPayload, hass: Hass, options: { navbar: boolean; energy: boolean }, dashboard?: string, device: Device = "desktop") {
  const { general } = payload.sites;
  // Fehlende Entität: keine große Fehlerkarte auf der Startseite, die Diagnose meldet sie
  const present = (id: string | null | undefined) => (id && hass.states[id] ? id : null);
  return {
    config: { ...payload.sites, general: { ...general, weather: present(general?.weather), outdoor_temperature: present(general?.outdoor_temperature) } },
    registry: registrySnapshot(hass),
    user: { id: hass.user?.id ?? "", is_admin: hass.user?.is_admin ?? false },
    options,
    dashboard: dashboard ?? null,
    device,
    energy: payload.energy ?? null,
    language: hass.locale?.language ?? hass.language ?? null,
    plans: payload.plans ?? [],
  };
}

/** navbar-card als Dashboard-Ressource eingetragen (Marketplace legt sie so an)? */
export const hasNavbarResource = (resources: { url?: string }[]): boolean => resources.some((r) => /navbar-card/i.test(r.url ?? ""));

/** Ein View mit einer Markdown-Karte, die den Fehler erklärt (statt einer leeren Seite). */
export function errorDashboard(hass: Pick<HomeAssistant, "language" | "locale">, error: ApiError) {
  // unknown_command: Integration nicht geladen; not_loaded: geladen, aber nicht eingerichtet (websocket.py)
  const hint = error.code === "unknown_command" || error.code === "not_loaded" ? td(hass, "dash.error.setup") : td(hass, "dash.error.console");
  const content = `## ${td(hass, "dash.error.title")}\n\n> ${error.message.replace(/\n/g, "\n> ")}\n\n${hint}`;
  return { views: [{ type: "sections", path: "start", title: "Multi-Site", sections: [{ type: "grid", cards: [{ type: "markdown", content }] }] }] };
}
