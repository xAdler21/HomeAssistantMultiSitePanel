// Websocket-Befehle der Integration (Präfix multisite_panel/), siehe docs/architektur.md 3.
import type { ApiError, ConfigPayload, EnergyConfig, HomeAssistant, Issue, SitesConfig } from "./types.ts";

export const subscribeConfig = (hass: HomeAssistant, onChange: (payload: ConfigPayload) => void): Promise<() => void> =>
  hass.connection.subscribeMessage<ConfigPayload>(onChange, { type: "multisite_panel/config/subscribe" });

export const saveSites = (hass: HomeAssistant, config: SitesConfig) =>
  hass.callWS<{ config: SitesConfig }>({ type: "multisite_panel/sites/save", config });

export const saveEnergy = (hass: HomeAssistant, config: EnergyConfig) =>
  hass.callWS<{ config: EnergyConfig }>({ type: "multisite_panel/energy/save", config });

export const diagnoseSites = (hass: HomeAssistant) =>
  hass.callWS<{ issues: Issue[] }>({ type: "multisite_panel/sites/diagnose" });

export const exportConfig = (hass: HomeAssistant, format: "yaml" | "json" = "yaml") =>
  hass.callWS<{ text: string }>({ type: "multisite_panel/export", format });

export const importConfig = (hass: HomeAssistant, text: string, source: "export" | "v04" = "export") =>
  hass.callWS<{ issues: Issue[] }>({ type: "multisite_panel/import", text, source });

/** Fehler des Kerns stehen als JSON in message; sonst ein einfacher Fehler ohne Hinweise. */
export function apiError(err: unknown): ApiError {
  const message = (err as { message?: string })?.message ?? String(err);
  try {
    const parsed = JSON.parse(message) as Partial<ApiError>;
    if (parsed && typeof parsed.code === "string") return { code: parsed.code, message: parsed.message ?? "", issues: parsed.issues ?? [] };
  } catch {
    // kein JSON
  }
  return { code: (err as { code?: string })?.code ?? "error", message, issues: [] };
}
