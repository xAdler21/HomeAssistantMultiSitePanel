// Einrichtungs-Panel /multisite (Plan Abschnitt 6). HA setzt hass, narrow, route und panel (ha-panel-custom).
// Der Entwurf der Standorte liegt im Browser (je Benutzer), geprüft wird beim Tippen über den Rust-Kern (WASM).
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { loadCore } from "../../shared/core.ts";
import type { HaDashboard } from "../../shared/ha-dashboards.ts";
import type { ConfigPayload, Device, HomeAssistant, Issue, SitesConfig } from "../../shared/types.ts";
import { apiError, saveSites, subscribeConfig, subscribeLabels } from "../../shared/ws.ts";
import { assignPhone, assignState, renderAssign } from "./assign.ts";
import { currentDashboard, loadLinks, renderDashboards, syncAfterSave } from "./dashboards.ts";
import { diagnoseState, loadDiagnose, renderDiagnose } from "./diagnose.ts";
import { energySection } from "./energy/index.ts";
import { iconButton, loadDomainNames, messages } from "./form.ts";
import { renderGeneral } from "./general.ts";
import {
  history, issuesByField, placed, readDraft, record, redo as redoStep, registryFromHass, replace, same, siteIndex, undo as undoStep, writeDraft,
  type History, type Label, type StoredDraft,
} from "./logic.ts";
import { heatingSection } from "./heating/index.ts";
import { phonePossible, previewDraft, type Phone } from "./phone.ts";
import { plansSection } from "./plans/index.ts";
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

/** Eigener Entwurf eines Bereichs: Kopfzeile (Speichern, Rückgängig, „ungespeichert“) und Strg+S wirken darauf. */
export interface SectionDraft {
  dirty(p: SetupPanel): boolean;
  hasErrors(p: SetupPanel): boolean;
  /** Speichern läuft: Knopf ausgegraut */
  saving(p: SetupPanel): boolean;
  canUndo(p: SetupPanel): boolean;
  canRedo(p: SetupPanel): boolean;
  undo(p: SetupPanel): void;
  redo(p: SetupPanel): void;
  save(p: SetupPanel): Promise<void>;
}

/**
 * Schnittstelle eines Bereichs. Ein Modul exportiert ein `SectionModule` und steht in SECTIONS:
 * - `icon`: Symbol in der Navigation; der Name kommt aus dem Text `setup.nav.<bereich>`.
 * - `render(p)`: Inhalt der Mitte (Lit-Template). `p` ist das Panel: `hass`, `narrow`, `core`, `toast()`,
 *   `requestUpdate()`, Standort-Entwurf `draft`/`edit()`. Eigene Daten hält das Modul selbst.
 * - `preview(p)` (optional): rechte Spalte; `nothing` = keine Vorschau.
 * - `roomy` (optional): braucht die ganze Breite; die Handy-Vorschau klappt dann nur auf.
 * - `phone(p)` (optional): View, den die Handy-Vorschau zu diesem Bereich zeigt; ohne ihn oder undefined keine Handy-Vorschau.
 * - `enter(p)` (optional): beim Öffnen des Bereichs, z. B. Daten laden.
 * - `draft` (optional): eigener Entwurf; ohne ihn gelten Kopfzeile und Strg+S für die Standorte.
 * - `errors(p)` (optional): Zahl der Fehler für die Navigation.
 * - `received(p, payload)` (optional): jede Nachricht von config/subscribe (gleiche Funktion nur einmal aufgerufen).
 */
export interface SectionModule {
  icon: string;
  roomy?: boolean;
  render(p: SetupPanel): unknown;
  preview?(p: SetupPanel): unknown;
  phone?(p: SetupPanel): string | undefined;
  enter?(p: SetupPanel): void;
  draft?: SectionDraft;
  errors?(p: SetupPanel): number;
  received?(p: SetupPanel, payload: ConfigPayload): void;
}

const SECTIONS = {
  general: { icon: "mdi:tune-variant", render: renderGeneral, enter: (p) => loadDomainNames(p.hass), phone: () => "start" },
  // Die PC-Version zeigt die Vorschau im Handy-Rahmen nicht
  dashboards: { icon: "mdi:view-dashboard-outline", render: renderDashboards, enter: (p) => void loadLinks(p), phone: (p) => (p.device === "phone" ? currentDashboard(p).phone.pages[0] : undefined) },
  sites: { icon: "mdi:home-group", render: renderSites, preview: (p) => (p.draft.sites.length ? renderPreview(p) : nothing), phone: (p) => p.draft.sites[Math.min(p.site, p.draft.sites.length - 1)]?.id ?? "start" },
  assign: { icon: "mdi:map-marker-plus-outline", render: renderAssign, enter: (p) => loadDomainNames(p.hass), phone: assignPhone },
  energy: energySection,
  heating: heatingSection,
  plans: plansSection,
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
    room: { state: true },
    drawer: { state: true },
    site: { state: true },
    dash: { state: true },
    device: { state: true },
    links: { state: true },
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
  /** Platz für die Handy-Vorschau: daneben, daneben mit schmaler Navigation, ausklappbar, ausklappbar statt der
   *  Navigation, gar keiner */
  declare room: "wide" | "tight" | "drawer" | "small" | "none";
  declare drawer: boolean;
  declare site: number;
  /** Bereich „Dashboards“: gewähltes Dashboard, Handy- oder PC-Version, Einträge in HA (undefined: noch nicht geladen) */
  declare dash: number;
  declare device: Device;
  declare links: HaDashboard[] | undefined;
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
  /** Anleitung auf der Seite „Standorte“ aufgeklappt */
  guide?: boolean;
  assignGuide?: boolean;
  private byField = new Map<string, Issue[]>();
  private generation = 0;
  private started = false;
  private unsubs: (() => void)[] = [];
  /** Breite des Panels ohne die Seitenleiste von HA, in Stufen der Aufteilung */
  private size = new ResizeObserver(([entry]) => {
    const w = entry.contentRect.width;
    this.room = w >= 1240 ? "wide" : w >= 980 ? "tight" : w >= 760 ? "drawer" : w >= 600 ? "small" : "none";
  });
  /** zuletzt gezeigter View der Handy-Vorschau: sie bleibt nach dem Einklappen geladen und gleitet nur hinaus */
  private phonePath?: string;
  private noteTimer?: ReturnType<typeof setTimeout>;
  private resolveMemo?: { deps: unknown[]; value: Record<string, Resolved> };

  static styles = styles;

  constructor() {
    super();
    this.narrow = false;
    this.section = "sites";
    this.room = "none";
    this.drawer = false;
    this.site = 0;
    this.dash = 0;
    this.device = "phone";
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
    this.size.observe(this);
    if (this.hass && !this.started) void this.connect();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
    this.size.disconnect();
    this.generation++;
    this.started = false;
    this.unsubs.splice(0).forEach((unsub) => unsub());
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
      const unsubLabels = await subscribeLabels(this.hass, this.refreshLabels);
      if (generation !== this.generation) return unsubLabels(); // inzwischen getrennt oder neu verbunden
      this.unsubs.push(unsubLabels);
      const unsub = await subscribeConfig(this.hass, (payload) => {
        this.refreshLabels(); // auch nach einer Neuverbindung: dabei verpasste Label-Ereignisse kommen nicht nach
        this.received(payload.sites);
        for (const received of new Set(Object.values(SECTIONS).map((m: SectionModule) => m.received))) received?.(this, payload);
      });
      if (generation !== this.generation) return unsub();
      this.unsubs.push(unsub);
      this.failed = undefined;
    } catch (err) {
      this.failed = apiError(err).message;
      return;
    }
    await this.loadUsers().catch(this.loadFailed);
  }

  private loadFailed = (err: unknown) => this.toast(tx(this.hass, "setup.load_failed", { message: apiError(err).message }), true);
  private refreshLabels = () => void this.loadLabels().catch(this.loadFailed);

  private received(config: SitesConfig): void {
    const old = this.saved;
    this.saved = config;
    if (!this.hist || !old) {
      this.hist = history(config);
      const found = readDraft(localStorage, this.userId);
      // Entwürfe vor 1.1 kennen keine Dashboards, vor 1.2 keine Knöpfe der Startseite
      const fill = (c: SitesConfig): SitesConfig => ({ ...c, general: { ...config.general, ...c.general }, dashboards: c.dashboards ?? config.dashboards });
      const stored = found && { ...found, draft: fill(found.draft), base: fill(found.base) };
      if (stored && !same(stored.draft, config)) this.restore = stored;
    } else if (same(this.hist.present, old)) {
      // Rückgängig führte hinter die fremde Änderung zurück, Speichern löschte sie dann ohne Hinweis
      if (!same(old, config)) this.hist = history(config);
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

  /** Prüfung wie beim Speichern (Rust-Kern), dazu die Warnungen; Fehler ohne Hinweisliste werden ein allgemeiner Hinweis. */
  private check(config: SitesConfig): Issue[] {
    try {
      return (JSON.parse(this.core!.sites_check(JSON.stringify(config))) as { issues: Issue[] }).issues;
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
    if (!this.hist) return;
    this.hist = undoStep(this.hist);
    if (this.hist.present === this.discarded) this.external = true;
  }

  private redo(): void {
    if (this.hist) this.hist = redoStep(this.hist);
  }

  private async save(): Promise<void> {
    if (!this.hist || this.saving || !this.dirty) return;
    if (this.hasErrors) return this.toast(tx(this.hass, "setup.save_blocked"), true);
    this.saving = true;
    const sent = this.hist.present;
    const old = this.saved!;
    try {
      const { config } = await saveSites(this.hass, sent);
      this.saved = config;
      // Während des Speicherns Getipptes bleibt als Entwurf stehen
      if (this.hist.present === sent) this.hist = replace(this.hist, config);
      this.external = false;
      this.restore = undefined;
      this.toast(tx(this.hass, "common.saved"));
      void syncAfterSave(this, old, config);
    } catch (err) {
      const e = apiError(err);
      this.issues = e.issues; // an den Feldern, bis zur nächsten Änderung
      this.toast(tx(this.hass, "setup.save_failed", { message: e.message }), true);
    } finally {
      this.saving = false;
    }
  }

  private answerRestore(restore: boolean): void {
    if (restore && this.restore && this.hist) {
      this.hist = record(this.hist, this.restore.draft);
      this.external = !same(this.restore.base, this.saved); // inzwischen anderswo gespeichert
    }
    // ersetzt den alten Entwurf durch den jetzigen Stand (ohne Änderung: entfernt)
    else if (this.saved && this.hist) writeDraft(localStorage, this.userId, this.hist.present, this.saved);
    this.restore = undefined;
  }

  /** Verworfener Entwurf von vor einer fremden Änderung: holt Rückgängig ihn zurück, gilt der Hinweis wieder */
  private discarded?: SitesConfig;

  private discardDraft(): void {
    if (this.hist && this.saved) {
      if (this.external) this.discarded = this.hist.present;
      this.hist = record(this.hist, this.saved); // bleibt rückgängig zu machen
    }
    this.external = false;
  }

  /** Entwurf der Standorte (Allgemein, Standorte und alle Bereiche ohne eigenen Entwurf) */
  private sitesDraft: SectionDraft = {
    dirty: () => this.dirty,
    hasErrors: () => this.hasErrors,
    saving: () => this.saving,
    canUndo: () => !!this.hist?.past.length,
    canRedo: () => !!this.hist?.future.length,
    undo: () => this.undo(),
    redo: () => this.redo(),
    save: () => this.save(),
  };

  private draftOf(section: Section): SectionDraft {
    return (SECTIONS[section] as SectionModule).draft ?? this.sitesDraft;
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

  /** Dashboards in HA haben sich geändert: die Handy-Vorschau sucht sich ihres neu. */
  reloadPhone(): void {
    this.renderRoot.querySelector<Phone>("multisite-phone")?.reload();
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
      void this.draftOf(this.section).save(this);
    } else if ((key === "z" || key === "y") && !local) {
      // Textfelder gehören zum Entwurf; Felder außerhalb (Import-Text, Suche, „Anlegen“) behalten das Rückgängig des Browsers
      e.preventDefault();
      const d = this.draftOf(this.section);
      if (key === "y" || e.shiftKey) d.redo(this);
      else d.undo(this);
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
    const d = this.draftOf(this.section);
    const dirty = d.dirty(this);
    const hasErrors = d.hasErrors(this);
    const mod: SectionModule = SECTIONS[this.section];
    const preview = ready && mod.preview ? mod.preview(this) : nothing;
    const phone = phonePossible && ready && this.room !== "none" ? mod.phone?.(this) : undefined;
    const beside = !mod.roomy && (this.room === "wide" || this.room === "tight");
    const showPhone = phone !== undefined && (beside || this.drawer);
    if (this.room === "none") this.phonePath = undefined;
    else if (showPhone) this.phonePath = phone;
    // Navigation nur mit Symbolen: immer, wenn der Platz knapp ist oder ein breiter Bereich die Vorschau daneben hat
    const mini = mod.roomy ? showPhone || this.room === "tight" : showPhone && this.room !== "wide";
    const banner = (text: string, actions: unknown) => html`<div class="banner ${this.narrow ? "narrow-banner" : ""}" role="status"><span class="grow">${text}</span>${actions}</div>`;
    return html`
      <header class=${this.narrow ? "narrow" : ""}>
        ${this.narrow ? iconButton("mdi:menu", tx(h, "setup.menu"), () => this.toggleMenu()) : nothing}
        <h1>${tx(h, "setup.title")}</h1>
        ${dirty
          ? html`<span class="unsaved ${hasErrors ? "error" : ""}" role="status" title=${tx(h, hasErrors ? "setup.save_blocked" : "setup.unsaved")}
              ><ha-icon icon="mdi:circle-medium"></ha-icon>${tx(h, hasErrors ? "setup.save_blocked" : "setup.unsaved")}</span
            >`
          : nothing}
        <span class="grow"></span>
        ${phone !== undefined && !beside
          ? html`<button class="btn" aria-pressed=${this.drawer ? "true" : "false"} @click=${() => (this.drawer = !this.drawer)}><ha-icon icon="mdi:cellphone"></ha-icon>${tx(h, "setup.phone.title")}</button>`
          : nothing}
        ${iconButton("mdi:undo", tx(h, "common.undo"), () => d.undo(this), !d.canUndo(this))}
        ${iconButton("mdi:redo", tx(h, "common.redo"), () => d.redo(this), !d.canRedo(this))}
        <button class="btn primary" ?disabled=${!dirty || d.saving(this) || hasErrors} @click=${() => d.save(this)}>${tx(h, "common.save")}</button>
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
      <div class="layout ${this.room} ${this.narrow ? "narrow" : ""} ${showPhone ? "with-phone" : ""} ${mini ? "mini" : ""} ${mod.roomy ? "roomy" : ""}">
        ${this.renderNav()}
        <main>
          ${ready
            ? html`${["general", "dashboards", "sites"].includes(this.section) ? this.renderUnplaced() : nothing}${mod.render(this)}${preview}`
            : html`<div class="card">${this.failed ? html`<span class="msg error">${tx(h, "setup.load_failed", { message: this.failed })}</span>` : tx(h, "common.loading")}</div>`}
        </main>
        ${ready && this.phonePath !== undefined
          ? html`<aside ?inert=${!showPhone}><multisite-phone .hass=${h} .path=${this.phonePath} .draft=${previewDraft(this)}></multisite-phone></aside>`
          : nothing}
      </div>
      ${this.note ? html`<div class="toast ${this.note.error ? "error" : ""}" role="status">${this.note.text}</div>` : nothing}
    `;
  }

  private renderNav() {
    const h = this.hass;
    const sections = Object.keys(SECTIONS) as Section[];
    const errors = (s: Section) =>
      (SECTIONS[s] as SectionModule).errors?.(this) ??
      this.issues.filter((i) => i.level === "error" && (s === "sites" ? siteIndex(i.path) !== null : (s === "general" || s === "dashboards") && i.path.startsWith(s))).length;
    // Ungespeichertes in einem anderen Entwurf als dem des offenen Bereichs (sonst zeigt es die Kopfzeile)
    const current = this.draftOf(this.section);
    const pending = (s: Section) => (s === "sites" || (SECTIONS[s] as SectionModule).draft !== undefined) && this.draftOf(s) !== current && this.draftOf(s).dirty(this);
    if (this.narrow) {
      return html`<select aria-label=${tx(h, "setup.section")} @change=${(e: Event) => this.goto((e.target as HTMLSelectElement).value as Section)}>
        ${sections.map(
          (s) =>
            html`<option value=${s} .selected=${s === this.section}>${tx(h, `setup.nav.${s}`)}${errors(s) ? ` (${tx(h, "setup.sites.errors", { n: errors(s) })})` : ""}${pending(s)
                ? ` · ${tx(h, "setup.unsaved")}`
                : ""}</option>`,
        )}
      </select>`;
    }
    return html`<nav>
      ${sections.map(
        (s) => html`<button class="nav-item ${s === this.section ? "active" : ""}" aria-current=${s === this.section ? "page" : nothing} @click=${() => this.goto(s)}>
          <ha-icon .icon=${SECTIONS[s].icon} title=${tx(h, `setup.nav.${s}`)}></ha-icon><span class="grow">${tx(h, `setup.nav.${s}`)}</span>${pending(s)
            ? html`<ha-icon icon="mdi:circle-medium" style="color: var(--warning-color, #ffa600)" title=${tx(h, "setup.unsaved")}></ha-icon>`
            : nothing}${errors(s) ? html`<span class="badge">${errors(s)}</span>` : nothing}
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
