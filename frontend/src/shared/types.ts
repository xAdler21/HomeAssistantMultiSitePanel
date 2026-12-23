// Typen der Daten zwischen Backend, Rust-Kern und Frontend (Vertrag: docs/architektur.md).

export interface Issue {
  level: "error" | "warning";
  code: string;
  path: string;
  message: string;
  node?: string | null;
}

export interface ApiError {
  code: string;
  message: string;
  issues: Issue[];
}

export type SiteMode = "floors" | "direct";

export interface Site {
  id: string;
  name: string;
  icon: string;
  image: string | null;
  mode: SiteMode;
  floors: string[];
  areas: string[];
  areas_title: string;
  important_label: string | null;
  users: string[];
  energy_node: string | null;
  [extra: string]: unknown;
}

export interface General {
  weather: string | null;
  outdoor_temperature: string | null;
  hide_label: string;
  favorite_label: string;
  domains: string[];
  /** Aktionen des Panik-Knopfs und von „Alles aus“, auch Skripte (rust/sites/src/model.rs) */
  panic: string[];
  all_off: string[];
  [extra: string]: unknown;
}

export type Device = "phone" | "desktop";

/** Was ein Dashboard auf einem Gerät zeigt (Rust: msp_sites::model::Profile) */
export interface Profile {
  /** Seiten in Reihenfolge: feste Seiten oder Standort-IDs */
  pages: string[];
  /** leer = alle Standorte */
  sites: string[];
  /** Abschnitte der Startseite */
  start: string[];
  bar: boolean;
  labels: boolean;
  [extra: string]: unknown;
}

export interface Dashboard {
  id: string;
  name: string;
  icon: string;
  phone: Profile;
  desktop: Profile;
  [extra: string]: unknown;
}

export interface SitesConfig {
  sites: Site[];
  general: General;
  dashboards: Dashboard[];
}

export type Medium = "electricity" | "heat" | "gas" | "oil" | "wood" | "water";
export type Measurement = "full" | "partial" | "estimated" | "none" | "planned";

export interface EnergyNode {
  id: string;
  medium: Medium;
  kind: string;
  name: string;
  site: string | null;
  floor: string | null;
  measurement: Measurement;
  note?: string | null;
  sensors: {
    power?: string | null;
    power_invert?: boolean;
    energy_in?: string | null;
    energy_out?: string | null;
    soc?: string | null;
  };
  position: { x: number; y: number } | null;
  review?: boolean;
  /** eingerichtet, aber nicht in den Dashboards */
  hidden?: boolean;
  [extra: string]: unknown;
}

export interface EnergyConfig {
  nodes: EnergyNode[];
  edges: { from: string; to: string }[];
  heating_systems: {
    id: string;
    name?: string;
    node: string;
    template: "ems_esp" | "generic";
    mapping: Record<string, string>;
    circuits: { name: string; mapping: Record<string, string> }[];
    /** Name des zweiten Wärmeerzeugers (source.*), z. B. „Kachelofen“ */
    source_name?: string;
    [extra: string]: unknown;
  }[];
}

/** Antwort von multisite_panel/config/subscribe */
export interface ConfigPayload {
  sites: SitesConfig;
  energy: EnergyConfig;
  plans: unknown[];
  version: string;
}

/** Ausschnitt des hass-Objekts, den wir nutzen (HA liefert mehr). */
export interface HassEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntityState>;
  entities: Record<string, { entity_id: string; device_id?: string | null; area_id?: string | null; labels: string[]; hidden?: boolean; entity_category?: string | null; name?: string | null }>;
  devices: Record<string, { id: string; area_id?: string | null; parent_device_id?: string | null; via_device_id?: string | null; name?: string | null; name_by_user?: string | null }>;
  areas: Record<string, { area_id: string; name: string; floor_id?: string | null; icon?: string | null; labels: string[]; temperature_entity_id?: string | null; humidity_entity_id?: string | null }>;
  floors: Record<string, { floor_id: string; name: string; level?: number | null; icon?: string | null }>;
  user?: { id: string; name: string; is_admin: boolean };
  language: string;
  locale?: { language: string };
  config: { time_zone: string; latitude: number; longitude: number; elevation: number };
  connection: {
    subscribeMessage<T>(callback: (msg: T) => void, msg: Record<string, unknown>, options?: { resubscribe?: boolean }): Promise<() => void>;
    addEventListener(type: "ready", listener: () => void): void;
    removeEventListener(type: "ready", listener: () => void): void;
  };
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
  callService(domain: string, service: string, data?: Record<string, unknown>, target?: Record<string, unknown>): Promise<unknown>;
  formatEntityName?: (stateObj: HassEntityState) => string;
}
