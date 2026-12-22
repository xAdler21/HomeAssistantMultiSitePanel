// Handy-Vorschau rechts: das echte Dashboard in einem Rahmen in iPhone-Größe, mit dem ungespeicherten Entwurf.
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { DRAFT_EVENT, type PreviewDraft, type PreviewFrame } from "../../shared/preview.ts";
import type { ConfigPayload, HomeAssistant } from "../../shared/types.ts";
import { es } from "./energy/state.ts";
import type { SetupPanel } from "./index.ts";
import { ps } from "./plans/state.ts";
import { tx } from "./texts.ts";

const [WIDTH, HEIGHT, BEZEL] = [393, 852, 10]; // iPhone 16
/** In der Companion-App (Mac, großes iPad) bekommt ein Rahmen keine Anmeldung, dort also keine Vorschau (wie isExternal in HA). */
const app = window as { externalApp?: unknown; externalAppV2?: unknown; webkit?: { messageHandlers?: { getExternalAuth?: unknown } } };
export const phonePossible = !app.externalApp && !app.externalAppV2 && !app.webkit?.messageHandlers?.getExternalAuth;

type HuiRoot = Element & { lovelace?: { config: { views: { path?: string }[] } }; route?: object };
const memo = new WeakMap<SetupPanel, { deps: unknown[]; draft: PreviewDraft }>();

/** Entwürfe aller Bereiche, wie der Kern sie speichern würde; ein fehlerhafter Teil behält den letzten gültigen Stand.
 *  Entwürfe und Standorte anderer Benutzer sieht auch der Admin, der sie gerade bearbeitet. */
export function previewDraft(p: SetupPanel): PreviewDraft {
  const deps = [p.draft, es(p).hist?.present, ps(p).hist?.present];
  const old = memo.get(p);
  if (old && deps.every((d, k) => d === old.deps[k])) return old.draft;
  const draft: PreviewDraft = { ...old?.draft };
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

class Phone extends LitElement {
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
    const list = await this.hass.callWS<{ url_path: string }[]>({ type: "lovelace/dashboards/list" }).catch(() => []);
    for (const url_path of [...list.map((d) => d.url_path), null]) {
      const config = await this.hass.callWS<{ strategy?: { type?: string } }>({ type: "lovelace/config", url_path, force: false }).catch(() => undefined);
      if (config?.strategy?.type === "custom:multisite") {
        this.dashboard = url_path ?? "lovelace";
        return;
      }
    }
    this.dashboard = null;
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
    let node: Element | null | undefined = this.#frame?.contentDocument?.querySelector("home-assistant");
    for (const tag of ["home-assistant-main", "ha-panel-lovelace", "hui-root"]) node = node?.shadowRoot?.querySelector(tag);
    return node as HuiRoot | null | undefined;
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
    // Views neu erzeugen: hui-root bittet ha-panel-lovelace damit selbst um einen neuen Stand („Aktualisieren“)
    const old = root.lovelace;
    root.dispatchEvent(new CustomEvent("config-refresh", { bubbles: true, composed: true }));
    this.#settle(old, 40);
  }

  /** hui-root merkt sich die Nummer des Views. Nach dem Anlegen, Verschieben oder Löschen eines Standorts ist das ein
   *  anderer; dann den View zur Adresse neu wählen lassen. */
  #settle(old: HuiRoot["lovelace"], tries: number) {
    this.#timer = setTimeout(() => {
      const root = this.#root;
      if (!root?.lovelace || root.lovelace === old) {
        if (tries) this.#settle(old, tries - 1);
        return;
      }
      const shown = root.shadowRoot?.querySelector<Element & { index: number }>("hui-view");
      const path = this.#frame?.contentWindow?.location.pathname.split("/")[2];
      if (path && shown && root.lovelace.config.views[shown.index]?.path !== decodeURI(path)) root.route = { ...root.route };
    }, 250);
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

  #retry = () => {
    this.problem = undefined;
    this.dashboard = undefined;
    this.#ready = false;
    this.#src = "";
    void this.#find();
  };

  render() {
    const [w, h] = [WIDTH + 2 * BEZEL, HEIGHT + 2 * BEZEL];
    const note = (key: Parameters<typeof tx>[1], retry = true) =>
      html`<div class="off"><p>${tx(this.hass, key)}</p>${retry ? html`<button @click=${this.#retry}>${tx(this.hass, "setup.phone.retry")}</button>` : nothing}</div>`;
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
    .phone { box-sizing: border-box; padding: 10px; border-radius: 54px; background: #0b0d0c; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28); transform-origin: 0 0; }
    iframe, .off { display: block; box-sizing: border-box; width: 100%; height: 100%; border: 0; border-radius: 44px; background: var(--primary-background-color); }
    .off { display: grid; place-content: center; justify-items: center; gap: 16px; padding: 32px; text-align: center; color: var(--primary-text-color); font-size: 18px; line-height: 1.5; }
    .off button { min-height: 48px; padding: 0 24px; border: 0; border-radius: 24px; background: var(--primary-color); color: var(--text-primary-color, #fff); font: inherit; cursor: pointer; }
    .help { margin: 8px 0 0; color: var(--secondary-text-color); font-size: 12px; text-align: center; }
  `;
}

customElements.define("multisite-phone", Phone);
