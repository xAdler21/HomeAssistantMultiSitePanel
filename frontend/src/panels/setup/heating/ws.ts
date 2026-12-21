// Fehlt in shared/ws.ts (Admin-Befehl aus docs/architektur.md 3)
import type { HomeAssistant } from "../../../shared/types.ts";
import type { Suggestion, Templates } from "./logic.ts";

export const emsSuggest = (hass: HomeAssistant) =>
  hass.callWS<{ suggestions: { systems: Suggestion[] }; templates: Templates }>({ type: "multisite_panel/energy/ems_suggest" });
