// Symbolauswahl mit Suche wie ha-icon-picker. Den lädt HA nur in seinen eigenen Editoren, darum hier ein eigener.
import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { HomeAssistant } from "../../shared/types.ts";
import { loadIcons, searchIcons, type Icon } from "./icons.ts";
import { tx } from "./texts.ts";

const SHOWN = 60;
/** vollständiger Name, auch aus eigenen Symbolsätzen (z. B. phu:lampe) */
const ICON = /^[a-z0-9_]+:[a-z0-9_-]+$/i;

class IconPicker extends LitElement {
  static properties = {
    hass: { attribute: false },
    value: {},
    placeholder: {},
    icons: { state: true },
    text: { state: true },
    active: { state: true },
  };
  declare hass: HomeAssistant;
  declare value: string;
  declare placeholder: string;
  declare icons: Icon[];
  /** Eingabe, solange die Liste offen ist; null: offen, noch nichts getippt */
  declare text: string | null | undefined;
  /** Treffer für Enter, -1: keiner */
  declare active: number;

  constructor() {
    super();
    this.value = this.placeholder = "";
    this.icons = [];
    this.active = -1;
  }

  #open = () => {
    if (this.text !== undefined) return;
    this.text = null;
    this.active = -1;
    // ohne Liste bleibt das Feld ein normales Textfeld
    loadIcons().then((icons) => (this.icons = icons), (err: unknown) => console.warn(err));
  };

  #pick(value: string) {
    if (value !== this.value) this.dispatchEvent(new CustomEvent("icon-changed", { detail: value }));
    this.text = undefined;
  }

  #input = (e: Event) => {
    this.text = (e.target as HTMLInputElement).value;
    this.active = this.text.trim() ? 0 : -1;
  };

  /** Verlassen: ein ganzer Name gilt, ein leeres Feld löscht, eine angefangene Suche verfällt. */
  #commit = () => {
    const text = this.text?.trim();
    const known = (icon: string) => ICON.test(icon) && (!icon.startsWith("mdi:") || !this.icons.length || this.icons.some((i) => `mdi:${i.name}` === icon));
    if (text === "" || (text && known(text))) this.#pick(text);
    this.text = undefined;
  };

  #key(e: KeyboardEvent, found: string[]) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      this.#open();
      this.active = Math.max(0, Math.min(found.length - 1, this.active + step));
      void this.updateComplete.then(() => this.renderRoot.querySelector(".active")?.scrollIntoView({ block: "nearest" }));
    } else if (e.key === "Enter" && this.text !== undefined) {
      e.preventDefault();
      if (found[this.active]) this.#pick(found[this.active]);
      else this.#commit();
    } else if (e.key.toLowerCase() === "s" && (e.ctrlKey || e.metaKey)) {
      this.#commit(); // das Panel speichert gleich danach
    } else if (e.key === "Escape" && this.text !== undefined) {
      e.stopPropagation();
      this.text = undefined;
    }
  }

  render() {
    const open = this.text !== undefined;
    const found = open ? searchIcons(this.icons, this.text ?? "").slice(0, SHOWN) : [];
    const shown = open && this.icons.length > 0;
    return html`<ha-icon class="current" .icon=${this.value || this.placeholder}></ha-icon>
      <input type="text" role="combobox" aria-expanded=${shown ? "true" : "false"} aria-controls="list" aria-autocomplete="list"
        aria-activedescendant=${shown && found[this.active] ? `o${this.active}` : nothing} aria-label=${tx(this.hass, "setup.icon.label")}
        .value=${live(this.text ?? this.value)} placeholder=${tx(this.hass, "setup.icon.search")} spellcheck="false" data-local-undo autocomplete="off" autocapitalize="none"
        @focus=${(e: Event) => { this.#open(); (e.target as HTMLInputElement).select(); }} @click=${this.#open} @input=${this.#input} @blur=${this.#commit}
        @keydown=${(e: KeyboardEvent) => this.#key(e, found)} />
      ${shown
        ? html`<div id="list" role="listbox" @mousedown=${(e: Event) => e.preventDefault()}>
            ${found.map(
              (icon, k) => html`<button type="button" role="option" id="o${k}" tabindex="-1" class=${k === this.active ? "active" : ""} aria-selected=${icon === this.value ? "true" : "false"}
                @click=${() => this.#pick(icon)}><ha-icon .icon=${icon}></ha-icon>${icon}</button>`,
            )}
            ${found.length === SHOWN || !found.length ? html`<p>${tx(this.hass, found.length ? "setup.icon.more" : "setup.icon.none")}</p>` : nothing}
          </div>`
        : nothing}`;
  }

  static styles = css`
    :host { position: relative; display: flex; align-items: center; gap: 8px; }
    .current { flex: none; }
    input { box-sizing: border-box; flex: 1; min-width: 0; min-height: 44px; padding: 8px 12px; font: inherit; font-size: 16px; color: var(--primary-text-color);
      border: 1px solid var(--outline-color, var(--divider-color, rgba(0, 0, 0, 0.12))); border-radius: var(--ha-border-radius-md, 8px);
      background: var(--input-fill-color, var(--secondary-background-color)); }
    input:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
    #list { position: absolute; z-index: 5; top: calc(100% + 4px); left: 0; right: 0; max-height: 300px; overflow-y: auto; padding: 4px;
      background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #e0e0e0); border-radius: var(--ha-border-radius-md, 8px);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24); }
    button { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 4px 12px; border: 0; border-radius: 6px; background: none;
      color: var(--primary-text-color); font: inherit; text-align: start; overflow-wrap: anywhere; cursor: pointer; }
    button ha-icon { flex: none; color: var(--secondary-text-color); }
    button.active, button:hover { background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.12); }
    button[aria-selected="true"] { color: var(--primary-color); }
    p { margin: 8px 12px; color: var(--secondary-text-color); font-size: 13px; }
  `;
}

customElements.define("multisite-icon-picker", IconPicker);

export const iconInput = (hass: HomeAssistant, value: string | null, placeholder: string, onChange: (icon: string) => void) =>
  html`<multisite-icon-picker .hass=${hass} .value=${value ?? ""} .placeholder=${placeholder} @icon-changed=${(e: CustomEvent<string>) => onChange(e.detail)}></multisite-icon-picker>`;
