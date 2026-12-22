// Reine Logik der Strategie: StrategyInput aus hass + Konfiguration, Fehler-Dashboard (Tests in input.test.ts).
import type { ApiError, ConfigPayload, HassEntityState, HomeAssistant } from "../shared/types.ts";
import { td } from "../cards/texts.ts";

/** Konfiguration im Dashboard: `strategy: {type: custom:multisite, navbar?, energy?}` (docs/dashboard.md). */
export interface StrategyConfig {
  type: string;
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
      return {
        entity_id: e.entity_id, device_id: e.device_id ?? null, area_id: e.area_id ?? null, labels: e.labels ?? [],
        hidden: e.hidden ?? false, disabled: false, entity_category: e.entity_category ?? null,
        name: (state && hass.formatEntityName?.(state)) || e.name || null,
      };
    }),
    devices: Object.values(hass.devices).map((d) => ({
      id: d.id, area_id: d.area_id ?? null, via_device_id: d.via_device_id ?? null, parent_device_id: d.parent_device_id ?? null,
      name: d.name_by_user || d.name || null,
    })),
    areas: Object.values(hass.areas).map((a) => ({ area_id: a.area_id, name: a.name, floor_id: a.floor_id ?? null, labels: a.labels ?? [], icon: a.icon ?? null })),
    floors: Object.values(hass.floors).map((f) => ({ floor_id: f.floor_id, name: f.name, level: f.level ?? null, icon: f.icon ?? null })),
  };
}

export function strategyInput(payload: ConfigPayload, hass: Hass, options: { navbar: boolean; energy: boolean }) {
  const { general } = payload.sites;
  // Fehlende Wetter-Entität: keine große Fehlerkarte auf der Startseite, die Diagnose meldet sie
  const weather = general?.weather && hass.states[general.weather] ? general.weather : null;
  return {
    config: { ...payload.sites, general: { ...general, weather } },
    registry: registrySnapshot(hass),
    user: { id: hass.user?.id ?? "", is_admin: hass.user?.is_admin ?? false },
    options,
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
