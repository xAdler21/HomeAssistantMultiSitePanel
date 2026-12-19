// Einstieg aller Vorschauseiten: HA-Ersatz, Theme und Mock-hass; <body data-page="…"> wählt die Seite.
import { html, render } from "lit";
import { loadCore } from "../src/shared/core.ts";
import { applyTheme, defineHaStubs } from "./ha-stubs.ts";
import { createMockHass, type MockHass } from "./mock-hass.ts";
import { tx } from "./texts.ts";

type Target = HTMLElement & { hass?: MockHass; narrow?: boolean; route?: unknown; panel?: unknown };

// Panels wie in frontend.py angemeldet (ha-panel-custom setzt hass, narrow, route, panel)
const PANELS: Record<string, { tag: string; url: string; title: string; icon: string; load: () => Promise<unknown> }> = {
  setup: { tag: "multisite-setup-panel", url: "multisite", title: "Multi-Site", icon: "mdi:map-marker-multiple", load: () => import("../src/panels/setup/index.ts") },
  automaton: { tag: "multisite-automaton-panel", url: "automaton", title: "Automaton", icon: "mdi:gate-and", load: () => import("../src/panels/automaton/index.ts") },
};

defineHaStubs();
const params = new URLSearchParams(location.search);
const page = document.body.dataset.page ?? "index";
let target: Target | undefined;
let current: MockHass;
const hass = createMockHass(await loadCore(), (next) => {
  current = next;
  if (target) target.hass = next;
});
current = hass;
// zum Ausprobieren in der Konsole, z. B. await hass.callWS({ type: "multisite_panel/diagnose" })
Object.defineProperty(window, "hass", { get: () => current });
applyTheme(hass.themes.darkMode);
document.documentElement.lang = hass.language;
document.title = tx(hass, "dev.title");
for (const name of ["hass-more-info", "hass-notification", "hass-toggle-menu", "show-dialog"]) {
  window.addEventListener(name, (event) => console.info(`[vorschau] ${name}`, (event as CustomEvent).detail));
}

const panel = PANELS[page];
if (panel) {
  await panel.load();
  const wide = matchMedia("(min-width: 870px)"); // HA: narrow unter 870 px
  target = Object.assign(document.createElement(panel.tag) as Target, {
    hass,
    narrow: params.has("narrow") || !wide.matches,
    route: { prefix: `/${panel.url}`, path: "" },
    panel: { component_name: "custom", url_path: panel.url, title: panel.title, icon: panel.icon, require_admin: true,
      config: { _panel_custom: { name: panel.tag, embed_iframe: false, trust_external: false } } },
  });
  wide.addEventListener("change", () => (target!.narrow = params.has("narrow") || !wide.matches));
  document.body.append(target);
} else if (page === "dashboard") {
  await import("../src/multisite.ts");
  await import("./dashboard.ts");
  target = Object.assign(document.createElement("msp-dev-dashboard") as Target, { hass });
  document.body.append(target);
} else {
  const link = (href: string, text: string) => html`<li><a href=${href}>${text}</a></li>`;
  const param = (name: string, text: string) => html`<li><code>${name}</code> ${text}</li>`;
  render(html`<main>
    <h1>${tx(hass, "dev.title")}</h1>
    <p>${tx(hass, "dev.intro")}</p>
    <ul>${link("setup.html", tx(hass, "dev.setup"))}${link("automaton.html", tx(hass, "dev.automaton"))}${link("dashboard.html", tx(hass, "dev.dashboard"))}</ul>
    <h2>${tx(hass, "dev.params")}</h2>
    <ul>
      ${param("?reset", tx(hass, "dev.param.reset"))}${param("?user=gast", tx(hass, "dev.param.user"))}${param("?dark", tx(hass, "dev.param.dark"))}
      ${param("?lang=en", tx(hass, "dev.param.lang"))}${param("?narrow", tx(hass, "dev.param.narrow"))}${param("?view=<pfad>", tx(hass, "dev.param.view"))}
    </ul>
  </main>`, document.body);
}
