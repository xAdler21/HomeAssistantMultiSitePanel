// Karten und Dashboard-Strategie. Wird über frontend.add_extra_js_url auf jeder HA-Seite geladen, darum nur
// schlanke Hüllen: Lit, Inhalt und WASM kommen per import() erst, wenn HA sie braucht (docs/dashboard.md, Frontend).
import { EnergyBalanceCard } from "./cards/energy-balance/shell.ts";
import { EnergyFlowCard } from "./cards/energy-flow/shell.ts";
import { ts } from "./cards/energy-flow/shell-texts.ts";
import { HeatingCard } from "./cards/heating/shell.ts";
import { HeaderCard } from "./cards/header.ts";
import { PlanCard } from "./cards/plan/shell.ts";
import { tps } from "./cards/plan/shell-texts.ts";
import { ActionCard, FloorCard, SiteCard } from "./cards/shell.ts";
import { pageLang, td } from "./cards/texts.ts";
import { VERSION } from "./shared/version.ts";
import { MultisiteStrategy } from "./strategy/shell.ts";

declare global {
  interface Window {
    customCards?: { type: string; name: string; description: string; preview?: boolean }[];
  }
}

// Name und Beschreibung erst beim Öffnen der Kartenauswahl lesen, dann steht die Sprache des Benutzers fest
const entry = (type: string, text: (part: "name" | "description") => string) => ({
  type,
  preview: true,
  get name() {
    return text("name");
  },
  get description() {
    return text("description");
  },
});

if (!customElements.get("multisite-site-card")) {
  customElements.define("ll-strategy-dashboard-multisite", MultisiteStrategy);
  customElements.define("multisite-site-card", SiteCard);
  customElements.define("multisite-floor-card", FloorCard);
  customElements.define("multisite-energy-flow-card", EnergyFlowCard);
  customElements.define("multisite-energy-balance-card", EnergyBalanceCard);
  customElements.define("multisite-heating-card", HeatingCard);
  customElements.define("multisite-plan-card", PlanCard);
  customElements.define("multisite-header-card", HeaderCard);
  customElements.define("multisite-action-card", ActionCard);
  (window.customCards ??= []).push(
    entry("multisite-site-card", (p) => td(pageLang(), `dash.site.${p}`)),
    entry("multisite-floor-card", (p) => td(pageLang(), `dash.floor.${p}`)),
    entry("multisite-energy-flow-card", (p) => ts(pageLang(), `energy.flow.${p}`)),
    entry("multisite-energy-balance-card", (p) => ts(pageLang(), `energy.balance.${p}`)),
    entry("multisite-heating-card", (p) => ts(pageLang(), `energy.heating.${p}`)),
    entry("multisite-plan-card", (p) => tps(pageLang(), `plan.card.${p}`)),
  );
  console.info(`%c MULTI-SITE %c ${VERSION} `, "color:#fff;background:#03a9f4", "");
}
