// Bereich „Allgemein“: Wetter, Außentemperatur, Domains, Labels.
import { html } from "lit";
import type { General } from "../../shared/types.ts";
import { createLabel, createRow, entityOptions, field, group, labelOptions, pickList, select } from "./form.ts";
import type { SetupPanel } from "./index.ts";
import { tx } from "./texts.ts";

type Localize = { localize?: (key: string) => string; loadBackendTranslation?: (category: string) => Promise<unknown> };

/** Namen der Domains (component.<domain>.title) lädt HA erst auf Anfrage, wie ha-entity-picker. */
export const enterGeneral = (p: SetupPanel) => void (p.hass as Localize).loadBackendTranslation?.("title");

export function renderGeneral(p: SetupPanel) {
  const h = p.hass;
  const g = p.draft.general;
  const set = (patch: Partial<General>, key?: string) => p.edit({ ...p.draft, general: { ...p.draft.general, ...patch } }, key);
  const ids = Object.keys(h.states);
  const weather = ids.filter((id) => id.startsWith("weather."));
  const temperatures = ids.filter((id) => id.startsWith("sensor.") && h.states[id].attributes.device_class === "temperature");
  // Standard-Domains aus dem Kern, dazu alle Domains, die es in HA gibt
  const domains = [...new Set([...(p.defaults?.general.domains ?? []), ...Object.keys(h.entities).map((id) => id.split(".")[0])])].sort();
  const domainName = (d: string) => (h as Localize).localize?.(`component.${d}.title`) || d; // wie domainToName im HA-Frontend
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
      <h2>${tx(h, "setup.general.domains")}</h2>
      ${group(
        p,
        "general.domains",
        "",
        pickList(p, domains.map((d) => ({ id: d, label: domainName(d), note: domainName(d) === d ? undefined : d })), g.domains, (domains) => set({ domains })),
        tx(h, "setup.general.domains_help"),
      )}
    </section>
    <section class="card">
      <h2>${tx(h, "setup.general.labels")}</h2>
      ${label("hide_label")}${label("favorite_label")}
    </section>
  `;
}
