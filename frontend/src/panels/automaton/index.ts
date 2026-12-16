import { LitElement, css, html } from "lit";
import { loadCore } from "../../shared/core.ts";

class Panel extends LitElement {
  static properties = { version: { state: true } };
  declare version: string;

  constructor() {
    super();
    this.version = "";
  }

  connectedCallback(): void {
    super.connectedCallback();
    void loadCore().then((core) => (this.version = core.version()));
  }

  render() {
    return html`<h1>Automaton</h1><p>Im Aufbau. Rust-Kern ${this.version || "lädt …"}</p>`;
  }

  static styles = css`
    :host { display: block; padding: 16px; color: var(--primary-text-color); }
  `;
}

customElements.define("multisite-automaton-panel", Panel);
