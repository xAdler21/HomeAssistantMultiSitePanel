// Entwurf der Lagepläne wie energy/state.ts: Verlauf, Entwurf im Browser (mit Wiederherstellen-Angebot), Änderung von
// außen, Prüfung über den Rust-Kern (plans_diagnose), Speichern.
import { html, nothing } from "lit";
import type { ConfigPayload, Issue, SitesConfig } from "../../../shared/types.ts";
import { apiError, savePlans, type Plan, type PlansConfig } from "../../../shared/ws.ts";
import type { SectionDraft, SetupPanel } from "../index.ts";
import { history, record, redo, replace, same, undo, type History } from "../logic.ts";
import { readPlansDraft, writePlansDraft, type StoredPlansDraft } from "./logic.ts";
import { tl } from "./texts.ts";

export interface PlansState {
  hist?: History<PlansConfig>;
  saved?: PlansConfig;
  restore?: StoredPlansDraft;
  external: boolean;
  saving: boolean;
  /** Hinweise der letzten abgelehnten Speicherung, bis zur nächsten Änderung */
  rejected?: Issue[];
  checked?: { config: PlansConfig; sites: SitesConfig; issues: Issue[] };
  changed?: { config: PlansConfig; saved: PlansConfig; dirty: boolean };
  /** gewählter Plan und Punkt (Index) */
  plan: number;
  marker?: number;
  /** offene Entitätssuche: neuer Punkt an dieser Stelle (Prozent) oder Entität des gewählten Punkts ersetzen */
  pick?: { x: number; y: number } | "replace";
  q: string;
  /** Entitäten der Suche, gemerkt bis sich die Register ändern */
  items?: { entities: unknown; count: number; list: { id: string; name: string }[] };
  upload?: { id: string; percent: number };
  uploadError?: { id: string; text: string };
}

const states = new WeakMap<SetupPanel, PlansState>();

export function ps(p: SetupPanel): PlansState {
  let s = states.get(p);
  if (!s) states.set(p, (s = { external: false, saving: false, plan: 0, q: "" }));
  return s;
}

const userId = (p: SetupPanel) => p.hass.user?.id ?? "";

/** Hinweise des Kerns zum Entwurf (mit den Standorten im Entwurf), nach einer abgelehnten Speicherung die des Backends. */
export function issues(p: SetupPanel): Issue[] {
  const s = ps(p);
  if (s.rejected) return s.rejected;
  const config = s.hist?.present;
  if (!config || !p.core || !p.hist) return [];
  if (s.checked?.config !== config || s.checked.sites !== p.draft) {
    let found: Issue[];
    try {
      found = JSON.parse(p.core.plans_diagnose(JSON.stringify(config), JSON.stringify(p.draft))) as Issue[];
    } catch (err) {
      const e = apiError(err); // falsche Typen (z. B. aus einem alten Entwurf)
      found = e.issues.length ? e.issues : [{ level: "error", code: e.code, path: "", message: e.message }];
    }
    s.checked = { config, sites: p.draft, issues: found };
  }
  return s.checked.issues;
}

const hasErrors = (p: SetupPanel) => issues(p).some((i) => i.level === "error");

function dirty(p: SetupPanel): boolean {
  const s = ps(p);
  if (!s.hist || !s.saved) return false;
  if (s.changed?.config !== s.hist.present || s.changed.saved !== s.saved) s.changed = { config: s.hist.present, saved: s.saved, dirty: !same(s.hist.present, s.saved) };
  return s.changed.dirty;
}

/** Entwurf im Browser nachführen; solange „wiederherstellen?“ offen ist, den alten erst bei einer echten Änderung überschreiben. */
function persist(p: SetupPanel): void {
  const s = ps(p);
  if (s.hist && s.saved && (!s.restore || dirty(p))) writePlansDraft(localStorage, userId(p), s.hist.present, s.saved);
}

function set(p: SetupPanel, hist: History<PlansConfig>): void {
  const s = ps(p);
  s.hist = hist;
  s.rejected = undefined;
  persist(p);
  p.requestUpdate();
}

/** Neuer Stand; `key` fasst Tippen im selben Feld zu einem Schritt zusammen. */
export function edit(p: SetupPanel, next: PlansConfig, key?: string): void {
  const s = ps(p);
  if (s.hist) set(p, record(s.hist, next, key));
}

async function save(p: SetupPanel): Promise<void> {
  const s = ps(p);
  const h = p.hass;
  if (!s.hist || s.saving || !dirty(p)) return;
  if (hasErrors(p)) return p.toast(tl(h, "setup.save_blocked"), true);
  s.saving = true;
  p.requestUpdate();
  const sent = s.hist.present;
  try {
    const { config } = await savePlans(h, sent);
    s.saved = config;
    if (s.hist.present === sent) s.hist = replace(s.hist, config); // während des Speicherns Getipptes bleibt Entwurf
    s.external = false;
    s.restore = undefined;
    persist(p);
    p.toast(tl(h, "common.saved"));
  } catch (err) {
    const e = apiError(err);
    if (e.issues.length) s.rejected = e.issues;
    p.toast(tl(h, "setup.save_failed", { message: e.message }), true);
  } finally {
    s.saving = false;
    p.requestUpdate();
  }
}

/** Rückgängig/Wiederholen: Auswahl des Punkts verwerfen, sein Index kann jetzt ein anderer sein. */
function step(p: SetupPanel, move: typeof undo): void {
  const s = ps(p);
  if (!s.hist) return;
  s.marker = s.pick = undefined;
  set(p, move(s.hist));
}

export const plansDraft: SectionDraft = {
  dirty,
  hasErrors,
  saving: (p) => ps(p).saving,
  canUndo: (p) => !!ps(p).hist?.past.length,
  canRedo: (p) => !!ps(p).hist?.future.length,
  undo: (p) => step(p, undo),
  redo: (p) => step(p, redo),
  save,
};

/** Nachricht von config/subscribe: erster Stand, nach dem Speichern, oder eine Änderung von außen. */
export function received(p: SetupPanel, payload: ConfigPayload): void {
  const s = ps(p);
  const config: PlansConfig = { plans: (payload.plans ?? []) as Plan[] };
  const old = s.saved;
  s.saved = config;
  if (!s.hist || !old) {
    s.hist = history(config);
    const stored = readPlansDraft(localStorage, userId(p));
    if (stored && !same(stored.draft, config)) s.restore = stored;
  } else if (same(s.hist.present, old)) {
    if (!same(old, config)) {
      // Indizes können jetzt etwas anderes meinen: Plan über seine ID wiederfinden, den Rest schließen
      s.plan = Math.max(0, config.plans.findIndex((x) => x.id === old.plans[s.plan]?.id));
      s.marker = s.pick = undefined;
      p.confirm = null;
    }
    s.hist = replace(s.hist, config); // unverändert: neuen Stand übernehmen
  } else if (!s.saving && !same(old, config)) {
    s.external = true; // Entwurf behalten, nur Hinweis
  }
  p.requestUpdate();
}

function answerRestore(p: SetupPanel, yes: boolean): void {
  const s = ps(p);
  const stored = s.restore;
  s.restore = undefined;
  if (yes && stored && s.hist) {
    s.marker = s.pick = undefined;
    p.confirm = null;
    set(p, record(s.hist, stored.draft));
    s.external = !same(stored.base, s.saved); // inzwischen anderswo gespeichert
  } else persist(p); // ersetzt den alten Entwurf durch den jetzigen Stand (ohne Änderung: entfernt)
  p.requestUpdate();
}

function discard(p: SetupPanel): void {
  const s = ps(p);
  s.external = false;
  s.marker = s.pick = undefined;
  if (s.hist && s.saved) set(p, record(s.hist, s.saved)); // bleibt rückgängig zu machen
}

/** Hinweise „Entwurf wiederherstellen?“ und „anderswo geändert“ über dem Bereich. */
export function banners(p: SetupPanel) {
  const s = ps(p);
  const h = p.hass;
  const banner = (text: string, actions: unknown) => html`<div class="banner" role="status"><span class="grow">${text}</span>${actions}</div>`;
  return html`${s.restore
    ? banner(
        tl(h, "setup.plans.restore", { time: new Date(s.restore.at).toLocaleString(h.locale?.language ?? h.language) }),
        html`<button class="btn" @click=${() => answerRestore(p, true)}>${tl(h, "setup.restore_yes")}</button>
          <button class="btn" @click=${() => answerRestore(p, false)}>${tl(h, "setup.restore_no")}</button>`,
      )
    : nothing}
  ${s.external
    ? banner(
        tl(h, "setup.plans.external"),
        html`<button class="btn" @click=${() => discard(p)}>${tl(h, "setup.external_reload")}</button>
          <button class="btn" @click=${() => ((s.external = false), p.requestUpdate())}>${tl(h, "setup.dismiss")}</button>`,
      )
    : nothing}`;
}
