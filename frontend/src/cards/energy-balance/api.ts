// Websocket multisite_panel/energy/balance (docs/architektur.md 3); shared/ws.ts hat den Aufruf (noch) nicht.
import type { HomeAssistant } from "../../shared/types.ts";
import type { BalanceResult, Period } from "./model.ts";

export const fetchBalance = (hass: HomeAssistant, medium: string, period: Period, offset: number, site?: string) =>
  hass.callWS<BalanceResult>({ type: "multisite_panel/energy/balance", medium, period, offset, ...(site ? { site } : {}) });
