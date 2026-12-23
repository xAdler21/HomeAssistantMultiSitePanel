// Bereich „Räume zuordnen“: Raum wählen, dann seine Geräte und Entitäten. Jede Änderung steht sofort im HA-Register.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { HassEntityState, HomeAssistant } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { choices, createRow, domainName, editHead, iconButton, type Choice } from "./form.ts";
import { renderAssignGuide } from "./guide.ts";
import type { SetupPanel } from "./index.ts";
import { registryFromHass } from "./logic.ts";
import { candidates, domainOf, inRoom, suggestionsByRoom, things, type Entry, type Part, type Suggestion, type Thing } from "./rooms.ts";
import { tx } from "./texts.ts";

interface Data {
  list: Thing[];
  found: ReturnType<typeof suggestionsByRoom>;
}
export interface AssignState {
  room: string | null;
  q: string;
  kind: string;
  /** nur, was noch keinen Raum hat */
  open: boolean;
  /** Etage für den nächsten neuen Raum */
  floor: string;
  /** aufgeklappte Geräte */
  shown: Set<string>;
  /** gerade beim kurzen Umschalten bzw. Zuordnen */
  busy: Set<string>;
  memo?: { deps: unknown[]; value: Data };
}

export const assignState = (): AssignState => ({ room: null, q: "", kind: "", open: true, floor: "", shown: new Set(), busy: new Set() });

// Zum Finden nur, was sich gefahrlos kurz umschalten lässt (keine Tore, Rollläden oder Schlösser)
const FINDABLE = ["light", "switch", "fan", "input_boolean"];
const LIMIT = 80;
const ICONS: Record<string, string> = {
  light: "mdi:lightbulb",
  switch: "mdi:toggle-switch",
  cover: "mdi:window-shutter",
  climate: "mdi:thermostat",
  fan: "mdi:fan",
  lock: "mdi:lock",
  valve: "mdi:valve",
  media_player: "mdi:cast",
  camera: "mdi:cctv",
  scene: "mdi:palette",
  script: "mdi:script-text",
  button: "mdi:gesture-tap-button",
  input_boolean: "mdi:toggle-switch-outline",
  binary_sensor: "mdi:checkbox-marked-circle-outline",
  sensor: "mdi:gauge",
};
const CLASS_ICONS: Record<string, string> = {
  temperature: "mdi:thermometer",
  humidity: "mdi:water-percent",
  power: "mdi:flash",
  energy: "mdi:lightning-bolt",
  motion: "mdi:motion-sensor",
  door: "mdi:door",
  window: "mdi:window-closed-variant",
};

const devices = (h: HomeAssistant, n: number) => tx(h, n === 1 ? "setup.assign.device_one" : "setup.assign.devices", { n });
const areaName = (h: HomeAssistant, id: string | null) => (id ? (h.areas[id]?.name ?? id) : "");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function icon(h: HomeAssistant, id: string): string {
  const a = h.states[id]?.attributes ?? {};
  return (a.icon as string | undefined) || CLASS_ICONS[String(a.device_class)] || ICONS[domainOf(id)] || "mdi:shape";
}

function valueText(h: HomeAssistant, id: string): string {
  const s = h.states[id];
  if (!s) return "";
  return (h as { formatEntityState?: (s: HassEntityState) => string }).formatEntityState?.(s) ?? s.state;
}

/** Geräteliste und Vorschläge; neu nur, wenn sich Register oder Entwurf ändern, nicht bei jedem Messwert. */
function data(p: SetupPanel): Data {
  const h = p.hass;
  const s = p.assign;
  const deps = [p.draft, h.entities, h.devices, h.areas, h.floors];
  if (!s.memo || deps.some((d, k) => d !== s.memo!.deps[k])) {
    const list = things(h);
    let found: Suggestion[] = [];
    try {
      // einen eigenen Raum darf nur haben, was einen eigenen Namen hat
      const own = Object.values(h.entities).filter((e) => e.name).map((e) => e.entity_id);
      found = JSON.parse(p.core!.assign_suggest(JSON.stringify(p.draft), JSON.stringify(registryFromHass(h, p.labels)), JSON.stringify(own))) as Suggestion[];
    } catch (err) {
      console.error(err); // ohne Vorschläge geht alles andere weiter
    }
    s.memo = { deps, value: { list, found: suggestionsByRoom(list, found) } };
  }
  return s.memo.value;
}

// --- Zuordnen --------------------------------------------------------------------------------------

/** Setzt den Raum: beim ganzen Gerät den des Geräts, sonst den der einzelnen Entitäten (null: eigenen Raum entfernen). */
async function place(p: SetupPanel, { thing, parts, whole }: Entry, area: string | null): Promise<void> {
  const h = p.hass;
  const entity = (part: Part, area_id: string | null) => h.callWS({ type: "config/entity_registry/update", entity_id: part.id, area_id });
  if (whole && thing.device) {
    // Alte Einträge aus der Zeit vor der HA-Regel: eigener Raum ohne eigenen Namen würde den des Geräts verdecken
    for (const part of thing.parts) if (!part.solo && part.own) await entity(part, null);
    await h.callWS({ type: "config/device_registry/update", device_id: thing.device, area_id: area });
  } else for (const part of parts) await entity(part, area);
}

async function assign(p: SetupPanel, entries: readonly Entry[], area: string | null) {
  const h = p.hass;
  const { busy } = p.assign;
  if (entries.some((e) => busy.has(e.thing.key))) return; // Doppeltipp
  entries.forEach((e) => busy.add(e.thing.key));
  p.requestUpdate();
  try {
    for (const e of entries) await place(p, e, area);
    const [{ thing, parts, whole }] = entries;
    const name = entries.length > 1 ? devices(h, entries.length) : whole ? thing.name : parts.map((x) => x.name).join(", ");
    p.toast(area ? tx(h, "setup.assign.done", { name, area: areaName(h, area) }) : tx(h, "setup.assign.cleared", { name }));
  } catch (err) {
    p.toast(tx(h, "setup.assign.failed", { message: apiError(err).message }), true);
  } finally {
    entries.forEach((e) => busy.delete(e.thing.key));
    p.requestUpdate();
  }
}

/** Zweimal umschalten mit 2 s Abstand: das Gerät blinkt einmal und steht danach wie vorher. */
async function find(p: SetupPanel, id: string) {
  const { busy } = p.assign;
  busy.add(id);
  p.requestUpdate();
  try {
    await p.hass.callService("homeassistant", "toggle", { entity_id: id });
    await sleep(2000);
    await p.hass.callService("homeassistant", "toggle", { entity_id: id });
  } catch (err) {
    p.toast(apiError(err).message, true);
  } finally {
    busy.delete(id);
    p.requestUpdate();
  }
}

// --- Darstellung -----------------------------------------------------------------------------------

export function renderAssign(p: SetupPanel) {
  const h = p.hass;
  const s = p.assign;
  const { list, found } = data(p);
  const pick = (id: string) => {
    s.room = id;
    p.requestUpdate();
    // der Raum liegt unter der ganzen Auswahl, am PC oft noch sichtbar
    void p.updateComplete.then(() => {
      const card = p.renderRoot.querySelector(".card.edit");
      if (card && (p.narrow || card.getBoundingClientRect().top > innerHeight * 0.7)) card.scrollIntoView({ block: "start" });
    });
  };
  const room = (id: string): Choice => {
    const n = inRoom(list, id).length;
    const open = found.get(id)?.length ?? 0;
    return {
      id,
      label: areaName(h, id),
      icon: h.areas[id]?.icon || "mdi:door-open",
      note: n ? devices(h, n) : tx(h, "setup.assign.room_empty"),
      badge: open ? html`<span class="hint" title=${tx(h, "setup.assign.suggested", { n: open })}>+${open}</span>` : nothing,
    };
  };
  const byName = (ids: string[]) => ids.map(room).sort((a, b) => a.label.localeCompare(b.label));
  const resolved = p.resolved();
  const placed = new Set(Object.values(resolved).flatMap((r) => r.areas));
  const loose = Object.keys(h.areas).filter((id) => !placed.has(id));
  const group = (title: string, ids: string[]) => (ids.length ? html`${title ? html`<span class="label">${title}</span>` : nothing}${choices(byName(ids), s.room, pick)}` : nothing);
  const create = async (name: string) => {
    const area = await h.callWS<{ area_id: string }>({ type: "config/area_registry/create", name, ...(s.floor && { floor_id: s.floor }) });
    pick(area.area_id);
  };
  return html`
    ${renderAssignGuide(p)}
    <section class="card">
      <h2>${tx(h, "setup.assign.rooms")}</h2>
      <p class="help">${tx(h, "setup.assign.intro")}</p>
      ${p.draft.sites.map((site) => {
        const r = resolved[site.id];
        if (!r?.areas.length) return nothing;
        return html`<h3><ha-icon .icon=${site.icon || "mdi:home"}></ha-icon>${site.name || site.id}</h3>
          ${r.floors.map((f) => group(h.floors[f]?.name ?? f, r.areas.filter((a) => h.areas[a]?.floor_id === f && !r.extra_areas.includes(a))))}
          ${group(r.floors.length ? site.areas_title || tx(h, "setup.assign.no_floor") : "", r.extra_areas)}`;
      })}
      ${loose.length
        ? html`<h3><ha-icon icon="mdi:help-circle-outline"></ha-icon>${tx(h, "setup.assign.loose")}</h3>
            <p class="help">${tx(h, "setup.assign.loose_help")}</p>
            ${group("", loose)}`
        : nothing}
      ${createRow(
        p,
        tx(h, "setup.assign.room_new"),
        create,
        html`<select aria-label=${tx(h, "setup.assign.room_floor")} @change=${(e: Event) => (s.floor = (e.target as HTMLSelectElement).value)}>
          <option value="" .selected=${live(!s.floor)}>${tx(h, "setup.assign.no_floor")}</option>
          ${Object.values(h.floors).map((f) => html`<option value=${f.floor_id} .selected=${live(f.floor_id === s.floor)}>${f.name}</option>`)}
        </select>`,
      )}
    </section>
    ${s.room && h.areas[s.room] /* gelöscht, oder neu und noch nicht bei HA angekommen */ ? roomCard(p, s.room, list, found, placed) : html`<section class="card edit"><p class="empty"><ha-icon icon="mdi:gesture-tap"></ha-icon>${tx(h, "setup.assign.pick")}</p></section>`}
  `;
}

function roomCard(p: SetupPanel, area: string, list: Thing[], found: Data["found"], placed: Set<string>) {
  const h = p.hass;
  const s = p.assign;
  const update = (patch: Partial<AssignState>) => {
    Object.assign(s, patch);
    p.requestUpdate();
  };
  const here = inRoom(list, area);
  const suggested = found.get(area) ?? [];
  const sure = suggested.filter((x) => !x.also.length);
  const known = new Set(suggested.filter((x) => x.entry.whole).map((x) => x.entry.thing.key));
  const more = candidates(h, list, area, s).filter((t) => !known.has(t.key));
  const floor = h.areas[area].floor_id;
  const site = p.draft.sites.find((x) => p.resolved()[x.id]?.areas.includes(area));
  const kinds = [...new Set(list.flatMap((t) => t.parts.map((x) => domainOf(x.id))))].sort((a, b) => domainName(h, a).localeCompare(domainName(h, b)));

  const finder = (id: string) =>
    FINDABLE.includes(domainOf(id))
      ? iconButton("mdi:lightbulb-on-outline", tx(h, "setup.assign.find"), () => void find(p, id), s.busy.has(id) || !h.states[id] || h.states[id].state === "unavailable")
      : nothing;
  const add = (e: Entry, elsewhere: string | null) =>
    html`<button class="btn" ?disabled=${s.busy.has(e.thing.key)} aria-label=${`${tx(h, "setup.assign.add")}: ${e.whole ? e.thing.name : e.parts[0].name}`} @click=${() => void assign(p, [e], area)}>
      <ha-icon icon=${elsewhere ? "mdi:swap-horizontal" : "mdi:plus"}></ha-icon><span>${tx(h, elsewhere ? "setup.assign.move" : "setup.assign.add")}</span>
    </button>`;
  const remove = (e: Entry) => iconButton("mdi:close", `${tx(h, "setup.assign.remove")}: ${e.whole ? e.thing.name : e.parts[0].name}`, () => void assign(p, [e], null), s.busy.has(e.thing.key));

  /** Entität eines aufgeklappten Geräts; eigener Raum nur, wo HA ihn erlaubt */
  const part = (thing: Thing, x: Part) => {
    const single: Entry = { thing, parts: [x], whole: false };
    const other = x.area !== area && x.area ? tx(h, "setup.assign.now_in", { area: areaName(h, x.area) }) : "";
    return html`<div class="row part">
      <ha-icon .icon=${icon(h, x.id)}></ha-icon>
      <span class="grow name">${x.name}<small>${[other, x.id].filter(Boolean).join(" · ")}</small></span>
      <span class="value">${valueText(h, x.id)}</span>
      ${finder(x.id)}${x.solo ? (x.own === area && thing.area !== area ? remove(single) : x.area !== area ? add(single, x.area) : nothing) : nothing}
    </div>`;
  };
  const row = (e: Entry, action: unknown, note = "") => {
    const { thing, parts, whole } = e;
    const many = whole && thing.parts.length > 1;
    const open = many && s.shown.has(thing.key);
    const values = parts.length === 1 ? valueText(h, parts[0].id) : "";
    const about = [
      note,
      many ? tx(h, "setup.assign.entities", { n: parts.length }) : "",
      !whole && thing.device ? tx(h, "setup.assign.part_of", { name: thing.name }) : "",
      !many ? parts[0].id : "",
    ];
    const toggle = () => {
      if (!s.shown.delete(thing.key)) s.shown.add(thing.key);
      p.requestUpdate();
    };
    return html`<div class="row entity">
        <ha-icon .icon=${many ? "mdi:devices" : icon(h, parts[0].id)}></ha-icon>
        <span class="grow name">${whole ? thing.name : parts.map((x) => x.name).join(", ")}<small>${about.filter(Boolean).join(" · ")}</small></span>
        ${values ? html`<span class="value">${values}</span>` : nothing}
        ${many ? html`<button class="icon-btn turn ${open ? "open" : ""}" aria-expanded=${open ? "true" : "false"} aria-label=${tx(h, "setup.assign.show_parts")} title=${tx(h, "setup.assign.show_parts")} @click=${toggle}><ha-icon icon="mdi:chevron-down"></ha-icon></button>` : parts.length === 1 ? finder(parts[0].id) : nothing}
        ${action}
      </div>
      ${open ? html`<div class="parts-of">${thing.parts.map((x) => part(thing, x))}${thing.parts.some((x) => !x.solo) ? html`<p class="help">${tx(h, "setup.assign.whole_device")}</p>` : nothing}</div>` : nothing}`;
  };

  return html`<section class="card edit">
    ${editHead(p, h.areas[area].icon || "mdi:door-open", areaName(h, area), [site?.name, floor ? h.floors[floor]?.name : ""].filter(Boolean).join(" · "))}
    ${placed.has(area)
      ? nothing
      : html`<div class="toolbar"><span class="msg warning grow">${tx(h, "setup.assign.outside")}</span><button class="btn" @click=${() => p.goto("sites")}>${tx(h, "setup.nav.sites")}</button></div>`}

    <h3>${tx(h, "setup.assign.here")} (${here.length})</h3>
    ${here.length
      ? html`<div class="list">${here.map((e) => (e.whole && e.thing.inherited ? row(e, nothing, tx(h, "setup.assign.from_parent")) : row(e, remove(e))))}</div>`
      : html`<p class="help">${tx(h, "setup.assign.here_empty")}</p>`}

    ${suggested.length
      ? html`<div class="suggested">
          <div class="card-head">
            <h3 class="grow"><ha-icon icon="mdi:auto-fix"></ha-icon>${tx(h, "setup.assign.suggestions")} (${suggested.length})</h3>
            ${sure.length > 1 ? html`<button class="btn" ?disabled=${sure.some((x) => s.busy.has(x.entry.thing.key))} @click=${() => void assign(p, sure.map((x) => x.entry), area)}><ha-icon icon="mdi:check-all"></ha-icon>${tx(h, "setup.assign.add_all", { n: sure.length })}</button>` : nothing}
          </div>
          <p class="help">${tx(h, "setup.assign.suggestions_help")}</p>
          <div class="list">${suggested.map((x) => row(x.entry, add(x.entry, null), x.also.length ? tx(h, "setup.assign.also", { areas: x.also.map((a) => [areaName(h, a), h.floors[h.areas[a]?.floor_id ?? ""]?.name].filter(Boolean).join(", ")).join(" / ") }) : ""))}</div>
        </div>`
      : nothing}

    <h3>${tx(h, "setup.assign.more_title")}</h3>
    <div class="toolbar">
      <input type="search" data-local-undo .value=${live(s.q)} placeholder=${tx(h, "setup.assign.search")} aria-label=${tx(h, "setup.assign.search")} @input=${(e: Event) => update({ q: (e.target as HTMLInputElement).value })} />
      <select aria-label=${tx(h, "setup.assign.kind")} @change=${(e: Event) => update({ kind: (e.target as HTMLSelectElement).value })}>
        ${[["", tx(h, "setup.assign.kind_all")], ["sensor:temperature", tx(h, "setup.assign.kind_temperature")], ["sensor:humidity", tx(h, "setup.assign.kind_humidity")], ...kinds.map((d) => [d, domainName(h, d)])].map(
          ([v, l]) => html`<option value=${v} .selected=${live(v === s.kind)}>${l}</option>`,
        )}
      </select>
      <label class="check"><input type="checkbox" .checked=${live(s.open)} @change=${(e: Event) => update({ open: (e.target as HTMLInputElement).checked })} />${tx(h, "setup.assign.open")}</label>
    </div>
    ${more.length
      ? html`<div class="list">${more.slice(0, LIMIT).map((thing) => {
          const e: Entry = { thing, parts: thing.parts, whole: true };
          return row(e, add(e, thing.area), thing.area ? tx(h, "setup.assign.now_in", { area: areaName(h, thing.area) }) : "");
        })}</div>`
      : html`<p class="empty"><ha-icon icon="mdi:check-circle-outline"></ha-icon>${tx(h, s.open && !s.q && !s.kind && !suggested.length ? "setup.assign.all_done" : "setup.assign.empty")}</p>`}
    ${more.length > LIMIT ? html`<p class="help">${tx(h, "setup.assign.more", { n: more.length - LIMIT })}</p>` : nothing}
  </section>`;
}

/** Handy-Vorschau: die Seite, auf der der gewählte Raum steht */
export function assignPhone(p: SetupPanel): string {
  const area = p.assign.room;
  const site = area && p.draft.sites.find((x) => p.resolved()[x.id]?.areas.includes(area));
  if (!site) return "orte";
  const floor = p.hass.areas[area]?.floor_id;
  return floor && p.resolved()[site.id].floors.includes(floor) ? `${site.id}-${floor}` : site.id;
}
