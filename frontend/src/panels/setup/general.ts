// Bereich „Allgemein“: Wetter, Außentemperatur, Knöpfe der Startseite, Domains, Labels.
import { html } from "lit";
import type { General } from "../../shared/types.ts";
import { createLabel, createRow, domainName, entityOptions, field, group, labelOptions, pickList, select, type PickItem } from "./form.ts";
import type { SetupPanel } from "./index.ts";
import { entityName } from "./logic.ts";
import { tx, type SetupKey } from "./texts.ts";

// wie PANIC_ACTIONS und OFF_ACTIONS in rust/sites/src/model.rs
const ACTIONS: Record<"panic" | "all_off", readonly (readonly [id: string, icon: string, text: SetupKey, note?: SetupKey])[]> = {
  panic: [
    ["lights_on", "mdi:lightbulb-on", "setup.general.action.lights_on"],
    ["sirens_on", "mdi:bullhorn", "setup.general.action.sirens_on"],
    ["covers_open", "mdi:window-shutter-open", "setup.general.action.covers_open", "setup.general.action.covers_note"],
    ["locks_lock", "mdi:lock", "setup.general.action.locks_lock"],
  ],
  all_off: [
    ["lights_off", "mdi:lightbulb-off-outline", "setup.general.action.lights_off"],
    ["switches_off", "mdi:power-plug-off-outline", "setup.general.action.switches_off", "setup.general.action.switches_note"],
    ["fans_off", "mdi:fan-off", "setup.general.action.fans_off"],
    ["media_off", "mdi:cast-off", "setup.general.action.media_off"],
    ["sirens_off", "mdi:bullhorn-outline", "setup.general.action.sirens_off"],
  ],
};

export function renderGeneral(p: SetupPanel) {
  const h = p.hass;
  const g = p.draft.general;
  const set = (patch: Partial<General>, key?: string) => p.edit({ ...p.draft, general: { ...p.draft.general, ...patch } }, key);
  const ids = Object.keys(h.states);
  const weather = ids.filter((id) => id.startsWith("weather."));
  const temperatures = ids.filter((id) => id.startsWith("sensor.") && h.states[id].attributes.device_class === "temperature");
  // Standard-Domains aus dem Kern, dazu alle Domains, die es in HA gibt
  const domains = [...new Set([...(p.defaults?.general.domains ?? []), ...Object.keys(h.entities).map((id) => id.split(".")[0])])].sort();
  const scripts = ids.filter((id) => id.startsWith("script.")).map((id): PickItem => ({ id, label: entityName(h, id), icon: "mdi:script-text", note: tx(h, "setup.general.action.script") }));
  const button = (key: "panic" | "all_off") => {
    const fixed = ACTIONS[key].map(([id, icon, text, note]): PickItem => ({ id, icon, label: tx(h, text), note: note && tx(h, note) }));
    return group(p, `general.${key}`, tx(h, `setup.general.${key}`), pickList(p, [...fixed, ...scripts], g[key], (v) => set({ [key]: v }), false), tx(h, `setup.general.${key}_help`));
  };
  const label = (key: "hide_label" | "favorite_label") => html`
    ${field(p, `general.${key}`, tx(h, `setup.general.${key}`), select(labelOptions(p, g[key], tx(h, "setup.none")), g[key], (v) => set({ [key]: v })), tx(h, `setup.general.${key}_help`))}
    ${createRow(p, tx(h, "setup.label.new"), async (name) => set({ [key]: await createLabel(p, name) }))}
  `;
  return html`
    <section class="card">
      <h2>${tx(h, "setup.general.dashboard")}</h2>
      ${field(p, "general.weather", tx(h, "setup.general.weather"), select(entityOptions(p, weather, g.weather), g.weather ?? "", (v) => set({ weather: v || null })))}
      ${field(
        p,
        "general.outdoor_temperature",
        tx(h, "setup.general.outdoor"),
        select(entityOptions(p, temperatures, g.outdoor_temperature), g.outdoor_temperature ?? "", (v) => set({ outdoor_temperature: v || null })),
      )}
    </section>
    <section class="card">
      <h2>${tx(h, "setup.general.buttons")}</h2>
      <p class="help">${tx(h, "setup.general.buttons_help")}</p>
      ${button("panic")}${button("all_off")}
      <button class="btn" @click=${() => p.goto("dashboards")}><ha-icon icon="mdi:view-dashboard-outline"></ha-icon>${tx(h, "setup.nav.dashboards")}</button>
    </section>
    <section class="card">
      <h2>${tx(h, "setup.general.domains")}</h2>
      ${group(
        p,
        "general.domains",
        "",
        pickList(p, domains.map((d) => ({ id: d, label: domainName(h, d), note: domainName(h, d) === d ? undefined : d })), g.domains, (domains) => set({ domains })),
        tx(h, "setup.general.domains_help"),
      )}
    </section>
    <section class="card">
      <h2>${tx(h, "setup.general.labels")}</h2>
      ${label("hide_label")}${label("favorite_label")}
    </section>
  `;
}
