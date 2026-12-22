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
  .layout {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr);
    gap: 16px;
    align-items: start;
    max-width: 1440px;
    margin: 0 auto;
    padding: 16px;
  }
  .layout.with-phone {
    grid-template-columns: 220px minmax(0, 1fr) 360px;
  }
  /* wenig Platz: Navigation nur mit Symbolen */
  .layout.with-phone.tight {
    grid-template-columns: 52px minmax(0, 1fr) 320px;
  }
  .layout.roomy {
    max-width: none;
  }
  .layout.roomy.tight {
    grid-template-columns: 52px minmax(0, 1fr);
  }
  .tight .nav-item {
    position: relative;
    justify-content: center;
    padding: 0;
  }
  .tight .nav-item .grow {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .tight .nav-item .badge,
  .tight .nav-item ha-icon + .grow ~ ha-icon {
    position: absolute;
    top: 0;
    right: 0;
  }
  .layout.narrow {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 12px 8px 16px; /* unten polstert HA (ha-panel-custom) */
  }
  main,
  aside {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  aside {
    position: sticky;
    top: calc(var(--safe-area-inset-top, 0px) + var(--header-height, 56px) + 16px);
  }
  aside.drawer {
    position: fixed;
    z-index: 4;
    top: calc(var(--safe-area-inset-top, 0px) + var(--header-height, 56px));
    right: 0;
    bottom: 0;
    width: 340px;
    align-content: start;
    box-sizing: border-box;
    padding: 16px;
    background: var(--primary-background-color);
    border-inline-start: 1px solid var(--divider-color);
    box-shadow: -4px 0 16px rgba(0, 0, 0, 0.18);
  }
  nav {
    position: sticky;
    top: calc(var(--safe-area-inset-top, 0px) + var(--header-height, 56px) + 16px);
    display: grid;
    gap: 2px;
  }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: none;
    border-radius: var(--ha-border-radius-pill, 9999px);
    background: none;
    color: var(--primary-text-color);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .nav-item ha-icon {
    color: var(--secondary-text-color);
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
  .row.done {
    background: rgba(var(--rgb-success-color, 67, 160, 71), 0.08);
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
  .row select,
  .group-head select {
    flex: 0 1 220px;
    width: 220px;
  }
  .narrow .row.entity {
    flex-wrap: wrap;
    padding: 4px 0;
  }
  .narrow .row.entity select {
    flex: 1 1 100%;
    width: 100%;
  }
  .name small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small.warn {
    color: var(--warning-color, #ffa600);
  }
  .group {
    margin-top: 8px;
  }
  .group-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
    border-bottom: 1px solid var(--divider-color);
  }
  .group .row {
    padding-left: 16px;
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
