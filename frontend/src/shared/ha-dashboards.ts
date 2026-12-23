// Dashboards in Home Assistant, die unsere Strategie nutzen: finden und nach dem Speichern der Einrichtung nachziehen.
// Befehle: homeassistant/components/lovelace (dashboards/list|create|update|delete, config, config/save), alle nur für Admins
// bis auf das Lesen.
import type { Dashboard, HomeAssistant } from "./types.ts";

export interface HaDashboard {
  /** null: das Standard-Dashboard von HA */
  url_path: string | null;
  /** fehlt bei Dashboards aus YAML; die lassen sich nicht ändern */
  id?: string;
  title: string;
  /** `strategy.dashboard`; ohne Angabe das erste der Einrichtung */
  dashboard?: string;
}

interface ListItem {
  id?: string;
  url_path: string;
  title: string;
  mode: string;
}
type LovelaceConfig = { strategy?: { type?: string; dashboard?: string } };

const TYPE = "custom:multisite";
const listed = (hass: HomeAssistant) => hass.callWS<ListItem[]>({ type: "lovelace/dashboards/list" });
/** undefined: noch kein Inhalt (oder in HA selbst kaputt). Eine abgerissene Verbindung ist ein Fehler, ihr Code eine Zahl. */
const configOf = (hass: HomeAssistant, url_path: string | null) =>
  hass.callWS<LovelaceConfig>({ type: "lovelace/config", url_path, force: false }).catch((err: { code?: unknown }) => {
    if (typeof err?.code !== "string") throw err;
    return undefined;
  });

/** Unter der Adresse liegt in HA schon ein fremdes Dashboard. */
export class UrlTaken extends Error {}

/** Alle HA-Dashboards mit `type: custom:multisite`, das Standard-Dashboard zuletzt. */
export async function haDashboards(hass: HomeAssistant): Promise<HaDashboard[]> {
  const list: HaDashboard[] = (await listed(hass)).map((d) => ({ url_path: d.url_path, title: d.title, id: d.mode === "storage" ? d.id : undefined }));
  // HA führt sein Standard-Dashboard inzwischen selbst als `lovelace` in der Liste
  if (!list.some((d) => d.url_path === "lovelace")) list.push({ url_path: null, title: "" });
  const configs = await Promise.all(list.map((d) => configOf(hass, d.url_path)));
  return list.map((d, k) => ({ ...d, dashboard: configs[k]?.strategy?.dashboard })).filter((_, k) => configs[k]?.strategy?.type === TYPE);
}

/** HA-Dashboards, die das Dashboard `id` zeigen; `first`: ID des ersten der Einrichtung. */
export const showing = (list: readonly HaDashboard[], id: string, first: string | undefined) => list.filter((d) => (d.dashboard ?? first) === id);

/** Einträge, deren Dashboard es in der Einrichtung nicht mehr gibt (Löschen abgebrochen, Import). */
export const orphans = (list: readonly HaDashboard[], saved: readonly Dashboard[]) =>
  list.filter((x) => x.id && x.dashboard && !saved.some((d) => d.id === x.dashboard));

/** Adresse in HA: braucht einen Bindestrich und nur einfache. */
export const urlPath = (id: string) => `multisite_${id}`.replace(/_+/g, "-").replace(/-$/, "");

/** Was sich beim Speichern an den Dashboards geändert hat. */
export function changes(old: readonly Dashboard[], next: readonly Dashboard[]) {
  const before = new Map(old.map((d) => [d.id, d]));
  const ids = new Set(next.map((d) => d.id));
  return {
    added: next.filter((d) => !before.has(d.id)),
    // nur was sich geändert hat: Name oder Symbol kann in HA eigens gesetzt sein
    renamed: next.flatMap((d) => {
      const was = before.get(d.id);
      const patch = { ...(was && was.name !== d.name && { title: d.name }), ...(was && was.icon !== d.icon && { icon: d.icon }) };
      return Object.keys(patch).length ? [{ d, patch }] : [];
    }),
    removed: old.filter((d) => !ids.has(d.id)),
  };
}

/** Dashboard in HA anlegen: Eintrag in der Seitenleiste mit unserer Strategie. */
export async function createHaDashboard(hass: HomeAssistant, d: Dashboard): Promise<void> {
  const url_path = urlPath(d.id);
  if (!(await listed(hass)).some((x) => x.url_path === url_path)) {
    await hass.callWS({ type: "lovelace/dashboards/create", url_path, title: d.name, icon: d.icon, show_in_sidebar: true, require_admin: false, mode: "storage" });
  } else {
    const found = await configOf(hass, url_path);
    if (found?.strategy?.type === TYPE && found.strategy.dashboard === d.id) return; // inzwischen schon angelegt
    if (found) throw new UrlTaken(`/${url_path}`);
  }
  await hass.callWS({ type: "lovelace/config/save", url_path, config: { strategy: { type: TYPE, dashboard: d.id } } });
}

export const deleteHaDashboard = (hass: HomeAssistant, x: HaDashboard) => hass.callWS({ type: "lovelace/dashboards/delete", dashboard_id: x.id });

/** Neue anlegen, Name und Symbol nachziehen, gelöschte entfernen. Liefert die Fehler (einer hält die anderen nicht auf)
    oder undefined, wenn es nichts zu tun gab. */
export async function syncHaDashboards(hass: HomeAssistant, old: readonly Dashboard[], next: readonly Dashboard[]): Promise<unknown[] | undefined> {
  const { added, renamed, removed } = changes(old, next);
  if (!added.length && !renamed.length && !removed.length) return undefined;
  const errors: unknown[] = [];
  const attempt = (job: Promise<unknown>) => job.catch((err: unknown) => errors.push(err));
  const list = await haDashboards(hass);
  const editable = (d: Dashboard) => showing(list, d.id, old[0]?.id).filter((x) => x.id);
  for (const d of removed) for (const x of editable(d)) await attempt(deleteHaDashboard(hass, x));
  for (const { d, patch } of renamed) for (const x of editable(d)) await attempt(hass.callWS({ type: "lovelace/dashboards/update", dashboard_id: x.id, ...patch }));
  for (const d of added) if (!list.some((x) => x.dashboard === d.id)) await attempt(createHaDashboard(hass, d));
  return errors;
}
