// Gemeinsamer Entwurf der Energie-Konfiguration für die Bereiche Energie und Heizanlagen: Verlauf, Entwurf im
// Browser (mit Wiederherstellen-Angebot), Änderung von außen, Prüfung über den Rust-Kern, Speichern.
import { html, nothing } from "lit";
import type { ConfigPayload, EnergyConfig, Issue } from "../../../shared/types.ts";
import { apiError, saveEnergy } from "../../../shared/ws.ts";
import type { SectionDraft, SetupPanel } from "../index.ts";
import { history, record, redo, replace, same, undo, type History } from "../logic.ts";
import type { Suggestion, Templates } from "../heating/logic.ts";
import { emptyEnergy, readEnergyDraft, writeEnergyDraft, type StoredEnergyDraft, type Tab } from "./logic.ts";
import { te } from "./texts.ts";

export interface EnergyState {
  hist?: History<EnergyConfig>;
  saved?: EnergyConfig;
  restore?: StoredEnergyDraft;
  external: boolean;
  saving: boolean;
  /** Hinweise der letzten abgelehnten Speicherung, bis zur nächsten Änderung */
  rejected?: Issue[];
  checked?: { config: EnergyConfig; issues: Issue[] };
  changed?: { config: EnergyConfig; saved: EnergyConfig; dirty: boolean };
  /** Whiteboard: Reiter, gewählte Knoten (IDs), gerade gezogene, Zahl der Neuanordnungen */
  tab: Tab;
  picked: string[];
  lifted: string[];
  arranged: number;
  /** Entitätsauswahl ohne Filter nach device_class/Einheit */
  all: boolean;
  /** Heizanlagen: gewählte Anlage (Index), Vorschläge */
  system: number;
  templates?: Templates;
  suggestions?: Suggestion[];
  loading: boolean;
}

const states = new WeakMap<SetupPanel, EnergyState>();

export function es(p: SetupPanel): EnergyState {
  let s = states.get(p);
  if (!s) states.set(p, (s = { external: false, saving: false, tab: "electricity", picked: [], lifted: [], arranged: 0, all: false, system: 0, loading: false }));
  return s;
}

const userId = (p: SetupPanel) => p.hass.user?.id ?? "";

/** Hinweise des Kerns zum Entwurf (energy_diagnose), nach einer abgelehnten Speicherung die des Backends. */
export function issues(p: SetupPanel): Issue[] {
  const s = es(p);
  if (s.rejected) return s.rejected;
  const config = s.hist?.present;
  if (!config || !p.core) return [];
  if (s.checked?.config !== config) {
    let found: Issue[];
    try {
      found = JSON.parse(p.core.energy_diagnose(JSON.stringify(config))) as Issue[];
    } catch (err) {
      const e = apiError(err); // falsche Typen (z. B. aus einem alten Entwurf)
      found = e.issues.length ? e.issues : [{ level: "error", code: e.code, path: "", message: e.message }];
    }
    s.checked = { config, issues: found };
  }
  return s.checked.issues;
}

const hasErrors = (p: SetupPanel) => issues(p).some((i) => i.level === "error");

function dirty(p: SetupPanel): boolean {
  const s = es(p);
  if (!s.hist || !s.saved) return false;
  if (s.changed?.config !== s.hist.present || s.changed.saved !== s.saved) s.changed = { config: s.hist.present, saved: s.saved, dirty: !same(s.hist.present, s.saved) };
  return s.changed.dirty;
}

/** Entwurf im Browser nachführen; solange „wiederherstellen?“ offen ist, den alten erst bei einer echten Änderung überschreiben. */
function persist(p: SetupPanel): void {
  const s = es(p);
  if (s.hist && s.saved && (!s.restore || dirty(p))) writeEnergyDraft(localStorage, userId(p), s.hist.present, s.saved);
}

function set(p: SetupPanel, hist: History<EnergyConfig>): void {
  const s = es(p);
  s.hist = hist;
  s.rejected = undefined;
  persist(p);
  p.requestUpdate();
}

/** Neuer Stand; `key` fasst Tippen im selben Feld zu einem Schritt zusammen. */
export function edit(p: SetupPanel, next: EnergyConfig, key?: string): void {
  const s = es(p);
  if (s.hist) set(p, record(s.hist, next, key));
}

/** Nach dem Loslassen: Das nächste Ziehen wird ein eigener Schritt beim Rückgängigmachen. */
export function sealHistory(p: SetupPanel): void {
  const s = es(p);
  if (s.hist) s.hist = { ...s.hist, key: undefined };
}

async function save(p: SetupPanel): Promise<void> {
  const s = es(p);
  const h = p.hass;
  if (!s.hist || s.saving || !dirty(p)) return;
  if (hasErrors(p)) return p.toast(te(h, "setup.save_blocked"), true);
  s.saving = true;
  p.requestUpdate();
  const sent = s.hist.present;
  try {
    const { config } = await saveEnergy(h, sent);
    s.saved = config;
    if (s.hist.present === sent) s.hist = replace(s.hist, config); // während des Speicherns Getipptes bleibt Entwurf
    s.external = false;
    s.restore = undefined;
    persist(p);
    p.toast(te(h, "common.saved"));
  } catch (err) {
    const e = apiError(err);
    if (e.issues.length) s.rejected = e.issues;
    p.toast(te(h, "setup.save_failed", { message: e.message }), true);
  } finally {
    s.saving = false;
    p.requestUpdate();
  }
}

export const energyDraft: SectionDraft = {
  dirty,
  hasErrors,
  saving: (p) => es(p).saving,
  canUndo: (p) => !!es(p).hist?.past.length,
  canRedo: (p) => !!es(p).hist?.future.length,
  undo: (p) => void (es(p).hist && set(p, undo(es(p).hist!))),
  redo: (p) => void (es(p).hist && set(p, redo(es(p).hist!))),
  save,
};

/** Nachricht von config/subscribe: erster Stand, nach dem Speichern, oder eine Änderung von außen. */
export function received(p: SetupPanel, payload: ConfigPayload): void {
  const s = es(p);
  const config = payload.energy ?? emptyEnergy();
  const old = s.saved;
  s.saved = config;
  if (!s.hist || !old) {
    s.hist = history(config);
    const stored = readEnergyDraft(localStorage, userId(p));
    if (stored && !same(stored.draft, config)) s.restore = stored;
  } else if (same(s.hist.present, old)) {
    s.hist = replace(s.hist, config); // unverändert: neuen Stand übernehmen
  } else if (!s.saving && !same(old, config)) {
    s.external = true; // Entwurf behalten, nur Hinweis
  }
  p.requestUpdate();
}

function answerRestore(p: SetupPanel, yes: boolean): void {
  const s = es(p);
  const stored = s.restore;
  s.restore = undefined;
  if (yes && stored && s.hist) {
    set(p, record(s.hist, stored.draft));
    s.external = !same(stored.base, s.saved); // inzwischen anderswo gespeichert
  } else persist(p); // ersetzt den alten Entwurf durch den jetzigen Stand (ohne Änderung: entfernt)
  p.requestUpdate();
}

function discard(p: SetupPanel): void {
  const s = es(p);
  s.external = false;
  if (s.hist && s.saved) set(p, record(s.hist, s.saved)); // bleibt rückgängig zu machen
}

/** Hinweise „Entwurf wiederherstellen?“ und „anderswo geändert“ über dem Bereich. */
export function banners(p: SetupPanel) {
  const s = es(p);
  const h = p.hass;
  const banner = (text: string, actions: unknown) => html`<div class="banner" role="status"><span class="grow">${text}</span>${actions}</div>`;
  return html`${s.restore
    ? banner(
        te(h, "setup.energy.restore", { time: new Date(s.restore.at).toLocaleString(h.locale?.language ?? h.language) }),
        html`<button class="btn" @click=${() => answerRestore(p, true)}>${te(h, "setup.restore_yes")}</button>
          <button class="btn" @click=${() => answerRestore(p, false)}>${te(h, "setup.restore_no")}</button>`,
      )
    : nothing}
  ${s.external
    ? banner(
        te(h, "setup.energy.external"),
        html`<button class="btn" @click=${() => discard(p)}>${te(h, "setup.external_reload")}</button>
          <button class="btn" @click=${() => ((s.external = false), p.requestUpdate())}>${te(h, "setup.dismiss")}</button>`,
      )
    : nothing}`;
}
