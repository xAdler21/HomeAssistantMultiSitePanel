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
  .flow {
    width: 100%;
    height: auto;
    touch-action: manipulation;
  }
  .flow .node rect {
    fill: var(--ha-card-background, var(--card-background-color, #fff));
    stroke: var(--divider-color, #ccc);
    stroke-width: 1.5;
  }
  .flow .node {
    cursor: pointer;
  }
  .flow .node.selected rect {
    stroke: var(--primary-color);
    stroke-width: 3;
  }
  .flow .node.open rect,
  .flow .rest rect {
    stroke-dasharray: 6 4;
  }
  .flow .rest rect {
    fill: none;
    stroke: var(--divider-color, #ccc);
  }
  .flow text {
    fill: var(--primary-text-color);
    font-size: 14px;
  }
  .flow text.sub {
    fill: var(--secondary-text-color);
    font-size: 12px;
  }
  .flow path {
    fill: none;
    stroke: var(--secondary-text-color);
    stroke-width: 2;
    opacity: 0.6;
  }
  .flow path.rest {
    stroke-dasharray: 4 4;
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
