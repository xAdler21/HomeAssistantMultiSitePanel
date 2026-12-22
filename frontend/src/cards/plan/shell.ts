// Schlanke Hülle der Lageplan-Karte (ohne Lit) wie cards/shell.ts: Inhalt und Editor laden erst bei Bedarf.
import type { HomeAssistant } from "../../shared/types.ts";
import { pageLang } from "../texts.ts";
import { tps } from "./shell-texts.ts";

export interface PlanCardConfig {
  type: string;
  plan?: string;
  [extra: string]: unknown;
}

export class PlanCard extends HTMLElement {
  #props: Record<string, unknown> = {};
  #inner?: HTMLElement;

  set hass(hass: unknown) {
    this.#set("hass", hass);
  }
  get hass(): unknown {
    return this.#props.hass;
  }

  setConfig(config: PlanCardConfig): void {
    if (!config?.plan) throw new Error(tps(pageLang(), "plan.card.need_plan"));
    this.#set("config", config);
  }

  getCardSize(): number {
    return 6;
  }

  /** sections-View: volle Breite, Höhe nach dem Seitenverhältnis des Bilds */
  getGridOptions() {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }

  connectedCallback(): void {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{display:block;height:100%}</style>";
    import("./card.ts").then(
      () => {
        this.#inner = Object.assign(document.createElement("multisite-plan-card-content"), this.#props);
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

  static async getConfigElement(): Promise<HTMLElement> {
    await import("./editor.ts");
    return document.createElement("multisite-plan-card-editor");
  }

  static async getStubConfig(hass: HomeAssistant): Promise<Partial<PlanCardConfig>> {
    return (await import("./editor.ts")).stubConfig(hass);
  }
}
