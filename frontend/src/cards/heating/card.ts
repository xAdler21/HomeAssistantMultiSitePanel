// Inhalt von multisite-heating-card {system}: Heizungsschema nach Vorlage (heating_templates) mit der Zuordnung aus
// energy.heating_systems. Kessel oben, darunter Vorlauf/Rücklauf zu Warmwasser und Heizkreisen. Lazy geladen von shell.ts.
import { css, html, nothing, svg, type PropertyValues } from "lit";
import type * as Core from "../../wasm/pkg/msp_wasm.js";
import { EnergyBase } from "../energy-flow/base.ts";
import { te } from "../energy-flow/texts.ts";
import { langOf, numeric, sensorsChanged } from "../energy-flow/units.ts";
import { isActive, schema, tone, type HeatingSystem, type Item, type Template } from "./model.ts";
import { th } from "./texts.ts";

let templates: Record<string, Template> | undefined;
const loadTemplates = (core: typeof Core) => (templates ??= JSON.parse(core.heating_templates()) as Record<string, Template>);

/** Ein- und Ausschalt-Werte: hervorgehoben, wenn an */
const SWITCHES = new Set(["boiler.burner", "boiler.pump", "dhw.charge_pump", "pump"]);

class HeatingCardContent extends EnergyBase {
  #entities: Record<string, string> = {};
  #states?: Record<string, unknown>;

  /** Nur hass geändert: neu zeichnen, wenn sich ein zugeordneter Wert geändert hat. */
  shouldUpdate(changed: PropertyValues<this>): boolean {
    if (changed.size === 1 && changed.has("hass") && this.hass && this.#states) return sensorsChanged(this.#entities, this.#states, this.hass.states);
    return true;
  }

  render() {
    const { hass, config, payload, core } = this;
    if (!hass || !config) return nothing;
    const systems = payload?.energy.heating_systems ?? [];
    const system = systems.find((s) => s.id === config.system);
    const node = system && payload?.energy.nodes.find((n) => n.id === system.node);
    const title = system?.name || node?.name || config.system || "";
    const message = (text: string) => this.frame(title, html`<div class="message">${text}</div>`);
    const pending = this.pending();
    if (pending || !payload || !core) return message(pending ?? "");
    if (!system) return message(systems.length ? th(hass, "heating.system_missing", { id: config.system ?? "" }) : th(hass, "heating.none"));
    const s = schema(system, loadTemplates(core)[system.template], langOf(hass));
    this.#watch(system);
    const outdoor = s.outdoor ? this.#chip(s.outdoor, "outdoor") : nothing;
    const boilerItems = [...s.boiler, ...s.free];
    const rows = [
      ...(s.dhw.length ? [{ name: th(hass, "heating.dhw"), items: s.dhw, flow: "dhw.temp", pump: "dhw.charge_pump", icon: "mdi:water-boiler" }] : []),
      ...s.circuits.map((c) => ({ name: c.name, items: c.items, flow: "flow_temp", pump: "pump", icon: "mdi:radiator" })),
    ];
    const value = (items: Item[], key: string) => items.find((i) => i.key === key)?.entity;
    const supply = tone(this.#number(value(s.boiler, "boiler.flow_temp")));
    const back = tone(this.#number(value(s.boiler, "boiler.return_temp")));
    const burner = value(s.boiler, "boiler.burner");
    const flame = burner ? (isActive(hass.states[burner]?.state) ? "on" : "off") : "none";
    const boilerPump = value(s.boiler, "boiler.pump");
    const empty = !boilerItems.length && !rows.some((r) => r.items.length) && !s.outdoor;
    return this.frame(
      title,
      html`<div class="box boiler">
          <div class="box-head">
            <ha-icon class="flame ${flame}" icon=${flame === "off" ? "mdi:fire-off" : flame === "on" ? "mdi:fire" : "mdi:water-boiler"}></ha-icon>
            <span>${node?.name && node.name !== title ? node.name : th(hass, "heating.boiler")}</span>
          </div>
          ${boilerItems.length ? html`<div class="chips">${boilerItems.map((i) => this.#chip(i))}</div>` : nothing}
        </div>
        ${empty ? html`<div class="message">${th(hass, "heating.no_values")}</div>` : nothing}
        ${rows.length
          ? html`<div class="pipes">
              <div class="link" style="--supply: var(--pipe-${supply}); --return: var(--pipe-${back})">
                <span class="bus supply"></span><span class="bus return"></span>
                ${boilerPump ? this.#pump(boilerPump, "boiler-pump") : nothing}
              </div>
              ${rows.map((r) => {
                const flow = tone(this.#number(value(r.items, r.flow)));
                const pump = value(r.items, r.pump);
                const chips = r.items.filter((i) => i.key !== r.pump); // die Pumpe steht als Symbol im Rohr
                return html`<div class="row" style="--supply: var(--pipe-${supply}); --return: var(--pipe-${back}); --branch: var(--pipe-${flow})">
                  <span class="bus supply"></span><span class="bus return"></span>
                  <span class="branch supply"></span><span class="branch return"></span>
                  ${pump ? this.#pump(pump) : nothing}
                  <div class="box">
                    <div class="box-head"><ha-icon icon=${r.icon}></ha-icon><span>${r.name}</span></div>
                    ${chips.length ? html`<div class="chips">${chips.map((i) => this.#chip(i))}</div>` : nothing}
                  </div>
                </div>`;
              })}
            </div>`
          : nothing}`,
      outdoor,
    );
  }

  /** Zugeordnete Entitäten merken, damit nur deren Änderungen neu zeichnen. */
  #watch(system: HeatingSystem) {
    const all = [...Object.values(system.mapping ?? {}), ...(system.circuits ?? []).flatMap((c) => Object.values(c.mapping ?? {}))];
    this.#entities = Object.fromEntries(all.filter(Boolean).map((e) => [e, e]));
    this.#states = this.hass!.states;
  }

  #number(entity: string | undefined): number | null {
    return entity ? numeric(this.hass!.states[entity]?.state) : null;
  }

  #text(entity: string): string {
    const hass = this.hass!;
    const s = hass.states[entity];
    if (!s) return th(hass, "heating.missing_entity");
    if (s.state === "unavailable" || s.state === "unknown") return te(hass, "energy.status.unavailable");
    return hass.formatEntityState?.(s) ?? `${s.state} ${s.attributes.unit_of_measurement ?? ""}`.trim();
  }

  #chip(item: Item, cls = "") {
    const on = SWITCHES.has(item.key) && isActive(this.hass!.states[item.entity]?.state);
    const missing = !this.hass!.states[item.entity];
    return html`<button class="chip ${cls} ${on ? "on" : ""} ${missing ? "missing" : ""}" title=${item.entity} @click=${() => this.moreInfo(item.entity)}>
      <span class="label">${item.label}</span><span class="state">${this.#text(item.entity)}</span>
    </button>`;
  }

  /** Pumpensymbol (Kreis mit Dreieck), dreht sich, solange die Pumpe läuft; antippbar. */
  #pump(entity: string, cls = "") {
    const on = isActive(this.hass!.states[entity]?.state);
    const label = th(this.hass, on ? "heating.pump_on" : "heating.pump_off");
    return html`<button class="pump ${cls} ${on ? "on" : ""}" title=${label} aria-label=${label} @click=${() => this.moreInfo(entity)}>
      <svg viewBox="-12 -12 24 24" aria-hidden="true">${svg`<circle r="10.5"></circle><path class="rotor" d="M-4.5 -6.5 L7 0 L-4.5 6.5 Z"></path>`}</svg>
    </button>`;
  }

  static styles = [
    EnergyBase.styles,
    css`
      :host { --pipe-hot: #e53935; --pipe-warm: #fb8c00; --pipe-cold: #1e88e5; --pipe-idle: var(--disabled-color, #bdbdbd); }
      .box { box-sizing: border-box; min-width: 0; padding: 8px; border-radius: 12px;
        background: color-mix(in srgb, var(--primary-text-color) 4%, var(--card-background-color, #fff));
        border: 1px solid var(--divider-color, #e0e0e0); }
      .box-head { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 0 4px; font-weight: var(--ha-font-weight-medium, 500);
        --mdc-icon-size: 20px; }
      .box-head ha-icon { color: var(--secondary-text-color); }
      .flame.on { color: var(--energy-heat-color, #e65100); }
      .chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
      .chip { display: grid; align-content: center; min-height: 44px; min-width: 72px; padding: 4px 8px; border: 0; border-radius: 8px;
        background: var(--card-background-color, #fff); color: var(--primary-text-color); font: inherit; text-align: start; cursor: pointer; }
      .chip .label { color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); }
      .chip .state { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); white-space: nowrap; }
      .chip.on .state { color: var(--state-active-color, #ffc107); }
      .chip.missing .state { color: var(--error-color, #db4437); font-weight: normal; }
      .chip.outdoor { background: none; }
      @media (hover: hover) { .chip:hover, .pump:hover { background: color-mix(in srgb, var(--primary-text-color) 8%, var(--card-background-color, #fff)); } }
      /* Rohre: Vorlauf bei x = 18 px, Rücklauf bei x = 34 px; Abzweige zur Box rechts */
      .pipes { display: grid; }
      .link, .row { position: relative; }
      .link { height: 24px; }
      .row { display: grid; grid-template-columns: 88px 1fr; padding: 6px 0; }
      .row .box { grid-column: 2; }
      .bus, .branch { position: absolute; display: block; }
      .bus { width: 4px; top: 0; bottom: 0; border-radius: 2px; }
      .bus.supply { left: 16px; background: var(--supply); }
      .bus.return { left: 32px; background: var(--return); }
      .row:last-child .bus.supply { bottom: calc(50% + 6px); }
      .row:last-child .bus.return { bottom: calc(50% - 10px); }
      .branch { height: 4px; right: calc(100% - 88px); border-radius: 2px; }
      .branch.supply { left: 16px; top: calc(50% - 10px); background: var(--branch); }
      .branch.return { left: 32px; top: calc(50% + 6px); background: var(--return); }
      .pump { position: absolute; left: 40px; top: calc(50% - 30px); display: flex; align-items: center; justify-content: center;
        width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; }
      .pump.boiler-pump { left: -4px; top: -10px; }
      .pump svg { width: 26px; height: 26px; overflow: visible; }
      .pump circle { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5px; }
      .pump .rotor { fill: var(--secondary-text-color); }
      .pump.on circle { stroke: var(--state-active-color, #ffc107); }
      .pump.on .rotor { fill: var(--state-active-color, #ffc107); animation: spin 1.2s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .pump.on .rotor { animation: none; } }
    `,
  ];
}

customElements.define("multisite-heating-card-content", HeatingCardContent);
