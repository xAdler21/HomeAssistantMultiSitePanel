// Schlichter Editor der Energie-Karten (Medium und Standort bzw. Heizanlage) und Startwerte der Kartenauswahl.
import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { ConfigPayload, HomeAssistant } from "../../shared/types.ts";
import { fetchConfig, watchConfig } from "../config.ts";
import { MEDIA, type EnergyCardConfig, type EnergyCardKind } from "./shell.ts";
import { mediumName, te, type EnergyKey } from "./texts.ts";

/** Startwert: erstes vorhandene Medium (Strom zuerst) bzw. erste Heizanlage; ohne Konfiguration Strom. */
export async function stubConfig(hass: HomeAssistant, kind: EnergyCardKind): Promise<Partial<EnergyCardConfig>> {
  try {
    const { energy } = await fetchConfig(hass);
    if (kind === "heating") return energy.heating_systems[0] ? { system: energy.heating_systems[0].id } : {};
    return { medium: MEDIA.find((m) => energy.nodes.some((n) => n.medium === m && !n.hidden)) ?? "electricity" };
  } catch (err) {
    console.error(err);
    return kind === "heating" ? {} : { medium: "electricity" };
  }
}

class EnergyCardEditor extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, payload: { state: true } };
  declare hass?: HomeAssistant;
  declare config?: EnergyCardConfig;
  declare payload?: ConfigPayload;
  #unwatch?: () => void;

  setConfig(config: EnergyCardConfig): void {
    this.config = config;
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unwatch?.();
    this.#unwatch = undefined;
  }

  willUpdate(): void {
    if (this.hass && !this.#unwatch) this.#unwatch = watchConfig(this.hass, (payload) => (this.payload = payload));
  }

  render() {
    const { hass, config, payload } = this;
    if (!hass || !config) return nothing;
    if (config.type.endsWith("heating-card")) {
      const systems = (payload?.energy.heating_systems ?? []).map((s) => [s.id, s.name || s.id]);
      return this.#select("system", "energy.editor.system", systems, false);
    }
    const sites = (payload?.sites.sites ?? []).map((s) => [s.id, s.name || s.id]);
    return html`${this.#select("medium", "energy.editor.medium", MEDIA.map((m) => [m, mediumName(hass, m)]), false)}
      ${this.#select("site", "energy.editor.site", sites, true)}`;
  }

  #select(key: "medium" | "site" | "system", label: EnergyKey, options: string[][], optional: boolean) {
    const value = this.config?.[key] ?? "";
    // unbekannter Wert (z. B. gelöschte Anlage) bleibt sichtbar, statt still ersetzt zu werden
    if (value && !options.some(([id]) => id === value)) options = [[value, value], ...options];
    const empty = optional ? te(this.hass, "energy.editor.all_sites") : "";
    return html`<label>${te(this.hass, label)}
      <select @change=${(e: Event) => this.#set(key, (e.target as HTMLSelectElement).value)}>
        ${value && !optional ? nothing : html`<option value="" .selected=${live(!value)}>${empty}</option>`}
        ${options.map(([id, name]) => html`<option value=${id} .selected=${live(id === value)}>${name}</option>`)}
      </select>
    </label>`;
  }

  #set(key: "medium" | "site" | "system", value: string) {
    const config: EnergyCardConfig = { ...this.config!, [key]: value || undefined };
    if (!config[key]) delete config[key];
    this.config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  static styles = css`
    :host { display: grid; gap: 16px; }
    label { display: grid; gap: 4px; color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); }
    select { box-sizing: border-box; width: 100%; min-height: 44px; padding: 0 12px; font: inherit; font-size: var(--ha-font-size-m, 14px);
      color: var(--primary-text-color); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5));
      border: 1px solid var(--divider-color, #e0e0e0); border-radius: var(--ha-border-radius-md, 8px); }
    select:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -1px; }
  `;
}

customElements.define("multisite-energy-card-editor", EnergyCardEditor);
