// Hülle der Dashboard-Strategie (ohne Lit/WASM): HA ruft nur die statischen Methoden des registrierten Elements
// (panels/lovelace/strategies/get-strategy.ts), erst dann werden Erzeugung bzw. Editor geladen.
import type { HomeAssistant } from "../shared/types.ts";
import type { StrategyConfig } from "./input.ts";

export class MultisiteStrategy extends HTMLElement {
  static async generate(config: StrategyConfig, hass: HomeAssistant): Promise<unknown> {
    return (await import("./generate.ts")).generate(config, hass);
  }

  static async getConfigElement(): Promise<HTMLElement> {
    await import("./editor.ts");
    return document.createElement("multisite-strategy-editor");
  }
}
