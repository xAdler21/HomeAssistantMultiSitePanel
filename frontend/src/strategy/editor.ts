// Schlichter Editor der Strategie-Optionen (Dashboard bearbeiten → Strategie): navbar und energy, Standard jeweils an.
import { LitElement, css, html, nothing } from "lit";
import { td, type DashKey } from "../cards/texts.ts";
import type { HomeAssistant } from "../shared/types.ts";
import type { StrategyConfig } from "./input.ts";

const OPTIONS: ["navbar" | "energy", DashKey][] = [
  ["navbar", "dash.editor.navbar"],
  ["energy", "dash.editor.energy"],
];

class StrategyEditor extends LitElement {
  static properties = { hass: { attribute: false }, config: { state: true } };
  declare hass?: HomeAssistant;
  declare config?: StrategyConfig;

  setConfig(config: StrategyConfig): void {
    this.config = config;
  }

  render() {
    const config = this.config;
    if (!config) return nothing;
    return OPTIONS.map(
      ([key, label]) => html`<label>
        <input type="checkbox" .checked=${config[key] !== false} @change=${(e: Event) => this.#toggle(key, (e.target as HTMLInputElement).checked)} />
        ${td(this.hass, label)}
      </label>`,
    );
  }

  /** Nur Abweichungen vom Standard ins YAML schreiben. */
  #toggle(key: "navbar" | "energy", on: boolean) {
    const config: StrategyConfig = { ...this.config!, [key]: false };
    if (on) delete config[key];
    this.config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  static styles = css`
    :host { display: block; }
    label { display: flex; align-items: center; gap: 12px; min-height: 44px; cursor: pointer; color: var(--primary-text-color); }
    input { width: 20px; height: 20px; margin: 0; accent-color: var(--primary-color); }
  `;
}

customElements.define("multisite-strategy-editor", StrategyEditor);
