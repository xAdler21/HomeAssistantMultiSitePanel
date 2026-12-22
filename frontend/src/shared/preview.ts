// Handy-Vorschau der Einrichtung: das echte Dashboard läuft in einem iframe. Der Rahmen trägt den ungespeicherten
// Entwurf, subscribeConfig (ws.ts) legt ihn dort über die gespeicherte Konfiguration.
import type { ConfigPayload } from "./types.ts";

export type PreviewDraft = Partial<Pick<ConfigPayload, "sites" | "energy" | "plans">>;
export type PreviewFrame = HTMLIFrameElement & { multisiteDraft?: PreviewDraft };
export const DRAFT_EVENT = "multisite-draft";

/** Der Rahmen, wenn diese Seite in der Vorschau läuft (fremde Seiten als Rahmen liefern null). */
export function previewFrame(): PreviewFrame | null {
  const frame = globalThis.window?.frameElement as PreviewFrame | null | undefined;
  return frame?.multisiteDraft ? frame : null;
}
