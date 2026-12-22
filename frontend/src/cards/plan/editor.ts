// Editor der Lageplan-Karte (Auswahl des Plans) und Startwert der Kartenauswahl.
import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { ConfigPayload, HomeAssistant } from "../../shared/types.ts";
import type { Plan } from "../../shared/ws.ts";
import { fetchConfig, watchConfig } from "../config.ts";
import type { PlanCardConfig } from "./shell.ts";
import { tp } from "./texts.ts";

/** Startwert: erster Plan, der kein Entwurf ist, am liebsten mit Bild. */
export async function stubConfig(hass: HomeAssistant): Promise<Partial<PlanCardConfig>> {
  try {
    const plans = ((await fetchConfig(hass)).plans as Plan[]).filter((p) => !p.draft);
    const plan = plans.find((p) => p.image) ?? plans[0];
    return plan ? { plan: plan.id } : {};
  } catch (err) {
    console.error(err);
    return {};
  }
}

class PlanCardEditor extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, payload: { state: true } };
  declare hass?: HomeAssistant;
  declare config?: PlanCardConfig;
  declare payload?: ConfigPayload;
  #unwatch?: () => void;

  setConfig(config: PlanCardConfig): void {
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
    const value = config.plan ?? "";
    const sites = payload?.sites.sites ?? [];
    const options = ((payload?.plans ?? []) as Plan[]).map((p) => [p.id, [p.name || p.id, sites.find((s) => s.id === p.site)?.name].filter(Boolean).join(" · ")]);
    // unbekannter Wert (z. B. gelöschter Plan) bleibt sichtbar, statt still ersetzt zu werden
    if (value && !options.some(([id]) => id === value)) options.unshift([value, value]);
    return html`<label>${tp(hass, "plan.editor.plan")}
      <select @change=${(e: Event) => this.#set((e.target as HTMLSelectElement).value)}>
        ${value ? nothing : html`<option value="" .selected=${live(true)}></option>`}
        ${options.map(([id, name]) => html`<option value=${id} .selected=${live(id === value)}>${name}</option>`)}
      </select>
    </label>`;
  }

  #set(plan: string) {
    this.config = { ...this.config!, plan };
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this.config }, bubbles: true, composed: true }));
  }

  static styles = css`
    label { display: grid; gap: 4px; color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); }
    select { box-sizing: border-box; width: 100%; min-height: 44px; padding: 0 12px; font: inherit; font-size: var(--ha-font-size-m, 14px);
      color: var(--primary-text-color); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5));
      border: 1px solid var(--divider-color, #e0e0e0); border-radius: var(--ha-border-radius-md, 8px); }
    select:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -1px; }
  `;
}

customElements.define("multisite-plan-card-editor", PlanCardEditor);
