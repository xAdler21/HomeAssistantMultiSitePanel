// Inhalt von multisite-heating-card {system}: Heizungsschema nach Vorlage (heating_templates) mit der Zuordnung aus
// energy.heating_systems. Oben die Wärmeerzeuger (Kessel, Kachelofen), darunter Vorlauf/Rücklauf zu Heizkreisen und
// Warmwasser, zuletzt alle übrigen Werte von EMS-ESP. Lazy geladen von shell.ts.
// Gesperrt lässt sich nichts verstellen; der Hauptschalter im Kopf gibt die Bedienung für fünf Minuten frei.
import { css, html, nothing, svg, type PropertyValues } from "lit";
import type * as Core from "../../wasm/pkg/msp_wasm.js";
import { EnergyBase } from "../energy-flow/base.ts";
import { te } from "../energy-flow/texts.ts";
import { langOf, numeric, sensorsChanged } from "../energy-flow/units.ts";
import { controllable, emsEntities, emsPart, isActive, mapped, schema, toggles, tone, valueName, type HeatingSystem, type Item, type Template } from "./model.ts";
import { th } from "./texts.ts";

let templates: Record<string, Template> | undefined;
const loadTemplates = (core: typeof Core) => (templates ??= JSON.parse(core.heating_templates()) as Record<string, Template>);

const UNLOCKED_MS = 5 * 60_000;
const BUFFER = ["source.buffer_top", "source.buffer_center", "source.buffer_bottom"];

interface Box {
  icon: string;
  name: string;
  items: Item[];
  /** Schlüssel des großen Werts, seines Sollwerts und der Pumpe */
  main: string;
  set: string;
  pump?: string;
  cls?: string;
}

class HeatingCardContent extends EnergyBase {
  static properties = { ...EnergyBase.properties, unlocked: { state: true }, note: { state: true }, all: { state: true } };
  declare unlocked: boolean;
  /** Hinweis nach dem Antippen, solange gesperrt ist */
  declare note: boolean;
  /** „Alle Werte“ aufgeklappt */
  declare all: boolean;
  #entities: Record<string, string> = {};
  #states?: Record<string, unknown>;
  #timer?: ReturnType<typeof setTimeout>;
  #until = 0;

  constructor() {
    super();
    this.unlocked = this.note = this.all = false;
  }

  connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.#expire);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this.#expire);
    this.#lock(true);
  }

  /** Der Timer steht, solange das iPhone die App anhält: beim Zurückkommen und vor jedem Bedienen die Uhr fragen. */
  #expire = () => {
    if (this.unlocked && Date.now() > this.#until) this.#lock(true);
  };

  /** Nur hass geändert: neu zeichnen, wenn sich ein gezeigter Wert geändert hat. */
  shouldUpdate(changed: PropertyValues<this>): boolean {
    if (changed.size === 1 && changed.has("hass") && this.hass && this.#states) return sensorsChanged(this.#entities, this.#states, this.hass.states);
    return true;
  }

  #lock(locked: boolean) {
    clearTimeout(this.#timer);
    this.unlocked = !locked;
    this.note = false;
    if (locked) return;
    this.#until = Date.now() + UNLOCKED_MS;
    this.#timer = setTimeout(() => this.#lock(true), UNLOCKED_MS);
  }

  /** Messwerte öffnen immer ihren Verlauf; was sich verstellen lässt, nur mit eingeschalteter Bedienung. */
  #tap(entity: string) {
    if (!controllable(entity)) return this.moreInfo(entity);
    this.#expire();
    if (!this.unlocked) {
      this.note = true;
      return;
    }
    this.#lock(false); // die fünf Minuten zählen ab der letzten Bedienung
    if (!toggles(entity)) return this.moreInfo(entity);
    // einen Fehler meldet HA selbst
    void this.hass!.callService(entity.split(".")[0], "toggle", { entity_id: entity }).catch(() => {});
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
    const all = emsEntities(hass, system);
    this.#entities = Object.fromEntries([...mapped(system), ...(this.all ? all : [])].map((e) => [e, e]));
    this.#states = hass.states;

    const value = (items: Item[], key: string) => items.find((i) => i.key === key)?.entity;
    const running = (id: string | undefined) => !!id && isActive(hass.states[id]?.state);
    const burner = value(s.boiler, "boiler.burner");
    const sources: Box[] = [
      {
        icon: !burner ? "mdi:water-boiler" : running(burner) ? "mdi:fire" : "mdi:fire-off",
        name: node?.name && node.name !== title ? node.name : th(hass, "heating.boiler"),
        items: [...s.boiler.filter((i) => i.key !== "boiler.pump"), ...s.free],
        main: "boiler.flow_temp",
        set: "boiler.flow_temp_set",
        cls: running(burner) ? "burning" : "",
      },
      ...(s.source.length
        ? [{ icon: "mdi:fireplace", name: system.source_name || th(hass, "heating.source"), items: s.source, main: "source.flow_temp", set: "", pump: "source.pump", cls: running(value(s.source, "source.pump")) ? "burning" : "" }]
        : []),
    ];
    const rows: Box[] = [
      ...s.circuits.map((c) => ({ icon: "mdi:radiator", name: c.name, items: c.items, main: "flow_temp", set: "flow_temp_set", pump: "pump" })),
      ...(s.dhw.length ? [{ icon: "mdi:water-thermometer", name: th(hass, "heating.dhw"), items: s.dhw, main: "dhw.temp", set: "dhw.temp_set", pump: "dhw.charge_pump" }] : []),
    ];
    const boilerPump = value(s.boiler, "boiler.pump");
    const supply = this.#pipe(value(s.boiler, "boiler.flow_temp") ?? value(s.source, "source.flow_temp"));
    const back = this.#pipe(value(s.boiler, "boiler.return_temp") ?? value(s.source, "source.return_temp"));
    const empty = !mapped(system).length;
    const controls = [...mapped(system), ...all].some(controllable);
    return this.frame(
      title,
      html`${this.unlocked || this.note
          ? html`<p class="note ${this.unlocked ? "free" : ""}" role="status">${th(hass, this.unlocked ? "heating.unlocked_note" : "heating.locked_note")}</p>`
          : nothing}
        <div class="sources">${sources.map((b) => this.#box(b))}</div>
        ${empty ? html`<div class="message">${th(hass, "heating.no_values")}</div>` : nothing}
        ${rows.length
          ? html`<div class="pipes" style="--supply: ${supply}; --return: ${back}">
              <div class="link ${running(boilerPump) ? "flows" : ""}">
                <span class="bus supply"></span><span class="bus return"></span>
                ${boilerPump ? this.#pump(boilerPump, "boiler-pump") : nothing}
              </div>
              ${rows.map((b) => {
                const pump = value(b.items, b.pump!);
                return html`<div class="row ${running(pump) ? "flows" : ""}" style="--branch: ${this.#pipe(value(b.items, b.main))}">
                  <span class="bus supply"></span><span class="bus return"></span>
                  <span class="branch supply"></span><span class="branch return"></span>
                  ${pump ? this.#pump(pump) : nothing} ${this.#box({ ...b, pump: undefined, items: b.items.filter((i) => i.key !== b.pump) })}
                </div>`;
              })}
            </div>`
          : nothing}
        ${all.length ? this.#allValues(system, all) : nothing}`,
      html`${s.outdoor ? this.#chip(s.outdoor, "outdoor") : nothing}
      ${controls
        ? html`<button class="lock ${this.unlocked ? "free" : ""}" role="switch" aria-checked=${this.unlocked ? "true" : "false"} title=${th(hass, "heating.lock_help")} @click=${() => this.#lock(this.unlocked)}>
            <ha-icon icon=${this.unlocked ? "mdi:lock-open-variant" : "mdi:lock"}></ha-icon>${th(hass, this.unlocked ? "heating.unlocked" : "heating.locked")}
          </button>`
        : nothing}`,
    );
  }

  #pipe(entity: string | undefined): string {
    return `var(--pipe-${tone(entity ? numeric(this.hass!.states[entity]?.state) : null)})`;
  }

  #text(entity: string): string {
    const hass = this.hass!;
    const s = hass.states[entity];
    if (!s) return th(hass, "heating.missing_entity");
    if (s.state === "unavailable" || s.state === "unknown") return te(hass, "energy.status.unavailable");
    return hass.formatEntityState?.(s) ?? `${s.state} ${s.attributes.unit_of_measurement ?? ""}`.trim();
  }

  /** Neben dem Namen ist wenig Platz: ohne Wert nur ein Strich (der volle Text steht in `title` und `aria-label`). */
  #short(entity: string): string {
    const text = this.#text(entity);
    return text === te(this.hass!, "energy.status.unavailable") ? "–" : text;
  }

  /** Kasten mit Symbol, Name und dem wichtigsten Wert groß; alle weiteren darunter. */
  #box({ icon, name, items, main, set, pump, cls = "" }: Box) {
    const by = (key: string) => items.find((i) => i.key === key);
    const full = (i: Item) => `${i.label}: ${this.#text(i.entity)}`;
    const [big, target, spin] = [by(main), by(set), pump ? by(pump) : undefined];
    const buffer = BUFFER.map((k) => by(k)?.entity);
    const rest = items.filter((i) => i !== big && i !== target && i !== spin);
    return html`<div class="box ${cls}" style="--tone: ${this.#pipe(big?.entity)}">
      <div class="box-head">
        <span class="badge"><ha-icon icon=${icon}></ha-icon></span><span class="name">${name}</span>
        ${spin ? this.#pump(spin.entity, "inline") : nothing}
        ${big || target
          ? html`<span class="hero">
              ${big ? html`<button class="big" title=${full(big)} aria-label=${full(big)} @click=${() => this.#tap(big.entity)}>${this.#short(big.entity)}</button>` : nothing}
              ${target
                ? html`<button class="set ${this.#mark(target.entity)}" title=${full(target)} aria-label=${full(target)} @click=${() => this.#tap(target.entity)}>${th(this.hass, "heating.set", { value: this.#short(target.entity) })}</button>`
                : nothing}
            </span>`
          : nothing}
      </div>
      ${rest.length
        ? html`<div class="chips">
            ${buffer.some(Boolean) ? html`<span class="tank" aria-hidden="true" style="--a: ${this.#pipe(buffer[0])}; --b: ${this.#pipe(buffer[1] ?? buffer[0])}; --c: ${this.#pipe(buffer[2] ?? buffer[1])}"></span>` : nothing}
            ${rest.map((i) => this.#chip(i))}
          </div>`
        : nothing}
    </div>`;
  }

  /** Klassen eines Werts: an, fehlt, gerade bedienbar */
  #mark(entity: string): string {
    const state = this.hass!.states[entity];
    const on = ["binary_sensor", "switch", "input_boolean"].includes(entity.split(".")[0]) && isActive(state?.state);
    return [on && "on", !state && "missing", this.unlocked && controllable(entity) && "ctl"].filter(Boolean).join(" ");
  }

  #chip(item: Item, cls = "") {
    return html`<button class="chip ${cls} ${this.#mark(item.entity)}" title=${item.entity} @click=${() => this.#tap(item.entity)}>
      <span class="label">${item.label}</span><span class="state">${this.#text(item.entity)}</span>
    </button>`;
  }

  /** Pumpensymbol (Kreis mit Dreieck), dreht sich, solange die Pumpe läuft; antippbar. */
  #pump(entity: string, cls = "") {
    const on = isActive(this.hass!.states[entity]?.state);
    const label = th(this.hass, on ? "heating.pump_on" : "heating.pump_off");
    return html`<button class="pump ${cls} ${on ? "on" : ""} ${this.#mark(entity)}" title=${label} aria-label=${label} @click=${() => this.#tap(entity)}>
      <svg viewBox="-12 -12 24 24" aria-hidden="true">${svg`<circle r="10.5"></circle><path class="rotor" d="M-4.5 -6.5 L7 0 L-4.5 6.5 Z"></path>`}</svg>
    </button>`;
  }

  /** Alles von EMS-ESP, nach Kessel, zweitem Erzeuger, Heizkreisen und Warmwasser; auch ohne Zuordnung. */
  #allValues(system: HeatingSystem, all: string[]) {
    const hass = this.hass!;
    const rank = (part: string) => ["boiler", "source"].indexOf(part) + 1 || (part.startsWith("hc") ? 10 + Number(part.slice(2)) : part === "dhw" ? 1000 : 1001);
    const groups = new Map<string, string[]>();
    for (const id of this.all ? all : []) {
      const part = emsPart(id) ?? "other";
      groups.set(part, [...(groups.get(part) ?? []), id]);
    }
    const title = (part: string) => {
      if (part === "boiler") return th(hass, "heating.boiler");
      if (part === "source") return system.source_name || th(hass, "heating.source");
      if (part === "dhw") return th(hass, "heating.dhw");
      if (part === "other") return th(hass, "heating.other");
      const n = part.slice(2);
      return system.circuits.find((c) => new RegExp(`^HK\\s*${n}\\b`, "i").test(c.name))?.name ?? th(hass, "heating.circuit", { n });
    };
    const name = (id: string) => valueName(hass.entities[id]?.name || hass.formatEntityName?.(hass.states[id]) || id);
    return html`<details class="all" .open=${this.all} @toggle=${(e: Event) => (this.all = (e.target as HTMLDetailsElement).open)}>
      <summary>${th(hass, "heating.all")}<span class="count">${all.length}</span></summary>
      ${[...groups]
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(
          ([part, ids]) => html`<details>
            <summary>${title(part)}<span class="count">${ids.length}</span></summary>
            ${ids
              .map((id) => ({ id, label: name(id) }))
              .sort((a, b) => a.label.localeCompare(b.label))
              .map(
                ({ id, label }) => html`<button class="line ${this.#mark(id)}" title=${id} @click=${() => this.#tap(id)}>
                  <span class="label">${label}</span><span class="state">${this.#text(id)}</span>
                </button>`,
              )}
          </details>`,
        )}
    </details>`;
  }

  static styles = [
    EnergyBase.styles,
    css`
      :host { --pipe-hot: #e5533c; --pipe-warm: #f59b2c; --pipe-cold: #3b8fe0; --pipe-idle: var(--disabled-color, #bdbdbd); }
      button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
      .head { flex-wrap: nowrap; }
      .title { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .lock { flex: none; display: flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 12px 0 8px; border-radius: 18px; --mdc-icon-size: 18px;
        background: color-mix(in srgb, var(--primary-text-color) 7%, transparent); color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); }
      .lock.free { background: var(--warning-color, #ffa600); color: #000; }
      .note { margin: 0 0 8px; padding: 8px 12px; border-radius: 10px; font-size: var(--ha-font-size-s, 12px); line-height: 1.35;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
      .note.free { background: color-mix(in srgb, var(--warning-color, #ffa600) 18%, transparent); }
      .sources { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 8px; }
      .box { box-sizing: border-box; min-width: 0; padding: 8px; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--tone) 28%, transparent);
        background: linear-gradient(135deg, color-mix(in srgb, var(--tone) 13%, var(--card-background-color, #fff)), color-mix(in srgb, var(--tone) 4%, var(--card-background-color, #fff)) 60%); }
      .box-head { display: flex; align-items: center; gap: 8px; min-height: 40px; }
      .badge { flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; --mdc-icon-size: 20px;
        color: var(--tone); background: color-mix(in srgb, var(--tone) 18%, transparent); }
      .burning .badge { color: #fff; background: linear-gradient(160deg, #ffb13d, #e5533c); }
      .name { flex: 1 1 auto; min-width: 0; font-weight: var(--ha-font-weight-medium, 500); line-height: 1.2; overflow-wrap: anywhere; }
      .hero { flex: none; display: grid; justify-items: end; }
      .big { padding: 2px 4px; border-radius: 6px; font-size: 20px; font-weight: var(--ha-font-weight-medium, 500); line-height: 1.1; white-space: nowrap; }
      .set { padding: 2px 4px; border-radius: 6px; color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); line-height: 1.2; white-space: nowrap; }
      .chips { position: relative; display: grid; grid-template-columns: repeat(auto-fill, minmax(80px, 1fr)); gap: 2px; margin-top: 2px; }
      .chips:has(.tank) { padding-inline-start: 26px; }
      .tank { position: absolute; inset: 4px auto 4px 6px; width: 16px; border-radius: 8px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 14%, transparent);
        background: linear-gradient(var(--a) 10%, var(--b) 50%, var(--c) 90%); }
      .chip { display: grid; align-content: center; min-width: 0; min-height: 40px; padding: 2px 6px; border-radius: 8px; text-align: start; }
      .label { color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); line-height: 1.25; }
      .chip .label, .chip .state { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .state { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); line-height: 1.3; white-space: nowrap; }
      .on .state { color: color-mix(in srgb, var(--state-active-color, #ffc107) 60%, var(--primary-text-color)); }
      .missing .state, .set.missing { color: var(--error-color, #db4437); font-weight: normal; }
      .ctl { background: color-mix(in srgb, var(--warning-color, #ffa600) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warning-color, #ffa600) 60%, transparent); }
      .chip.outdoor { flex: none; justify-items: end; }
      @media (hover: hover) { .chip:hover, .big:hover, .set:hover, .line:hover, .pump:hover { background: color-mix(in srgb, var(--primary-text-color) 7%, transparent); } }
      /* Rohre: Vorlauf bei x = 18 px, Rücklauf bei x = 34 px; Abzweige zum Kasten rechts */
      .pipes { display: grid; }
      .link, .row { position: relative; }
      .link { height: 22px; }
      .row { display: grid; grid-template-columns: 88px 1fr; padding: 4px 0; }
      .row .box { grid-column: 2; }
      .bus, .branch { position: absolute; display: block; --glow: linear-gradient(transparent, transparent); }
      .bus { width: 5px; top: 0; bottom: 0; }
      .bus.supply { left: 16px; background: var(--glow), var(--supply); }
      .bus.return { left: 32px; background: var(--glow), var(--return); }
      .row:last-child .bus.supply { bottom: calc(50% + 5px); }
      .row:last-child .bus.return { bottom: calc(50% - 11px); border-radius: 0 0 0 5px; }
      .branch { height: 5px; right: calc(100% - 88px); }
      .branch.supply { left: 16px; top: calc(50% - 10px); background: var(--glow), var(--branch); border-radius: 0 0 0 5px; }
      .branch.return { left: 32px; top: calc(50% + 6px); background: var(--glow), var(--return); }
      /* Wasser läuft: heller Streifen wandert durch Vorlauf und Rücklauf */
      .flows .branch { --glow: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.55), transparent) 0 0 / 28px 100%; animation: flow 1.4s linear infinite; }
      .flows .branch.return { animation-direction: reverse; }
      @keyframes flow { to { background-position: 28px 0, 0 0; } }
      .pump { position: absolute; left: 40px; top: calc(50% - 30px); display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border-radius: 50%; }
      .pump.boiler-pump { left: -4px; top: -11px; }
      .pump.inline { position: static; flex: none; margin: -4px 0; }
      .pump svg { width: 26px; height: 26px; overflow: visible; }
      .pump circle { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5px; }
      .pump .rotor { fill: var(--secondary-text-color); }
      .pump.on circle { stroke: var(--state-active-color, #ffc107); }
      .pump.on .rotor { fill: var(--state-active-color, #ffc107); animation: spin 1.2s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .all { margin-top: 4px; }
      summary { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 4px; border-radius: 8px; cursor: pointer; list-style: none; }
      summary::-webkit-details-marker { display: none; }
      summary::after { content: ""; width: 7px; height: 7px; margin: 0 8px 4px auto; border: solid var(--secondary-text-color); border-width: 0 2px 2px 0; transform: rotate(45deg); }
      details[open] > summary::after { margin-bottom: -4px; transform: rotate(225deg); }
      summary:focus-visible { outline: 2px solid var(--primary-color); }
      .all > summary { color: var(--secondary-text-color); font-size: var(--ha-font-size-m, 14px); }
      .all details { border-top: 1px solid var(--divider-color, #e0e0e0); }
      .count { color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); font-weight: normal; }
      .line { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 40px; padding: 4px 8px; border-radius: 8px; text-align: start; }
      .line .label { font-size: var(--ha-font-size-m, 14px); overflow-wrap: anywhere; }
      @media (prefers-reduced-motion: reduce) { .pump.on .rotor, .flows .branch { animation: none; } }
    `,
  ];
}

customElements.define("multisite-heating-card-content", HeatingCardContent);
