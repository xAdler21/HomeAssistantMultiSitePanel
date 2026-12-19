// Ersatz für die HA-Elemente <ha-icon> und <ha-card> und das HA-Basis-Theme (nur für die lokale Vorschau).
// Werte aus dem HA-Frontend: src/resources/theme/{core,typography}.globals.ts und color/color.globals.ts.

type MdiPaths = Record<string, string>;
let mdi: Promise<MdiPaths> | undefined;
// Nicht gebündelt: esbuild lässt import() mit einer Variablen stehen
const MDI_URL = "https://cdn.jsdelivr.net/npm/@mdi/js@7.4.47/mdi.js";
const load = (url: string): Promise<MdiPaths> => import(url);
const PLACEHOLDER = "M4 4h16v16H4z";

// "mdi:lightbulb-outline" → "mdiLightbulbOutline"
const mdiName = (icon: string) =>
  "mdi" + icon.replace(/^mdi:/, "").split("-").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");

class HaIcon extends HTMLElement {
  static observedAttributes = ["icon"];
  #icon = "";

  get icon(): string {
    return this.#icon;
  }
  set icon(value: string) {
    this.#icon = value ?? "";
    void this.#draw();
  }

  attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
    this.icon = value ?? "";
  }

  connectedCallback(): void {
    void this.#draw();
  }

  async #draw(): Promise<void> {
    mdi ??= load(MDI_URL).catch((err: unknown) => {
      console.warn("MDI-Icons nicht geladen, es erscheinen Platzhalter.", err);
      return {} as MdiPaths;
    });
    const paths = await mdi;
    const d = paths[mdiName(this.#icon)] ?? paths.mdiHelpCircleOutline ?? PLACEHOLDER;
    this.innerHTML = `<svg viewBox="0 0 24 24" style="width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px);display:block;fill:currentColor"><path d="${d}"></path></svg>`;
  }
}

class HaCard extends HTMLElement {
  static observedAttributes = ["header"];
  #title = Object.assign(document.createElement("h1"), { hidden: true });

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      :host { display: block; position: relative; box-sizing: border-box; color: var(--primary-text-color);
        background: var(--ha-card-background, var(--card-background-color, white));
        border-radius: var(--ha-card-border-radius, var(--ha-border-radius-lg));
        border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
        box-shadow: var(--ha-card-box-shadow, none); }
      h1 { margin: 0; padding: 20px 16px 24px; font-size: var(--ha-font-size-2xl); font-weight: var(--ha-font-weight-normal); line-height: 1.2; }
      ::slotted(.card-content) { padding: 16px; }
    </style>`;
    root.append(this.#title, document.createElement("slot"));
  }

  get header(): string {
    return this.#title.textContent ?? "";
  }
  set header(value: string) {
    this.#title.textContent = value ?? "";
    this.#title.hidden = !value;
  }

  attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
    this.header = value ?? "";
  }
}

export function defineHaStubs(): void {
  if (!customElements.get("ha-icon")) customElements.define("ha-icon", HaIcon);
  if (!customElements.get("ha-card")) customElements.define("ha-card", HaCard);
}

const BASE = `
  --ha-border-radius-sm: 4px; --ha-border-radius-md: 8px; --ha-border-radius-lg: 12px; --ha-border-radius-xl: 16px; --ha-border-radius-pill: 9999px;
  --ha-space-1: 4px; --ha-space-2: 8px; --ha-space-3: 12px; --ha-space-4: 16px; --ha-space-5: 20px; --ha-space-6: 24px; --ha-space-8: 32px;
  --ha-font-family-body: Roboto, Noto, sans-serif; --ha-font-size-s: 12px; --ha-font-size-m: 14px; --ha-font-size-l: 16px;
  --ha-font-size-xl: 20px; --ha-font-size-2xl: 24px; --ha-font-weight-normal: 400; --ha-font-weight-medium: 500; --ha-font-weight-bold: 700;
  --ha-line-height-condensed: 1.2; --ha-line-height-normal: 1.6;
  --primary-color: #009ac7; --dark-primary-color: #0288d1; --light-primary-color: #b3e5fc; --accent-color: #ff9800;
  --text-primary-color: #ffffff; --rgb-primary-color: 0, 154, 199; --rgb-accent-color: 255, 152, 0;
  --error-color: #db4437; --warning-color: #ffa600; --success-color: #43a047; --info-color: #039be5;
  --rgb-error-color: 219, 68, 55; --rgb-warning-color: 255, 166, 0; --rgb-success-color: 67, 160, 71; --rgb-info-color: 3, 155, 229;
  --state-icon-color: #44739e;
  --red-color: #f44336; --pink-color: #e91e63; --purple-color: #926bc7; --indigo-color: #3f51b5; --blue-color: #2196f3;
  --light-blue-color: #03a9f4; --cyan-color: #00bcd4; --teal-color: #009688; --green-color: #4caf50; --light-green-color: #8bc34a;
  --lime-color: #cddc39; --yellow-color: #ffeb3b; --amber-color: #ffc107; --orange-color: #ff9800; --deep-orange-color: #ff6f22;
  --brown-color: #795548; --grey-color: #9e9e9e; --blue-grey-color: #607d8b; --black-color: #000000; --white-color: #ffffff;
  --state-active-color: var(--amber-color); --state-inactive-color: var(--grey-color);
  --state-light-active-color: var(--amber-color); --state-switch-active-color: var(--amber-color);
  --state-cover-active-color: var(--blue-color); --state-fan-active-color: var(--cyan-color);
  --state-climate-heat-color: var(--deep-orange-color); --state-lock-locked-color: var(--green-color); --state-lock-unlocked-color: var(--red-color);
  --energy-grid-consumption-color: #488fc2; --energy-grid-return-color: #8353d1; --energy-solar-color: #ff9800;
  --energy-non-fossil-color: #0f9d58; --energy-battery-out-color: #4db6ac; --energy-battery-in-color: #f06292;
  --energy-gas-color: #8e021b; --energy-heat-color: #e65100; --energy-water-color: #00bcd4;
  --sidebar-background-color: var(--card-background-color); --app-header-background-color: var(--sidebar-background-color);
  --app-header-text-color: var(--primary-text-color);
`;
const LIGHT = `
  --primary-background-color: #fafafa; --secondary-background-color: #e5e5e5; --card-background-color: #ffffff; --clear-background-color: #ffffff;
  --primary-text-color: #141414; --secondary-text-color: #5e5e5e; --disabled-text-color: #bdbdbd; --disabled-color: #bdbdbd;
  --divider-color: rgba(0, 0, 0, 0.12); --outline-color: rgba(0, 0, 0, 0.12); --shadow-color: rgba(0, 0, 0, 0.16);
  --rgb-primary-text-color: 33, 33, 33; --rgb-secondary-text-color: 114, 114, 114; --rgb-card-background-color: 255, 255, 255;
  --input-fill-color: rgb(245, 245, 245); --scrollbar-thumb-color: rgb(194, 194, 194); color-scheme: light;
`;
const DARK = `
  --primary-background-color: #111111; --secondary-background-color: #282828; --card-background-color: #1c1c1c; --clear-background-color: #111111;
  --primary-text-color: #e1e1e1; --secondary-text-color: #9b9b9b; --disabled-text-color: #6f6f6f; --disabled-color: #464646;
  --divider-color: rgba(225, 225, 225, 0.12); --outline-color: rgba(225, 225, 225, 0.12); --shadow-color: rgba(0, 0, 0, 0.48);
  --rgb-primary-text-color: 225, 225, 225; --rgb-secondary-text-color: 155, 155, 155; --rgb-card-background-color: 28, 28, 28;
  --input-fill-color: rgba(255, 255, 255, 0.05); --scrollbar-thumb-color: rgb(110, 110, 110); --energy-grid-return-color: #a280db; color-scheme: dark;
`;

/** HA-Basis-Theme auf html setzen (hell/dunkel wie hass.themes.darkMode). */
export function applyTheme(dark: boolean): void {
  const style = document.getElementById("ha-theme") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "ha-theme" }));
  style.textContent = `html { ${BASE} ${dark ? DARK : LIGHT} }
    body { margin: 0; background: var(--primary-background-color); color: var(--primary-text-color);
      font-family: var(--ha-font-family-body); font-size: var(--ha-font-size-m); -webkit-font-smoothing: antialiased; }`;
}
