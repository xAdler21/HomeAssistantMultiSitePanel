// Konfiguration der Integration für Strategie, Karten und Editoren (Websocket config/subscribe, WASM sites_resolve).
import type * as Core from "../wasm/pkg/msp_wasm.js";
import type { ConfigPayload, HomeAssistant, SitesConfig } from "../shared/types.ts";
import { DRAFT_EVENT, previewFrame } from "../shared/preview.ts";
import { subscribeConfig } from "../shared/ws.ts";

/** Ausgabe von sites_resolve: je Standort die bekannten Etagen und alle Bereiche. */
export type Resolved = Record<string, { floors: string[]; areas: string[]; extra_areas: string[] }>;

/** In der Handy-Vorschau der Einrichtung liegt der Entwurf über dem gespeicherten Stand. Nur fürs Dashboard: die
 *  Panels lesen subscribeConfig direkt, sonst würde eine im Rahmen geöffnete Einrichtung den Entwurf speichern. */
async function subscribeShown(hass: HomeAssistant, onChange: (payload: ConfigPayload) => void): Promise<() => void> {
  const frame = previewFrame();
  if (!frame) return subscribeConfig(hass, onChange);
  let saved: ConfigPayload | undefined;
  const push = () => saved && onChange({ ...saved, ...frame.multisiteDraft });
  const unsub = await subscribeConfig(hass, (payload) => {
    saved = payload;
    push();
  });
  frame.addEventListener(DRAFT_EVENT, push);
  return () => {
    frame.removeEventListener(DRAFT_EVENT, push);
    unsub();
  };
}

/** Einmal abonnieren, nach der ersten Nachricht wieder beenden. */
export function fetchConfig(hass: HomeAssistant): Promise<ConfigPayload> {
  return new Promise((resolve, reject) => {
    let done = false;
    const unsubscribe = subscribeShown(hass, (payload) => {
      if (done) return;
      done = true;
      resolve(payload);
      void unsubscribe.then((unsub) => unsub());
    });
    unsubscribe.catch(reject);
  });
}

type Listener = (payload: ConfigPayload | undefined, error?: unknown) => void;
let live: { connection: unknown; payload?: ConfigPayload; error?: unknown; listeners: Set<Listener> } | undefined;

/** Laufende Konfiguration für Karten: ein gemeinsames Abo je Verbindung, Rückgabe meldet den Hörer ab.
 * shortcut: das Abo bleibt offen, solange die Seite lebt (spart Flackern beim Wechsel der Views); bei Bedarf zählen und schließen. */
export function watchConfig(hass: HomeAssistant, listener: Listener): () => void {
  if (live?.connection !== hass.connection) {
    const state: NonNullable<typeof live> = { connection: hass.connection, listeners: new Set() };
    const notify = () => state.listeners.forEach((l) => l(state.payload, state.error));
    const open = () =>
      void subscribeShown(hass, (payload) => {
        state.payload = payload;
        state.error = undefined;
        notify();
      }).catch((err: unknown) => {
        state.error = err;
        notify();
        setTimeout(() => live === state && open(), 5000); // z. B. HA startet noch
      });
    open();
    live = state;
  }
  const state = live;
  state.listeners.add(listener);
  if (state.payload || state.error) listener(state.payload, state.error);
  return () => state.listeners.delete(listener);
}

let memo: { sites: SitesConfig; areas: unknown; floors: unknown; resolved: Resolved } | undefined;

/** sites_resolve (Rust) für alle Standorte; gemerkt, bis sich Standorte, Bereiche oder Etagen ändern. */
export function resolveSites(core: typeof Core, sites: SitesConfig, hass: Pick<HomeAssistant, "areas" | "floors">): Resolved {
  if (memo?.sites !== sites || memo.areas !== hass.areas || memo.floors !== hass.floors) {
    const registry = { areas: Object.values(hass.areas), floors: Object.values(hass.floors) };
    const resolved = JSON.parse(core.sites_resolve(JSON.stringify(sites), JSON.stringify(registry))) as Resolved;
    memo = { sites, areas: hass.areas, floors: hass.floors, resolved };
  }
  return memo.resolved;
}
