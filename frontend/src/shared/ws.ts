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

// --- Lagepläne (docs/architektur.md 2.1 und 3) ----------------------------------------------------

export interface PlanMarker {
  entity_id: string;
  /** Prozent der Bildbreite bzw. -höhe (0–100), null = nicht platziert */
  x: number | null;
  y: number | null;
  name: string | null;
  icon: string | null;
  /** auch `draft: true` */
  [extra: string]: unknown;
}

export interface Plan {
  id: string;
  name: string;
  site: string | null;
  floor: string | null;
  image: string | null;
  width: number | null;
  height: number | null;
  markers: PlanMarker[];
  [extra: string]: unknown;
}

export interface PlansConfig {
  plans: Plan[];
}

export const savePlans = (hass: HomeAssistant, config: PlansConfig) =>
  hass.callWS<{ config: PlansConfig }>({ type: "multisite_panel/plans/save", config });

export const IMAGE_URL = "/api/multisite_panel/image";

/** Signierter Pfad (Parameter authSig) für <img>; HA bindet ihn an die Anmeldung und verwirft alle bei einem Neustart. */
export const signPath = async (hass: HomeAssistant, path: string, expires: number) =>
  (await hass.callWS<{ path: string }>({ type: "auth/sign_path", path, expires })).path;

/** Teile des hass-Objekts für eigene HTTP-Aufrufe (HA: hassUrl und Auth aus home-assistant-js-websocket). */
type HttpHass = HomeAssistant & {
  hassUrl(path: string): string;
  auth: { accessToken: string; expired: boolean; refreshAccessToken(): Promise<void> };
};

const UPLOAD_STATUS: Record<number, string> = { 0: "network", 400: "empty", 401: "unauthorized", 413: "too_large", 415: "unsupported_type" };

/** Bild roh hochladen; Fehler als {code, message}. XMLHttpRequest, weil fetch keinen Fortschritt meldet. */
export async function uploadImage(hass: HomeAssistant, file: Blob, onProgress: (percent: number) => void): Promise<{ file: string; bytes: number }> {
  const { auth, hassUrl } = hass as HttpHass;
  if (auth.expired) await auth.refreshAccessToken(); // wie fetchWithAuth im HA-Frontend
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", hassUrl(IMAGE_URL));
    xhr.setRequestHeader("Authorization", `Bearer ${auth.accessToken}`);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onloadend = () => {
      let body: { file?: string; bytes?: number; code?: string; message?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // kein JSON, z. B. vom Reverse-Proxy: der Status entscheidet
      }
      if (xhr.status === 200 && body.file) resolve({ file: body.file, bytes: body.bytes ?? 0 });
      else reject({ code: body.code ?? UPLOAD_STATUS[xhr.status] ?? "error", message: body.message ?? `HTTP ${xhr.status}` });
    };
    xhr.send(file);
  });
}
