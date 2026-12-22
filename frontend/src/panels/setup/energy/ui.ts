// Formular-Bausteine für Energie und Heizanlagen: wie form.ts, aber mit den Hinweisen des Energie-Entwurfs.
import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { Issue } from "../../../shared/types.ts";
import { entityOptions, messages, select } from "../form.ts";
import type { SetupPanel } from "../index.ts";

const invalid = (issues: readonly Issue[]) => (issues.some((i) => i.level === "error") ? "invalid" : "");

export function fieldAt(issues: readonly Issue[], label: string, control: TemplateResult, help?: string) {
  return html`<label class="field ${invalid(issues)}"
    ><span class="label">${label}</span>${control}${help ? html`<span class="help">${help}</span>` : nothing}${messages(issues)}</label
  >`;
}

export function groupAt(issues: readonly Issue[], label: string, content: unknown, help?: string) {
  return html`<fieldset class="field ${invalid(issues)}">
    <legend class="label">${label}</legend>${help ? html`<span class="help">${help}</span>` : nothing}${content}${messages(issues)}
  </fieldset>`;
}

/** Auswahl einer Entität aus `ids` (nach Namen sortiert, „keine“ zuerst, eine fehlende eingetragene bleibt). */
export const entitySelect = (p: SetupPanel, ids: readonly string[], current: string | null | undefined, onChange: (value: string) => void, label?: string) =>
  select(entityOptions(p, ids, current ?? null), current ?? "", onChange, label);

/** Eingabe, die erst beim Verlassen bzw. Enter übernommen wird (IDs: Kanten ziehen erst dann mit). */
export const commitInput = (value: string, onCommit: (value: string) => void, label?: string) =>
  html`<input
    type="text"
    .value=${live(value)}
    aria-label=${label ?? nothing}
    spellcheck="false"
    autocomplete="off"
    data-local-undo
    @change=${(e: Event) => onCommit((e.target as HTMLInputElement).value.trim())}
  />`;

export const checkbox = (checked: boolean, onChange: (checked: boolean) => void, label: string, help?: string) =>
  html`<label class="check"
    ><input type="checkbox" .checked=${live(checked)} @change=${(e: Event) => onChange((e.target as HTMLInputElement).checked)} /><span class="grow"
      >${label}${help ? html`<small>${help}</small>` : nothing}</span
    ></label
  >`;

/** Ergänzungen zu styles.ts für beide Bereiche */
export const extraStyles = css`
  .pill {
    flex: none;
    padding: 0 8px;
    border-radius: 10px;
    background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.2);
    font-size: var(--ha-font-size-s, 12px);
    line-height: 20px;
  }
  .children {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .sub {
    margin: 8px 0 16px;
    padding: 8px 12px 0;
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-border-radius-md, 8px);
  }
  .sub .card-head {
    margin-bottom: 4px;
  }
  .tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.07);
  }
  .tabs button {
    flex: 1 1 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
    border: 0;
    border-radius: 10px;
    background: none;
    color: var(--secondary-text-color);
    font: inherit;
    font-weight: var(--ha-font-weight-medium, 500);
    cursor: pointer;
    --mdc-icon-size: 20px;
  }
  .tabs button[aria-selected="true"] {
    background: var(--card-background-color, #fff);
    color: var(--primary-color);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  }
  .workspace {
    display: grid;
    gap: 16px;
    align-items: start;
    min-width: 0;
  }
  .workspace.beside {
    grid-template-columns: minmax(0, 1fr) 340px;
  }
  .beside .inspector {
    max-height: calc(100vh - var(--header-height, 56px) - 110px);
    overflow-y: auto;
  }
  ul.help {
    display: grid;
    gap: 8px;
    margin: 0;
    padding-inline-start: 18px;
  }
  .board {
    padding: 12px;
  }
  .parts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 12px;
  }
  .part {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: auto;
    min-height: 40px;
    padding: 0 12px;
    border: 1px solid var(--divider-color);
    border-radius: 20px;
    background: none;
    color: var(--primary-text-color);
    font: inherit;
    cursor: pointer;
    --mdc-icon-size: 18px;
  }
  .part ha-icon {
    color: var(--secondary-text-color);
  }
  .part:hover:not(:disabled) {
    border-color: var(--primary-color);
  }
  .part:disabled {
    opacity: 0.5;
    cursor: default;
  }
  select.part {
    max-width: 190px;
  }
  .canvas {
    position: relative;
    overflow: hidden;
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-border-radius-lg, 12px);
  }
  multisite-energy-board {
    height: clamp(360px, calc(100vh - var(--header-height, 56px) - 230px), 900px);
  }
  .canvas .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 32px;
    color: var(--secondary-text-color);
    text-align: center;
    pointer-events: none;
  }
  a.btn {
    text-decoration: none;
  }
`;

/** Hängt extraStyles einmal an das Panel (styles.ts gehört dem Panel). */
export function adoptStyles(p: SetupPanel): void {
  const root = p.renderRoot as ShadowRoot;
  const sheet = extraStyles.styleSheet;
  if (sheet && root.adoptedStyleSheets && !root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
}
