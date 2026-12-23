// Schlanke Hüllen der Karten (ohne Lit): multisite.ts registriert sie auf jeder HA-Seite, den Inhalt (cards.ts)
// samt Editor lädt erst das erste Anzeigen bzw. Bearbeiten. Die Hülle reicht hass/config/preview durch.
import type { HomeAssistant } from "../shared/types.ts";
import { pageLang, td } from "./texts.ts";

export interface CardConfig {
  type: string;
  site?: string;
  floor?: string;
  /** View-Pfad im Dashboard; fehlt er, gilt `<site>` bzw. `<site>-<floor>` wie in der Strategie */
  view?: string;
  [extra: string]: unknown;
}

class Lazy extends HTMLElement {
  /** Tag des eigentlichen Elements in cards.ts */
  static content = "";
  #props: Record<string, unknown> = {};
  #inner?: HTMLElement;

  set hass(hass: unknown) {
    this.#set("hass", hass);
  }
  get hass(): unknown {
    return this.#props.hass;
  }
  set preview(preview: unknown) {
    this.#set("preview", preview);
  }

  setConfig(config: CardConfig): void {
    this.#set("config", config);
  }

  connectedCallback(): void {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{display:block;height:100%}</style>";
    import("./cards.ts").then(
      () => {
        this.#inner = Object.assign(document.createElement((this.constructor as typeof Lazy).content), this.#props);
        root.append(this.#inner);
      },
      (err: unknown) => {
        console.error(err);
        root.append(String(err));
      },
    );
  }

  #set(key: string, value: unknown) {
    this.#props[key] = value;
    if (this.#inner) Object.assign(this.#inner, { [key]: value });
  }
}

class LazyCard extends Lazy {
  static floor = false;

  setConfig(config: CardConfig): void {
    if (!config?.site) throw new Error(td(pageLang(), "dash.need_site"));
    if ((this.constructor as typeof LazyCard).floor && !config.floor) throw new Error(td(pageLang(), "dash.need_floor"));
    super.setConfig(config);
  }

  getCardSize(): number {
    return 2;
  }

  /** sections-View: halbe Breite (2 × 2 auf dem iPhone), zwei Zeilen */
  getGridOptions() {
    return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
  }

  static async getConfigElement(): Promise<HTMLElement> {
    await import("./cards.ts");
    return document.createElement("multisite-card-editor");
  }

  static async getStubConfig(hass: HomeAssistant): Promise<Partial<CardConfig>> {
    return (await import("./cards.ts")).stubConfig(hass, this.floor);
  }
}

export class SiteCard extends LazyCard {
  static content = "multisite-site-card-content";
}

export class FloorCard extends LazyCard {
  static content = "multisite-floor-card-content";
  static floor = true;
}

/** Panik und Alles aus: nur von der Strategie erzeugt, darum ohne Editor und nicht in der Kartenauswahl */
export class ActionCard extends Lazy {
  static content = "multisite-action-card-content";

  setConfig(config: CardConfig): void {
    if (!Array.isArray(config?.calls)) throw new Error("calls");
    super.setConfig(config);
  }

  getCardSize(): number {
    return 1;
  }

  getGridOptions() {
    return { columns: 6, rows: 1, min_columns: 4, min_rows: 1 };
  }
}
