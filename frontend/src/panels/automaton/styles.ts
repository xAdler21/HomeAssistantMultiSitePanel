// Hülle wie Home Assistant (Theme-Variablen, hell/dunkel, Touch-Ziele ≥ 44 px); die Leinwand bleibt immer dunkel
// (Plan 8.6, Scrap Mechanic als Vorbild). React Flow rendert ins selbe Shadow DOM, darum stehen seine Stile hier.
import { css } from "lit";

export const styles = css`
  :host {
    display: block;
    color: var(--primary-text-color);
    background: var(--primary-background-color);
    font-family: var(--ha-font-family-body, Roboto, Noto, sans-serif);
    font-size: var(--ha-font-size-m, 14px);
    -webkit-tap-highlight-color: transparent;
    --msp-on: #3bd4ff;
    --msp-off: #4b515b;
    --msp-input: #2b8a3e;
    --msp-logic: #d9480f;
    --msp-memory: #6741d9;
    --msp-output: #1864ab;
    --msp-note: #f2d46b;
  }
  * {
    box-sizing: border-box;
  }
  /* eigene Hülle: Stile der Seite auf dem Host (display) sollen das Layout nicht brechen */
  .shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
  }
  header {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: var(--header-height, 56px);
    padding: 0 8px 0 16px;
    padding-top: env(safe-area-inset-top, 0px);
    background: var(--app-header-background-color, var(--primary-color));
    color: var(--app-header-text-color, var(--text-primary-color, #fff));
    border-bottom: var(--app-header-border-bottom, 1px solid var(--divider-color));
  }
  header.narrow,
  header.edit-head {
    padding-left: 4px;
  }
  h1 {
    margin: 0 8px 0 0;
    font-size: var(--ha-font-size-xl, 20px);
    font-weight: var(--ha-font-weight-normal, 400);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  h2 {
    margin: 16px 0 8px;
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 0 4px;
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
    font-weight: var(--ha-font-weight-medium, 500);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  h3 ha-icon {
    --mdc-icon-size: 18px;
  }
  h4 {
    margin: 16px 0 4px;
    font-size: var(--ha-font-size-m, 14px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  p {
    margin: 0 0 8px;
  }
  small {
    display: block;
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
  }
  .mono {
    font-family: var(--ha-font-family-code, monospace);
  }
  .grow {
    flex: 1 1 auto;
    min-width: 0;
  }
  .help {
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
  }
  .msg {
    display: block;
    margin: 2px 0 6px;
    font-size: var(--ha-font-size-s, 12px);
  }
  .msg.error {
    color: var(--error-color, #db4437);
  }
  .msg.warning {
    color: var(--warning-color, #ffa600);
  }
  .unsaved {
    display: inline-flex;
    align-items: center;
    font-size: var(--ha-font-size-s, 12px);
    color: var(--warning-color, #ffa600);
    white-space: nowrap;
  }
  .unsaved.error {
    color: var(--error-color, #db4437);
  }
  header .unsaved {
    color: inherit;
    opacity: 0.85;
  }

  /* Knöpfe und Eingaben */
  button,
  input,
  select,
  textarea {
    font: inherit;
    color: inherit;
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .icon-btn:hover:not(:disabled) {
    background: rgba(127, 127, 127, 0.16);
  }
  .icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .icon-btn.active {
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.2);
    color: var(--primary-color);
  }
  header .icon-btn.active {
    background: rgba(255, 255, 255, 0.22);
    color: inherit;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 16px;
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-border-radius-pill, 9999px);
    background: var(--card-background-color, #fff);
    color: var(--primary-color);
    font-weight: var(--ha-font-weight-medium, 500);
    cursor: pointer;
    white-space: nowrap;
  }
  .btn.primary {
    border-color: transparent;
    background: var(--primary-color);
    color: var(--text-primary-color, #fff);
  }
  header .btn.primary {
    background: var(--card-background-color, #fff);
    color: var(--primary-color);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .btn.danger {
    color: var(--error-color, #db4437);
  }
  input[type="text"],
  input[type="search"],
  input[type="number"],
  input[type="time"],
  input[type="datetime-local"],
  select,
  textarea {
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 1px solid var(--divider-color);
    border-radius: 8px;
    background: var(--card-background-color, #fff);
    color: var(--primary-text-color);
  }
  textarea {
    resize: vertical;
    font-family: var(--ha-font-family-code, monospace);
    font-size: var(--ha-font-size-s, 12px);
  }
  input:focus,
  select:focus,
  textarea:focus {
    outline: 2px solid var(--primary-color);
    outline-offset: -1px;
  }
  header input.name {
    flex: 1 1 auto;
    min-width: 120px;
    max-width: 420px;
    background: rgba(127, 127, 127, 0.14);
    border-color: transparent;
    color: inherit;
    font-size: var(--ha-font-size-l, 16px);
  }
  .switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex: none;
    width: 52px;
    height: 44px;
    cursor: pointer;
  }
  .switch input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .switch span {
    width: 36px;
    height: 14px;
    margin: 0 8px;
    border-radius: 7px;
    background: var(--switch-unchecked-track-color, #9e9e9e);
    position: relative;
    pointer-events: none;
  }
  .switch span::after {
    content: "";
    position: absolute;
    top: -3px;
    left: -4px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--switch-unchecked-button-color, #fafafa);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
    transition: transform 0.15s;
  }
  .switch input:checked + span {
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.5);
  }
  .switch input:checked + span::after {
    transform: translateX(20px);
    background: var(--primary-color);
  }
  .switch input:focus-visible + span {
    outline: 2px solid var(--primary-color);
    outline-offset: 4px;
  }
  /* Kopfzeile kann hell oder in Primärfarbe sein: Schalter in Textfarbe */
  header .switch input:checked + span::after {
    background: currentColor;
  }
  header .switch input:checked + span {
    background: color-mix(in srgb, currentColor 45%, transparent);
  }
  .with-label {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    white-space: nowrap;
  }

  /* Übersicht */
  .page {
    flex: 1;
    overflow: auto;
    padding: 16px 16px calc(24px + env(safe-area-inset-bottom, 0px));
  }
  .page > * {
    max-width: 960px;
    margin-left: auto;
    margin-right: auto;
  }
  .narrow .page,
  .page.narrow {
    padding: 8px 8px calc(16px + env(safe-area-inset-bottom, 0px));
  }
  .list {
    display: grid;
    gap: 1px;
    overflow: hidden;
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-card-border-radius, 12px);
    background: var(--divider-color);
  }
  .item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-right: 4px;
    background: var(--card-background-color, #fff);
  }
  .item-main {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 56px;
    padding: 8px 12px;
    border: none;
    background: none;
    text-align: start;
    cursor: pointer;
  }
  .item-main:hover {
    background: rgba(127, 127, 127, 0.08);
  }
  .item-main > div {
    min-width: 0;
  }
  .item-main b {
    display: block;
    font-weight: var(--ha-font-weight-medium, 500);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .item-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.14);
    color: var(--primary-color);
  }
  .item.disabled .item-icon {
    filter: grayscale(1);
    opacity: 0.6;
  }
  .status {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 6px;
    border-radius: 8px;
    background: rgba(127, 127, 127, 0.14);
  }
  .tag.error {
    background: rgba(var(--rgb-error-color, 219, 68, 55), 0.16);
    color: var(--error-color, #db4437);
  }
  .tag.warning {
    background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.18);
    color: var(--warning-color, #ffa600);
  }
  .tag.on {
    background: rgba(var(--rgb-success-color, 67, 160, 71), 0.16);
    color: var(--success-color, #43a047);
  }
  .searchbar {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .empty {
    padding: 24px 16px;
    color: var(--secondary-text-color);
    text-align: center;
  }
  .empty ha-icon {
    display: block;
    width: fit-content;
    margin: 0 auto 8px;
    --mdc-icon-size: 40px;
  }
  .card {
    padding: 16px;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    border-radius: var(--ha-card-border-radius, 12px);
    border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(0, 0, 0, 0.45);
  }
  .dialog {
    width: min(480px, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 16px;
    border-radius: var(--ha-dialog-border-radius, 24px);
    background: var(--card-background-color, #fff);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  }
  .dialog h2 {
    margin-top: 0;
  }
  .dialog .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 56px;
    padding: 8px;
    border: none;
    border-radius: 12px;
    background: none;
    text-align: start;
    cursor: pointer;
  }
  .choice:hover {
    background: rgba(127, 127, 127, 0.1);
  }
  .banner {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 16px;
    background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.16);
  }
  .toast {
    position: fixed;
    left: 50%;
    bottom: calc(16px + env(safe-area-inset-bottom, 0px));
    z-index: 20;
    transform: translateX(-50%);
    max-width: calc(100% - 32px);
    padding: 12px 16px;
    border-radius: 8px;
    background: #323232;
    color: #fff;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
  }
  .toast.error {
    background: var(--error-color, #db4437);
  }

  /* Editor */
  .toolbar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--divider-color);
    background: var(--card-background-color, #fff);
  }
  .toolbar select {
    width: auto;
    min-width: 140px;
  }
  .editor {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr) 340px;
    grid-template-rows: minmax(0, 1fr);
  }
  .editor.narrow {
    grid-template-columns: minmax(0, 1fr);
  }
  .palette,
  .side {
    min-height: 0;
    overflow: auto;
    background: var(--card-background-color, #fff);
  }
  .palette {
    padding: 8px;
    border-right: 1px solid var(--divider-color);
  }
  .palette h2 {
    margin: 4px 4px 0;
  }
  .palette > small {
    margin: 0 4px;
  }
  .pal {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 4px;
    border: none;
    border-radius: 8px;
    background: none;
    text-align: start;
    cursor: grab;
    touch-action: manipulation;
  }
  .pal:hover {
    background: rgba(127, 127, 127, 0.1);
  }
  .pal-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 6px;
    background: var(--cat);
    color: #fff;
    box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.25);
    --mdc-icon-size: 22px;
  }
  .input {
    --cat: var(--msp-input);
  }
  .logic {
    --cat: var(--msp-logic);
  }
  .memory {
    --cat: var(--msp-memory);
  }
  .output {
    --cat: var(--msp-output);
  }
  .note {
    --cat: var(--msp-note);
  }
  .canvas {
    position: relative;
    min-width: 0;
    min-height: 0;
    background: #15171b;
  }
  .side {
    display: flex;
    flex-direction: column;
    border-left: 1px solid var(--divider-color);
  }
  .tabs {
    flex: none;
    display: flex;
    border-bottom: 1px solid var(--divider-color);
  }
  .tab {
    flex: 1;
    min-height: 44px;
    padding: 0 8px;
    border: none;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--secondary-text-color);
    font-weight: var(--ha-font-weight-medium, 500);
    cursor: pointer;
  }
  .tab.active {
    border-bottom-color: var(--primary-color);
    color: var(--primary-color);
  }
  .badge {
    display: inline-block;
    min-width: 18px;
    margin-left: 4px;
    padding: 0 5px;
    border-radius: 9px;
    background: var(--error-color, #db4437);
    color: #fff;
    font-size: 11px;
    line-height: 18px;
  }
  .badge.warning {
    background: var(--warning-color, #ffa600);
  }
  .pane {
    flex: 1;
    overflow: auto;
    padding: 12px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  }
  .insp-head {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    margin-bottom: 12px;
  }
  .swatch {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 6px;
    background: var(--cat);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0 0 14px;
  }
  .label,
  .sublabel {
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .sublabel {
    margin-top: 6px;
  }
  .target {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-left: 8px;
    border-left: 2px solid var(--divider-color);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .row.wrap {
    flex-wrap: wrap;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .row > select,
  .row > input {
    flex: 1 1 120px;
    width: auto;
  }
  .row > input.short {
    flex: 0 0 90px;
  }
  .unit {
    color: var(--secondary-text-color);
  }
  .days {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .day {
    min-width: 44px;
    min-height: 44px;
    border: 1px solid var(--divider-color);
    border-radius: 22px;
    background: none;
    cursor: pointer;
  }
  .day.on {
    border-color: var(--primary-color);
    background: var(--primary-color);
    color: var(--text-primary-color, #fff);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    min-height: 32px;
    padding: 0 0 0 12px;
    border-radius: 16px;
    background: rgba(var(--rgb-primary-color, 0, 154, 199), 0.14);
    overflow-wrap: anywhere;
  }
  .chip small {
    display: inline;
  }
  .chip.unknown {
    background: rgba(var(--rgb-error-color, 219, 68, 55), 0.16);
    color: var(--error-color, #db4437);
  }
  .chip button {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    cursor: pointer;
    --mdc-icon-size: 18px;
  }
  .chip button::after {
    content: "";
    position: absolute;
    inset: -6px;
  }
  .picker {
    position: relative;
  }
  .options {
    position: absolute;
    z-index: 5;
    left: 0;
    right: 0;
    top: 100%;
    max-height: 280px;
    overflow: auto;
    border: 1px solid var(--divider-color);
    border-radius: 8px;
    background: var(--card-background-color, #fff);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  }
  .options button {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 4px 12px;
    border: none;
    background: none;
    text-align: start;
    cursor: pointer;
  }
  .options button:hover {
    background: rgba(127, 127, 127, 0.12);
  }
  .week {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--ha-font-size-s, 12px);
  }
  .week th,
  .week td {
    padding: 4px 6px;
    border-bottom: 1px solid var(--divider-color);
    text-align: start;
    vertical-align: top;
  }
  .week th {
    width: 1%;
    white-space: nowrap;
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .week td span {
    display: block;
  }
  .week tr.none td {
    color: var(--secondary-text-color);
    font-style: italic;
  }
  .issues,
  .log,
  .actions-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .issues li button {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 6px 0;
    border: none;
    border-bottom: 1px solid var(--divider-color);
    background: none;
    text-align: start;
    cursor: pointer;
  }
  .log li,
  .actions-list li {
    display: flex;
    gap: 8px;
    padding: 6px 0;
    border-bottom: 1px solid var(--divider-color);
    font-size: var(--ha-font-size-s, 12px);
  }
  .log time,
  .actions-list time {
    flex: none;
    color: var(--secondary-text-color);
    font-variant-numeric: tabular-nums;
  }
  .log li.error {
    color: var(--error-color, #db4437);
  }
  .actions-list li.future {
    opacity: 0.5;
  }
  .sim-controls {
    display: flex;
    align-items: center;
    gap: 2px;
    margin: 8px 0;
  }
  input[type="range"] {
    width: 100%;
    min-height: 44px;
    accent-color: var(--primary-color);
  }

  /* Leinwand (React Flow), immer dunkel */
  .flow-root,
  .flow {
    position: absolute;
    inset: 0;
  }
  .react-flow {
    background: #15171b;
    color: #e8eaed;
  }
  .block {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    width: 80px;
    height: 80px;
    border: 2px solid rgba(0, 0, 0, 0.45);
    border-radius: 10px;
    background: var(--cat, #555);
    color: #fff;
    box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.28), 0 2px 6px rgba(0, 0, 0, 0.5);
    transition: box-shadow 0.15s;
  }
  .block.on {
    box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.28), 0 0 0 2px var(--msp-on), 0 0 18px var(--msp-on);
  }
  .block.on .sym {
    color: #fff;
    text-shadow: 0 0 8px #fff;
  }
  .block.sel,
  .sticky.sel {
    outline: 3px solid #fff;
    outline-offset: 3px;
  }
  .block.warning {
    border-color: #ffb300;
  }
  .block.error {
    border-color: #ff5252;
    border-style: dashed;
  }
  .sym {
    font: 700 22px/1 var(--ha-font-family-code, monospace);
    color: rgba(255, 255, 255, 0.92);
    --mdc-icon-size: 40px;
  }
  .cap {
    max-width: 74px;
    overflow: hidden;
    font-size: 10px;
    line-height: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.9;
  }
  .sticky {
    width: 160px;
    min-height: 80px;
    padding: 8px;
    border-radius: 4px;
    background: var(--msp-note);
    color: #222;
    font-size: 12px;
    white-space: pre-wrap;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
  }
  .forced {
    position: absolute;
    top: -9px;
    right: -9px;
    min-width: 20px;
    border-radius: 10px;
    background: #ffd43b;
    color: #000;
    font: 700 12px/20px var(--ha-font-family-code, monospace);
    text-align: center;
  }
  .react-flow__handle {
    width: 16px;
    height: 16px;
    border: 3px solid #c9ced6;
    border-radius: 50%;
    background: #1b1e23;
  }
  .react-flow__handle::after {
    content: "";
    position: absolute;
    inset: -14px;
    border-radius: 50%;
  }
  .react-flow__handle.open {
    border-color: #ff5252;
    background: #5c1a1a;
  }
  .block.on .react-flow__handle-right {
    border-color: var(--msp-on);
    background: var(--msp-on);
  }
  .port-label {
    position: absolute;
    left: 12px;
    top: 50%;
    transform: translateY(-50%);
    font: 700 9px/1 var(--ha-font-family-code, monospace);
    color: #fff;
    pointer-events: none;
  }
  .wire {
    fill: none;
    stroke: var(--msp-off);
    stroke-width: 4;
  }
  .wire.on {
    stroke: var(--msp-on);
    filter: drop-shadow(0 0 4px var(--msp-on));
  }
  .wire.sel {
    stroke-width: 6;
    stroke-dasharray: 10 5;
  }
  .react-flow__connection-path {
    fill: none;
    stroke: #fff;
    stroke-width: 3;
  }
  .dim .block,
  .dim .sticky,
  .dim .wire {
    filter: grayscale(1);
    opacity: 0.55;
  }
  .react-flow__selection,
  .react-flow__nodesselection-rect {
    border: 1px dashed var(--msp-on);
    background: rgba(59, 212, 255, 0.08);
  }
  .react-flow__controls {
    border-radius: 8px;
    overflow: hidden;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  }
  .react-flow__controls-button {
    width: 44px;
    height: 44px;
    border: none;
    border-bottom: 1px solid #15171b;
    background: #2a2e35;
    color: #e8eaed;
  }
  .react-flow__controls-button svg {
    width: 16px;
    height: 16px;
    fill: currentColor;
  }
  .react-flow__attribution {
    background: rgba(21, 23, 27, 0.6);
  }
  .react-flow__attribution a {
    color: #8a9099;
  }
`;
