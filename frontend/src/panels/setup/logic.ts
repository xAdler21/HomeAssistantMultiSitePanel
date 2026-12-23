// Reine Logik des Einrichtungs-Panels (ohne DOM): Verlauf, Entwurf im Browser, ID-Vorschlag, Registry aus hass,
// Hinweise je Feld. Prüfen und Auflösen der Standorte macht der Rust-Kern (WASM), nicht dieses Modul.
import type { Dashboard, HomeAssistant, Issue, Profile, SitesConfig } from "../../shared/types.ts";

// --- Vergleich ------------------------------------------------------------------------------------

/** JSON mit sortierten Schlüsseln: gleiche Daten ergeben denselben Text, egal in welcher Reihenfolge. */
export const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );

export const same = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

// --- Verlauf (Rückgängig/Wiederholen) -------------------------------------------------------------

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** Schlüssel und Zeit des letzten Schritts: Tippen im selben Feld wird ein Schritt */
  key?: string;
  at?: number;
}

const LIMIT = 100;
const MERGE_MS = 1500;

export const history = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** Neuer Stand. Gleicher `key` kurz nacheinander (Tippen in einem Feld) ersetzt den letzten Schritt. */
export function record<T>(h: History<T>, next: T, key?: string, now = Date.now()): History<T> {
  const merge = key !== undefined && key === h.key && now - (h.at ?? 0) < MERGE_MS;
  return { past: merge ? h.past : [...h.past, h.present].slice(-LIMIT), present: next, future: [], key, at: now };
}

export const undo = <T>(h: History<T>): History<T> =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;

export const redo = <T>(h: History<T>): History<T> =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;

/** Stand ersetzen, ohne einen Schritt anzulegen (nach dem Speichern, Änderung von außen). */
export const replace = <T>(h: History<T>, present: T): History<T> => ({ past: h.past, present, future: h.future });

// --- Entwurf im Browser (je Benutzer) -------------------------------------------------------------

export interface StoredDraft {
  draft: SitesConfig;
  /** gespeicherter Stand, von dem der Entwurf ausgeht: weicht er vom heutigen ab, hat jemand anders gespeichert */
  base: SitesConfig;
  at: number;
}

export const draftKey = (userId: string) => `multisite-setup-draft:${userId}`;

export function readDraft(storage: Pick<Storage, "getItem">, userId: string): StoredDraft | null {
  try {
    const value = JSON.parse(storage.getItem(draftKey(userId)) ?? "null") as StoredDraft | null;
    const draft = value?.draft as Partial<SitesConfig> | undefined;
    return draft && Array.isArray(draft.sites) && draft.general && typeof draft.general === "object" ? value : null;
  } catch {
    return null; // kaputter Eintrag: wie kein Entwurf
  }
}

/** Speichert den Entwurf, solange er vom gespeicherten Stand abweicht; sonst wird er entfernt. */
export function writeDraft(storage: Pick<Storage, "setItem" | "removeItem">, userId: string, draft: SitesConfig, saved: SitesConfig, now = Date.now()): void {
  try {
    if (same(draft, saved)) storage.removeItem(draftKey(userId));
    else storage.setItem(draftKey(userId), JSON.stringify({ draft, base: saved, at: now }));
  } catch {
    // Speicher voll oder gesperrt (privates Surfen): der Entwurf bleibt nur bis zum Neuladen erhalten
  }
}

// --- ID-Vorschlag ---------------------------------------------------------------------------------

const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** ID aus dem Namen ([a-z0-9_]), eindeutig gegenüber `taken`. Reservierte IDs meldet die Prüfung im Kern. */
export function suggestId(name: string, taken: readonly string[] = [], fallback = "standort"): string {
  const base =
    name
      .toLowerCase()
      .replace(/[äöüß]/g, (c) => UMLAUTS[c])
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || fallback;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}_${n}`;
  return id;
}

/** Verweise der Dashboards auf einen Standort mitziehen, wenn seine ID wechselt (`next`) oder er gelöscht wird (null).
 *  Ein Dashboard nur für den gelöschten Standort behält den Verweis: ohne ihn würde es plötzlich alle zeigen. War er
 *  die einzige Seite, bleibt die Startseite. */
export function followSite(dashboards: readonly Dashboard[], old: string, next: string | null): Dashboard[] {
  const swap = (list: string[]) => list.flatMap((id) => (id !== old ? [id] : next === null ? [] : [next]));
  const profile = (x: Profile): Profile => {
    const [pages, sites] = [swap(x.pages), swap(x.sites)];
    return { ...x, pages: pages.length ? pages : ["start"], sites: sites.length ? sites : x.sites };
  };
  return dashboards.map((d) => ({ ...d, phone: profile(d.phone), desktop: profile(d.desktop) }));
}

// --- Registry aus hass (Format docs/architektur.md 2.1) -------------------------------------------

export interface Label {
  label_id: string;
  name: string;
  icon?: string | null;
  color?: string | null;
}

type HassRegistry = Pick<HomeAssistant, "states" | "entities" | "devices" | "areas" | "floors" | "formatEntityName">;

/** Anzeigename wie in HA (formatEntityName ab 2026.4, sonst friendly_name). */
export function entityName(hass: HassRegistry, entityId: string): string {
  const st = hass.states[entityId];
  if (!st) return hass.entities[entityId]?.name || entityId;
  return hass.formatEntityName?.(st) || String(st.attributes.friendly_name ?? entityId);
}

export function registryFromHass(hass: HassRegistry, labels: readonly Label[]) {
  return {
    // hass.entities enthält wie in HA nur aktive Entitäten, darum disabled: false
    entities: Object.values(hass.entities ?? {}).map((e) => ({
      entity_id: e.entity_id,
      device_id: e.device_id ?? null,
      area_id: e.area_id ?? null,
      labels: e.labels ?? [],
      hidden: !!e.hidden,
      disabled: false,
      entity_category: e.entity_category ?? null,
      name: entityName(hass, e.entity_id),
    })),
    devices: Object.values(hass.devices ?? {}).map((d) => ({
      id: d.id,
      area_id: d.area_id ?? null,
      via_device_id: d.via_device_id ?? null,
      parent_device_id: d.parent_device_id ?? null,
      name: d.name_by_user || d.name || null,
    })),
    areas: Object.values(hass.areas ?? {}).map((a) => ({ area_id: a.area_id, name: a.name, floor_id: a.floor_id ?? null, labels: a.labels ?? [], icon: a.icon ?? null })),
    floors: Object.values(hass.floors ?? {}).map((f) => ({ floor_id: f.floor_id, name: f.name, level: f.level ?? null, icon: f.icon ?? null })),
    labels: labels.map((l) => ({ label_id: l.label_id, name: l.name })),
  };
}

// --- Hinweise an den Feldern ----------------------------------------------------------------------

/** Feld eines Hinweises: ein Listenindex am Ende fällt weg (sites[0].floors[2] → sites[0].floors). */
export const fieldOf = (path: string): string => (path.includes(".") ? path.replace(/\[\d+\]$/, "") : path);

const SHOWN =
  /^(sites\[\d+\](\.(id|name|icon|image|mode|floors|areas|areas_title|important_label|users))?|general\.(weather|outdoor_temperature|domains|hide_label|favorite_label|panic|all_off)|dashboards\[\d+\]\.(name|icon|(phone|desktop)\.(pages|sites|start)))$/;

/** Hat das Formular für diesen Pfad ein Feld? Sonst erscheint der Hinweis oben in der Liste. */
export const placed = (path: string): boolean => SHOWN.test(fieldOf(path));

/** Standort, den ein Pfad betrifft (sites[3].name → 3), sonst null. */
export function siteIndex(path: string): number | null {
  const m = /^sites\[(\d+)\]/.exec(path);
  return m ? Number(m[1]) : null;
}

export type DiagnoseTarget = { section: "sites"; site: number | null } | { section: "general" | "dashboards" | "energy" | "plans" | "automaton" } | null;

/**
 * Wohin ein Hinweis aus multisite_panel/diagnose führt. Pfade haben das Präfix `sites.`, `energy.`, `plans.`
 * oder `automaton.<id>.` (diagnostics.py); `site` ist der Index im gespeicherten Stand.
 */
export function diagnoseTarget(path: string): DiagnoseTarget {
  const dot = path.indexOf(".");
  const [head, rest] = dot < 0 ? [path, ""] : [path.slice(0, dot), path.slice(dot + 1)];
  const page = /^(general|dashboards)\b/.exec(rest)?.[1] as "general" | "dashboards" | undefined;
  if (head === "sites") return page ? { section: page } : { section: "sites", site: siteIndex(rest) };
  return head === "energy" || head === "plans" || head === "automaton" ? { section: head } : null;
}

export function issuesByField(issues: readonly Issue[]): Map<string, Issue[]> {
  const map = new Map<string, Issue[]>();
  for (const issue of issues) {
    const field = fieldOf(issue.path);
    map.set(field, [...(map.get(field) ?? []), issue]);
  }
  return map;
}
