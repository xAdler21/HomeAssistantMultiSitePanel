// Inhalt von multisite-energy-flow-card {medium, site?, root?}: Layout (energy_layout) einmal je Konfiguration,
// Fluss (energy_flow) nur, wenn sich ein Leistungssensor des Mediums geändert hat. Lazy geladen von shell.ts.
import { html, css, nothing, svg, type PropertyValues } from "lit";
import type { EnergyConfig, EnergyNode } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { EnergyBase } from "./base.ts";
import { MEDIUM_COLOR, clip, dotSeconds, edgePath, strokeWidth, type Place } from "./geometry.ts";
import { te, mediumName } from "./texts.ts";
import { formatPower, langOf, powerSensors, powerValues, sensorsChanged } from "./units.ts";

type Status = "ok" | "planned" | "none" | "estimated" | "partial" | "unavailable";
interface Layout {
  nodes: Record<string, Place & { layer: number }>;
  width: number;
  height: number;
  /** dieselbe Topologie als Liste fürs Handy */
  groups: { parent: string | null; nodes: string[] }[];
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
/** Schmalere Karten (Handy) zeigen die Gruppen statt des Bilds */
const COMPACT = 420;

class FlowCardContent extends EnergyBase {
  static properties = { ...EnergyBase.properties, width: { state: true } };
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
    const { energy } = payload;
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
    const { nodes } = payload.energy;
    return this.frame(title, this.width > 0 && this.width < COMPACT ? this.#groups(layout, flow, nodes) : this.#diagram(layout, flow, nodes));
  }

  #diagram(layout: Layout, flow: Flow, all: EnergyNode[]) {
    const lang = langOf(this.hass);
    const nodes = new Map(all.map((n) => [n.id, n]));
    const rests: FlowEdge[] = flow.rest
      .filter((r) => layout.nodes[r.parent] && layout.nodes[`rest:${r.parent}`])
      .map((r) => ({ from: r.parent, to: `rest:${r.parent}`, power: r.power, direction: Math.sign(r.power) }));
    const framed = (id: string) => nodes.get(id)?.kind === "group";
    // Kanten einer Gruppe zu ihren Mitgliedern zeigt der Rahmen
    const edges = [...flow.edges.filter((e) => !framed(e.from)), ...rests].filter((e) => layout.nodes[e.from] && layout.nodes[e.to]);
    const max = Math.max(1, ...edges.map((e) => Math.abs(e.power ?? 0)));
    const [w, h] = [layout.width + 2 * PAD, layout.height + 2 * PAD];
    const color = MEDIUM_COLOR[this.config?.medium ?? ""] ?? "var(--primary-color)";
    return html`<div class="scroll">
      <svg viewBox="${-PAD} ${-PAD} ${w} ${h}" style="--c: ${color}; min-width: ${w * MIN_SCALE}px; max-width: ${w * 1.25}px" role="img"
        aria-label=${mediumName(this.hass, this.config?.medium ?? "")}>
        ${Object.keys(flow.nodes).map((id) => {
          const at = layout.nodes[id];
          return at && framed(id) ? svg`<rect class="frame" x=${at.x} y=${at.y} width=${at.width} height=${at.height} rx="14"></rect>` : nothing;
        })}
        ${edges.map((e) => this.#edge(e, layout, max))}
        ${Object.entries(flow.nodes).map(([id, f]) => {
          const at = layout.nodes[id];
          const node = nodes.get(id);
          if (!at || !node) return nothing;
          const value = this.#value(f.status, f.power, node, lang);
          if (!framed(id)) return this.#node(at, node.name || id, f.status, value, node.sensors.power);
          // Kopfzeile teilt sich den Platz mit dem Namen: nur die Zahl, alles Weitere im Titel
          const own = f.status !== "none" && f.status !== "planned";
          const short = f.power === null ? (own ? "–" : "") : this.#value(f.status === "partial" ? "ok" : f.status, f.power, node, lang);
          return this.#frameHead(at, node, short, own ? value : short);
        })}
        ${rests.map((r) => this.#node(layout.nodes[r.to], te(this.hass, "energy.untracked"), "rest", formatPower(r.power ?? 0, lang)))}
      </svg>
    </div>`;
  }

  /** Handy: je Zähler oder Verteiler eine Zeile, darunter Kacheln mit Messwert. Was keinen hat, steht nur als Text da. */
  #groups(layout: Layout, flow: Flow, all: EnergyNode[]) {
    const lang = langOf(this.hass);
    const nodes = new Map(all.map((n) => [n.id, n]));
    const rest = new Map(flow.rest.map((r) => [`rest:${r.parent}`, r.power]));
    const item = (id: string) => {
      const power = rest.get(id);
      if (power !== undefined) return { name: te(this.hass, "energy.untracked"), status: "rest", power, value: formatPower(power, lang), sensor: null };
      const [f, node] = [flow.nodes[id], nodes.get(id)];
      if (!f || !node) return undefined; // Rest, den es gerade nicht gibt
      return { name: node.name || id, status: f.status as string, power: f.power, value: this.#value(f.status, f.power, node, lang), sensor: node.sensors.power };
    };
    const button = (cls: string, x: NonNullable<ReturnType<typeof item>>) =>
      html`<button class="${cls} ${x.status} ${(x.power ?? 0) < 0 ? "feeds" : ""}" ?disabled=${!x.sensor} @click=${() => this.moreInfo(x.sensor)}>
        <span class="name">${x.name}</span><span class="value">${x.value}</span>
      </button>`;
    const color = MEDIUM_COLOR[this.config?.medium ?? ""] ?? "var(--primary-color)";
    return html`<div class="groups" style="--c: ${color}">
      ${layout.groups.map((g) => {
        const items = g.nodes.flatMap((id) => item(id) ?? []);
        const silent = (x: (typeof items)[number]) => x.status === "none" || x.status === "planned" || (x.power === null && !x.sensor);
        const live = items.filter((x) => !silent(x));
        const dark = items.filter(silent);
        const parent = g.parent ? item(g.parent) : undefined;
        return html`<div class="group">
          ${parent ? button("parent", parent) : nothing}
          ${live.length ? html`<div class="tiles">${live.map((x) => button("tile", x))}</div>` : nothing}
          ${dark.length ? html`<p class="dark">${te(this.hass, "energy.unmeasured", { names: dark.map((x) => x.name).join(", ") })}</p>` : nothing}
        </div>`;
      })}
    </div>`;
  }

  #value(status: Status, power: number | null, node: EnergyNode, lang: string): string {
    if (status === "none" || status === "planned") return te(this.hass, `energy.status.${status}`);
    if (power === null) return te(this.hass, node.sensors.power ? "energy.status.unavailable" : "energy.no_power_sensor");
    const text = formatPower(power, lang);
    if (status === "estimated") return `≈ ${text}`;
    // Gruppe ohne Zähler: Welches Mitglied fehlt, steht schon in ihrem Rahmen
    const sum = node.kind === "group" && (node.measurement === "none" || node.measurement === "planned");
    return status === "partial" && !sum ? `${text} · ${te(this.hass, "energy.status.partial")}` : text;
  }

  #edge(e: FlowEdge, layout: Layout, max: number) {
    const d = edgePath(layout.nodes[e.from], layout.nodes[e.to]);
    const width = strokeWidth(e.power, max);
    const moving = e.power !== null && e.direction !== 0;
    return svg`<g class="edge ${e.power === null ? "unknown" : ""}">
      <path class="line" d=${d} style="stroke-width: ${width}px"></path>
      ${moving ? svg`<path class="dots ${e.direction < 0 ? "rev" : ""}" d=${d}
        style="stroke-width: ${width + 3}px; animation-duration: ${dotSeconds(e.power ?? 0, max)}s"></path>` : nothing}
    </g>`;
  }

  /** Kopfzeile einer Gruppe: Name links, Summe rechts */
  #frameHead(at: Place, node: EnergyNode, value: string, title: string) {
    const open = node.sensors.power ? () => this.moreInfo(node.sensors.power) : nothing;
    return svg`<g transform="translate(${at.x} ${at.y})" class=${open === nothing ? "" : "tap"} @click=${open}>
      <title>${node.name || node.id}${title ? `: ${title}` : ""}</title>
      <text class="name" x="20" y="26">${clip(node.name || node.id, Math.floor((at.width - 40) / 7.5) - value.length)}</text>
      <text class="value" x=${at.width - 20} y="26" text-anchor="end">${value}</text>
    </g>`;
  }

  #node(at: Place, name: string, cls: string, value: string, sensor?: string | null) {
    const open = sensor ? () => this.moreInfo(sensor) : undefined;
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      open?.();
    };
    return svg`<g class="node ${cls} ${open ? "tap" : ""}" transform="translate(${at.x} ${at.y})" role=${open ? "button" : nothing}
      tabindex=${open ? 0 : nothing} aria-label="${name}: ${value}" @click=${open ?? nothing} @keydown=${open ? key : nothing}>
      <title>${name}: ${value}</title>
      <rect width=${at.width} height=${at.height} rx="10"></rect>
      <text class="name" x="12" y="26">${clip(name, 20)}</text>
      <text class="value" x="12" y="47">${clip(value, 22)}</text>
    </g>`;
  }

  static styles = [
    EnergyBase.styles,
    css`
      .scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 0 -16px; padding: 0 16px; }
      svg { display: block; width: 100%; height: auto; margin: 0 auto; font-family: inherit; }
      .frame { fill: color-mix(in srgb, var(--c) 7%, transparent); stroke: var(--c); stroke-opacity: 0.5; stroke-width: 1.5px; }
      .tap { cursor: pointer; }
      .node rect { fill: var(--card-background-color, #fff); stroke: var(--divider-color, #e0e0e0); stroke-width: 1.5px; }
      .node.ok rect, .node.partial rect, .node.estimated rect { stroke: var(--c); }
      .node.none rect, .node.planned rect, .node.rest rect { stroke-dasharray: 5 4; }
      .node.unavailable rect { stroke: var(--warning-color, #ffa600); }
      .node.rest rect { fill: none; }
      .node.tap:focus-visible { outline: none; }
      .node.tap:focus-visible rect { stroke: var(--primary-color); stroke-width: 3px; }
      @media (hover: hover) { .node.tap:hover rect { fill: color-mix(in srgb, var(--primary-text-color) 5%, var(--card-background-color, #fff)); } }
      text { font-size: 13px; }
      .name { font-weight: var(--ha-font-weight-medium, 500); fill: var(--primary-text-color); }
      .value { fill: var(--secondary-text-color); }
      .rest .name { font-weight: normal; font-style: italic; fill: var(--secondary-text-color); }
      .line { fill: none; stroke: var(--c); stroke-opacity: 0.35; }
      .unknown .line { stroke: var(--divider-color, #e0e0e0); stroke-opacity: 1; stroke-dasharray: 4 4; }
      .dots { fill: none; stroke: var(--c); stroke-linecap: round; stroke-dasharray: 0 18; animation: flow 1s linear infinite; }
      .dots.rev { animation-direction: reverse; }
      .groups { display: grid; gap: 12px; }
      .groups button { border: 0; background: none; color: inherit; font: inherit; text-align: start; }
      .groups button:not(:disabled) { cursor: pointer; }
      .groups .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .groups .value { white-space: nowrap; font-variant-numeric: tabular-nums; }
      .parent { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; width: 100%; min-height: 28px; padding: 0; font-size: 14px; }
      .parent .value { font-weight: var(--ha-font-weight-medium, 500); }
      .parent.none .value, .parent.planned .value, .parent.unavailable .value { color: var(--secondary-text-color); font-weight: normal; }
      .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
      .groups .tile { display: grid; align-content: center; min-height: 44px; padding: 4px 8px; border-radius: 8px;
        background: color-mix(in srgb, var(--c) 12%, transparent); font-size: 14px; line-height: 18px; }
      .tile .name { font-size: 12px; line-height: 16px; color: var(--secondary-text-color); }
      .tile .value { overflow: hidden; text-overflow: ellipsis; }
      .groups .rest, .groups .tile.unavailable { background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
      .groups .feeds { background: color-mix(in srgb, var(--energy-solar-color, #ff9800) 18%, transparent); }
      .groups .parent { background: none; }
      .dark { margin: 6px 0 0; color: var(--secondary-text-color); font-size: 12px; line-height: 16px; }
      @keyframes flow { to { stroke-dashoffset: -18; } }
      @media (prefers-reduced-motion: reduce) { .dots { animation: none; } }
    `,
  ];
}

customElements.define("multisite-energy-flow-card-content", FlowCardContent);
