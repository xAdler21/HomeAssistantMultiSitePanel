// Inspektor: Formular aus den Feldern des Blockkatalogs (Feldtypen siehe docs/automaton.md).
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { HomeAssistant, Issue } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { formatDuration, fieldValue, localInput, visible, weekRows, type BlockDef, type CircuitNode, type FieldDef, type Lang, type TimePoint } from "./logic.ts";
import { tx } from "./texts.ts";

export interface InspectorContext {
  hass: HomeAssistant;
  lang: Lang;
  node: CircuitNode;
  def: BlockDef;
  issues: Issue[];
  labels: { label_id: string; name: string }[];
  /** offene Entitätssuche (ein Feld zur Zeit) */
  picker?: { key: string; query: string };
  setPicker(picker: { key: string; query: string } | undefined): void;
  /** `typing`: Tippen im selben Feld bleibt ein Rückgängig-Schritt */
  set(key: string, value: unknown, typing?: boolean): void;
  /** time_window_preview für 7 Tage ab jetzt (wirft ApiError-JSON) */
  preview(config: Record<string, unknown>, from: number): { on: number; off: number }[];
  press?: () => void;
}

const SUN_EVENTS = ["sunrise", "sunset", "dawn", "dusk"] as const;
const TARGET_KEYS = ["entity_id", "area_id", "floor_id", "label_id"] as const;
const valueOf = (e: Event) => (e.target as HTMLInputElement).value;

export function entityName(hass: HomeAssistant, id: string): string {
  const s = hass.states[id];
  return s ? (hass.formatEntityName?.(s) || String(s.attributes.friendly_name ?? id)) : id;
}

export const messages = (issues: readonly Issue[]) => issues.map((i) => html`<span class="msg ${i.level}">${i.message}</span>`);

export function renderInspector(c: InspectorContext): TemplateResult {
  const { def, node, lang } = c;
  const fields = def.fields.filter((f) => visible(f, node.config, def.fields));
  return html`
    <div class="insp-head">
      <span class="swatch ${def.category}"></span>
      <div class="grow">
        <b>${def.label[lang]}</b>
        <small>${def.description[lang]}</small>
        <small class="mono">${node.id}</small>
      </div>
    </div>
    ${messages(c.issues)}
    ${node.type === "gate" ? html`<p class="help">${tx(c.hass, "automaton.gate_hint")}</p>` : nothing}
    ${fields.map((f) => html`<div class="field">
      <span class="label">${f.label[lang]}${f.required ? " *" : ""}</span>${control(c, f)}
    </div>`)}
    ${node.type === "time_window" ? week(c) : nothing}
    ${c.press
      ? html`<button class="btn" @click=${c.press}><ha-icon icon="mdi:gesture-tap"></ha-icon>${tx(c.hass, "automaton.press")}</button>
          <small>${tx(c.hass, "automaton.press_hint")}</small>`
      : nothing}
  `;
}

function control(c: InspectorContext, f: FieldDef): TemplateResult {
  const { hass, lang } = c;
  const value = fieldValue(c.node.config, f);
  const number = (step: string) => html`<input type="number" step=${step} min=${f.min ?? nothing} max=${f.max ?? nothing} .value=${live(value == null ? "" : String(value))}
    @change=${(e: Event) => c.set(f.key, valueOf(e) === "" ? null : Number(valueOf(e)))} />`;
  switch (f.type) {
    case "entity":
      return f.multiple
        ? entityList(c, f.key, (value as string[] | null) ?? [], f.domains, (next) => c.set(f.key, next))
        : entityField(c, f.key, value as string | null, f.domains, (next) => c.set(f.key, next));
    case "target":
      return target(c, f, (value ?? {}) as Record<string, string[]>);
    case "select":
      return html`<select @change=${(e: Event) => c.set(f.key, valueOf(e))}>
        ${f.options?.map((o) => html`<option value=${o.value} .selected=${live(o.value === value)}>${o.label[lang]}</option>`)}
      </select>`;
    case "number":
      return number("any");
    case "duration_s":
      return html`<div class="row">${number("0.1")}<span class="unit">${tx(hass, "automaton.f.seconds")}</span></div>
        ${typeof value === "number" && value >= 60 ? html`<small>= ${formatDuration(value, lang)}</small>` : nothing}`;
    case "time_point":
      return timePoint(c, f.key, (value ?? { kind: "time", time: "22:00" }) as TimePoint);
    case "weekdays": {
      const days = (value as number[] | null) ?? [];
      return html`<div class="days">
        ${[0, 1, 2, 3, 4, 5, 6].map((d) => html`<button class="day ${days.includes(d) ? "on" : ""}" aria-pressed=${days.includes(d)}
          @click=${() => c.set(f.key, days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}>${tx(hass, `automaton.wd.${d}` as "automaton.wd.0")}</button>`)}
      </div>`;
    }
    case "boolean":
      return html`<label class="switch"><input type="checkbox" role="switch" .checked=${live(!!value)} @change=${(e: Event) => c.set(f.key, (e.target as HTMLInputElement).checked)} /><span></span></label>`;
    case "service": {
      const notify = Object.keys((hass as { services?: Record<string, Record<string, unknown>> }).services?.notify ?? {});
      return html`<input type="text" list="services" spellcheck="false" autocomplete="off" .value=${live(String(value ?? ""))} @input=${(e: Event) => c.set(f.key, valueOf(e), true)} />
        <datalist id="services">${notify.map((s) => html`<option value=${`notify.${s}`}></option>`)}</datalist>`;
    }
    case "json":
      // Ungültiges JSON bleibt als Text stehen; die Prüfung meldet es am Block
      return html`<textarea rows="3" spellcheck="false" .value=${live(typeof value === "string" ? value : JSON.stringify(value ?? {}, null, 2))}
        @change=${(e: Event) => {
          try {
            c.set(f.key, JSON.parse(valueOf(e)));
          } catch {
            c.set(f.key, valueOf(e));
          }
        }}></textarea>`;
    default:
      return c.node.type === "comment"
        ? html`<textarea rows="4" .value=${live(String(value ?? ""))} @input=${(e: Event) => c.set(f.key, valueOf(e), true)}></textarea>`
        : html`<input type="text" .value=${live(String(value ?? ""))} @input=${(e: Event) => c.set(f.key, valueOf(e) === "" && !f.required ? null : valueOf(e), true)} />`;
  }
}

// --- Entitäten ---------------------------------------------------------------------------------

function search(hass: HomeAssistant, query: string, domains?: string[]) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: { id: string; name: string }[] = [];
  for (const id of Object.keys(hass.states).sort()) {
    if (domains && !domains.includes(id.split(".")[0])) continue;
    const name = entityName(hass, id);
    if (words.every((w) => `${id} ${name}`.toLowerCase().includes(w))) hits.push({ id, name });
    if (hits.length >= 30) break;
  }
  return hits;
}

/** Suchfeld mit Trefferliste; Enter nimmt den ersten Treffer oder eine getippte Entitäts-ID */
function picker(c: InspectorContext, key: string, placeholder: string, domains: string[] | undefined, pick: (id: string) => void) {
  const open = c.picker?.key === key;
  const query = open ? c.picker!.query : "";
  const hits = open ? search(c.hass, query, domains) : [];
  const choose = (id: string) => {
    c.setPicker(undefined);
    pick(id);
  };
  return html`<div class="picker">
    <input type="search" .value=${live(query)} placeholder=${placeholder} spellcheck="false" autocomplete="off"
      @focus=${() => c.setPicker({ key, query: "" })}
      @input=${(e: Event) => c.setPicker({ key, query: valueOf(e) })}
      @blur=${(e: FocusEvent) => {
        // Fokus direkt in eine andere Suche: deren focus öffnet sie, der Timer hier würde sie wieder schließen
        if (!(e.relatedTarget as Element | null)?.closest?.(".picker")) setTimeout(() => c.picker?.key === key && c.setPicker(undefined), 200);
      }}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === "Escape") c.setPicker(undefined);
        if (e.key !== "Enter") return;
        const exact = query.trim();
        if (hits[0]) choose(hits[0].id);
        else if (/^[a-z_]+\.[a-z0-9_]+$/.test(exact)) choose(exact);
      }} />
    ${open && hits.length
      ? html`<div class="options" role="listbox">
          ${hits.map((h) => html`<button role="option" @pointerdown=${(e: Event) => e.preventDefault()} @click=${() => choose(h.id)}><span>${h.name}</span><small>${h.id}</small></button>`)}
        </div>`
      : nothing}
  </div>`;
}

function entityField(c: InspectorContext, key: string, value: string | null, domains: string[] | undefined, set: (v: string | null) => void) {
  const known = !value || value in c.hass.states;
  return html`${value
      ? html`<div class="chips"><span class="chip ${known ? "" : "unknown"}" title=${value}>${entityName(c.hass, value)}<small>${value}</small>
          <button aria-label=${tx(c.hass, "automaton.f.remove")} @click=${() => set(null)}><ha-icon icon="mdi:close"></ha-icon></button></span></div>`
      : nothing}
    ${picker(c, key, tx(c.hass, "automaton.f.search_entity"), domains, set)}`;
}

function entityList(c: InspectorContext, key: string, value: string[], domains: string[] | undefined, set: (v: string[]) => void) {
  return html`${chips(c, value.map((id) => [id, entityName(c.hass, id), id in c.hass.states] as const), (id) => set(value.filter((x) => x !== id)))}
    ${picker(c, key, tx(c.hass, "automaton.f.search_entity"), domains, (id) => !value.includes(id) && set([...value, id]))}`;
}

function chips(c: InspectorContext, items: readonly (readonly [id: string, label: string, known: boolean])[], remove: (id: string) => void) {
  return items.length
    ? html`<div class="chips">${items.map(([id, label, known]) => html`<span class="chip ${known ? "" : "unknown"}" title=${id}>${label}
        <button aria-label=${tx(c.hass, "automaton.f.remove")} @click=${() => remove(id)}><ha-icon icon="mdi:close"></ha-icon></button></span>`)}</div>`
    : nothing;
}

function target(c: InspectorContext, f: FieldDef, value: Record<string, string[]>) {
  const t = Object.fromEntries(TARGET_KEYS.map((k) => [k, value[k] ?? []])) as Record<(typeof TARGET_KEYS)[number], string[]>;
  const set = (k: (typeof TARGET_KEYS)[number], list: string[]) => c.set(f.key, { ...value, ...t, [k]: list });
  const h = c.hass;
  const options: Record<Exclude<(typeof TARGET_KEYS)[number], "entity_id">, [string, string][]> = {
    area_id: Object.values(h.areas).map((a) => [a.area_id, a.name]),
    floor_id: Object.values(h.floors).map((fl) => [fl.floor_id, fl.name]),
    label_id: c.labels.map((l) => [l.label_id, l.name]),
  };
  return html`<div class="target">
    <span class="sublabel">${tx(h, "automaton.target.entity_id")}</span>
    ${entityList(c, `${f.key}.entity_id`, t.entity_id, f.domains, (list) => set("entity_id", list))}
    ${(["area_id", "floor_id", "label_id"] as const).map((k) => {
      const names = new Map(options[k]);
      return html`<span class="sublabel">${tx(h, `automaton.target.${k}`)}</span>
        ${chips(c, t[k].map((id) => [id, names.get(id) ?? id, names.has(id)] as const), (id) => set(k, t[k].filter((x) => x !== id)))}
        <select @change=${(e: Event) => {
          const v = valueOf(e);
          (e.target as HTMLSelectElement).value = "";
          if (v) set(k, [...t[k], v]);
        }}>
          <option value="" selected>${tx(h, "automaton.f.add")}</option>
          ${options[k].filter(([id]) => !t[k].includes(id)).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => html`<option value=${id}>${name}</option>`)}
        </select>`;
    })}
  </div>`;
}

// --- Zeit --------------------------------------------------------------------------------------

function timePoint(c: InspectorContext, key: string, tp: TimePoint) {
  const h = c.hass;
  return html`<div class="stack">
    <select @change=${(e: Event) => c.set(key, valueOf(e) === "sun" ? { kind: "sun", event: "sunset", offset_min: 0 } : { kind: "time", time: "22:00" })}>
      <option value="time" .selected=${live(tp.kind === "time")}>${tx(h, "automaton.f.time")}</option>
      <option value="sun" .selected=${live(tp.kind === "sun")}>${tx(h, "automaton.f.sun")}</option>
    </select>
    ${tp.kind === "sun"
      ? html`<div class="row"><select @change=${(e: Event) => c.set(key, { ...tp, event: valueOf(e) })}>
            ${SUN_EVENTS.map((ev) => html`<option value=${ev} .selected=${live(ev === tp.event)}>${tx(h, `automaton.sun.${ev}`)}</option>`)}
          </select>
          <input class="short" type="number" step="1" min="-720" max="720" aria-label=${tx(h, "automaton.f.offset")} title=${tx(h, "automaton.f.offset")}
            .value=${live(String(tp.offset_min ?? 0))} @change=${(e: Event) => c.set(key, { ...tp, offset_min: Number(valueOf(e)) || 0 })} />
          <span class="unit">min</span></div>`
      : html`<input type="time" .value=${live(tp.time ?? "")} @change=${(e: Event) => valueOf(e) && c.set(key, { ...tp, time: valueOf(e) })} />`}
  </div>`;
}

/** Wochenvorschau aus dem Rust-Kern; Tage ohne Fenster bleiben als Zeile sichtbar. */
function week(c: InspectorContext) {
  const h = c.hass;
  const tz = h.config.time_zone;
  const now = Date.now();
  let rows;
  try {
    rows = weekRows(c.preview(c.node.config, now), now, 7, tz);
  } catch (err) {
    const { message } = apiError(err);
    return html`<h4>${tx(h, "automaton.week")}</h4><span class="msg warning">${tx(h, "automaton.week_failed", { message })}</span>`;
  }
  const day = new Intl.DateTimeFormat(c.lang, { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" });
  const time = new Intl.DateTimeFormat(c.lang, { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const weekdays = (fieldValue(c.node.config, c.def.fields.find((f) => f.key === "weekdays")) as number[] | null) ?? [];
  return html`<h4>${tx(h, "automaton.week")}</h4>
    <table class="week">
      ${rows.map(
        (r) => html`<tr class=${r.windows.length ? "" : "none"}>
          <th>${day.format(Date.parse(`${r.day}T12:00Z`))}</th>
          <td>${r.windows.length
            ? r.windows.map((w) => html`<span>${time.format(w.on)} – ${time.format(w.off)}${localInput(w.off, tz).slice(0, 10) > r.day ? " (+1)" : ""}</span>`)
            : tx(h, weekdays.includes(r.weekday) ? "automaton.week_none" : "automaton.week_off_day")}</td>
        </tr>`,
      )}
    </table>`;
}
