// Schlichte Formular-Bausteine (HA-Elemente wie ha-textfield sind in Panels nicht zuverlässig geladen).
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { Issue } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import type { SetupPanel } from "./index.ts";
import { entityName, type Label } from "./logic.ts";
import { tx, type SetupKey } from "./texts.ts";

export type Option = readonly [value: string, label: string];

export interface PickItem {
  id: string;
  label: string;
  icon?: string | null;
  note?: string;
}

const valueOf = (e: Event) => (e.target as HTMLInputElement).value;

export const messages = (issues: readonly Issue[]) => issues.map((i) => html`<span class="msg ${i.level}">${i.message}</span>`);

/** Marke in einer Liste: Zahl der Fehler, ohne Fehler die der Warnungen. */
export function issueBadge(p: SetupPanel, issues: readonly Issue[]) {
  const errors = issues.filter((i) => i.level === "error").length;
  const n = errors || issues.length;
  return n ? html`<span class="badge ${errors ? "" : "warning"}" title=${tx(p.hass, errors ? "setup.sites.errors" : "setup.sites.warnings", { n })}>${n}</span>` : nothing;
}

const invalid = (issues: readonly Issue[]) => (issues.some((i) => i.level === "error") ? "invalid" : "");

/** Einzelnes Eingabefeld mit Beschriftung, Hilfe und den Hinweisen der Prüfung für `path`. */
export function field(p: SetupPanel, path: string, label: string, control: TemplateResult, help?: string) {
  const issues = p.fieldIssues(path);
  return html`<label class="field ${invalid(issues)}"
    ><span class="label">${label}</span>${control}${help ? html`<span class="help">${help}</span>` : nothing}${messages(issues)}</label
  >`;
}

/** Gruppe mehrerer Eingaben (Listen zum Anhaken). */
export function group(p: SetupPanel, path: string, label: string, content: TemplateResult, help?: string) {
  const issues = p.fieldIssues(path);
  return html`<fieldset class="field ${invalid(issues)}">
    ${label ? html`<legend class="label">${label}</legend>` : nothing}${help ? html`<span class="help">${help}</span>` : nothing}${content}${messages(issues)}
  </fieldset>`;
}

export const textInput = (value: string | null | undefined, onInput: (value: string) => void, placeholder?: string) =>
  html`<input type="text" .value=${live(value ?? "")} placeholder=${placeholder ?? nothing} spellcheck="false" autocomplete="off" @input=${(e: Event) => onInput(valueOf(e))} />`;

export const select = (options: readonly Option[], current: string, onChange: (value: string) => void, label?: string) =>
  html`<select aria-label=${label ?? nothing} @change=${(e: Event) => onChange(valueOf(e))}>
    ${options.map(([v, l]) => html`<option value=${v} .selected=${live(v === current)}>${l}</option>`)}
  </select>`;

export const iconButton = (icon: string, label: string, onClick: () => void, disabled = false) =>
  html`<button class="icon-btn" title=${label} aria-label=${label} ?disabled=${disabled} @click=${onClick}><ha-icon .icon=${icon}></ha-icon></button>`;

/** Liste zum Anhaken; `ordered`: angehakte zuerst in ihrer Reihenfolge, mit Hoch/Runter. Unbekannte IDs bleiben sichtbar. */
export function pickList(p: SetupPanel, items: readonly PickItem[], selected: readonly string[], onChange: (next: string[]) => void, ordered = true, gone: SetupKey = "setup.missing") {
  const known = new Map(items.map((item) => [item.id, item]));
  const missing = selected.filter((id) => !known.has(id)).map((id): PickItem => ({ id, label: tx(p.hass, gone, { id }) }));
  const rows = ordered
    ? [...selected.map((id) => known.get(id) ?? missing.find((m) => m.id === id)!), ...items.filter((item) => !selected.includes(item.id))]
    : [...items, ...missing];
  const move = (k: number, d: number) => {
    const next = [...selected];
    [next[k], next[k + d]] = [next[k + d], next[k]];
    onChange(next);
  };
  const toggle = (id: string) => (e: Event) =>
    onChange((e.target as HTMLInputElement).checked ? [...selected, id] : selected.filter((s) => s !== id));
  return html`<div class="list">
    ${rows.map((item) => {
      const k = selected.indexOf(item.id);
      return html`<div class="row">
        <label class="check grow"
          ><input type="checkbox" .checked=${live(k >= 0)} @change=${toggle(item.id)} />${item.icon ? html`<ha-icon .icon=${item.icon}></ha-icon>` : nothing}<span class="grow"
            >${item.label}${item.note ? html`<small>${item.note}</small>` : nothing}</span
          ></label
        >
        ${ordered && k >= 0
          ? html`${iconButton("mdi:arrow-up", tx(p.hass, "setup.up"), () => move(k, -1), k === 0)}${iconButton("mdi:arrow-down", tx(p.hass, "setup.down"), () => move(k, 1), k === selected.length - 1)}`
          : nothing}
      </div>`;
    })}
  </div>`;
}

/** Eingabe + „Anlegen“ (neues Label, neue Etage, neuer Bereich, neuer Standort). */
export function createRow(p: SetupPanel, placeholder: string, create: (name: string) => Promise<unknown> | void) {
  const run = async (e: Event) => {
    const input = (e.currentTarget as HTMLElement).parentElement!.querySelector("input")!;
    const name = input.value.trim();
    if (!name) return input.focus();
    try {
      await create(name);
      input.value = "";
      p.toast(tx(p.hass, "setup.created", { name }));
    } catch (err) {
      p.toast(tx(p.hass, "setup.create_failed", { message: apiError(err).message }), true);
    }
  };
  return html`<div class="create">
    <input type="text" data-local-undo placeholder=${placeholder} aria-label=${placeholder} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && run(e)} />
    <button class="btn" @click=${run}><ha-icon icon="mdi:plus"></ha-icon>${tx(p.hass, "setup.create")}</button>
  </div>`;
}

/** Labels aus HA zur Auswahl; ein eingetragenes, aber fehlendes Label bleibt wählbar. */
export function labelOptions(p: SetupPanel, current: string | null, none: string): Option[] {
  const options: Option[] = [["", none], ...p.labels.map((l): Option => [l.label_id, l.name])];
  if (current && !p.labels.some((l) => l.label_id === current)) options.push([current, tx(p.hass, "setup.missing", { id: current })]);
  return options;
}

/** Legt ein Label in HA an (config/label_registry/create) und liefert seine ID. */
export async function createLabel(p: SetupPanel, name: string): Promise<string> {
  const label = await p.hass.callWS<Label>({ type: "config/label_registry/create", name });
  await p.loadLabels();
  return label.label_id;
}

/** Entitäten zur Auswahl, nach Namen sortiert; eine fehlende eingetragene bleibt sichtbar. */
export function entityOptions(p: SetupPanel, ids: readonly string[], current: string | null): Option[] {
  const options = ids.map((id): Option => [id, entityName(p.hass, id)]).sort((a, b) => a[1].localeCompare(b[1]));
  if (current && !ids.includes(current)) options.push([current, tx(p.hass, "setup.missing", { id: current })]);
  return [["", tx(p.hass, "setup.none")], ...options];
}
