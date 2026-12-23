// Dashboard der Vorschau: ruft die Strategie custom:multisite auf und zeigt die Views als Tabs.
// Eigene Karten (custom:multisite-*) laufen echt, HA-Karten erscheinen als Platzhalter (Typ, Entität, Name).
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { apiError } from "../src/shared/ws.ts";
import type { MockHass } from "./mock-hass.ts";
import { tx } from "./texts.ts";

type CardConfig = Record<string, unknown> & { type: string };
interface View {
  path?: string;
  title?: string;
  icon?: string;
  type?: string;
  subview?: boolean;
  visible?: boolean | { user: string }[];
  badges?: CardConfig[];
  cards?: CardConfig[];
  sections?: { type?: string; title?: string; column_span?: number; cards?: CardConfig[] }[];
}
type Strategy = { generate(config: object, hass: MockHass): Promise<{ views: View[] }> };
type CardElement = HTMLElement & { hass?: MockHass; setConfig?(config: CardConfig): void };

const STRATEGY = "ll-strategy-dashboard-multisite";
const STACKS: Record<string, string> = { "vertical-stack": "column", "horizontal-stack": "row", grid: "grid" };

class DevDashboard extends LitElement {
  static properties = {
    hass: { attribute: false },
    views: { state: true },
    error: { state: true },
    current: { state: true },
  };
  declare hass?: MockHass;
  declare views: View[];
  declare error: string;
  declare current: string;
  #entities?: unknown;
  #cards = new WeakMap<CardConfig, CardElement>();
  #params = new URLSearchParams(location.search); // bleibt, auch wenn eine Karte die Adresse ändert

  constructor() {
    super();
    this.views = [];
    this.error = "";
    this.current = this.#params.get("view") ?? (location.pathname.endsWith(".html") ? "" : (location.pathname.split("/").pop() ?? ""));
  }

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("location-changed", this.#navigated);
    // in der Handy-Vorschau der Einrichtung: neuer Entwurf (in HA über config-refresh)
    window.frameElement?.addEventListener("multisite-draft", () => this.hass && void this.#generate(this.hass));
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("location-changed", this.#navigated);
  }

  // Wie HA: neu erzeugen, wenn sich die Register ändern, nicht bei jedem Zustandswechsel
  willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("hass") && this.hass && this.hass.entities !== this.#entities) {
      this.#entities = this.hass.entities;
      void this.#generate(this.hass);
    }
  }

  async #generate(hass: MockHass): Promise<void> {
    await Promise.race([customElements.whenDefined(STRATEGY), new Promise((resolve) => setTimeout(resolve, 3000))]);
    const strategy = customElements.get(STRATEGY) as unknown as Strategy | undefined;
    if (!strategy) {
      this.error = tx(hass, "dev.no_strategy");
      return;
    }
    try {
      // /<url_path>/<view> wie in HA; dev/dashboard.html nimmt ?dashboard=<id>
      const url_path = location.pathname.split("/")[1];
      const config = await hass.callWS<{ strategy: object }>({ type: "lovelace/config", url_path }).catch(() => undefined);
      this.views = (await strategy.generate(config?.strategy ?? { type: "custom:multisite", dashboard: this.#params.get("dashboard") ?? undefined }, hass)).views ?? [];
      this.error = this.views.length ? "" : tx(hass, "dev.no_views");
    } catch (err) {
      console.error(err);
      this.error = `${tx(hass, "dev.strategy_error")}: ${apiError(err).message}`;
    }
  }

  // Karten navigieren mit history.pushState + location-changed; der letzte Pfadteil ist die View
  #navigated = () => {
    const path = location.pathname.split("/").pop() ?? "";
    if (path.endsWith(".html")) return;
    this.#select(path);
  };

  #select(path: string) {
    this.current = path;
    this.#params.set("view", path);
    history.replaceState(null, "", `/dev/dashboard.html?${this.#params}`);
  }

  render() {
    if (!this.hass) return nothing;
    const userId = this.hass.user.id;
    const views = this.views.filter((v) => v.visible !== false && (!Array.isArray(v.visible) || v.visible.some((x) => x.user === userId)));
    const view = this.views.find((v) => v.path === this.current) ?? views[0]; // ohne Reiter trotzdem erreichbar, wie in HA
    return html`
      <nav>
        ${views.map((v) => html`<button class=${v === view ? "active" : ""} @click=${() => this.#select(v.path ?? "")} title=${v.path ?? ""}>
          ${v.subview ? html`<ha-icon icon="mdi:subdirectory-arrow-right"></ha-icon>` : nothing}
          ${v.icon ? html`<ha-icon icon=${v.icon}></ha-icon>` : nothing}<span>${v.title ?? v.path}</span>
        </button>`)}
      </nav>
      ${this.error ? html`<p class="error">${this.error}</p>` : nothing}
      ${view ? this.#view(view) : nothing}
    `;
  }

  #view(view: View) {
    const badges = view.badges?.length ? html`<div class="badges">${view.badges.map((b) => this.#card(b))}</div>` : nothing;
    if (view.sections) {
      return html`${badges}<div class="sections">
        ${view.sections.map((s) => html`<div class="section" style=${s.column_span ? `grid-column: span ${s.column_span}` : ""}>
          ${s.title ? html`<h2>${s.title}</h2>` : nothing}${s.cards?.map((c) => this.#card(c, true))}
        </div>`)}
      </div>`;
    }
    return html`${badges}<div class=${view.type === "panel" ? "panel" : "masonry"}>${(view.type === "panel" ? view.cards?.slice(0, 1) : view.cards)?.map((c) => this.#card(c))}</div>`;
  }

  #card(config: CardConfig, inSection = false): TemplateResult {
    const span = (config.grid_options as { columns?: number | "full" } | undefined)?.columns ?? (config.type === "tile" ? 6 : 12);
    const style = inSection ? `grid-column: span ${span === "full" ? 12 : Math.min(12, span)}` : "";
    const stack = STACKS[config.type];
    if (stack && Array.isArray(config.cards)) {
      const columns = stack === "grid" ? Number(config.columns ?? 2) : 1;
      return html`<div class="stack ${stack}" style="${style};--columns:${columns}">${(config.cards as CardConfig[]).map((c) => this.#card(c))}</div>`;
    }
    if (!config.type.startsWith("custom:")) return this.#placeholder(config, style);
    let element = this.#cards.get(config);
    if (!element) {
      const tag = config.type.slice("custom:".length);
      if (!customElements.get(tag)) return this.#placeholder(config, style, `${tx(this.hass, "dev.card_missing")}: ${tag}`);
      element = document.createElement(tag) as CardElement;
      try {
        element.setConfig?.(config);
      } catch (err) {
        return this.#placeholder(config, style, `${tx(this.hass, "dev.card_error")}: ${apiError(err).message}`);
      }
      this.#cards.set(config, element);
    }
    element.hass = this.hass;
    return html`<div class="card" style=${style}>${element}</div>`;
  }

  #placeholder(config: CardConfig, style: string, error = "") {
    const name = config.name ?? config.heading ?? config.title;
    return html`<div class="placeholder ${config.type} ${error ? "failed" : ""}" style=${style}>
      <span class="type">${config.type}</span>
      ${config.entity ? html`<span class="entity">${config.entity}</span>` : nothing}
      ${typeof name === "string" ? html`<span class="name">${name}</span>` : nothing}
      ${error ? html`<span class="error">${error}</span>` : nothing}
    </div>`;
  }

  static styles = css`
    :host { display: block; min-height: 100vh; box-sizing: border-box; padding-bottom: env(safe-area-inset-bottom); }
    nav { position: sticky; top: 0; z-index: 1; display: flex; overflow-x: auto; background: var(--app-header-background-color);
      border-bottom: 1px solid var(--divider-color); padding-top: env(safe-area-inset-top); }
    nav button { display: flex; align-items: center; gap: 6px; min-height: 48px; padding: 0 16px; border: 0; background: none; cursor: pointer;
      color: var(--secondary-text-color); font: inherit; white-space: nowrap; border-bottom: 2px solid transparent; --mdc-icon-size: 20px; }
    nav button.active { color: var(--primary-color); border-bottom-color: var(--primary-color); }
    p.error { margin: 16px; }
    .error { color: var(--error-color); }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; padding: 16px 16px 0; }
    .badges .placeholder { border-radius: var(--ha-border-radius-pill); min-height: 36px; padding: 4px 12px; flex-direction: row; }
    .sections { display: grid; gap: 24px 16px; padding: 16px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); max-width: 1680px; margin: 0 auto; }
    .section { display: grid; grid-template-columns: repeat(12, 1fr); gap: 8px; align-content: start; }
    .section > h2 { grid-column: 1 / -1; margin: 0; font-size: var(--ha-font-size-l); }
    .masonry { display: flex; flex-direction: column; gap: 8px; padding: 8px; max-width: 500px; margin: 0 auto; }
    .panel { height: calc(100vh - 49px); }
    .stack { display: flex; gap: 8px; }
    .stack.column { flex-direction: column; }
    .stack.grid { display: grid; grid-template-columns: repeat(var(--columns), 1fr); }
    .card { min-width: 0; }
    .placeholder { display: flex; flex-direction: column; justify-content: center; gap: 2px; min-height: 56px; min-width: 0; box-sizing: border-box;
      padding: 8px 12px; border: 1px dashed var(--divider-color); border-radius: var(--ha-card-border-radius, 12px);
      background: var(--card-background-color); color: var(--secondary-text-color); font-size: var(--ha-font-size-s); overflow: hidden; }
    .placeholder.heading { background: none; border-style: none; min-height: 40px; }
    .placeholder.failed { border-color: var(--error-color); }
    .placeholder span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .placeholder .type { font-weight: var(--ha-font-weight-medium); color: var(--primary-text-color); }
    .placeholder .name { color: var(--primary-text-color); font-size: var(--ha-font-size-m); }
  `;
}

customElements.define("msp-dev-dashboard", DevDashboard);
