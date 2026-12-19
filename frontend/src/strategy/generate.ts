// Erzeugt das Dashboard; lazy geladen von der Hülle in shell.ts (die Regeln stehen in Rust: strategy_generate).
import { fetchConfig } from "../cards/config.ts";
import { loadCore } from "../shared/core.ts";
import type { HomeAssistant } from "../shared/types.ts";
import { apiError } from "../shared/ws.ts";
import { errorDashboard, hasNavbarResource, strategyInput, type StrategyConfig } from "./input.ts";

const NAVBAR = "navbar-card";

/** navbar-card nutzen? HA lädt Dashboard-Ressourcen, ohne auf sie zu warten: ist sie eingetragen, kurz auf sie warten. */
async function navbarAvailable(hass: HomeAssistant, config: StrategyConfig): Promise<boolean> {
  if (config.navbar === false) return false;
  if (customElements.get(NAVBAR)) return true;
  const resources = await hass.callWS<{ url?: string }[]>({ type: "lovelace/resources" }).catch(() => []);
  if (!hasNavbarResource(resources)) return false;
  return Promise.race([customElements.whenDefined(NAVBAR).then(() => true), new Promise<boolean>((done) => setTimeout(done, 5000, false))]);
}

export async function generate(config: StrategyConfig, hass: HomeAssistant): Promise<unknown> {
  try {
    const [payload, core, navbar] = await Promise.all([fetchConfig(hass), loadCore(), navbarAvailable(hass, config)]);
    const input = strategyInput(payload, hass, { navbar, energy: config.energy !== false });
    return JSON.parse(core.strategy_generate(JSON.stringify(input)));
  } catch (err) {
    console.error(err);
    return errorDashboard(hass, apiError(err));
  }
}
