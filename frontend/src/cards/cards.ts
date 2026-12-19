// Inhalt der Karten multisite-site-card und multisite-floor-card und ihr Editor; lazy geladen von shell.ts.
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { loadCore } from "../shared/core.ts";
import { t } from "../shared/i18n.ts";
import type { ConfigPayload, HomeAssistant } from "../shared/types.ts";
import { apiError } from "../shared/ws.ts";
import type * as Core from "../wasm/pkg/msp_wasm.js";
import { fetchConfig, resolveSites, watchConfig } from "./config.ts";
import { cardView, floorSummary, navigate, powerText, siteSummary, viewPath, type Hass } from "./model.ts";
import type { CardConfig } from "./shell.ts";
import { td, tn, type DashKey } from "./texts.ts";

/** hass, Kartenkonfiguration und die Konfiguration der Integration (gemeinsames Abo, siehe config.ts). */
class Base extends LitElement {
  static properties = {
    hass: { attribute: false },
    config: { attribute: false },
    payload: { state: true },
    error: { state: true },
    core: { state: true },
  };
  declare hass?: Hass;
  declare config?: CardConfig;
  declare payload?: ConfigPayload;
  declare error?: unknown;
  declare core?: typeof Core;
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

  /** WASM erst, wenn eine Karte ihn braucht (sites_resolve). */
  protected needCore(): void {
    void loadCore().then((core) => (this.core = core), (err: unknown) => (this.error = err));
  }

  protected resolved(sites = this.payload?.sites) {
    return sites && this.core && this.hass ? resolveSites(this.core, sites, this.hass) : undefined;
  }
}

class CardContent extends Base {
  /** Rahmen im Stil von ha-card; antippbar nur mit gültigem Inhalt. */
  protected card(body: TemplateResult, ok: boolean, image?: string | null): TemplateResult {
    const style = image ? `--image: url(${JSON.stringify(image)})` : "";
    return ok
      ? html`<button class="card ${image ? "image" : ""}" style=${style} @click=${this.#open}>${body}</button>`
      : html`<div class="card">${body}</div>`;
  }

  /** Laden oder Fehler; undefined, sobald die Konfiguration da ist. */
  protected pending(): TemplateResult | undefined {
    if (this.error) return this.message(`${td(this.hass, "dash.no_config")}: ${apiError(this.error).message}`);
    if (!this.payload) return this.message(t(this.hass, "common.loading"));
    return undefined;
  }

  protected message(text: string): TemplateResult {
    return this.card(html`<div class="message">${text}</div>`, false);
  }

  #open = () => {
    if (this.config) navigate(viewPath(location.pathname, cardView(this.config)));
  };

  static styles = css`
    :host { display: block; height: 100%; }
    .card { box-sizing: border-box; width: 100%; height: 100%; min-height: 112px; margin: 0; padding: 12px;
      display: flex; flex-direction: column; justify-content: space-between; gap: 4px; overflow: hidden;
      font: inherit; text-align: start; color: var(--primary-text-color);
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border-radius: var(--ha-card-border-radius, 12px);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
      box-shadow: var(--ha-card-box-shadow, none); -webkit-tap-highlight-color: transparent; }
    button.card { cursor: pointer; transition: transform 0.1s ease-out; }
    button.card:active { transform: scale(0.97); }
    button.card:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
    @media (hover: hover) {
      button.card:not(.image):hover { background-image: linear-gradient(color-mix(in srgb, var(--primary-text-color) 5%, transparent) 0 0); }
    }
    .card.image { color: #fff; border-color: transparent;
      background: linear-gradient(transparent 25%, rgba(0, 0, 0, 0.7)), var(--image) center / cover, var(--secondary-background-color, #e5e5e5); }
    .top { display: flex; align-items: flex-start; gap: 8px; min-height: 36px; }
    .icon { display: flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px; border-radius: 50%;
      color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 20%, transparent); --mdc-icon-size: 22px; }
    .warn { margin-inline-start: auto; padding: 4px; border-radius: 50%; color: var(--error-color, #db4437);
      background: var(--card-background-color, #fff); --mdc-icon-size: 20px; }
    .badge { margin-inline-start: auto; padding: 2px 8px; border-radius: 12px; white-space: nowrap; font-size: var(--ha-font-size-s, 12px);
      font-weight: var(--ha-font-weight-medium, 500); background: color-mix(in srgb, var(--state-active-color, #ffc107) 30%, transparent); }
    .name { font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-medium, 500); line-height: 1.3;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .info { min-height: 1.3em; font-size: var(--ha-font-size-m, 14px); line-height: 1.3; color: var(--secondary-text-color);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .image .info { color: rgba(255, 255, 255, 0.85); }
    .message { margin: auto 0; color: var(--secondary-text-color); font-size: var(--ha-font-size-m, 14px); }
  `;
}

/** Standort: Bild oder Icon, Name, „n Lichter an“, Leistung des Energieknotens, Warnsymbol bei offenen Türen/Schlössern. */
class SiteCardContent extends CardContent {
  connectedCallback(): void {
    super.connectedCallback();
    this.needCore();
  }

  render() {
    const { hass, config, payload } = this;
    if (!hass || !config) return nothing;
    const pending = this.pending();
    if (pending || !payload) return pending;
    const site = payload.sites.sites.find((s) => s.id === config.site);
    if (!site) return this.message(td(hass, "dash.site_missing", { id: config.site ?? "" }));
    const areas = this.resolved()?.[site.id]?.areas;
    const summary = areas && siteSummary(hass, areas, payload.sites.general.hide_label);
    const lights = summary && (summary.lights ? tn(hass, "dash.lights_on", summary.lights) : td(hass, "dash.lights_off"));
    const power = powerText(hass, payload.energy.nodes.find((n) => n.id === site.energy_node));
    const names = (summary?.open ?? []).map((id) => hass.formatEntityName?.(hass.states[id]) ?? id).join(", ");
    return this.card(
      html`<div class="top">
          ${site.image ? nothing : html`<span class="icon"><ha-icon .icon=${site.icon}></ha-icon></span>`}
          ${names ? html`<ha-icon class="warn" icon="mdi:alert-circle" role="img" title=${td(hass, "dash.open", { names })} aria-label=${td(hass, "dash.open", { names })}></ha-icon>` : nothing}
        </div>
        <div>
          <div class="name">${site.name || site.id}</div>
          <div class="info">${[lights, power].filter(Boolean).join(" · ")}</div>
        </div>`,
      true,
      site.image,
    );
  }
}

/** Etage: Name, Anzahl Räume und Geräte, „n an“. */
class FloorCardContent extends CardContent {
  render() {
    const { hass, config, payload } = this;
    if (!hass || !config) return nothing;
    const pending = this.pending();
    if (pending || !payload) return pending;
    const floor = hass.floors[config.floor ?? ""];
    if (!floor) return this.message(td(hass, "dash.floor_missing", { id: config.floor ?? "" }));
    const s = floorSummary(hass, floor.floor_id, payload.sites.general);
    return this.card(
      html`<div class="top">
          <span class="icon"><ha-icon .icon=${floor.icon || "mdi:layers"}></ha-icon></span>
          ${s.on ? html`<span class="badge">${td(hass, "dash.on", { n: s.on })}</span>` : nothing}
        </div>
        <div>
          <div class="name">${floor.name}</div>
          <div class="info">${tn(hass, "dash.rooms", s.rooms)} · ${tn(hass, "dash.devices", s.devices)}</div>
        </div>`,
      true,
    );
  }
}

/** Startwert in der Kartenauswahl: erster Standort bzw. erste Etage des ersten Standorts mit Etagen. */
export async function stubConfig(hass: HomeAssistant, floor: boolean): Promise<Partial<CardConfig>> {
  try {
    const payload = await fetchConfig(hass);
    if (!floor) return payload.sites.sites[0] ? { site: payload.sites.sites[0].id } : {};
    const resolved = resolveSites(await loadCore(), payload.sites, hass);
    const site = payload.sites.sites.find((s) => resolved[s.id]?.floors.length);
    return site ? { site: site.id, floor: resolved[site.id].floors[0] } : {};
  } catch (err) {
    console.error(err);
    return {};
  }
}

/** Schlichter Karteneditor: Standort, bei der Etagen-Karte die Etage, optional der View-Pfad. */
class CardEditor extends Base {
  setConfig(config: CardConfig): void {
    this.config = config;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.needCore();
  }

  render() {
    const { hass, config, payload } = this;
    if (!hass || !config) return nothing;
    const floors = (config.site && this.resolved()?.[config.site]?.floors) || [];
    return html`
      ${this.#select("site", "dash.editor.site", (payload?.sites.sites ?? []).map((s) => [s.id, s.name || s.id]))}
      ${this.#isFloor() ? this.#select("floor", "dash.editor.floor", floors.map((f) => [f, hass.floors[f]?.name ?? f])) : nothing}
      <label>${td(hass, "dash.editor.view")}
        <input .value=${config.view ?? ""} placeholder=${cardView({ ...config, view: undefined })}
          @change=${(e: Event) => this.#set("view", (e.target as HTMLInputElement).value.trim())} />
      </label>
    `;
  }

  #isFloor = () => this.config?.type.endsWith("floor-card") ?? false;

  #select(key: "site" | "floor", label: DashKey, options: string[][]) {
    const value = this.config?.[key] ?? "";
    // unbekannter Wert (z. B. gelöschter Standort) bleibt sichtbar, statt still ersetzt zu werden
    if (value && !options.some(([id]) => id === value)) options = [[value, value], ...options];
    return html`<label>${td(this.hass, label)}
      <select @change=${(e: Event) => this.#set(key, (e.target as HTMLSelectElement).value)}>
        ${value ? nothing : html`<option value="" selected></option>`}
        ${options.map(([id, name]) => html`<option value=${id} ?selected=${id === value}>${name}</option>`)}
      </select>
    </label>`;
  }

  #set(key: "site" | "floor" | "view", value: string) {
    const config: CardConfig = { ...this.config!, [key]: value || undefined };
    if (key === "site" && this.#isFloor()) config.floor = this.resolved()?.[value]?.floors[0]; // Etage gehört zum Standort
    if (key !== "view") delete config.view; // Pfad folgt der Auswahl
    for (const k of ["site", "floor", "view"] as const) if (!config[k]) delete config[k];
    this.config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  static styles = css`
    :host { display: grid; gap: 16px; }
    label { display: grid; gap: 4px; color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); }
    select, input { box-sizing: border-box; width: 100%; min-height: 44px; padding: 0 12px; font: inherit; font-size: var(--ha-font-size-m, 14px);
      color: var(--primary-text-color); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5));
      border: 1px solid var(--divider-color, #e0e0e0); border-radius: var(--ha-border-radius-md, 8px); }
    select:focus-visible, input:focus-visible { outline: 2px solid var(--primary-color); outline-offset: -1px; }
  `;
}

customElements.define("multisite-site-card-content", SiteCardContent);
customElements.define("multisite-floor-card-content", FloorCardContent);
customElements.define("multisite-card-editor", CardEditor);
