// Handy-Vorschau rechts: das echte Dashboard in einem Rahmen in iPhone-Größe, mit dem ungespeicherten Entwurf.
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { haDashboards } from "../../shared/ha-dashboards.ts";
import { DRAFT_EVENT, huiRoot, refreshDashboard, type PreviewDraft, type PreviewFrame } from "../../shared/preview.ts";
import type { ConfigPayload, HomeAssistant } from "../../shared/types.ts";
import { currentDashboard } from "./dashboards.ts";
import { es } from "./energy/state.ts";
import type { SetupPanel } from "./index.ts";
import { ps } from "./plans/state.ts";
import { tx } from "./texts.ts";

const [WIDTH, HEIGHT, BEZEL] = [393, 852, 4]; // iPhone 16 mit schmalem Rand
/** In der Companion-App (Mac, großes iPad) bekommt ein Rahmen keine Anmeldung, dort also keine Vorschau (wie isExternal in HA). */
const app = window as { externalApp?: unknown; externalAppV2?: unknown; webkit?: { messageHandlers?: { getExternalAuth?: unknown } } };
export const phonePossible = !app.externalApp && !app.externalAppV2 && !app.webkit?.messageHandlers?.getExternalAuth;

const memo = new WeakMap<SetupPanel, { deps: unknown[]; draft: PreviewDraft }>();

/** Entwürfe aller Bereiche, wie der Kern sie speichern würde; ein fehlerhafter Teil behält den letzten gültigen Stand.
 *  Entwürfe und Standorte anderer Benutzer sieht auch der Admin, der sie gerade bearbeitet. */
export function previewDraft(p: SetupPanel): PreviewDraft {
  const dashboard = currentDashboard(p).id;
  const deps = [p.draft, dashboard, es(p).hist?.present, ps(p).hist?.present];
  const old = memo.get(p);
  if (old && deps.every((d, k) => d === old.deps[k])) return old.draft;
  const draft: PreviewDraft = { ...old?.draft, dashboard };
  const update = (run: () => void) => {
    try {
      run();
    } catch {
      // noch nicht gültig: die Prüfung zeigt den Fehler am Feld
    }
  };
  const core = p.core!;
  const sites = { ...p.draft, sites: p.draft.sites.map((s) => ({ ...s, draft: undefined, users: s.users.length ? [...s.users, p.hass.user?.id ?? ""] : [] })) };
  update(() => (draft.sites = JSON.parse(core.sites_normalize(JSON.stringify(sites))) as ConfigPayload["sites"]));
  const energy = es(p).hist?.present;
  if (energy) update(() => (draft.energy = JSON.parse(core.energy_normalize(JSON.stringify(energy))) as ConfigPayload["energy"]));
  const plans = ps(p).hist?.present.plans.map((x) => ({ ...x, draft: undefined }));
  if (plans) update(() => (draft.plans = (JSON.parse(core.plans_normalize(JSON.stringify({ plans }))) as { plans: ConfigPayload["plans"] }).plans));
  memo.set(p, { deps, draft });
  return draft;
}

export class Phone extends LitElement {
  static properties = {
    hass: { attribute: false },
    draft: { attribute: false },
    path: {},
    dashboard: { state: true },
    problem: { state: true },
    scale: { state: true },
  };
  declare hass: HomeAssistant;
  declare draft: PreviewDraft;
  /** View im Dashboard, passend zum offenen Bereich */
  declare path: string;
  /** url_path des ersten Dashboards mit der Strategie; undefined: wird gesucht, null: keins gefunden */
  declare dashboard: string | null | undefined;
  /** warum im Rahmen nichts zu sehen ist */
  declare problem?: "login" | "blocked" | "slow";
  declare scale: number;
  #src = "";
  /** Seite im Rahmen geladen; vorher lässt sich dort nicht navigieren */
  #ready = false;
  #sent = "";
  #timer?: ReturnType<typeof setTimeout>;
  #watch?: ReturnType<typeof setTimeout>;
  #resize = () => {
    const top = 56 + 16 + 72; // Kopfzeile, Abstand, Hinweis darunter
    this.scale = Math.min(1, (this.clientWidth || 320) / (WIDTH + 2 * BEZEL), Math.max(0.5, (window.innerHeight - top) / (HEIGHT + 2 * BEZEL)));
  };
  #observer = new ResizeObserver(this.#resize);

  constructor() {
    super();
    this.scale = 0.75;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.#observer.observe(this);
    window.addEventListener("resize", this.#resize);
    this.#ready = false;
    this.#src = ""; // ein wieder eingehängter Rahmen lädt neu
    void this.#find();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#observer.disconnect();
    window.removeEventListener("resize", this.#resize);
    clearTimeout(this.#timer);
    clearTimeout(this.#watch);
  }

  async #find(): Promise<void> {
    const [first] = await haDashboards(this.hass).catch(() => []);
    this.dashboard = first ? (first.url_path ?? "lovelace") : null;
  }

  get #frame() {
    return this.renderRoot.querySelector<PreviewFrame>("iframe");
  }

  willUpdate(): void {
    // Adresse nur einmal setzen, danach wird im Rahmen navigiert (sonst lädt HA jedes Mal neu)
    if (this.dashboard && !this.#src) {
      this.#src = `/${this.dashboard}/${this.path}`;
      this.#sent = JSON.stringify(this.draft);
    }
  }

  updated(changed: PropertyValues<this>): void {
    if (changed.has("draft")) {
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#send(), 400);
    }
    if (changed.has("path") && changed.get("path") !== undefined) this.#navigate();
  }

  #navigate() {
    const win = this.#frame?.contentWindow;
    if (!win || !this.dashboard || !this.#ready) return;
    win.history.replaceState(null, "", `/${this.dashboard}/${this.path}`);
    win.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: true } })); // wie navigate() in HA
  }

  get #root() {
    return huiRoot(this.#frame?.contentDocument);
  }

  #send() {
    const frame = this.#frame;
    const json = JSON.stringify(this.draft);
    if (!frame || json === this.#sent) return;
    this.#sent = json;
    frame.multisiteDraft = this.draft;
    frame.dispatchEvent(new Event(DRAFT_EVENT)); // Karten
    this.#refresh(60);
  }

  #refresh(tries: number) {
    const root = this.#root;
    if (!root) {
      if (tries) this.#timer = setTimeout(() => this.#refresh(tries - 1), 500); // HA startet dort noch
      return;
    }
    refreshDashboard(root);
  }

  #loaded = () => {
    clearTimeout(this.#watch);
    const page = this.#frame?.contentDocument;
    // Ohne „Angemeldet bleiben“ kennt nur das Hauptfenster die Anmeldung; im Rahmen käme die Anmeldeseite.
    // Verbietet ein Proxy vor HA den Rahmen, zeigt der Browser dort eine leere fremde Seite.
    if (!page) this.problem = "blocked";
    else if (page.location.pathname.startsWith("/auth/")) this.problem = "login";
    if (this.problem) return;
    this.#ready = true;
    this.#navigate(); // der Bereich kann inzwischen gewechselt haben
    this.#watch = setTimeout(() => {
      if (page?.querySelector("home-assistant") && !this.#root) this.problem = "slow";
    }, 45_000);
  };

  reload = () => {
    clearTimeout(this.#timer);
    clearTimeout(this.#watch); // sonst meldet die Uhr der alten Seite, HA starte nicht
    this.problem = undefined;
    this.dashboard = undefined;
    this.#ready = false;
    this.#src = "";
    void this.#find();
  };

  render() {
    const [w, h] = [WIDTH + 2 * BEZEL, HEIGHT + 2 * BEZEL];
    const note = (key: Parameters<typeof tx>[1], retry = true) =>
      html`<div class="off"><p>${tx(this.hass, key)}</p>${retry ? html`<button @click=${this.reload}>${tx(this.hass, "setup.phone.retry")}</button>` : nothing}</div>`;
    const screen = () => {
      if (this.dashboard === undefined) return note("setup.phone.search", false);
      if (this.dashboard === null) return note("setup.phone.no_dashboard");
      if (this.problem) return note(`setup.phone.${this.problem}`);
      return html`<iframe name="ha-main-window" title=${tx(this.hass, "setup.phone.title")} .multisiteDraft=${this.draft} src=${this.#src} @load=${this.#loaded}></iframe>`;
    };
    return html`<div class="box" style="width: ${w * this.scale}px; height: ${h * this.scale}px">
        <div class="phone" style="width: ${w}px; height: ${h}px; transform: scale(${this.scale})">${screen()}</div>
      </div>
      <p class="help">${tx(this.hass, "setup.phone.help")}</p>`;
  }

  static styles = css`
    :host { display: block; }
    .box { margin: 0 auto; }
    .phone { box-sizing: border-box; padding: ${BEZEL}px; border-radius: ${48 + BEZEL}px; background: #1b1d1f; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.22); transform-origin: 0 0; }
    iframe, .off { display: block; box-sizing: border-box; width: 100%; height: 100%; border: 0; border-radius: 48px; background: var(--primary-background-color); }
    .off { display: grid; place-content: center; justify-items: center; gap: 16px; padding: 32px; text-align: center; color: var(--primary-text-color); font-size: 18px; line-height: 1.5; }
    .off button { min-height: 48px; padding: 0 24px; border: 0; border-radius: 24px; background: var(--primary-color); color: var(--text-primary-color, #fff); font: inherit; cursor: pointer; }
    .help { margin: 8px 0 0; color: var(--secondary-text-color); font-size: 12px; text-align: center; }
  `;
}

customElements.define("multisite-phone", Phone);
