// Hülle des Whiteboards: lädt die Zeichenfläche (React Flow) nach und bringt ihr Aussehen aus dem HA-Theme mit.
import { LitElement, css, html } from "lit";
import type { BoardHandle, BoardView } from "./board-canvas.tsx";

export class EnergyBoard extends LitElement {
  static properties = { view: { attribute: false } };
  declare view: BoardView;
  #handle?: BoardHandle;

  connectedCallback(): void {
    super.connectedCallback();
    void Promise.all([import("./board-canvas.tsx"), this.updateComplete]).then(([{ mountBoard }]) => {
      if (this.isConnected) this.#handle ??= mountBoard(this.renderRoot.querySelector("div")!, this.view);
    });
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#handle?.unmount();
    this.#handle = undefined;
  }

  updated(): void {
    this.#handle?.update(this.view);
  }

  center = () => this.#handle?.center() ?? { x: 0, y: 0 };

  render() {
    return html`<div></div>`;
  }

  static styles = css`
    :host { display: block; position: relative; overflow: hidden; }
    * { box-sizing: border-box; }
    .flow-root, .flow { position: absolute; inset: 0; }
    .react-flow { background: var(--primary-background-color, #fafafa); color: var(--primary-text-color); font-family: inherit; }
    .react-flow__background { background: none; } /* sonst nach dem Hell/Dunkel des Rechners statt des Themes */
    .box, .frame { width: 100%; height: 100%; border: 2px solid var(--divider-color, #e0e0e0); cursor: grab; }
    .box { display: flex; align-items: center; gap: 8px; padding: 0 12px 0 10px; border-radius: 12px;
      background: var(--card-background-color, #fff); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }
    .box.open { border-style: dashed; }
    .box.off { background: color-mix(in srgb, var(--card-background-color, #fff) 60%, var(--primary-background-color, #fafafa)); box-shadow: none; }
    .off.box:not(.sel), .off.frame:not(.sel) { filter: grayscale(1); opacity: 0.5; }
    .off.sel > * { filter: grayscale(1); opacity: 0.5; }
    .eye { flex: none; margin-inline-start: auto; color: var(--secondary-text-color); --mdc-icon-size: 16px; }
    .icon { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; color: var(--c);
      background: color-mix(in srgb, var(--c) 16%, transparent); --mdc-icon-size: 18px; }
    .text { min-width: 0; display: grid; }
    .name, .caption { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .name { font-size: 14px; font-weight: var(--ha-font-weight-medium, 500); line-height: 18px; }
    .box .name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; overflow-wrap: anywhere; font-size: 13px; line-height: 16px; }
    .caption { font-size: 12px; line-height: 16px; color: var(--secondary-text-color); }
    .frame { display: flex; align-items: baseline; gap: 8px; padding: 8px 16px; border-radius: 16px; border-color: var(--c);
      background: color-mix(in srgb, var(--c) 8%, transparent); }
    .frame .name { flex: 0 1 auto; }
    .warning { border-color: var(--warning-color, #ffa600); }
    .error { border-color: var(--error-color, #db4437); }
    .sel { border-color: var(--primary-color); outline: 3px solid color-mix(in srgb, var(--primary-color) 30%, transparent); }
    .react-flow__handle { width: 14px; height: 14px; border: 3px solid var(--card-background-color, #fff); border-radius: 50%;
      background: var(--c); box-shadow: 0 0 0 1.5px var(--c); }
    .react-flow__handle::after { content: ""; position: absolute; inset: -15px; border-radius: 50%; }
    .react-flow__handle.connectingto, .react-flow__handle:hover { background: var(--primary-color); box-shadow: 0 0 0 3px var(--primary-color); }
    .wire { stroke: var(--c); stroke-width: 2.5; stroke-opacity: 0.6; }
    .wire.off { stroke: var(--secondary-text-color); stroke-opacity: 0.25; }
    .wire.sel { stroke: var(--primary-color); stroke-opacity: 1; stroke-width: 3.5; }
    .react-flow__edge { outline: none; } /* gewählt = kräftige Linie mit × */
    .cut { cursor: pointer; pointer-events: all; }
    .cut circle { fill: var(--error-color, #db4437); }
    .cut .hit { fill: transparent; }
    .cut path { stroke: #fff; stroke-width: 2.5; stroke-linecap: round; }
    .react-flow__connection-path { stroke: var(--primary-color); stroke-width: 3; }
    .react-flow__selection, .react-flow__nodesselection-rect { border: 1px dashed var(--primary-color); background: color-mix(in srgb, var(--primary-color) 8%, transparent); }
    .react-flow__controls { border-radius: 10px; overflow: hidden; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25); }
    .react-flow__controls-button { width: 40px; height: 40px; border: 0; border-bottom: 1px solid var(--divider-color); background: var(--card-background-color, #fff); color: var(--primary-text-color); }
    .react-flow__controls-button svg { width: 14px; height: 14px; fill: currentColor; }
    .react-flow__attribution { background: none; opacity: 0.5; }
    .react-flow__attribution a { color: var(--secondary-text-color); }
  `;
}

customElements.define("multisite-energy-board", EnergyBoard);
