// Bereich „Räume zuordnen“ (aus 0.4): Entitäten der gewählten Domains bekommen einen Bereich, sofort im HA-Register.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { HomeAssistant } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { iconButton, select } from "./form.ts";
import type { SetupPanel } from "./index.ts";
import { entityName } from "./logic.ts";
import { tx } from "./texts.ts";

export interface AssignState {
  q: string;
  open: boolean;
  domain: string;
  byDevice: boolean;
  /** in dieser Sitzung zugeordnet: bleibt im Filter „nur ohne Raum“ sichtbar */
  done: Set<string>;
  /** gerade beim kurzen Umschalten */
  busy: Set<string>;
}

export const assignState = (): AssignState => ({ q: "", open: true, domain: "", byDevice: false, done: new Set(), busy: new Set() });

// Zum Finden nur, was sich gefahrlos kurz umschalten lässt (keine Tore, Rollläden oder Schlösser)
const FINDABLE = ["light", "switch", "fan", "input_boolean"];
const LIMIT = 150;
const ICONS: Record<string, string> = {
  light: "mdi:lightbulb",
  switch: "mdi:toggle-switch",
  cover: "mdi:window-shutter",
  climate: "mdi:thermostat",
  fan: "mdi:fan",
  lock: "mdi:lock",
  valve: "mdi:valve",
  media_player: "mdi:cast",
  scene: "mdi:palette",
  script: "mdi:script-text",
  button: "mdi:gesture-tap-button",
  input_boolean: "mdi:toggle-switch-outline",
};

interface Item {
  id: string;
  name: string;
  device: string | null;
  /** eigener Bereich der Entität */
  own: string | null;
  /** Bereich über das Gerät (bzw. übergeordnete Gerät) */
  inherited: string | null;
  /** ohne eigenen Namen: HA erlaubt dann keinen eigenen Bereich, nur den des Geräts */
  deviceOnly: boolean;
}

const domainOf = (id: string) => id.split(".")[0];
const deviceName = (h: HomeAssistant, id: string) => h.devices[id]?.name_by_user || h.devices[id]?.name || id;
const areaName = (h: HomeAssistant, id: string | null) => (id ? (h.areas[id]?.name ?? id) : "");
/** Leerer Eintrag der Geräte-Auswahl: Child Devices erben den Bereich des übergeordneten Geräts */
const parentArea = (h: HomeAssistant, id: string) => {
  const parent = h.devices[id]?.parent_device_id;
  return parent ? tx(h, "setup.assign.inherit_parent", { area: areaName(h, h.devices[parent]?.area_id ?? null) || tx(h, "setup.assign.no_area") }) : tx(h, "setup.assign.no_area");
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function items(p: SetupPanel): Item[] {
  const h = p.hass;
  const domains = new Set(p.draft.general.domains);
  return Object.values(h.entities)
    .filter((e) => domains.has(domainOf(e.entity_id)) && !e.hidden && !e.entity_category)
    .map((e) => {
      const device = e.device_id ? h.devices[e.device_id] : undefined;
      // wie im Dashboard: Gerät, sonst übergeordnetes Gerät (Child Devices ab 2026.11)
      const parent = device?.parent_device_id ? h.devices[device.parent_device_id] : undefined;
      return { id: e.entity_id, name: entityName(h, e.entity_id), device: e.device_id ?? null, own: e.area_id ?? null, inherited: device?.area_id ?? parent?.area_id ?? null, deviceOnly: !!e.device_id && !e.name };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Bereiche nach Etagen gruppiert, wie die Bereichsauswahl in HA. */
function areaSelect(p: SetupPanel, current: string | null, empty: string, label: string, onChange: (area: string | null) => void) {
  const h = p.hass;
  const areas = Object.values(h.areas).sort((a, b) => a.name.localeCompare(b.name));
  const groups = [
    ...Object.values(h.floors).map((f) => [f.name, areas.filter((a) => a.floor_id === f.floor_id)] as const),
    [tx(h, "setup.assign.no_floor"), areas.filter((a) => !a.floor_id || !h.floors[a.floor_id])] as const,
  ].filter(([, list]) => list.length);
  return html`<select aria-label=${label} @change=${(e: Event) => onChange((e.target as HTMLSelectElement).value || null)}>
    <option value="" .selected=${live(!current)}>${empty}</option>
    ${groups.map(
      ([name, list]) => html`<optgroup label=${name}>${list.map((a) => html`<option value=${a.area_id} .selected=${live(a.area_id === current)}>${a.name}</option>`)}</optgroup>`,
    )}
  </select>`;
}

async function assignEntity(p: SetupPanel, it: Item, area: string | null) {
  const h = p.hass;
  try {
    await h.callWS({ type: "config/entity_registry/update", entity_id: it.id, area_id: area });
    p.assign.done.add(it.id);
    p.toast(area ? tx(h, "setup.assign.done", { name: it.name, area: areaName(h, area) }) : tx(h, "setup.assign.cleared", { name: it.name }));
  } catch (err) {
    p.toast(tx(h, "setup.assign.failed", { message: apiError(err).message }), true);
    p.requestUpdate(); // Auswahl zurück auf den Stand im Register
  }
}

async function assignDevice(p: SetupPanel, device: string, its: Item[], area: string | null) {
  const h = p.hass;
  try {
    // Alte Einträge aus der Zeit vor der HA-Regel: eigener Bereich ohne eigenen Namen würde den des Geräts verdecken
    for (const it of its) if (it.deviceOnly && it.own) await h.callWS({ type: "config/entity_registry/update", entity_id: it.id, area_id: null });
    await h.callWS({ type: "config/device_registry/update", device_id: device, area_id: area });
    its.forEach((it) => p.assign.done.add(it.id));
    p.toast(area ? tx(h, "setup.assign.done", { name: deviceName(h, device), area: areaName(h, area) }) : tx(h, "setup.assign.cleared", { name: deviceName(h, device) }));
  } catch (err) {
    p.toast(tx(h, "setup.assign.failed", { message: apiError(err).message }), true);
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

export function renderAssign(p: SetupPanel) {
  const h = p.hass;
  const s = p.assign;
  const update = (patch: Partial<AssignState>) => {
    Object.assign(s, patch);
    p.requestUpdate();
  };
  const inSites = new Set(Object.values(p.resolved()).flatMap((r) => r.areas));
  const all = items(p);
  const tokens = s.q.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (it: Item) => [it.id, it.name, areaName(h, it.own ?? it.inherited), it.device ? deviceName(h, it.device) : ""].join(" ").toLowerCase();
  const list = all.filter(
    (it) => (!s.domain || domainOf(it.id) === s.domain) && (!s.open || !(it.own ?? it.inherited) || s.done.has(it.id)) && tokens.every((t) => text(it).includes(t)),
  );
  const shown = list.slice(0, LIMIT);

  const row = (it: Item) => {
    const st = h.states[it.id];
    const domain = domainOf(it.id);
    const area = it.own ?? it.inherited;
    const outside = !!area && !inSites.has(area);
    const note = [it.id, it.deviceOnly ? tx(h, "setup.assign.whole_device") : !it.own && area ? tx(h, "setup.assign.from_device") : "", outside ? tx(h, "setup.assign.outside") : ""].filter(Boolean).join(" · ");
    const empty = it.device ? tx(h, "setup.assign.inherit", { area: areaName(h, it.inherited) || tx(h, "setup.assign.no_area") }) : tx(h, "setup.assign.no_area");
    return html`<div class="row entity ${s.done.has(it.id) ? "done" : ""}">
      <ha-icon .icon=${(st?.attributes.icon as string | undefined) || ICONS[domain] || "mdi:shape"}></ha-icon>
      <span class="grow name">${it.name}<small class=${outside ? "warn" : ""}>${note}</small></span>
      ${FINDABLE.includes(domain)
        ? iconButton("mdi:lightbulb-on-outline", tx(h, "setup.assign.find"), () => void find(p, it.id), s.busy.has(it.id) || !st || st.state === "unavailable")
        : nothing}
      ${it.deviceOnly
        ? areaSelect(p, it.own ?? h.devices[it.device!]?.area_id ?? null, parentArea(h, it.device!), it.name, (a) => void assignDevice(p, it.device!, all.filter((x) => x.device === it.device), a))
        : areaSelect(p, it.own, empty, it.name, (a) => void assignEntity(p, it, a))}
    </div>`;
  };

  let body: unknown = shown.map(row);
  if (s.byDevice) {
    const groups = new Map<string, Item[]>();
    for (const it of shown) groups.set(it.device ?? "", [...(groups.get(it.device ?? "") ?? []), it]);
    // Geräte nach Namen, „Ohne Gerät“ zuletzt
    const order = ([a]: [string, Item[]], [b]: [string, Item[]]) => (!a ? 1 : !b ? -1 : deviceName(h, a).localeCompare(deviceName(h, b)));
    body = [...groups].sort(order).map(
      ([device, its]) => html`<div class="group">
        <div class="group-head">
          <ha-icon icon="mdi:devices"></ha-icon><strong class="grow">${device ? deviceName(h, device) : tx(h, "setup.assign.no_device")}</strong>
          ${device
            ? areaSelect(p, h.devices[device]?.area_id ?? null, parentArea(h, device), tx(h, "setup.assign.device_area"), (a) => void assignDevice(p, device, its, a))
            : nothing}
        </div>
        ${its.map(row)}
      </div>`,
    );
  }

  return html`<section class="card">
    <p class="help">${tx(h, "setup.assign.intro")}</p>
    <div class="toolbar">
      <input type="search" data-local-undo .value=${s.q} placeholder=${tx(h, "setup.assign.search")} aria-label=${tx(h, "setup.assign.search")} @input=${(e: Event) => update({ q: (e.target as HTMLInputElement).value })} />
      ${select(
        [["", tx(h, "setup.assign.all_domains")], ...[...new Set(all.map((it) => domainOf(it.id)))].map((d) => [d, d] as const)],
        s.domain,
        (domain) => update({ domain }),
        tx(h, "setup.assign.all_domains"),
      )}
      <label class="check"><input type="checkbox" .checked=${s.open} @change=${(e: Event) => update({ open: (e.target as HTMLInputElement).checked, done: new Set() })} />${tx(h, "setup.assign.open")}</label>
      <label class="check"><input type="checkbox" .checked=${s.byDevice} @change=${(e: Event) => update({ byDevice: (e.target as HTMLInputElement).checked })} />${tx(h, "setup.assign.by_device")}</label>
    </div>
    ${list.length
      ? html`<div class="list">${body}</div>`
      : html`<p class="empty"><ha-icon icon="mdi:check-circle-outline"></ha-icon>${s.open && !tokens.length && !s.domain ? tx(h, "setup.assign.all_done") : tx(h, "setup.assign.empty")}</p>`}
    ${list.length > LIMIT ? html`<p class="help">${tx(h, "setup.assign.more", { n: list.length - LIMIT })}</p>` : nothing}
  </section>`;
}
