// Inhalt von multisite-energy-flow-card {medium, site?, root?}: Layout (energy_layout) einmal je Konfiguration,
// Fluss (energy_flow) nur, wenn sich ein Leistungssensor des Mediums geändert hat. Lazy geladen von shell.ts.
import { html, css, nothing, svg, type PropertyValues } from "lit";
import type { EnergyConfig, EnergyNode } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { EnergyBase } from "./base.ts";
import { MEDIUM_COLOR, NODE_H, NODE_W, clip, compact, dotSeconds, edgePath, strokeWidth, type Picture, type Point } from "./geometry.ts";
import { te, mediumName } from "./texts.ts";
import { formatPower, langOf, powerSensors, powerValues, sensorsChanged } from "./units.ts";

type Status = "ok" | "planned" | "none" | "estimated" | "partial" | "unavailable";
interface Layout {
  nodes: Record<string, { x: number; y: number; layer: number }>;
  width: number;
  height: number;
}
interface FlowEdge {
  from: string;
  to: string;
  power: number | null;
  direction: number;
}
interface Flow {
  nodes: Record<string, { power: number | null; measured: boolean; status: Status }>;
  edges: FlowEdge[];
  rest: { parent: string; power: number }[];
}

const PAD = 4;
/** kleinster Maßstab am PC, darunter wird gescrollt */
const MIN_SCALE = 0.8;
/** Schmalere Karten (Handy) zeigen das gestauchte Bild ohne Scrollen */
const COMPACT = 420;

class FlowCardContent extends EnergyBase {
  static properties = { ...EnergyBase.properties, energy: { attribute: false }, width: { state: true } };
  /** Entwurf aus dem Einrichtungs-Panel statt der gespeicherten Konfiguration */
  declare energy?: EnergyConfig;
  declare width: number;
  #size = new ResizeObserver(([entry]) => (this.width = Math.round(entry.contentRect.width)));
  #energy?: EnergyConfig;
  #energyJson = "";
  #filter = "";
  #layout?: Layout;
  #flow?: Flow;
  #problem?: string;
  #sensors: Record<string, string> = {};
  #states?: Record<string, unknown>;

  constructor() {
    super();
    this.width = 0;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.#size.observe(this);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#size.disconnect();
  }

  /** Nur hass geändert: neu zeichnen, wenn sich ein Leistungssensor des Mediums geändert hat. */
  shouldUpdate(changed: PropertyValues<this>): boolean {
    if (changed.size === 1 && changed.has("hass") && this.hass && this.#layout) return sensorsChanged(this.#sensors, this.#states, this.hass.states);
    return true;
  }

  willUpdate(): void {
    super.willUpdate();
    const { hass, config, payload, core } = this;
    if (!hass || !config?.medium || !payload || !core) return;
    const filter = JSON.stringify({ medium: config.medium, site: config.site || null, root: config.root || null });
    const energy = this.energy ?? payload.energy;
    try {
      if (energy !== this.#energy || filter !== this.#filter) {
        this.#energy = energy;
        this.#filter = filter;
        this.#problem = this.#layout = this.#flow = this.#states = undefined;
        this.#energyJson = JSON.stringify(energy);
        this.#sensors = powerSensors(energy.nodes, config.medium);
        this.#layout = JSON.parse(core.energy_layout(this.#energyJson, filter)) as Layout;
      }
      if (this.#layout && sensorsChanged(this.#sensors, this.#states, hass.states)) {
        this.#states = hass.states;
        this.#flow = JSON.parse(core.energy_flow(this.#energyJson, JSON.stringify(powerValues(this.#sensors, hass.states)), filter)) as Flow;
      }
    } catch (err) {
      this.#layout = this.#flow = undefined;
      const { code, message } = apiError(err);
      this.#problem =
        config.root && code === "invalid_filter"
          ? te(hass, "energy.root_missing", { id: config.root, medium: mediumName(hass, config.medium) })
          : `${te(hass, "energy.error")}: ${message}`;
    }
  }

  render() {
    const { hass, config, payload } = this;
    if (!hass || !config) return nothing;
    const site = config.site ? payload?.sites.sites.find((s) => s.id === config.site) : undefined;
    const title = [mediumName(hass, config.medium ?? ""), site ? site.name || site.id : config.site].filter(Boolean).join(" · ");
    const message = (text: string) => this.frame(title, html`<div class="message">${text}</div>`);
    const pending = this.pending();
    if (pending || !payload) return message(pending ?? "");
    if (config.site && !site) return message(te(hass, "energy.site_missing", { id: config.site }));
    if (this.#problem) return message(this.#problem);
    const layout = this.#layout;
    const flow = this.#flow;
    if (!layout || !flow || !Object.keys(flow.nodes).length) return message(te(hass, "energy.empty"));
    return this.frame(title, this.#diagram(layout, flow, (this.energy ?? payload.energy).nodes));
  }

  #diagram(layout: Layout, flow: Flow, all: EnergyNode[]) {
    const lang = langOf(this.hass);
    const nodes = new Map(all.map((n) => [n.id, n]));
    const rests: FlowEdge[] = flow.rest
      .filter((r) => layout.nodes[r.parent] && layout.nodes[`rest:${r.parent}`])
      .map((r) => ({ from: r.parent, to: `rest:${r.parent}`, power: r.power, direction: Math.sign(r.power) }));
    const edges = [...flow.edges, ...rests].filter((e) => layout.nodes[e.from] && layout.nodes[e.to]);
    const max = Math.max(1, ...edges.map((e) => Math.abs(e.power ?? 0)));
    const small = this.width > 0 && this.width < COMPACT;
    const shown = [...Object.keys(flow.nodes).filter((id) => layout.nodes[id]), ...rests.map((r) => r.to)];
    const pic: Picture = small
      ? compact(layout.nodes, shown, this.width - 34 - 2 * PAD) // Rand und Rahmen der Karte
      : { at: layout.nodes, w: NODE_W, h: NODE_H, width: layout.width, height: layout.height };
    const [w, h] = [pic.width + 2 * PAD, pic.height + 2 * PAD];
    const color = MEDIUM_COLOR[this.config?.medium ?? ""] ?? "var(--primary-color)";
    return html`<div class=${small ? "compact" : "scroll"}>
      <svg viewBox="${-PAD} ${-PAD} ${w} ${h}" style="--c: ${color}; ${small ? "" : `min-width: ${w * MIN_SCALE}px; `}max-width: ${w * 1.25}px" role="img"
        aria-label=${mediumName(this.hass, this.config?.medium ?? "")}>
        ${edges.map((e) => this.#edge(e, pic, max))}
        ${Object.entries(flow.nodes).map(([id, f]) => {
          const at = pic.at[id];
          const node = nodes.get(id);
          if (!at || !node) return nothing;
          return this.#node(pic, at, node.name || id, f.status, this.#value(f.status, f.power, node, lang), node.sensors.power);
        })}
        ${rests.map((r) => this.#node(pic, pic.at[r.to], te(this.hass, "energy.untracked"), "rest", formatPower(r.power ?? 0, lang)))}
      </svg>
    </div>`;
  }

  #value(status: Status, power: number | null, node: EnergyNode, lang: string): string {
    if (status === "none" || status === "planned") return te(this.hass, `energy.status.${status}`);
    if (power === null) return te(this.hass, node.sensors.power ? "energy.status.unavailable" : "energy.no_power_sensor");
    const text = formatPower(power, lang);
    if (status === "estimated") return `≈ ${text}`;
    return status === "partial" ? `${text} · ${te(this.hass, "energy.status.partial")}` : text;
  }

  #edge(e: FlowEdge, pic: Picture, max: number) {
    const d = edgePath(pic.at[e.from], pic.at[e.to], pic.w, pic.h);
    const width = strokeWidth(e.power, max);
    const moving = e.power !== null && e.direction !== 0;
    return svg`<g class="edge ${e.power === null ? "unknown" : ""}">
      <path class="line" d=${d} style="stroke-width: ${width}px"></path>
      ${moving ? svg`<path class="dots ${e.direction < 0 ? "rev" : ""}" d=${d}
        style="stroke-width: ${width + 3}px; animation-duration: ${dotSeconds(e.power ?? 0, max)}s"></path>` : nothing}
    </g>`;
  }

  #node({ w, h }: Picture, at: Point, name: string, cls: string, value: string, sensor?: string | null) {
    const open = sensor ? () => this.moreInfo(sensor) : undefined;
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      open?.();
    };
    return svg`<g class="node ${cls} ${open ? "tap" : ""}" transform="translate(${at.x} ${at.y})" role=${open ? "button" : nothing}
      tabindex=${open ? 0 : nothing} aria-label="${name}: ${value}" @click=${open ?? nothing} @keydown=${open ? key : nothing}>
      <title>${name}: ${value}</title>
      <rect width=${w} height=${h} rx=${h < NODE_H ? 8 : 10}></rect>
      ${h < NODE_H
        ? svg`<text class="name" x="7" y="16">${clip(name, Math.floor((w - 10) / 5.6))}</text>
          <text class="value" x="7" y="31">${clip(value, Math.floor((w - 10) / 5.2))}</text>`
        : svg`<text class="name" x="12" y="26">${clip(name, 20)}</text>
          <text class="value" x="12" y="47">${clip(value, 22)}</text>`}
    </g>`;
  }

  static styles = [
    EnergyBase.styles,
    css`
      .scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 0 -16px; padding: 0 16px; }
      svg { display: block; width: 100%; height: auto; margin: 0 auto; font-family: inherit; }
      .node rect { fill: var(--card-background-color, #fff); stroke: var(--divider-color, #e0e0e0); stroke-width: 1.5px; }
      .node.ok rect, .node.partial rect, .node.estimated rect { stroke: var(--c); }
      .node.none rect, .node.planned rect, .node.rest rect { stroke-dasharray: 5 4; }
      .node.unavailable rect { stroke: var(--warning-color, #ffa600); }
      .node.rest rect { fill: none; }
      .node.tap { cursor: pointer; }
      .node.tap:focus-visible { outline: none; }
      .node.tap:focus-visible rect { stroke: var(--primary-color); stroke-width: 3px; }
      @media (hover: hover) { .node.tap:hover rect { fill: color-mix(in srgb, var(--primary-text-color) 5%, var(--card-background-color, #fff)); } }
      text { font-size: 13px; }
      .compact text { font-size: 11px; }
      .name { font-weight: var(--ha-font-weight-medium, 500); fill: var(--primary-text-color); }
      .value { fill: var(--secondary-text-color); }
      .rest .name { font-weight: normal; font-style: italic; fill: var(--secondary-text-color); }
      .line { fill: none; stroke: var(--c); stroke-opacity: 0.35; }
      .unknown .line { stroke: var(--divider-color, #e0e0e0); stroke-opacity: 1; stroke-dasharray: 4 4; }
      .dots { fill: none; stroke: var(--c); stroke-linecap: round; stroke-dasharray: 0 18; animation: flow 1s linear infinite; }
      .dots.rev { animation-direction: reverse; }
      @keyframes flow { to { stroke-dashoffset: -18; } }
      @media (prefers-reduced-motion: reduce) { .dots { animation: none; } }
    `,
  ];
}

customElements.define("multisite-energy-flow-card-content", FlowCardContent);
