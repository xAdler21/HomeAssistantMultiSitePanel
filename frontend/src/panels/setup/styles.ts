// Aussehen wie Home Assistant (Theme-Variablen, hell und dunkel), Touch-Ziele mindestens 44 px.
import { css } from "lit";

export const styles = css`
  :host {
    display: block;
    min-height: 100%;
    color: var(--primary-text-color);
    font-family: var(--ha-font-family-body, Roboto, Noto, sans-serif);
    font-size: var(--ha-font-size-m, 14px);
    -webkit-tap-highlight-color: transparent;
  }
  * {
    box-sizing: border-box;
  }
  header {
    position: sticky;
    top: var(--safe-area-inset-top, 0px); /* HA polstert das Panel oben, beim Scrollen nicht unter die Statusleiste (iPhone) */
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: var(--header-height, 56px);
    padding: 0 8px 0 16px;
    background: var(--app-header-background-color, var(--primary-color));
    color: var(--app-header-text-color, var(--text-primary-color, #fff));
    border-bottom: var(--app-header-border-bottom, 1px solid var(--divider-color));
  }
  /* Streifen hinter der Statusleiste, sonst scheint dort der gescrollte Inhalt durch */
  header::before {
    content: "";
    position: absolute;
    inset: auto 0 100%;
    height: var(--safe-area-inset-top, 0px);
    background: inherit;
  }
  header.narrow {
    padding-left: 4px;
  }
  h1 {
    margin: 0 8px 0 0;
    font-size: var(--ha-font-size-xl, 20px);
    font-weight: var(--ha-font-weight-normal, 400);
    white-space: nowrap;
  }
  h2 {
    margin: 0 0 12px;
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 16px 0 4px;
    font-size: var(--ha-font-size-m, 14px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .grow {
    flex: 1 1 auto;
    min-width: 0;
  }
  .unsaved {
    display: inline-flex;
    align-items: center;
    font-size: var(--ha-font-size-s, 12px);
    color: var(--warning-color, #ffa600);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .unsaved.error {
    color: var(--error-color, #db4437);
  }
  /* Drei Spalten, die Vorschau rechts ist eingeklappt 0 breit: so gleiten alle Breiten ineinander über. */
  .layout {
    --nav: 236px;
    --phone: 344px;
    --aside: 0px;
    display: grid;
    grid-template-columns: var(--nav) minmax(0, 1fr) var(--aside);
    align-items: start;
    transition: grid-template-columns 0.35s cubic-bezier(0.2, 0, 0, 1);
    max-width: 1440px;
    margin: 0 auto;
    padding: 16px;
  }
  .layout.with-phone {
    --aside: calc(var(--phone) + 16px);
  }
  .layout.mini {
    --nav: 68px; /* nur Symbole */
  }
  .layout.tight {
    --phone: 304px;
  }
  .layout.drawer {
    --phone: 280px;
  }
  .layout.small {
    --phone: 240px;
  }
  .layout.small.with-phone {
    --nav: 0px;
  }
  .small.with-phone nav {
    visibility: hidden;
  }
  .layout.roomy {
    max-width: none;
  }
  .mini .nav-item .badge,
  .mini .nav-item ha-icon + .grow ~ ha-icon {
    position: absolute;
    top: 0;
    right: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .layout {
      transition: none;
    }
  }
  .layout.narrow > select {
    grid-column: 1 / -1;
  }
  .layout.narrow {
    grid-template-columns: minmax(0, 1fr) var(--aside);
    row-gap: 12px;
    padding: 12px 8px 16px; /* unten polstert HA (ha-panel-custom) */
  }
  main {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  aside,
  nav {
    position: sticky;
    top: calc(var(--safe-area-inset-top, 0px) + var(--header-height, 56px) + 16px);
    min-width: 0;
  }
  aside {
    overflow: hidden;
  }
  aside multisite-phone {
    width: var(--phone); /* bleibt gleich groß, während die Spalte aufgeht */
    margin-inline-start: 16px;
  }
  nav {
    display: grid;
    grid-template-columns: minmax(0, 1fr); /* sonst bleiben die Knöpfe so breit wie mit Text */
    gap: 2px;
    margin-inline-end: 16px;
    overflow: clip; /* hidden ließe sich beim Fokussieren zur Seite rollen */
  }
  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0 14px;
    white-space: nowrap;
    border: none;
    border-radius: var(--ha-border-radius-pill, 9999px);
    background: none;
    color: var(--primary-text-color);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .nav-item ha-icon {
    flex: none;
    color: var(--secondary-text-color);
  }
  .nav-item .grow {
    overflow: hidden;
    transition: opacity 0.2s;
  }
  .mini .nav-item .grow {
    opacity: 0;
  }
  .nav-item:hover {
    background: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.06);
  }
  .nav-item.active {
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.14);
    color: var(--primary-color);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .nav-item.active ha-icon {
    color: var(--primary-color);
  }
  .card {
    padding: 16px;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    border-radius: var(--ha-card-border-radius, 12px);
    border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
    box-shadow: var(--ha-card-box-shadow, none);
    min-width: 0;
  }
  .tabs {
    display: flex;
    gap: 4px;
    padding: 6px;
    border: 1px solid var(--divider-color);
    border-radius: 16px;
    background: var(--ha-card-background, var(--card-background-color, #fff));
  }
  .card .tabs {
    margin: 8px 0 12px;
  }
  .tabs button {
    --tab: var(--primary-color);
    flex: 1 1 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    min-height: 48px;
    border: 0;
    border-radius: 11px;
    background: none;
    color: var(--primary-text-color);
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .tabs button ha-icon {
    color: var(--tab);
  }
  .tabs button:hover {
    background: color-mix(in srgb, var(--tab) 14%, transparent);
  }
  .tabs button[aria-selected="true"],
  .tabs button[aria-selected="true"] ha-icon {
    color: #fff;
  }
  .tabs button[aria-selected="true"] {
    background: color-mix(in srgb, var(--tab) 72%, #000); /* dunkler: weiße Schrift bleibt lesbar */
  }
  .guide summary {
    display: flex;
    align-items: center;
    gap: 12px;
    cursor: pointer;
    list-style: none;
  }
  .guide summary::-webkit-details-marker {
    display: none;
  }
  .guide summary h2 {
    margin: 0;
  }
  .guide summary ha-icon {
    color: var(--primary-color);
  }
  .guide .turn {
    transition: transform 0.2s;
  }
  .guide[open] .turn {
    transform: rotate(180deg);
  }
  .guide > * {
    max-width: 760px;
  }
  .guide summary {
    max-width: none;
  }
  .guide .levels {
    display: grid;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .guide .levels li {
    display: flex;
    gap: 12px;
  }
  .guide .levels li:nth-child(2) { margin-inline-start: 24px; }
  .guide .levels li:nth-child(3) { margin-inline-start: 48px; }
  .guide .levels li:nth-child(4) { margin-inline-start: 72px; }
  .guide .levels.flat li {
    margin-inline-start: 0;
  }
  .guide .levels ha-icon {
    flex: none;
    color: var(--secondary-text-color);
  }
  .guide .levels span {
    display: block;
    color: var(--secondary-text-color);
  }
  .guide pre {
    margin: 0;
    padding: 12px 16px;
    overflow-x: auto;
    border-radius: var(--ha-border-radius-md, 8px);
    background: var(--secondary-background-color);
    font-family: inherit;
    line-height: 1.6;
  }
  .guide ol {
    display: grid;
    gap: 6px;
    margin: 0 0 8px;
    padding-inline-start: 20px;
  }
  .card-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }
  .card-head h2 {
    margin: 0;
  }
  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 12px auto 0;
    max-width: 1408px;
    padding: 8px 8px 8px 16px;
    border-radius: var(--ha-card-border-radius, 12px);
    background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.16);
  }
  .narrow-banner {
    margin: 8px 8px 0;
  }
  .grid2 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0 16px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0 0 16px;
    padding: 0;
    border: none;
    min-width: 0;
  }
  .label {
    padding: 0;
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .help,
  small {
    display: block;
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
  }
  .help {
    margin: 0 0 4px;
  }
  .msg {
    display: block;
    margin: 2px 0;
    font-size: var(--ha-font-size-s, 12px);
  }
  .msg.error {
    color: var(--error-color, #db4437);
  }
  .msg.warning {
    color: var(--warning-color, #ffa600);
  }
  .msg.ok {
    color: var(--success-color, #43a047);
  }
  input[type="text"],
  input[type="search"],
  select,
  textarea {
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 1px solid var(--outline-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
    border-radius: var(--ha-border-radius-md, 8px);
    background: var(--input-fill-color, var(--secondary-background-color));
    color: var(--primary-text-color);
    font: inherit;
    font-size: 16px; /* iOS zoomt bei kleinerer Schrift in Eingabefelder */
  }
  input[readonly] {
    border-style: dashed;
    background: none;
    color: var(--secondary-text-color);
  }
  textarea {
    font-family: var(--ha-font-family-code, monospace);
    font-size: 13px;
    resize: vertical;
  }
  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 1px;
  }
  .invalid input,
  .invalid select {
    border-color: var(--error-color, #db4437);
  }
  .with-icon {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  button {
    font: inherit;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 16px;
    border: none;
    border-radius: var(--ha-border-radius-pill, 9999px);
    background: none;
    color: var(--primary-color);
    font-weight: var(--ha-font-weight-medium, 500);
    white-space: nowrap;
    cursor: pointer;
  }
  a.btn {
    text-decoration: none;
  }
  .btn:not(.primary):hover:not(:disabled) {
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.1);
  }
  .btn.primary:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .btn.primary {
    background: var(--primary-color);
    color: var(--text-primary-color, #fff);
  }
  .btn.danger {
    color: var(--error-color, #db4437);
  }
  .btn ha-icon {
    --mdc-icon-size: 20px;
  }
  .icon-btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: inherit;
  }
  .icon-btn:hover:not(:disabled) {
    background: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.08);
  }
  .list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    border-bottom: 1px solid var(--divider-color);
  }
  .row:last-child {
    border-bottom: none;
  }
  .row.selected {
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.1);
    border-radius: var(--ha-border-radius-md, 8px);
  }
  .site-btn {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 52px;
    padding: 4px 8px;
    border: none;
    background: none;
    color: inherit;
    text-align: start;
  }
  .row ha-icon {
    flex: none;
    color: var(--secondary-text-color);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 4px 0;
    cursor: pointer;
  }
  .check input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--primary-color);
  }
  .check.draft {
    margin: -8px 0 8px;
  }
  /* Oben auswählen (Kacheln), darunter bearbeiten: eigene Karte mit farbigem Kopf */
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
    gap: 8px;
    margin: 4px 0 12px;
  }
  .narrow .choices {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .choice {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 48px;
    padding: 4px 12px;
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-border-radius-md, 8px);
    background: none;
    color: inherit;
    text-align: start;
    overflow-wrap: anywhere;
    hyphens: auto;
  }
  .choice ha-icon {
    flex: none;
    color: var(--secondary-text-color);
  }
  .choice:hover {
    background: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.05);
  }
  .choice[aria-pressed="true"] {
    border-color: var(--primary-color);
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.12);
    box-shadow: inset 0 0 0 1px var(--primary-color);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .choice[aria-pressed="true"] > ha-icon {
    color: var(--primary-color);
  }
  .choice small {
    font-weight: normal;
  }
  .choice .hint,
  .choice .badge {
    position: absolute;
    top: -8px;
    right: -4px;
  }
  .hint {
    padding: 0 8px;
    border-radius: 10px;
    background: var(--primary-color);
    color: var(--text-primary-color, #fff);
    font-size: var(--ha-font-size-s, 12px);
    line-height: 20px;
  }
  .card.edit {
    border-top: 4px solid var(--primary-color);
    scroll-margin-top: calc(var(--safe-area-inset-top, 0px) + var(--header-height, 56px) + 8px);
  }
  .edit-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin: -16px -16px 16px;
    padding: 12px 16px;
    border-radius: 8px 8px 0 0;
    border-bottom: 1px solid var(--divider-color);
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.08);
  }
  .edit-head > ha-icon {
    flex: none;
    color: var(--primary-color);
  }
  .edit-head h2 {
    margin: 0;
    font-size: var(--ha-font-size-xl, 20px);
    overflow-wrap: anywhere;
  }
  .badge {
    flex: none;
    min-width: 20px;
    padding: 0 6px;
    border-radius: 10px;
    background: var(--error-color, #db4437);
    color: #fff;
    font-size: var(--ha-font-size-s, 12px);
    line-height: 20px;
    text-align: center;
  }
  .badge.warning {
    background: var(--warning-color, #ffa600);
    color: #141414;
  }
  .create {
    display: flex;
    gap: 8px;
    margin: 12px 0 16px;
  }
  .field + .create {
    margin-top: -8px; /* gehört zum Feld darüber */
  }
  .create input {
    flex: 1 1 auto;
  }
  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
    padding: 8px 8px 8px 16px;
    border-radius: var(--ha-border-radius-md, 8px);
    background: rgba(var(--rgb-error-color, 219, 68, 55), 0.12);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-bottom: 12px;
  }
  textarea + .toolbar {
    margin-top: 8px;
  }
  .toolbar input[type="search"] {
    flex: 1 1 240px;
    width: auto;
  }
  .toolbar select {
    width: auto;
    max-width: 100%;
  }
  .row.entity,
  .row.part {
    padding: 4px 0;
  }
  .name {
    overflow-wrap: anywhere;
  }
  .value {
    flex: none;
    max-width: 40%;
    color: var(--secondary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row .btn {
    flex: none;
  }
  .narrow .row.entity .btn,
  .narrow .row.part .btn {
    width: 44px;
    padding: 0;
  }
  .narrow .row.entity .btn span,
  .narrow .row.part .btn span {
    display: none; /* nur das Symbol, der Name steht im aria-label */
  }
  .parts-of {
    margin-inline-start: 16px;
    padding-inline-start: 12px;
    border-inline-start: 2px solid var(--divider-color);
  }
  .turn.open ha-icon {
    transform: rotate(180deg);
  }
  .suggested {
    margin: 16px 0;
    padding: 4px 12px 8px;
    border-radius: var(--ha-border-radius-md, 8px);
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.08);
  }
  .suggested .card-head {
    flex-wrap: wrap;
    margin: 0;
  }
  .suggested h3 {
    margin: 8px 0;
  }
  .create select {
    flex: 0 1 200px;
    width: auto;
    min-width: 0;
  }
  .narrow .create:has(select) {
    flex-wrap: wrap;
  }
  .narrow .create:has(select) input {
    flex-basis: 100%;
  }
  .name small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--secondary-text-color);
  }
  .row.issue {
    flex-wrap: wrap; /* schmal: Knopf in die nächste Zeile statt aus dem Bild */
    padding: 4px 0;
  }
  .row.issue .name {
    flex: 1 1 200px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .row.issue .btn {
    margin-left: auto;
  }
  .issue.error ha-icon {
    color: var(--error-color, #db4437);
  }
  .issue.warning ha-icon {
    color: var(--warning-color, #ffa600);
  }
  .preview ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .preview li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    padding-left: 8px;
  }
  .preview li ha-icon,
  .preview h3 ha-icon {
    --mdc-icon-size: 20px;
    color: var(--secondary-text-color);
  }
  .pv-site {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--ha-font-size-l, 16px);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
  }
  .toast {
    position: fixed;
    left: 50%;
    bottom: calc(16px + env(safe-area-inset-bottom, 0px));
    z-index: 10;
    transform: translateX(-50%);
    max-width: min(560px, calc(100vw - 32px));
    padding: 12px 16px;
    border-radius: var(--ha-border-radius-md, 8px);
    background: var(--primary-text-color);
    color: var(--card-background-color, #fff);
    box-shadow: 0 2px 8px var(--shadow-color, rgba(0, 0, 0, 0.3));
  }
  .toast.error {
    background: var(--error-color, #db4437);
    color: #fff;
  }
`;
