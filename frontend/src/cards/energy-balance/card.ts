// Inhalt von multisite-energy-balance-card {medium, site?}: Zeitraum wählen, Bilanz vom Backend (energy/balance),
// Balken, Tabelle, Vergleich zum Vorzeitraum. Lazy geladen von shell.ts.
import { css, html, nothing, type PropertyValues } from "lit";
import type { EnergyConfig, EnergyNode } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { EnergyBase } from "../energy-flow/base.ts";
import { MEDIUM_COLOR } from "../energy-flow/geometry.ts";
import { mediumName, te } from "../energy-flow/texts.ts";
import { balanceUnit, formatEnergy, langOf } from "../energy-flow/units.ts";
import { fetchBalance } from "./api.ts";
import { PERIODS, balanceRows, bars, changeText, incomplete, rangeLabel, tableRows, type BalanceResult, type Period } from "./model.ts";
import { tb } from "./texts.ts";

/** Laufender Zeitraum: nach 5 Minuten beim nächsten Zustandswechsel neu laden. */
const REFRESH_MS = 5 * 60_000;

class BalanceCardContent extends EnergyBase {
  static wasm = false;
  static properties = {
    ...EnergyBase.properties,
    period: { state: true },
    offset: { state: true },
    result: { state: true },
    loading: { state: true },
    failure: { state: true },
  };
  declare period: Period;
  declare offset: number;
  declare result?: BalanceResult;
  declare loading: boolean;
  declare failure?: string;
  #request = "";
  #energy?: EnergyConfig;
  #fetched = 0;
  #seq = 0;
  /** Tabelle am PC offen, am Handy zugeklappt: die Balken zeigen dort schon dasselbe */
  #wide = matchMedia("(min-width: 768px)").matches;

  constructor() {
    super();
    this.period = "day";
    this.offset = 0;
    this.loading = false;
  }

  /** Nur hass geändert: nur zeichnen, wenn veraltete Werte neu geladen werden. */
  shouldUpdate(changed: PropertyValues<this>): boolean {
    return !(changed.size === 1 && changed.has("hass") && this.result) || this.#load();
  }

  willUpdate(): void {
    super.willUpdate();
    this.#load();
  }

  /** Lädt, wenn sich die Anfrage geändert hat oder die Werte veraltet sind; true, wenn geladen wird. */
  #load(): boolean {
    const { hass, config, payload } = this;
    if (!hass || !config?.medium || !payload) return false;
    const request = JSON.stringify([config.medium, config.site ?? null, this.period, this.offset]);
    const stale = this.offset === 0 && Date.now() - this.#fetched > REFRESH_MS;
    if (request === this.#request && payload.energy === this.#energy && !stale) return false;
    if (request !== this.#request) this.failure = undefined;
    this.#request = request;
    this.#energy = payload.energy;
    this.#fetched = Date.now();
    this.loading = true;
    const seq = ++this.#seq;
    fetchBalance(hass, config.medium, this.period, this.offset, config.site).then(
      (result) => {
        if (seq !== this.#seq) return; // eine neuere Anfrage läuft
        this.result = result;
        this.failure = undefined;
        this.loading = false;
      },
      (err: unknown) => {
        if (seq !== this.#seq) return;
        this.result = undefined;
        this.failure = apiError(err).message;
        this.loading = false;
      },
    );
    return true;
  }

  render() {
    const { hass, config, payload } = this;
    if (!hass || !config) return nothing;
    const site = config.site ? payload?.sites.sites.find((s) => s.id === config.site) : undefined;
    const title = [tb(hass, "balance.title", { medium: mediumName(hass, config.medium ?? "") }), site ? site.name || site.id : config.site]
      .filter(Boolean)
      .join(" · ");
    const pending = this.pending();
    const message = (text: string) => html`<div class="message">${text}</div>`;
    if (pending || !payload) return this.frame(title, message(pending ?? ""));
    if (config.site && !site) return this.frame(title, message(te(hass, "energy.site_missing", { id: config.site })));
    let body: unknown = message(this.failure ? `${tb(hass, "balance.failed")}: ${this.failure}` : "");
    if (this.result && !this.failure) body = this.#result(this.result, payload.energy.nodes);
    return this.frame(title, html`${this.#periods()}<div class="result ${this.loading ? "loading" : ""}">${body}</div>`, this.#nav());
  }

  #periods() {
    return html`<div class="periods" role="group">
      ${PERIODS.map((p) => html`<button class=${p === this.period ? "active" : ""} aria-pressed=${p === this.period} @click=${() => this.#choose(p, 0)}>
        ${tb(this.hass, `balance.period.${p}`)}
      </button>`)}
    </div>`;
  }

  #nav() {
    const hass = this.hass;
    const range = this.result ? rangeLabel(this.period, this.result.start, this.result.end, langOf(hass), hass?.config.time_zone) : "";
    return html`<div class="nav">
      <button class="step" title=${tb(hass, "balance.previous")} aria-label=${tb(hass, "balance.previous")} @click=${() => this.#choose(this.period, this.offset - 1)}>
        <ha-icon icon="mdi:chevron-left"></ha-icon>
      </button>
      <span class="range">${range}</span>
      <button class="step" title=${tb(hass, "balance.next")} aria-label=${tb(hass, "balance.next")} ?disabled=${this.offset >= 0}
        @click=${() => this.#choose(this.period, Math.min(0, this.offset + 1))}>
        <ha-icon icon="mdi:chevron-right"></ha-icon>
      </button>
    </div>`;
  }

  #choose(period: Period, offset: number) {
    this.period = period;
    this.offset = Math.max(-1000, offset); // Grenze des Websockets
  }

  #result(result: BalanceResult, nodes: EnergyNode[]) {
    const hass = this.hass!;
    const lang = langOf(hass);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const rows = balanceRows(nodes, result.balance);
    const table = tableRows(rows);
    if (!table.length) return html`<div class="message">${tb(hass, "balance.no_data")}</div>`;
    const unitOf = (id: string) => balanceUnit(byId.get(id), hass.states);
    const fmt = (v: number | null, id: string) => (v === null ? "–" : formatEnergy(v, unitOf(id), lang));
    const total = result.balance.total;
    const list = bars(rows);
    const max = Math.max(...list.map((b) => b.value), 0);
    const open = (id: string) => {
      const s = byId.get(id)?.sensors;
      this.moreInfo(s?.energy_in || s?.energy_out);
    };
    const missing = incomplete(rows);
    // Spalten ohne einen einzigen Wert weglassen (Wärme ohne Verbrauch, Bilanz ohne Rest), damit die Tabelle aufs iPhone passt
    const columns = (["in", "out", "untracked", "change_pct"] as const).filter((k) => table.some((r) => r[k] !== null));
    const head = { in: "balance.in", out: "balance.out", untracked: "balance.untracked", change_pct: "balance.change" } as const;
    const cell = (r: (typeof table)[number], k: (typeof columns)[number]) =>
      k === "change_pct" ? (r.change_pct === null ? "–" : changeText(r.change_pct, lang)) : fmt(r[k], r.id);
    return html`
      <div class="totals">
        ${total.in !== null ? html`<div><span class="label">${tb(hass, "balance.in")}</span><span class="big">${fmt(total.in, table[0].id)}</span></div>` : nothing}
        ${total.out !== null ? html`<div><span class="label">${tb(hass, "balance.out")}</span><span class="big">${fmt(total.out, table[0].id)}</span></div>` : nothing}
      </div>
      ${list.length
        ? html`<div class="bars" style="--c: ${MEDIUM_COLOR[this.config?.medium ?? ""] ?? "var(--primary-color)"}">
            ${list.map((b) => html`<button class="bar ${b.type}" @click=${() => open(b.id)}>
              <span class="name">${b.type === "rest" ? tb(hass, "balance.rest_of", { name: b.name }) : b.name}</span>
              <span class="value">${fmt(b.value, b.id)}</span>
              <span class="track"><span class="fill" style="width: ${max > 0 ? (b.value / max) * 100 : 0}%"></span></span>
            </button>`)}
          </div>`
        : nothing}
      <details ?open=${this.#wide}>
        <summary>${tb(hass, "balance.table")}</summary>
        <div class="table"><table>
          <thead><tr><th>${tb(hass, "balance.node")}</th>${columns.map((k) => html`<th>${tb(hass, head[k])}</th>`)}</tr></thead>
          <tbody>
            ${table.map((r) => html`<tr><th scope="row">${r.name}</th>${columns.map((k) => html`<td>${cell(r, k)}</td>`)}</tr>`)}
          </tbody>
        </table></div>
      </details>
      ${missing.length ? html`<p class="hint"><ha-icon icon="mdi:alert-outline"></ha-icon>${tb(hass, "balance.incomplete", { names: missing.join(", ") })}</p>` : nothing}
    `;
  }

  static styles = [
    EnergyBase.styles,
    css`
      .periods { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px; padding: 2px; border-radius: 12px;
        background: var(--secondary-background-color, #f0f0f0); }
      .periods button { min-height: 44px; border: 0; border-radius: 10px; background: none; color: var(--primary-text-color); font: inherit;
        font-size: var(--ha-font-size-m, 14px); cursor: pointer; }
      .periods button.active { background: var(--card-background-color, #fff); font-weight: var(--ha-font-weight-medium, 500);
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); }
      .nav { display: flex; align-items: center; margin-inline-end: -8px; }
      .range { text-align: center; font-weight: var(--ha-font-weight-medium, 500); }
      .step { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border: 0; border-radius: 50%;
        background: none; color: var(--primary-text-color); cursor: pointer; }
      .step:disabled { color: var(--disabled-text-color, #bdbdbd); cursor: default; }
      @media (hover: hover) { .step:not(:disabled):hover, .bar:hover { background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); } }
      .result.loading { opacity: 0.5; transition: opacity 0.2s; }
      .totals { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 12px 0 8px; }
      .totals div { display: grid; }
      .label { color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); }
      .big { font-size: var(--ha-font-size-xl, 20px); font-weight: var(--ha-font-weight-medium, 500); }
      .bars { display: grid; gap: 2px; margin: 0 -8px 8px; }
      .bar { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center; min-height: 44px; padding: 4px 8px;
        border: 0; border-radius: 8px; background: none; color: var(--primary-text-color); font: inherit; font-size: var(--ha-font-size-m, 14px);
        text-align: start; cursor: pointer; }
      .bar .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bar .value { color: var(--secondary-text-color); white-space: nowrap; }
      .track { grid-column: 1 / -1; height: 8px; border-radius: 4px; background: var(--secondary-background-color, #f0f0f0); overflow: hidden; }
      .fill { display: block; height: 100%; border-radius: 4px; background: var(--c); }
      .out .fill { background: var(--energy-solar-color, #ff9800); }
      .rest .fill { background: repeating-linear-gradient(-45deg, var(--secondary-text-color) 0 3px, transparent 3px 6px); opacity: 0.5; }
      summary { display: flex; align-items: center; min-height: 36px; color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); cursor: pointer; }
      summary::before { content: "▸"; margin-inline-end: 6px; }
      details[open] summary::before { content: "▾"; }
      summary::-webkit-details-marker { display: none; }
      .table { overflow-x: auto; -webkit-overflow-scrolling: touch; }
      table { width: 100%; border-collapse: collapse; font-size: var(--ha-font-size-s, 12px); font-variant-numeric: tabular-nums; }
      th, td { padding: 6px 4px; text-align: end; white-space: nowrap; border-bottom: 1px solid var(--divider-color, #e0e0e0); }
      thead th { color: var(--secondary-text-color); font-weight: normal; white-space: normal; vertical-align: bottom; }
      th:first-child { text-align: start; max-width: 40vw; overflow: hidden; text-overflow: ellipsis; font-weight: var(--ha-font-weight-medium, 500); }
      thead th:first-child { font-weight: normal; }
      tbody tr:last-child > * { border-bottom: 0; }
      @container (max-width: 420px) {
        .step { width: 36px; height: 36px; }
        .range { font-size: 13px; }
        .periods button { min-height: 34px; }
        .totals { gap: 4px 16px; margin: 8px 0 4px; }
        .totals div { display: flex; align-items: baseline; gap: 6px; }
        .big { font-size: 16px; }
        .bars { gap: 0; margin-bottom: 0; }
        .bar { min-height: 34px; padding: 2px 8px; line-height: 18px; }
        .track { height: 4px; }
      }
    `,
  ];
}

customElements.define("multisite-energy-balance-card-content", BalanceCardContent);
