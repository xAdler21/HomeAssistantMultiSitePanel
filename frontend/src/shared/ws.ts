// Websocket-Befehle der Integration (Präfix multisite_panel/), siehe docs/architektur.md 3.
import { DRAFT_EVENT, previewFrame } from "./preview.ts";
import type { ApiError, ConfigPayload, EnergyConfig, HomeAssistant, Issue, SitesConfig } from "./types.ts";

/** Abmelden schickt HA einen Befehl; reißt die Verbindung dabei ab, lehnt HA ihn ab. Das Abo ist dann ohnehin weg. */
const close = (unsub: () => unknown): void => void Promise.resolve(unsub()).catch(() => undefined);

/** Abo, das einen Neustart von HA übersteht. HA nimmt Verbindungen an, bevor die Integration geladen ist; das eingebaute
 *  Neu-Abonnieren schlägt dann fehl und versucht es nicht noch einmal. Das erste Abonnieren meldet Fehler dem Aufrufer. */
export async function subscribe<T>(hass: HomeAssistant, onChange: (msg: T) => void, msg: Record<string, unknown>, wait = 5000): Promise<() => void> {
  const { connection } = hass;
  let unsub: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let round = 0; // jede neue Verbindung und das Abmelden machen ältere Versuche ungültig
  const open = async () => {
    const mine = round;
    const u = await connection.subscribeMessage<T>(onChange, msg, { resubscribe: false });
    if (mine === round) unsub = u;
    else close(u);
  };
  const retry = () => {
    const mine = round;
    open().catch(() => {
      if (mine === round) timer = setTimeout(retry, wait);
    });
  };
  const ready = () => {
    round++;
    clearTimeout(timer);
    unsub = undefined; // gehörte zur alten Verbindung
    retry();
  };
  await open();
  connection.addEventListener("ready", ready);
  return () => {
    round++;
    clearTimeout(timer);
    connection.removeEventListener("ready", ready);
    if (unsub) close(unsub);
  };
}

export async function subscribeConfig(hass: HomeAssistant, onChange: (payload: ConfigPayload) => void): Promise<() => void> {
  const msg = { type: "multisite_panel/config/subscribe" };
  const frame = previewFrame();
  if (!frame) return subscribe(hass, onChange, msg);
  // Handy-Vorschau der Einrichtung: der Entwurf liegt über dem gespeicherten Stand
  let saved: ConfigPayload | undefined;
  const push = () => saved && onChange({ ...saved, ...frame.multisiteDraft });
  const unsub = await subscribe<ConfigPayload>(hass, (payload) => { saved = payload; push(); }, msg);
  frame.addEventListener(DRAFT_EVENT, push);
  return () => {
    frame.removeEventListener(DRAFT_EVENT, push);
    unsub();
  };
}

/** Label-Register geändert (das Ereignis nennt nur die ID, neu laden macht der Aufrufer); wie subscribeEvents in HA. */
export const subscribeLabels = (hass: HomeAssistant, onChange: () => void): Promise<() => void> =>
  hass.connection.subscribeMessage(onChange, { type: "subscribe_events", event_type: "label_registry_updated" }).then((unsub) => () => close(unsub));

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

/** Teile des hass-Objekts für eigene HTTP-Aufrufe (HA: connection-mixin.ts, Auth aus home-assistant-js-websocket). */
type HttpHass = HomeAssistant & {
  hassUrl(path: string): string;
  fetchWithAuth(path: string, init?: RequestInit): Promise<Response>;
  auth: { accessToken: string; expired: boolean; refreshAccessToken(): Promise<void> };
};

/** Bild eines Lageplans mit Anmeldung (Bearer-Token) holen. Kein signierter Pfad: HA verwirft die Unterschriften bei jedem
 *  Neustart und zählt den ersten Abruf danach als fehlgeschlagene Anmeldung (ip_ban). */
export async function fetchImage(hass: HomeAssistant, file: string, signal: AbortSignal): Promise<Blob> {
  const response = await (hass as HttpHass).fetchWithAuth(`${IMAGE_URL}/${file}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}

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
