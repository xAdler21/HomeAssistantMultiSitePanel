// Lageplan-Bild mit Punkten: laden, zoomen, verschieben, antippen. Gemeinsam für die Karte und die Einrichtung
// (`editable`: Antippen des Bilds und Ziehen der Punkte). Das Element meldet nur, was passiert ist; Schalten und Ändern macht der Aufrufer.
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { classMap } from "lit/directives/class-map.js";
import { fetchImage, type Plan, type PlanMarker } from "../../shared/ws.ts";
import type { Hass } from "../model.ts";
import { BlobImage, HOME, isPlaced, markerIcon, MAX_ZOOM, pan, percent, pinch, tapToggles, tone, toPercent, wheelFactor, zoomAt, type Point, type View } from "./model.ts";
import { tp } from "./texts.ts";

/** `plan-marker`: Punkt angetippt bzw. lange gedrückt (`hold`, auch Rechtsklick und Kontextmenü-Taste). */
export type MarkerEvent = CustomEvent<{ index: number; hold: boolean }>;
/** `plan-place`: freie Stelle angetippt (nur `editable`), in Prozent. */
export type PlaceEvent = CustomEvent<Point>;
/** `plan-move`: Punkt gezogen oder mit den Pfeiltasten verschoben (nur `editable`), in Prozent. */
export type MoveEvent = CustomEvent<Point & { index: number }>;

const HOLD_MS = 500;
const DOUBLE_TAP_MS = 300;
const MOVE_PX = 6;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export class PlanView extends LitElement {
  static properties = {
    hass: { attribute: false },
    plan: { attribute: false },
    editable: { type: Boolean },
    selected: { attribute: false },
    pin: { attribute: false },
    src: { state: true },
    failed: { state: true },
    natural: { state: true },
    zoom: { state: true },
  };
  declare hass?: Hass;
  declare plan?: Plan;
  declare editable: boolean;
  /** hervorgehobener Punkt (Index) */
  declare selected?: number;
  /** Stelle für einen neuen Punkt, in Prozent */
  declare pin?: Point;
  declare src?: string;
  declare failed: boolean;
  /** Seitenverhältnis des geladenen Bilds, falls der Plan keine Größe hat */
  declare natural?: number;
  declare zoom: number;

  #view: View = HOME;
  #image?: string | null;
  #blob = new BlobImage((src, error) => {
    this.src = src;
    this.failed = error !== undefined;
    if (error) console.error(error);
  });
  /** Finger bzw. Maus auf dem Bild, in Anteilen des Rahmens */
  #pointers = new Map<number, Point>();
  #start: Point = { x: 0, y: 0 };
  #moved = false;
  #held = false;
  #timer?: ReturnType<typeof setTimeout>;
  #drag?: { index: number; el: HTMLElement; at?: Point };
  #marker = false;
  #lastTap = 0;
  #late = false;

  constructor() {
    super();
    this.editable = false;
    this.failed = false;
    this.zoom = 1;
  }

  connectedCallback(): void {
    super.connectedCallback();
    if (this.#image) this.#load(this.#image); // HA hängt Views um: beim Entfernen wurde das Bild freigegeben
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#pointers.clear();
    this.#release();
    this.#blob.clear();
  }

  /** Während einer Geste nicht neu zeichnen; bei neuem hass nur, wenn sich ein Punkt des Plans geändert hat. */
  shouldUpdate(changed: PropertyValues<this>): boolean {
    if (this.#pointers.size) {
      this.#late = true;
      return false;
    }
    const before = changed.size === 1 ? changed.get("hass") : undefined;
    return !before || !this.plan || this.plan.markers.some((m) => before.states[m.entity_id] !== this.hass?.states[m.entity_id]);
  }

  willUpdate(): void {
    const image = this.plan?.image;
    if (!this.hass || !this.plan || image === this.#image) return;
    this.#image = image;
    this.natural = undefined;
    this.#view = HOME;
    if (image) this.#load(image);
    else this.#blob.clear();
  }

  updated(): void {
    this.#apply();
  }

  /** Ausgehängt nicht laden: das holt connectedCallback nach. */
  #load(image: string): void {
    if (this.isConnected) void this.#blob.load((signal) => fetchImage(this.hass!, image, signal));
  }

  /** Datei ist kein lesbares Bild; Ereignisse eines schon ersetzten Bilds zählen nicht. */
  #imageError = (e: Event) => {
    if ((e.target as HTMLImageElement).src === this.src) this.failed = true;
  };

  #imageLoad = (e: Event) => {
    const { naturalWidth: w, naturalHeight: h } = e.target as HTMLImageElement;
    if (w && h) this.natural = w / h;
  };

  // --- Gesten --------------------------------------------------------------------------------------

  #frame = () => this.renderRoot.querySelector<HTMLElement>(".view");

  #point(e: MouseEvent): Point {
    const r = this.#frame()!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  #size() {
    const { clientWidth: w, clientHeight: h } = this.#frame()!;
    return { w, h };
  }

  /** Ausschnitt setzen, ohne neu zu zeichnen. Größe statt scale(): Bild bleibt scharf, Punkte bleiben gleich groß. */
  #apply() {
    const stage = this.renderRoot.querySelector<HTMLElement>(".stage");
    const { s, x, y } = this.#view;
    if (stage) Object.assign(stage.style, { width: `${s * 100}%`, height: `${s * 100}%`, left: `${x * 100}%`, top: `${y * 100}%` });
    this.zoom = s;
  }

  #set(view: View) {
    this.#view = view;
    this.#apply();
  }

  #down = (e: PointerEvent) => {
    if (e.button !== 0) {
      this.#held = false; // Rechtsklick: kommt als contextmenu
      return;
    }
    const p = this.#point(e);
    if (e.isPrimary && this.#pointers.size) {
      this.#pointers.clear(); // erster Finger einer neuen Geste: das Loslassen der vorigen kam nie an
      this.#release();
    }
    clearTimeout(this.#timer);
    if (this.#pointers.size) {
      this.#moved = true; // zweiter Finger: kein Antippen mehr, und Zoomen statt Ziehen
      if (this.#drag) {
        const { x, y } = this.plan!.markers[this.#drag.index];
        Object.assign(this.#drag.el.style, { left: `${x}%`, top: `${y}%` });
        this.#drag = undefined;
      }
    } else {
      this.#start = p;
      this.#moved = this.#held = false;
      const el = (e.target as Element).closest<HTMLElement>(".marker");
      const index = Number(el?.dataset.index);
      this.#marker = !!el;
      if (el && this.editable) this.#drag = { index, el };
      else if (el) this.#timer = setTimeout(() => this.#hold(index), HOLD_MS);
      window.addEventListener("pointermove", this.#move);
      window.addEventListener("pointerup", this.#up);
      window.addEventListener("pointercancel", this.#up);
    }
    this.#pointers.set(e.pointerId, p);
  };

  #move = (e: PointerEvent) => {
    const last = this.#pointers.get(e.pointerId);
    if (!last) return;
    const p = this.#point(e);
    const size = this.#size();
    if (!this.#moved) {
      if (Math.hypot((p.x - this.#start.x) * size.w, (p.y - this.#start.y) * size.h) < MOVE_PX) return;
      this.#moved = true;
      clearTimeout(this.#timer);
    }
    const other = [...this.#pointers].find(([id]) => id !== e.pointerId)?.[1];
    this.#pointers.set(e.pointerId, p);
    if (other) this.#set(pinch(this.#view, other, last, p, size));
    else if (this.#drag) {
      const at = toPercent(this.#view, p);
      this.#drag.at = at;
      Object.assign(this.#drag.el.style, { left: `${at.x}%`, top: `${at.y}%` });
    } else this.#set(pan(this.#view, p.x - last.x, p.y - last.y));
  };

  #up = (e: PointerEvent) => {
    if (!this.#pointers.delete(e.pointerId) || this.#pointers.size) return;
    const drag = this.#drag;
    this.#release();
    if (drag?.at) this.#emit("plan-move", { index: drag.index, ...drag.at });
    else if (!this.#moved && !this.#marker && e.type === "pointerup") {
      if (this.editable) this.#emit("plan-place", toPercent(this.#view, this.#start));
      else if (e.timeStamp - this.#lastTap < DOUBLE_TAP_MS) this.#set(HOME);
      else this.#lastTap = e.timeStamp;
    }
    if (this.#late) {
      this.#late = false;
      this.requestUpdate();
    }
  };

  #release() {
    clearTimeout(this.#timer);
    this.#drag = undefined;
    window.removeEventListener("pointermove", this.#move);
    window.removeEventListener("pointerup", this.#up);
    window.removeEventListener("pointercancel", this.#up);
  }

  #hold(index: number) {
    clearTimeout(this.#timer);
    this.#held = true;
    this.#emit("plan-marker", { index, hold: true });
  }

  #emit(type: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // Seite nur anhalten, wenn die Geste dem Bild gehört; ein Finger ohne Zoom scrollt weiter die Seite.
  // touch-action kann das nicht allein: es gilt je Finger, nicht für „zwei Finger“.
  #touchmove = {
    passive: false,
    handleEvent: (e: TouchEvent) => {
      if (e.cancelable && (e.touches.length > 1 || this.#view.s > 1 || this.#drag)) e.preventDefault();
    },
  };

  // Ohne Zoom scrollt das Rad die Seite, mit Strg (auch Trackpad-Geste) oder schon vergrößert zoomt es
  #wheel = {
    passive: false,
    handleEvent: (e: WheelEvent) => {
      if (this.#view.s === 1 && !e.ctrlKey) return;
      e.preventDefault();
      this.#set(zoomAt(this.#view, this.#point(e), wheelFactor(e)));
    },
  };

  // --- Punkte --------------------------------------------------------------------------------------

  #click(e: MouseEvent, index: number) {
    if (e.detail && (this.#moved || this.#held)) return; // Ende einer Geste; detail 0 = Tastatur
    this.#emit("plan-marker", { index, hold: false });
  }

  #menu(e: Event, index: number) {
    e.preventDefault();
    if (!this.editable && !this.#held) this.#hold(index);
  }

  #key(e: KeyboardEvent, index: number, at: Point) {
    const d = ARROWS[e.key];
    if (!d || !this.editable) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.1 : 1;
    this.#emit("plan-move", { index, x: percent(at.x + d[0] * step), y: percent(at.y + d[1] * step) });
  }

  /** Mit der Tastatur angesprungener Punkt außerhalb des Ausschnitts: in die Mitte holen. */
  #focus(e: FocusEvent, at: Point) {
    const { s, x, y } = this.#view;
    const p = { x: x + (at.x / 100) * s, y: y + (at.y / 100) * s };
    if ((e.target as Element).matches(":focus-visible") && (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) this.#set(pan(this.#view, 0.5 - p.x, 0.5 - p.y));
  }

  #renderMarker(m: PlanMarker, index: number) {
    if (!isPlaced(m) || (m.draft && !this.editable)) return nothing;
    const hass = this.hass!;
    const state = hass.states[m.entity_id];
    const look = tone(state);
    const name = m.name || (state && hass.formatEntityName?.(state)) || String(state?.attributes.friendly_name ?? m.entity_id);
    const value = state ? (hass.formatEntityState?.(state) ?? state.state) : tp(hass, "plan.entity_missing");
    const domain = m.entity_id.split(".")[0];
    const registry = hass.entities[m.entity_id] as { icon?: string | null } | undefined;
    const pressed = this.editable ? index === this.selected : tapToggles(m.entity_id, state) ? look === "on" : undefined;
    return html`<button
      class=${classMap({ marker: true, [look]: true, selected: index === this.selected, draft: !!m.draft })}
      style="left:${m.x}%;top:${m.y}%;--on:var(--state-${domain}-active-color, var(--state-active-color, #ffc107))"
      data-index=${index}
      title="${name}: ${value}"
      aria-label="${name}: ${value}"
      aria-pressed=${pressed ?? nothing}
      @click=${(e: MouseEvent) => this.#click(e, index)}
      @contextmenu=${(e: Event) => this.#menu(e, index)}
      @keydown=${(e: KeyboardEvent) => this.#key(e, index, m)}
      @focus=${(e: FocusEvent) => this.#focus(e, m)}
    >
      <span class="dot"><ha-icon .icon=${markerIcon(m, state, registry?.icon)}></ha-icon></span>
      <span class="label ${domain === "sensor" ? "value" : ""}"><span class="name">${name}</span>${domain === "sensor" ? html`<span>${value}</span>` : nothing}</span>
    </button>`;
  }

  render() {
    const { hass, plan } = this;
    if (!hass || !plan) return nothing;
    if (!plan.image || this.failed) return html`<div class="message" role="alert"><ha-icon icon="mdi:image-off-outline"></ha-icon>${tp(hass, plan.image ? "plan.image_failed" : "plan.no_image")}</div>`;
    const ratio = plan.width && plan.height ? plan.width / plan.height : (this.natural ?? 16 / 9);
    const button = (icon: string, label: string, factor: number, disabled: boolean) =>
      html`<button title=${label} aria-label=${label} ?disabled=${disabled} @click=${() => this.#set(zoomAt(this.#view, { x: 0.5, y: 0.5 }, factor))}><ha-icon .icon=${icon}></ha-icon></button>`;
    return html`<div
      class=${classMap({ view: true, zoomed: this.zoom > 1, names: this.zoom >= 2, editable: this.editable })}
      style="--ratio:${ratio}"
      @wheel=${this.#wheel}
      @touchmove=${this.#touchmove}
    >
      <div class="stage" role="group" aria-label=${plan.name} @pointerdown=${this.#down}>
        ${this.src ? html`<img alt="" draggable="false" src=${this.src} @load=${this.#imageLoad} @error=${this.#imageError} />` : nothing}
        ${plan.markers.map((m, i) => this.#renderMarker(m, i))}
        ${this.pin ? html`<span class="pin" style="left:${this.pin.x}%;top:${this.pin.y}%"><ha-icon icon="mdi:map-marker-plus"></ha-icon></span>` : nothing}
      </div>
    </div>
    <div class="zoom">
      ${button("mdi:plus", tp(hass, "plan.zoom_in"), 1.6, this.zoom >= MAX_ZOOM)}${button("mdi:minus", tp(hass, "plan.zoom_out"), 1 / 1.6, this.zoom === 1)}
    </div>`;
  }

  // Punkte liegen auf einem Foto: feste Farben mit Kontrast statt Theme-Farben des Hintergrunds
  static styles = css`
    :host { display: block; }
    /* nie höher als der Bildschirm: Breite aus Höhe × Seitenverhältnis */
    .view { position: relative; overflow: hidden; overflow: clip; aspect-ratio: var(--ratio); max-width: calc(80vh * var(--ratio)); margin: 0 auto;
      border-radius: 8px; background: var(--secondary-background-color, #e5e5e5); touch-action: pan-x pan-y;
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
    .view.zoomed { touch-action: none; cursor: grab; }
    .view.editable { cursor: crosshair; }
    .stage { position: absolute; }
    img { display: block; width: 100%; height: 100%; pointer-events: none; }
    button { font: inherit; border: 0; padding: 0; background: none; cursor: pointer; }
    .marker { position: absolute; z-index: 1; width: 44px; height: 44px; margin: -22px 0 0 -22px; display: grid; place-items: center; border-radius: 50%; }
    .editable .marker { touch-action: none; cursor: move; }
    .dot { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; border: 2px solid #fff; background: #616161; color: #fff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5); --mdc-icon-size: 20px; }
    .on .dot { background: var(--on); color: #141414; box-shadow: 0 0 0 5px color-mix(in srgb, var(--on) 40%, transparent), 0 0 20px 4px var(--on); }
    .unavailable .dot { border: 2px dashed #fff; background: rgba(66, 66, 66, 0.75); }
    .draft .dot { opacity: 0.6; }
    .marker:focus-visible, .zoom button:focus-visible { outline: 3px solid var(--primary-color, #009ac7); outline-offset: 0; }
    .marker.selected { z-index: 2; }
    .marker.selected .dot { border-color: var(--primary-color, #009ac7); box-shadow: 0 0 0 4px #fff, 0 0 0 7px var(--primary-color, #009ac7); }
    .label { position: absolute; top: 100%; margin-top: -2px; display: none; gap: 4px; padding: 0 6px; border-radius: 6px; background: rgba(0, 0, 0, 0.7); color: #fff;
      font-size: var(--ha-font-size-s, 12px); line-height: 18px; white-space: nowrap; pointer-events: none; }
    .name { display: none; }
    .names .name { display: inline; }
    .names .label, .label.value { display: flex; }
    .pin { position: absolute; z-index: 3; transform: translate(-50%, -100%); color: var(--error-color, #db4437); pointer-events: none; --mdc-icon-size: 36px;
      filter: drop-shadow(0 1px 2px #fff); }
    /* unter dem Bild, damit die Knöpfe keine Punkte verdecken */
    .zoom { display: flex; justify-content: end; }
    .zoom button { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; color: var(--secondary-text-color); }
    .zoom button:disabled { opacity: 0.4; cursor: default; }
    .message { display: flex; align-items: center; gap: 12px; min-height: 96px; padding: 12px; color: var(--secondary-text-color); font-size: var(--ha-font-size-m, 14px);
      border: 1px dashed var(--divider-color, #e0e0e0); border-radius: 8px; }
    .message ha-icon { flex: none; }
  `;
}

customElements.define("multisite-plan-view", PlanView);
