// Schlanke Hüllen der Energie-Karten (ohne Lit) wie cards/shell.ts: Inhalt, Editor und WASM laden erst bei Bedarf.
import type { HomeAssistant } from "../../shared/types.ts";
import { pageLang } from "../texts.ts";
import { ts, type ShellKey } from "./shell-texts.ts";

export const MEDIA = ["electricity", "heat", "gas", "oil", "wood", "water"] as const;

export interface EnergyCardConfig {
  type: string;
  medium?: string;
  site?: string;
  /** shortcut: wird gespeichert, aber noch nicht ausgewertet (der Filter des Kerns kennt nur medium/site) */
  root?: string;
  system?: string;
  [extra: string]: unknown;
}

export type EnergyCardKind = "flow" | "balance" | "heating";

export class LazyEnergyCard extends HTMLElement {
  static kind: EnergyCardKind = "flow";
  /** Tag des eigentlichen Elements und sein Chunk */
  static content = "";
  static load: () => Promise<unknown> = () => Promise.resolve();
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
  /** Entwurf der Energie-Konfiguration (Vorschau im Einrichtungs-Panel) */
  set energy(energy: unknown) {
    this.#set("energy", energy);
  }

  setConfig(config: EnergyCardConfig): void {
    const kind = (this.constructor as typeof LazyEnergyCard).kind;
    const missing: ShellKey | undefined =
      kind === "heating" ? (config?.system ? undefined : "energy.need_system") : MEDIA.includes(config?.medium as never) ? undefined : "energy.need_medium";
    if (missing) throw new Error(ts(pageLang(), missing));
    this.#set("config", config);
  }

  getCardSize(): number {
    return 6;
  }

  /** sections-View: volle Breite, Höhe nach Inhalt */
  getGridOptions() {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }

  connectedCallback(): void {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{display:block;height:100%}</style>";
    const cls = this.constructor as typeof LazyEnergyCard;
    cls.load().then(
      () => {
        this.#inner = Object.assign(document.createElement(cls.content), this.#props);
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
    return document.createElement("multisite-energy-card-editor");
  }

  static async getStubConfig(hass: HomeAssistant): Promise<Partial<EnergyCardConfig>> {
    return (await import("./editor.ts")).stubConfig(hass, this.kind);
  }
}

export class EnergyFlowCard extends LazyEnergyCard {
  static kind: EnergyCardKind = "flow";
  static content = "multisite-energy-flow-card-content";
  static load = () => import("./card.ts");
}
