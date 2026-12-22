// Inhalt von multisite-plan-card {plan}: Titel und Lageplan; Antippen schaltet Harmloses, sonst „Weitere Infos“. Lazy geladen von shell.ts.
import { LitElement, css, html, nothing } from "lit";
import { t } from "../../shared/i18n.ts";
import type { ConfigPayload } from "../../shared/types.ts";
import { apiError, type Plan } from "../../shared/ws.ts";
import { watchConfig } from "../config.ts";
import type { Hass } from "../model.ts";
import { tapToggles } from "./model.ts";
import type { PlanCardConfig } from "./shell.ts";
import { tp } from "./texts.ts";
import "./view.ts";
import type { MarkerEvent } from "./view.ts";

class PlanCardContent extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, payload: { state: true }, error: { state: true } };
  declare hass?: Hass;
  declare config?: PlanCardConfig;
  declare payload?: ConfigPayload;
  declare error?: unknown;
  #unwatch?: () => void;

  connectedCallback(): void {
    super.connectedCallback();
    this.#watch();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unwatch?.();
    this.#unwatch = undefined;
  }

  willUpdate(): void {
    this.#watch();
  }

  #watch() {
    if (!this.hass || !this.isConnected || this.#unwatch) return;
    this.#unwatch = watchConfig(this.hass, (payload, error) => {
      this.payload = payload;
      this.error = error;
    });
  }

  render() {
    const { hass, config, payload, error } = this;
    if (!hass || !config) return nothing;
    const id = config.plan ?? "";
    const plan = (payload?.plans as Plan[] | undefined)?.find((p) => p.id === id);
    const message = error
      ? `${tp(hass, "plan.no_config")}: ${apiError(error).message}`
      : !payload
        ? t(hass, "common.loading")
        : !plan
          ? tp(hass, "plan.missing", { id })
          : plan.draft
            ? tp(hass, "plan.draft")
            : "";
    return html`<div class="card">
      <div class="title">${plan?.name || id}</div>
      ${message
        ? html`<div class="message" role=${payload || error ? "alert" : nothing}>${message}</div>`
        : html`<multisite-plan-view .hass=${hass} .plan=${plan} @plan-marker=${(e: MarkerEvent) => this.#act(plan!, e.detail)}></multisite-plan-view>`}
    </div>`;
  }

  #act(plan: Plan, { index, hold }: MarkerEvent["detail"]) {
    const entityId = plan.markers[index].entity_id;
    if (!hold && tapToggles(entityId, this.hass!.states[entityId])) {
      // Fehler zeigt HA selbst (hass-notification)
      this.hass!.callService("homeassistant", "toggle", { entity_id: entityId }).catch(() => {});
    } else {
      this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
    }
  }

  static styles = css`
    :host { display: block; height: 100%; }
    .card { box-sizing: border-box; height: 100%; padding: 12px; overflow: hidden; color: var(--primary-text-color);
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border-radius: var(--ha-card-border-radius, 12px);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
      box-shadow: var(--ha-card-box-shadow, none); }
    .title { margin: 0 4px 8px; font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-medium, 500); line-height: 1.3; }
    .message { margin: 8px 4px; color: var(--secondary-text-color); font-size: var(--ha-font-size-m, 14px); }
  `;
}

customElements.define("multisite-plan-card-content", PlanCardContent);
