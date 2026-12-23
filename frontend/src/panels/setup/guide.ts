// Anleitungen: „Standorte“ (wie Standort, Gebäude, Etage, Raum und Gerät zusammenhängen) und „Räume zuordnen“.
import { html } from "lit";
import type { SetupPanel } from "./index.ts";
import { tx, type SetupKey } from "./texts.ts";

const LEVELS: readonly (readonly [icon: string, name: SetupKey, text: SetupKey])[] = [
  ["mdi:home-group", "setup.guide.site", "setup.guide.site_text"],
  ["mdi:office-building", "setup.guide.building", "setup.guide.building_text"],
  ["mdi:door-open", "setup.guide.room", "setup.guide.room_text"],
  ["mdi:lightbulb", "setup.guide.device", "setup.guide.device_text"],
];
const STEPS: readonly SetupKey[] = ["setup.guide.step_site", "setup.guide.step_floors", "setup.guide.step_rooms", "setup.guide.step_outside", "setup.guide.step_devices"];

const ASSIGN_STEPS: readonly SetupKey[] = ["setup.guide.assign_room", "setup.guide.assign_add", "setup.guide.assign_find", "setup.guide.assign_saved"];
const ASSIGN_NOTES: readonly (readonly [icon: string, name: SetupKey, text: SetupKey])[] = [
  ["mdi:devices", "setup.guide.assign_device", "setup.guide.assign_device_text"],
  ["mdi:thermometer", "setup.guide.assign_sensors", "setup.guide.assign_sensors_text"],
  ["mdi:auto-fix", "setup.guide.assign_names", "setup.guide.assign_names_text"],
];

const guide = (p: SetupPanel, open: boolean, onToggle: (open: boolean) => void, title: SetupKey, body: unknown) =>
  html`<details class="card guide" ?open=${open} @toggle=${(e: Event) => onToggle((e.target as HTMLDetailsElement).open)}>
    <summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><h2 class="grow">${tx(p.hass, title)}</h2><ha-icon class="turn" icon="mdi:chevron-down"></ha-icon></summary>
    ${body}
  </details>`;

export function renderAssignGuide(p: SetupPanel) {
  const h = p.hass;
  // offen, bis überhaupt etwas einen Raum hat
  p.assignGuide ??= !Object.values(h.entities).some((e) => e.area_id) && !Object.values(h.devices).some((d) => d.area_id);
  return guide(p, p.assignGuide, (open) => (p.assignGuide = open), "setup.guide.assign_title", html`<p>${tx(h, "setup.guide.assign_intro")}</p>
    <h3>${tx(h, "setup.guide.steps")}</h3>
    <ol>
      ${ASSIGN_STEPS.map((k) => html`<li>${tx(h, k)}</li>`)}
    </ol>
    <h3>${tx(h, "setup.guide.assign_good")}</h3>
    <ul class="levels flat">
      ${ASSIGN_NOTES.map(([icon, name, text]) => html`<li><ha-icon .icon=${icon}></ha-icon><div><strong>${tx(h, name)}</strong><span>${tx(h, text)}</span></div></li>`)}
    </ul>`);
}

export function renderGuide(p: SetupPanel) {
  const h = p.hass;
  p.guide ??= !p.draft.sites.length; // bleibt offen, wenn der erste Standort dazukommt
  return guide(p, p.guide, (open) => (p.guide = open), "setup.guide.title", html`<p>${tx(h, "setup.guide.intro")}</p>
    <ul class="levels">
      ${LEVELS.map(([icon, name, text]) => html`<li><ha-icon .icon=${icon}></ha-icon><div><strong>${tx(h, name)}</strong><span>${tx(h, text)}</span></div></li>`)}
    </ul>
    <h3>${tx(h, "setup.guide.example")}</h3>
    <pre>${tx(h, "setup.guide.example_text")}</pre>
    <h3>${tx(h, "setup.guide.steps")}</h3>
    <ol>
      ${STEPS.map((k) => html`<li>${tx(h, k)}</li>`)}
    </ol>
    <a class="btn" href="/config/areas"><ha-icon icon="mdi:floor-plan"></ha-icon>${tx(h, "setup.guide.open_areas")}</a>`);
}
