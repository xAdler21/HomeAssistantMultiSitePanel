// Einrichtungs-Panel /multisite (Plan Abschnitt 6). HA setzt hass, narrow, route und panel (ha-panel-custom).
// Der Entwurf der Standorte liegt im Browser (je Benutzer), geprüft wird beim Tippen über den Rust-Kern (WASM).
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { loadCore } from "../../shared/core.ts";
import type { HomeAssistant, Issue, SitesConfig } from "../../shared/types.ts";
import { apiError, saveSites, subscribeConfig } from "../../shared/ws.ts";
import { assignState, renderAssign } from "./assign.ts";
import { diagnoseState, loadDiagnose, renderDiagnose } from "./diagnose.ts";
import { iconButton, messages } from "./form.ts";
import { enterGeneral, renderGeneral } from "./general.ts";
import {
  history, issuesByField, placed, readDraft, record, redo as redoStep, registryFromHass, replace, same, siteIndex, undo as undoStep, writeDraft,
  type History, type Label, type StoredDraft,
} from "./logic.ts";
import { renderPreview, renderSites } from "./sites.ts";
import { styles } from "./styles.ts";
import { tx } from "./texts.ts";
import { renderTransfer, transferState } from "./transfer.ts";

type Core = Awaited<ReturnType<typeof loadCore>>;

export interface User {
  id: string;
  name: string;
  system_generated?: boolean;
}

/** Ergebnis von sites_resolve je Standort */
export interface Resolved {
  floors: string[];
  areas: string[];
  extra_areas: string[];
}

/**
 * Schnittstelle eines Bereichs. Ein Modul (später ./energy/index.ts, ./heating/index.ts) exportiert ein
 * `SectionModule` und ersetzt in SECTIONS den Platzhalter `later(…)`:
 * - `icon`: Symbol in der Navigation; der Name kommt aus dem Text `setup.nav.<bereich>`.
 * - `render(p)`: Inhalt der Mitte (Lit-Template). `p` ist das Panel: `hass`, `narrow`, `toast()`,
 *   `requestUpdate()`, Standort-Entwurf `draft`/`edit()`. Eigene Daten (z. B. ein Energie-Entwurf) hält das
 *   Modul selbst; Speichern, Rückgängig und Strg+S im Kopf gelten bisher nur für die Standorte.
 * - `preview(p)` (optional): rechte Spalte; `nothing` = keine Vorschau.
 * - `enter(p)` (optional): beim Öffnen des Bereichs, z. B. Daten laden.
 */
export interface SectionModule {
  icon: string;
  render(p: SetupPanel): unknown;
  preview?(p: SetupPanel): unknown;
  enter?(p: SetupPanel): void;
}

const later = (section: "energy" | "heating", icon: string): SectionModule => ({
  icon,
  render: (p) => html`<div class="card"><p class="empty"><ha-icon icon="mdi:progress-wrench"></ha-icon>${tx(p.hass, `setup.later.${section}`)}</p></div>`,
});

const SECTIONS = {
  general: { icon: "mdi:tune-variant", render: renderGeneral, enter: enterGeneral },
  sites: { icon: "mdi:home-group", render: renderSites, preview: (p) => (p.draft.sites.length ? renderPreview(p) : nothing) },
  assign: { icon: "mdi:map-marker-plus-outline", render: renderAssign },
  energy: later("energy", "mdi:lightning-bolt"),
  heating: later("heating", "mdi:radiator"),
  transfer: { icon: "mdi:swap-vertical", render: renderTransfer },
  diagnose: { icon: "mdi:stethoscope", render: renderDiagnose, enter: (p) => void loadDiagnose(p) },
} satisfies Record<string, SectionModule>;
export type Section = keyof typeof SECTIONS;

export class SetupPanel extends LitElement {
  static properties = {
    hass: { attribute: false },
    narrow: { type: Boolean },
    route: { attribute: false },
    panel: { attribute: false },
    section: { state: true },
    site: { state: true },
    hist: { state: true },
    saved: { state: true },
    issues: { state: true },
    labels: { state: true },
    users: { state: true },
    restore: { state: true },
    external: { state: true },
    saving: { state: true },
    confirm: { state: true },
    showAllAreas: { state: true },
    note: { state: true },
    failed: { state: true },
  };

  declare hass: HomeAssistant;
  declare narrow: boolean;
  declare route: unknown;
  declare panel: unknown;
  declare section: Section;
  declare site: number;
  declare hist: History<SitesConfig> | undefined;
  declare saved: SitesConfig | undefined;
  declare issues: Issue[];
  declare labels: Label[];
  declare users: User[];
  declare restore: StoredDraft | undefined;
  declare external: boolean;
  declare saving: boolean;
  /** offene Rückfrage, z. B. "site:2" oder "import" */
  declare confirm: string | null;
  declare showAllAreas: boolean;
  declare note: { text: string; error: boolean } | undefined;
  declare failed: string | undefined;

  core: Core | undefined;
  /** Standardwerte aus dem Kern (neuer Standort, Standard-Domains) */
  defaults: SitesConfig | undefined;
  assign = assignState();
  diag = diagnoseState();
  transfer = transferState();
  private byField = new Map<string, Issue[]>();
  private generation = 0;
  private started = false;
  private unsub?: () => void;
  private noteTimer?: ReturnType<typeof setTimeout>;
  private resolveMemo?: { deps: unknown[]; value: Record<string, Resolved> };

  static styles = styles;

  constructor() {
    super();
    this.narrow = false;
    this.section = "sites";
    this.site = 0;
    this.issues = [];
    this.labels = [];
    this.users = [];
    this.external = false;
    this.saving = false;
    this.confirm = null;
    this.showAllAreas = false;
  }

  get draft(): SitesConfig {
    return this.hist!.present;
  }

  get dirty(): boolean {
    return !!this.hist && !!this.saved && !same(this.hist.present, this.saved);
  }

  get hasErrors(): boolean {
    return this.issues.some((i) => i.level === "error");
  }

  private get userId(): string {
    return this.hass.user?.id ?? "";
  }

  /** Das Panel ist in HA require_admin; ohne Admin-Rechte scheitern Speichern und die Register-Befehle. */
  private get admin(): boolean {
    return this.hass.user?.is_admin !== false;
  }

  fieldIssues(path: string): Issue[] {
    return this.byField.get(path) ?? [];
  }

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKey);
    if (this.hass && !this.started) void this.connect();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
    this.generation++;
    this.started = false;
    this.unsub?.();
    this.unsub = undefined;
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("hass") && !this.started && this.isConnected) void this.connect();
    if (changed.has("hist") && this.hist && this.saved && this.core) {
      this.issues = this.check(this.hist.present);
      // offene Frage „Entwurf wiederherstellen?“: den alten Entwurf erst überschreiben, wenn wirklich geändert wird
      if (!this.restore || this.dirty) writeDraft(localStorage, this.userId, this.hist.present, this.saved);
    }
  }

  // --- Daten ---------------------------------------------------------------------------------------

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    this.started = true;
    if (!this.admin) return;
    try {
      this.core ??= await loadCore();
      this.defaults ??= JSON.parse(this.core.sites_normalize(JSON.stringify({ sites: [{ id: "x", name: "x" }] }))) as SitesConfig;
      const unsub = await subscribeConfig(this.hass, (payload) => this.received(payload.sites));
      if (generation !== this.generation) return unsub(); // inzwischen getrennt oder neu verbunden
      this.unsub = unsub;
      this.failed = undefined;
    } catch (err) {
      this.failed = apiError(err).message;
      return;
    }
    await Promise.all([this.loadLabels(), this.loadUsers()]).catch((err: unknown) => this.toast(tx(this.hass, "setup.load_failed", { message: apiError(err).message }), true));
  }

  private received(config: SitesConfig): void {
    const old = this.saved;
    this.saved = config;
    if (!this.hist || !old) {
      this.hist = history(config);
      const stored = readDraft(localStorage, this.userId);
      if (stored && !same(stored.draft, config)) this.restore = stored;
    } else if (same(this.hist.present, old)) {
      this.hist = replace(this.hist, config);
    } else if (!this.saving && !same(old, config)) {
      this.external = true; // Entwurf behalten, nur Hinweis
    }
  }

  async loadLabels(): Promise<void> {
    const labels = await this.hass.callWS<Label[]>({ type: "config/label_registry/list" });
    this.labels = [...labels].sort((a, b) => a.name.localeCompare(b.name));
  }

  private async loadUsers(): Promise<void> {
    // wie ha-user-picker im HA-Frontend: config/auth/list (nur Admins; das Panel ist require_admin), ohne Systembenutzer
    const users = await this.hass.callWS<(User & { name: string | null })[]>({ type: "config/auth/list" });
    // name ist in HA optional (User.name: str | None)
    this.users = users
      .filter((u) => !u.system_generated)
      .map((u) => ({ ...u, name: u.name || u.id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Prüfung wie beim Speichern (Rust-Kern); Fehler ohne Hinweisliste werden ein allgemeiner Hinweis. */
  private check(config: SitesConfig): Issue[] {
    try {
      this.core!.sites_normalize(JSON.stringify(config));
      return [];
    } catch (err) {
      const e = apiError(err);
      return e.issues.length ? e.issues : [{ level: "error", code: e.code, path: "", message: e.message }];
    }
  }

  /** Standorte → Etagen/Bereiche über den Kern; nur neu, wenn sich Entwurf oder Register ändern. */
  resolved(): Record<string, Resolved> {
    const h = this.hass;
    const deps = [this.hist?.present, h.entities, h.devices, h.areas, h.floors, this.labels];
    if (!this.resolveMemo || deps.some((d, k) => d !== this.resolveMemo!.deps[k])) {
      let value: Record<string, Resolved> = {};
      try {
        value = JSON.parse(this.core!.sites_resolve(JSON.stringify(this.draft), JSON.stringify(registryFromHass(h, this.labels))));
      } catch {
        // Entwurf mit falschen Typen: Vorschau leer, die Prüfung zeigt den Fehler
      }
      this.resolveMemo = { deps, value };
    }
    return this.resolveMemo.value;
  }

  // --- Bearbeiten ----------------------------------------------------------------------------------

  /** Neuer Stand des Entwurfs; `key` fasst Tippen im selben Feld zu einem Schritt zusammen. */
  edit(next: SitesConfig, key?: string): void {
    if (this.hist) this.hist = record(this.hist, next, key);
  }

  private undo(): void {
    if (this.hist) this.hist = undoStep(this.hist);
  }

  private redo(): void {
    if (this.hist) this.hist = redoStep(this.hist);
  }

  private async save(): Promise<void> {
    if (!this.hist || this.saving || !this.dirty) return;
    if (this.hasErrors) return this.toast(tx(this.hass, "setup.save_blocked"), true);
    this.saving = true;
    const sent = this.hist.present;
    try {
      const { config } = await saveSites(this.hass, sent);
      this.saved = config;
      // Während des Speicherns Getipptes bleibt als Entwurf stehen
      if (this.hist.present === sent) this.hist = replace(this.hist, config);
      this.external = false;
      this.restore = undefined;
      this.toast(tx(this.hass, "common.saved"));
    } catch (err) {
      const e = apiError(err);
      this.issues = e.issues; // an den Feldern, bis zur nächsten Änderung
      this.toast(tx(this.hass, "setup.save_failed", { message: e.message }), true);
    } finally {
      this.saving = false;
    }
  }

  private answerRestore(restore: boolean): void {
    if (restore && this.restore && this.hist) this.hist = record(this.hist, this.restore.draft);
    // ersetzt den alten Entwurf durch den jetzigen Stand (ohne Änderung: entfernt)
    else if (this.saved && this.hist) writeDraft(localStorage, this.userId, this.hist.present, this.saved);
    this.restore = undefined;
  }

  private discardDraft(): void {
    if (this.hist && this.saved) this.hist = record(this.hist, this.saved); // bleibt rückgängig zu machen
    this.external = false;
  }

  goto(section: Section, site?: number): void {
    this.section = section;
    if (site !== undefined) this.site = site;
    this.confirm = null;
    (SECTIONS[section] as SectionModule).enter?.(this);
  }

  toast(text: string, error = false): void {
    this.note = { text, error };
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => (this.note = undefined), error ? 8000 : 3000);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const path = e.composedPath();
    const target = path[0];
    const editable = target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    if (editable && !path.includes(this)) return; // Eingabe in einem HA-Dialog über dem Panel
    const local = target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && "localUndo" in target.dataset);
    const key = e.key.toLowerCase();
    if (key === "s") {
      e.preventDefault();
      void this.save();
    } else if ((key === "z" || key === "y") && !local) {
      // Textfelder gehören zum Entwurf; Felder außerhalb (Import-Text, Suche, „Anlegen“) behalten das Rückgängig des Browsers
      e.preventDefault();
      if (key === "y" || e.shiftKey) this.redo();
      else this.undo();
    }
  };

  private toggleMenu(): void {
    this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true, detail: {} }));
  }

  // --- Darstellung ---------------------------------------------------------------------------------

  render() {
    if (!this.hass) return nothing;
    const h = this.hass;
    if (!this.admin) {
      return html`<header class=${this.narrow ? "narrow" : ""}>
          ${this.narrow ? iconButton("mdi:menu", tx(h, "setup.menu"), () => this.toggleMenu()) : nothing}
          <h1>${tx(h, "setup.title")}</h1>
        </header>
        <div class="layout narrow"><div class="card"><p class="empty"><ha-icon icon="mdi:shield-account"></ha-icon>${tx(h, "setup.admin_only")}</p></div></div>`;
    }
    this.byField = issuesByField(this.issues);
    const ready = !!this.hist && !!this.core;
    const dirty = this.dirty;
    const mod: SectionModule = SECTIONS[this.section];
    const preview = ready && mod.preview ? mod.preview(this) : nothing;
    const banner = (text: string, actions: unknown) => html`<div class="banner ${this.narrow ? "narrow-banner" : ""}" role="status"><span class="grow">${text}</span>${actions}</div>`;
    return html`
      <header class=${this.narrow ? "narrow" : ""}>
        ${this.narrow ? iconButton("mdi:menu", tx(h, "setup.menu"), () => this.toggleMenu()) : nothing}
        <h1>${tx(h, "setup.title")}</h1>
        ${dirty
          ? html`<span class="unsaved ${this.hasErrors ? "error" : ""}" role="status" title=${tx(h, this.hasErrors ? "setup.save_blocked" : "setup.unsaved")}
              ><ha-icon icon="mdi:circle-medium"></ha-icon>${tx(h, this.hasErrors ? "setup.save_blocked" : "setup.unsaved")}</span
            >`
          : nothing}
        <span class="grow"></span>
        ${iconButton("mdi:undo", tx(h, "common.undo"), () => this.undo(), !this.hist?.past.length)}
        ${iconButton("mdi:redo", tx(h, "common.redo"), () => this.redo(), !this.hist?.future.length)}
        <button class="btn primary" ?disabled=${!dirty || this.saving || this.hasErrors} @click=${() => this.save()}>${tx(h, "common.save")}</button>
      </header>
      ${this.restore
        ? banner(
            tx(h, "setup.restore", { time: new Date(this.restore.at).toLocaleString(h.locale?.language ?? h.language) }),
            html`<button class="btn" @click=${() => this.answerRestore(true)}>${tx(h, "setup.restore_yes")}</button>
              <button class="btn" @click=${() => this.answerRestore(false)}>${tx(h, "setup.restore_no")}</button>`,
          )
        : nothing}
      ${this.external
        ? banner(
            tx(h, "setup.external"),
            html`<button class="btn" @click=${() => this.discardDraft()}>${tx(h, "setup.external_reload")}</button>
              <button class="btn" @click=${() => (this.external = false)}>${tx(h, "setup.dismiss")}</button>`,
          )
        : nothing}
      <div class="layout ${this.narrow ? "narrow" : ""} ${preview !== nothing ? "with-preview" : ""}">
        ${this.renderNav()}
        <main>
          ${ready
            ? html`${this.section === "general" || this.section === "sites" ? this.renderUnplaced() : nothing}${mod.render(this)}`
            : html`<div class="card">${this.failed ? html`<span class="msg error">${tx(h, "setup.load_failed", { message: this.failed })}</span>` : tx(h, "common.loading")}</div>`}
        </main>
        ${preview !== nothing ? html`<aside>${preview}</aside>` : nothing}
      </div>
      ${this.note ? html`<div class="toast ${this.note.error ? "error" : ""}" role="status">${this.note.text}</div>` : nothing}
    `;
  }

  private renderNav() {
    const h = this.hass;
    const sections = Object.keys(SECTIONS) as Section[];
    const errors = (s: Section) =>
      this.issues.filter((i) => i.level === "error" && (s === "sites" ? siteIndex(i.path) !== null : s === "general" && i.path.startsWith("general"))).length;
    if (this.narrow) {
      return html`<select aria-label=${tx(h, "setup.section")} @change=${(e: Event) => this.goto((e.target as HTMLSelectElement).value as Section)}>
        ${sections.map((s) => html`<option value=${s} .selected=${s === this.section}>${tx(h, `setup.nav.${s}`)}${errors(s) ? ` (${tx(h, "setup.sites.errors", { n: errors(s) })})` : ""}</option>`)}
      </select>`;
    }
    return html`<nav>
      ${sections.map(
        (s) => html`<button class="nav-item ${s === this.section ? "active" : ""}" aria-current=${s === this.section ? "page" : nothing} @click=${() => this.goto(s)}>
          <ha-icon .icon=${SECTIONS[s].icon}></ha-icon><span class="grow">${tx(h, `setup.nav.${s}`)}</span>${errors(s) ? html`<span class="badge">${errors(s)}</span>` : nothing}
        </button>`,
      )}
    </nav>`;
  }

  /** Hinweise der Prüfung ohne eigenes Feld im Formular */
  private renderUnplaced() {
    const others = this.issues.filter((i) => !placed(i.path));
    return others.length ? html`<div class="card"><h2>${tx(this.hass, "setup.issues")}</h2>${messages(others)}</div>` : nothing;
  }
}

customElements.define("multisite-setup-panel", SetupPanel);
