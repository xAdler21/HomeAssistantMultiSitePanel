// Anleitung auf der Seite „Standorte“: wie Standort, Gebäude, Etage, Raum und Gerät zusammenhängen.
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

export function renderGuide(p: SetupPanel) {
  const h = p.hass;
  p.guide ??= !p.draft.sites.length; // bleibt offen, wenn der erste Standort dazukommt
  return html`<details class="card guide" ?open=${p.guide} @toggle=${(e: Event) => (p.guide = (e.target as HTMLDetailsElement).open)}>
    <summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><h2 class="grow">${tx(h, "setup.guide.title")}</h2><ha-icon class="turn" icon="mdi:chevron-down"></ha-icon></summary>
    <p>${tx(h, "setup.guide.intro")}</p>
    <ul class="levels">
      ${LEVELS.map(([icon, name, text]) => html`<li><ha-icon .icon=${icon}></ha-icon><div><strong>${tx(h, name)}</strong><span>${tx(h, text)}</span></div></li>`)}
    </ul>
    <h3>${tx(h, "setup.guide.example")}</h3>
    <pre>${tx(h, "setup.guide.example_text")}</pre>
    <h3>${tx(h, "setup.guide.steps")}</h3>
    <ol>
      ${STEPS.map((k) => html`<li>${tx(h, k)}</li>`)}
    </ol>
    <a class="btn" href="/config/areas"><ha-icon icon="mdi:floor-plan"></ha-icon>${tx(h, "setup.guide.open_areas")}</a>
  </details>`;
}
