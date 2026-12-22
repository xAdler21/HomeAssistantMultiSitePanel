// custom:multisite-header-card: unsichtbar, setzt die Strategie neben die navbar-card. Am Handy blendet sie die
// Kopfleiste von HA aus, solange ihr View offen ist; der Streifen hinter Uhr und Akku bleibt abgedeckt.
// Dieselbe Breite wie bei navbar-card (desktop.min_width 768), ab dort steht die Kopfleiste wie gewohnt da.
const CSS = `@media (max-width: 767px) {
  :not(.edit-mode) > .header .toolbar { display: none; }
  :not(.edit-mode) > hui-view-container { --header-height: 0px; }
}`;

export class HeaderCard extends HTMLElement {
  #style?: HTMLStyleElement;

  setConfig(): void {
    this.style.display = "none";
  }

  getCardSize(): number {
    return 0;
  }

  getGridOptions() {
    return { columns: "full", rows: "auto" };
  }

  connectedCallback(): void {
    let root = this.getRootNode();
    while (root instanceof ShadowRoot && root.host.localName !== "hui-root") root = root.host.getRootNode();
    if (!(root instanceof ShadowRoot)) return; // andere Umgebung, z. B. die Kartenauswahl
    const hui = root;
    // fehlt navbar-card (z. B. deinstalliert, Dashboard aber fest gespeichert), bleibt die Kopfleiste da
    void customElements.whenDefined("navbar-card").then(() => {
      if (!this.isConnected || this.#style?.isConnected) return;
      this.#style = Object.assign(document.createElement("style"), { textContent: CSS });
      hui.append(this.#style);
    });
  }

  disconnectedCallback(): void {
    this.#style?.remove();
  }
}
