// Einrichtungs-Panel /multisite (Plan Abschnitt 6). HA setzt hass, narrow, route und panel (ha-panel-custom).
// Der Entwurf der Standorte liegt im Browser (je Benutzer), geprüft wird beim Tippen über den Rust-Kern (WASM).
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { loadCore } from "../../shared/core.ts";
import type { HomeAssistant, Issue, SitesConfig } from "../../shared/types.ts";
import { apiError, saveSites, subscribeConfig } from "../../shared/ws.ts";
import { assignState, renderAssign } from "./assign.ts";
import { diagnoseState, loadDiagnose, renderDiagnose } from "./diagnose.ts";
import { iconButton, messages } from "./form.ts";
import { renderGeneral } from "./general.ts";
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

const SECTIONS = {
  general: "mdi:tune-variant",
  sites: "mdi:home-group",
  assign: "mdi:map-marker-plus-outline",
  energy: "mdi:lightning-bolt",
  heating: "mdi:radiator",
  transfer: "mdi:swap-vertical",
  diagnose: "mdi:stethoscope",
} as const;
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
    const users = await this.hass.callWS<User[]>({ type: "config/auth/list" });
    this.users = users.filter((u) => !u.system_generated).sort((a, b) => a.name.localeCompare(b.name));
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
    try {
      const { config } = await saveSites(this.hass, this.hist.present);
      this.saved = config;
      this.hist = replace(this.hist, config);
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
    else if (this.saved) writeDraft(localStorage, this.userId, this.saved, this.saved); // entfernt den alten Entwurf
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
    if (section === "diagnose") void loadDiagnose(this);
  }

  toast(text: string, error = false): void {
    this.note = { text, error };
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => (this.note = undefined), error ? 8000 : 3000);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "s") {
      e.preventDefault();
      void this.save();
    } else if ((key === "z" || key === "y") && !(e.composedPath()[0] instanceof HTMLTextAreaElement)) {
      // Textfelder gehören zum Entwurf; nur das Import-Textfeld behält das Rückgängig des Browsers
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
    this.byField = issuesByField(this.issues);
    const ready = !!this.hist && !!this.core;
    const dirty = this.dirty;
    const preview = ready && this.section === "sites" && this.draft.sites.length > 0;
    const banner = (text: string, actions: unknown) => html`<div class="banner ${this.narrow ? "narrow-banner" : ""}" role="status"><span class="grow">${text}</span>${actions}</div>`;
    return html`
      <header class=${this.narrow ? "narrow" : ""}>
        ${this.narrow ? iconButton("mdi:menu", tx(h, "setup.menu"), () => this.toggleMenu()) : nothing}
        <h1>${tx(h, "setup.title")}</h1>
        ${dirty
          ? html`<span class="unsaved ${this.hasErrors ? "error" : ""}" role="status"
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
      <div class="layout ${this.narrow ? "narrow" : ""} ${preview ? "with-preview" : ""}">
        ${this.renderNav()}
        <main>
          ${ready
            ? this.renderSection()
            : html`<div class="card">${this.failed ? html`<span class="msg error">${tx(h, "setup.load_failed", { message: this.failed })}</span>` : tx(h, "common.loading")}</div>`}
        </main>
        ${preview ? html`<aside>${renderPreview(this)}</aside>` : nothing}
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
          <ha-icon .icon=${SECTIONS[s]}></ha-icon><span class="grow">${tx(h, `setup.nav.${s}`)}</span>${errors(s) ? html`<span class="badge">${errors(s)}</span>` : nothing}
        </button>`,
      )}
    </nav>`;
  }

  private renderSection() {
    const others = this.issues.filter((i) => !placed(i.path));
    const top = others.length ? html`<div class="card"><h2>${tx(this.hass, "setup.issues")}</h2>${messages(others)}</div>` : nothing;
    switch (this.section) {
      case "general":
        return html`${top}${renderGeneral(this)}`;
      case "sites":
        return html`${top}${renderSites(this)}`;
      case "assign":
        return renderAssign(this);
      case "transfer":
        return renderTransfer(this);
      case "diagnose":
        return renderDiagnose(this);
      default:
        return html`<div class="card"><p class="empty"><ha-icon icon="mdi:progress-wrench"></ha-icon>${tx(this.hass, `setup.later.${this.section}`)}</p></div>`;
    }
  }
}

customElements.define("multisite-setup-panel", SetupPanel);
