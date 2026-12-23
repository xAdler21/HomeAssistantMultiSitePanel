// Inhalt von multisite-action-card: „Panik“ (gedrückt halten) und „Alles aus“ (antippen) der Startseite. Welche Geräte
// dazugehören, rechnet die Strategie (docs/dashboard.md); lazy geladen von shell.ts.
import { LitElement, css, html } from "lit";
import { runnable, stillOn, type ActionCall, type Hass } from "./model.ts";
import type { CardConfig } from "./shell.ts";
import { td, tn } from "./texts.ts";

const HOLD_MS = 1500;
const RESULT_MS = 4000;

class ActionCardContent extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, phase: { state: true } };
  declare hass?: Hass;
  declare config?: CardConfig;
  declare phase: "" | "hold" | "running" | "done" | "failed";
  #timer?: ReturnType<typeof setTimeout>;

  constructor() {
    super();
    this.phase = "";
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stop();
  }

  #calls = () => (this.config?.calls ?? []) as ActionCall[];

  #hold = () => {
    if (this.phase === "hold" || this.phase === "running") return;
    clearTimeout(this.#timer);
    this.phase = "hold";
    this.#timer = setTimeout(() => void this.#run(), HOLD_MS);
  };

  #stop = () => {
    if (this.phase !== "hold") return;
    clearTimeout(this.#timer);
    this.phase = "";
  };

  async #run(): Promise<void> {
    const hass = this.hass!;
    clearTimeout(this.#timer); // Ergebnis des vorigen Tippens
    this.phase = "running";
    // Vibration wie forwardHaptic im HA-Frontend
    this.dispatchEvent(new CustomEvent("haptic", { detail: "heavy", bubbles: true, composed: true }));
    const results = await Promise.allSettled(
      runnable(hass, this.#calls()).map(async ({ action, entity_id }) => {
        const [domain, service] = action.split(".");
        await hass.callService(domain, service, { entity_id, ...(action === "light.turn_on" && { brightness_pct: 100 }) });
      }),
    );
    for (const r of results) if (r.status === "rejected") console.error(r.reason);
    this.phase = results.length && results.every((r) => r.status === "fulfilled") ? "done" : "failed";
    this.#timer = setTimeout(() => (this.phase = ""), RESULT_MS);
  }

  render() {
    const { hass, phase } = this;
    if (!hass) return html``;
    const panic = this.config?.kind === "panic";
    const calls = this.#calls();
    const on = panic ? 0 : stillOn(hass, calls);
    // nur Skripte: ob danach alles aus ist, weiß die Karte nicht
    const known = calls.some((c) => !c.action.startsWith("script."));
    const idle = panic ? td(hass, "dash.action.hold") : on ? tn(hass, "dash.action.on", on) : known ? td(hass, "dash.action.all_off") : "";
    const text = phase === "running" ? td(hass, "dash.action.running") : phase === "done" ? td(hass, "dash.action.done") : phase === "failed" ? td(hass, "dash.action.failed") : idle;
    const body = html`<span class="fill"></span>
      <span class="icon"><ha-icon .icon=${phase === "done" ? "mdi:check" : panic ? "mdi:alarm-light" : "mdi:power"}></ha-icon></span>
      <span class="text"><span class="name">${td(hass, panic ? "dash.action.panic" : "dash.action.off")}</span><span class="info" role="status">${text}</span></span>`;
    if (!panic) return html`<button class="card ${phase}" ?disabled=${phase === "running"} @click=${() => void this.#run()}>${body}</button>`;
    // Loslassen vor Ablauf bricht ab; Tastatur: Leertaste oder Enter halten
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      if (!down) this.#stop();
      else if (!e.repeat) this.#hold();
    };
    return html`<button
      class="card panic ${phase}"
      style="--hold: ${HOLD_MS}ms"
      @pointerdown=${(e: PointerEvent) => e.button === 0 && this.#hold()}
      @pointerup=${this.#stop}
      @pointercancel=${this.#stop}
      @pointerleave=${this.#stop}
      @blur=${this.#stop}
      @contextmenu=${(e: Event) => e.preventDefault()}
      @keydown=${key(true)}
      @keyup=${key(false)}
    >${body}</button>`;
  }

  static styles = css`
    :host { display: block; height: 100%; }
    .card { position: relative; box-sizing: border-box; width: 100%; height: 100%; min-height: 56px; margin: 0; padding: 0 10px; overflow: hidden;
      display: flex; align-items: center; gap: 10px; font: inherit; text-align: start; cursor: pointer; color: var(--primary-text-color); --tone: var(--primary-color);
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border-radius: var(--ha-card-border-radius, 12px);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
      box-shadow: var(--ha-card-box-shadow, none); -webkit-tap-highlight-color: transparent; }
    .card:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
    .card:active:not(.panic) { transform: scale(0.98); }
    .icon { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; color: var(--tone);
      background: color-mix(in srgb, var(--tone) 20%, transparent); --mdc-icon-size: 22px; }
    .text { min-width: 0; display: grid; }
    .name { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); line-height: 1.4; }
    .info { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--secondary-text-color); font-size: var(--ha-font-size-s, 12px); line-height: 1.35; }
    .icon, .text { position: relative; }
    /* Kein Scrollen, Kopieren oder Vergrößern, während der Finger liegt */
    .panic { --tone: var(--error-color, #db4437); border-color: color-mix(in srgb, var(--tone) 55%, transparent);
      touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
    .panic .name { color: var(--tone); }
    .fill { position: absolute; inset: 0; background: color-mix(in srgb, var(--tone) 35%, transparent); transform: scaleX(0); transform-origin: left; }
    .hold .fill { transform: scaleX(1); transition: transform var(--hold) linear; }
    .running .fill, .panic.done .fill { transform: scaleX(1); }
    .done { --tone: var(--success-color, #43a047); }
    .done.panic .name { color: inherit; }
    .failed .info { color: var(--error-color, #db4437); }
  `;
}

customElements.define("multisite-action-card-content", ActionCardContent);
