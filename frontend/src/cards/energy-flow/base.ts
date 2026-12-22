// Gemeinsame Basis der Energie-Karten (lazy): hass, Kartenkonfiguration, Konfiguration der Integration, WASM-Kern.
import { LitElement, css, html, type CSSResultGroup, type TemplateResult } from "lit";
import { loadCore } from "../../shared/core.ts";
import { t } from "../../shared/i18n.ts";
import type { ConfigPayload } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import type * as Core from "../../wasm/pkg/msp_wasm.js";
import { watchConfig } from "../config.ts";
import type { Hass } from "../model.ts";
import type { EnergyCardConfig } from "./shell.ts";
import { te } from "./texts.ts";

export class EnergyBase extends LitElement {
  /** braucht die Karte den WASM-Kern? */
  static wasm = true;
  static properties = {
    hass: { attribute: false },
    config: { attribute: false },
    payload: { state: true },
    error: { state: true },
    core: { state: true },
  };
  declare hass?: Hass;
  declare config?: EnergyCardConfig;
  declare payload?: ConfigPayload;
  declare error?: unknown;
  declare core?: typeof Core;
  #unwatch?: () => void;

  connectedCallback(): void {
    super.connectedCallback();
    this.#watch();
    if (!this.core && (this.constructor as typeof EnergyBase).wasm) void loadCore().then((core) => (this.core = core), (err: unknown) => (this.error = err));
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

  /** Laden oder Fehler; undefined, sobald Konfiguration und (falls nötig) Kern da sind. */
  protected pending(): string | undefined {
    if (this.error) return `${te(this.hass, "energy.no_config")}: ${apiError(this.error).message}`;
    if (!this.payload || (!this.core && (this.constructor as typeof EnergyBase).wasm)) return t(this.hass, "common.loading");
    return undefined;
  }

  /** Dialog „Weitere Infos“ wie showMoreInfoDialog im HA-Frontend. */
  protected moreInfo(entityId: string | null | undefined): void {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /** Rahmen im Stil von ha-card mit Kopfzeile. */
  protected frame(title: string, body: unknown, extra?: unknown): TemplateResult {
    return html`<div class="card"><div class="head"><span class="title">${title}</span>${extra}</div>${body}</div>`;
  }

  static styles: CSSResultGroup = css`
    :host { display: block; height: 100%; container-type: inline-size; }
    .card { box-sizing: border-box; height: 100%; padding: 12px 16px 16px; overflow: hidden; color: var(--primary-text-color);
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border-radius: var(--ha-card-border-radius, 12px);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
      box-shadow: var(--ha-card-box-shadow, none); }
    .head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 44px; margin-bottom: 8px; }
    .title { flex: 1 1 auto; font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-medium, 500); line-height: 1.3; }
    .message { margin: 8px 0; color: var(--secondary-text-color); font-size: var(--ha-font-size-m, 14px); }
    .hint { display: flex; gap: 8px; align-items: flex-start; margin: 8px 0 0; color: var(--secondary-text-color);
      font-size: var(--ha-font-size-s, 12px); --mdc-icon-size: 18px; }
    .hint ha-icon { color: var(--warning-color, #ffa600); flex: none; }
    @container (max-width: 420px) {
      .card { padding: 8px 12px 12px; }
      .head { min-height: 32px; margin-bottom: 4px; }
    }
    button { -webkit-tap-highlight-color: transparent; }
    button:focus-visible, [tabindex]:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
  `;
}
