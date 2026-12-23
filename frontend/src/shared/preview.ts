// Handy-Vorschau der Einrichtung: das echte Dashboard läuft in einem iframe. Der Rahmen trägt den ungespeicherten
// Entwurf, cards/config.ts legt ihn dort über die gespeicherte Konfiguration.
import type { ConfigPayload } from "./types.ts";

export type PreviewDraft = Partial<Pick<ConfigPayload, "sites" | "energy" | "plans">> & {
  /** Dashboard, das die Einrichtung gerade zeigt, egal welches im Rahmen offen ist */
  dashboard?: string;
};
export type PreviewFrame = HTMLIFrameElement & { multisiteDraft?: PreviewDraft };
export const DRAFT_EVENT = "multisite-draft";

export type HuiRoot = Element & { lovelace?: { config: { views: { path?: string }[] }; rawConfig?: { strategy?: { type?: string } } }; route?: object };

/** Das Dashboard-Element von HA in einer Seite */
export function huiRoot(page: Document | null | undefined): HuiRoot | null | undefined {
  let node: Element | null | undefined = page?.querySelector("home-assistant");
  for (const tag of ["home-assistant-main", "ha-panel-lovelace", "hui-root"]) node = node?.shadowRoot?.querySelector(tag);
  return node as HuiRoot | null | undefined;
}

/** Views neu erzeugen: hui-root bittet ha-panel-lovelace damit selbst um einen neuen Stand („Aktualisieren“).
 *  Es merkt sich dabei nur die Nummer des Views. Hat der neue Stand andere Seiten, ist das ein anderer: dann den View
 *  zur Adresse neu wählen lassen. */
export function refreshDashboard(root: HuiRoot): void {
  const page = root.ownerDocument;
  const old = root.lovelace;
  root.dispatchEvent(new CustomEvent("config-refresh", { bubbles: true, composed: true }));
  const settle = (tries: number) =>
    setTimeout(() => {
      const now = huiRoot(page);
      if (!now?.lovelace || now.lovelace === old) return void (tries && settle(tries - 1));
      const shown = now.shadowRoot?.querySelector<Element & { index: number }>("hui-view");
      const path = page.location?.pathname.split("/")[2];
      if (path && shown && now.lovelace.config.views[shown.index]?.path !== decodeURI(path)) now.route = { ...now.route };
    }, 250);
  settle(40);
}

/** Der Rahmen, wenn diese Seite in der Vorschau läuft (fremde Seiten als Rahmen liefern null). */
export function previewFrame(): PreviewFrame | null {
  const frame = globalThis.window?.frameElement as PreviewFrame | null | undefined;
  return frame?.multisiteDraft ? frame : null;
}
