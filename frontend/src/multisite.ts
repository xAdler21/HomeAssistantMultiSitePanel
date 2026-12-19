// Karten und Dashboard-Strategie. Wird über frontend.add_extra_js_url auf jeder HA-Seite geladen, darum nur
// schlanke Hüllen: Lit, Inhalt und WASM kommen per import() erst, wenn HA sie braucht (docs/dashboard.md, Frontend).
import { FloorCard, SiteCard } from "./cards/shell.ts";
import { pageLang, td } from "./cards/texts.ts";
import { VERSION } from "./shared/version.ts";
import { MultisiteStrategy } from "./strategy/shell.ts";

declare global {
  interface Window {
    customCards?: { type: string; name: string; description: string; preview?: boolean }[];
  }
}

// Name und Beschreibung erst beim Öffnen der Kartenauswahl lesen, dann steht die Sprache des Benutzers fest
const entry = (type: string, key: "dash.site" | "dash.floor") => ({
  type,
  preview: true,
  get name() {
    return td(pageLang(), `${key}.name`);
  },
  get description() {
    return td(pageLang(), `${key}.description`);
  },
});

if (!customElements.get("multisite-site-card")) {
  customElements.define("ll-strategy-dashboard-multisite", MultisiteStrategy);
  customElements.define("multisite-site-card", SiteCard);
  customElements.define("multisite-floor-card", FloorCard);
  (window.customCards ??= []).push(entry("multisite-site-card", "dash.site"), entry("multisite-floor-card", "dash.floor"));
  console.info(`%c MULTI-SITE %c ${VERSION} `, "color:#fff;background:#03a9f4", "");
}
