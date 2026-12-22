// Reine Logik des Bereichs „Lagepläne“ (ohne DOM): Änderungen am Entwurf, Pfade der Prüfung, Entitätssuche, Entwurf im Browser.
import type { Issue } from "../../../shared/types.ts";
import type { Plan, PlanMarker, PlansConfig } from "../../../shared/ws.ts";
import { same } from "../logic.ts";

export const newPlan = (id: string, name: string, site: string | null): Plan => ({ id, name, site, floor: null, image: null, width: null, height: null, markers: [] });

/** Ändert einen Plan; alle anderen Schlüssel (auch unbekannte) bleiben. */
export const patchPlan = (cfg: PlansConfig, i: number, patch: Partial<Plan>): PlansConfig => ({ ...cfg, plans: cfg.plans.map((p, k) => (k === i ? { ...p, ...patch } : p)) });

export const patchMarker = (cfg: PlansConfig, i: number, m: number, patch: Partial<PlanMarker>): PlansConfig =>
  patchPlan(cfg, i, { markers: cfg.plans[i].markers.map((x, k) => (k === m ? { ...x, ...patch } : x)) });

/** Plan, Punkt und Feld eines Hinweises (`plans[2].markers[1].entity_id`); null = betrifft keinen vorhandenen Plan. */
export function planIssue(cfg: PlansConfig, issue: Pick<Issue, "path">): { plan: number; marker?: number; field: string } | null {
  const m = /^plans\[(\d+)\](?:\.markers\[(\d+)\])?(?:\.(\w+))?$/.exec(issue.path);
  if (!m || !cfg.plans[Number(m[1])]) return null;
  return { plan: Number(m[1]), ...(m[2] === undefined ? {} : { marker: Number(m[2]) }), field: m[3] ?? "" };
}

/** Pläne nach Standort in deren Reihenfolge; am Ende die ohne oder mit unbekanntem Standort (site: null). */
export function groupBySite(cfg: PlansConfig, siteIds: readonly string[]): { site: string | null; plans: number[] }[] {
  const at = (match: (site: string | null) => boolean) => cfg.plans.flatMap((p, k) => (match(p.site) ? [k] : []));
  return [...siteIds.map((site) => ({ site, plans: at((s) => s === site) })), { site: null, plans: at((s) => !s || !siteIds.includes(s)) }].filter((g) => g.plans.length);
}

/** Suche in Name und Entitäts-ID; alle Wörter müssen vorkommen. */
export function findEntities<T extends { id: string; name: string }>(items: readonly T[], q: string): T[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((x) => words.every((w) => `${x.name} ${x.id}`.toLowerCase().includes(w)));
}

// --- Entwurf im Browser (je Benutzer), wie bei Energie --------------------------------------------

export interface StoredPlansDraft {
  draft: PlansConfig;
  /** gespeicherter Stand, von dem der Entwurf ausgeht */
  base: PlansConfig;
  at: number;
}

export const plansDraftKey = (userId: string) => `multisite-setup-plans-draft:${userId}`;

export function readPlansDraft(storage: Pick<Storage, "getItem">, userId: string): StoredPlansDraft | null {
  try {
    const value = JSON.parse(storage.getItem(plansDraftKey(userId)) ?? "null") as StoredPlansDraft | null;
    const ok = Array.isArray(value?.draft?.plans) && value.draft.plans.every((p) => Array.isArray(p?.markers)) && typeof value.at === "number";
    return ok ? value : null;
  } catch {
    return null; // kaputter Eintrag: wie kein Entwurf
  }
}

/** Speichert den Entwurf, solange er vom gespeicherten Stand abweicht; sonst wird er entfernt. */
export function writePlansDraft(storage: Pick<Storage, "setItem" | "removeItem">, userId: string, draft: PlansConfig, saved: PlansConfig, now = Date.now()): void {
  try {
    if (same(draft, saved)) storage.removeItem(plansDraftKey(userId));
    else storage.setItem(plansDraftKey(userId), JSON.stringify({ draft, base: saved, at: now }));
  } catch {
    // Speicher voll oder gesperrt: der Entwurf bleibt nur bis zum Neuladen erhalten
  }
}
