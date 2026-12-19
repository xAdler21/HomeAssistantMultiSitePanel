// Bereich „Diagnose“: Hinweise zu den gespeicherten Standorten (multisite_panel/sites/diagnose).
import { html, nothing } from "lit";
import type { Issue } from "../../shared/types.ts";
import { apiError, diagnoseSites } from "../../shared/ws.ts";
import type { SetupPanel } from "./index.ts";
import { siteIndex } from "./logic.ts";
import { tx } from "./texts.ts";

export interface DiagnoseState {
  issues?: Issue[];
  loading: boolean;
  error?: string;
}

export const diagnoseState = (): DiagnoseState => ({ loading: false });

export async function loadDiagnose(p: SetupPanel): Promise<void> {
  const d = p.diag;
  d.loading = true;
  p.requestUpdate();
  try {
    d.issues = (await diagnoseSites(p.hass)).issues;
    d.error = undefined;
  } catch (err) {
    d.error = apiError(err).message;
  } finally {
    d.loading = false;
    p.requestUpdate();
  }
}

export function renderDiagnose(p: SetupPanel) {
  const h = p.hass;
  const d = p.diag;
  // Pfade zählen im gespeicherten Stand; der Entwurf kann anders sortiert sein, darum über die ID
  const target = (path: string) => {
    const k = siteIndex(path);
    const id = k === null ? undefined : p.saved?.sites[k]?.id;
    const index = p.draft.sites.findIndex((s) => s.id === id);
    return index >= 0 ? index : null;
  };
  return html`<section class="card">
    <div class="card-head">
      <p class="help grow">${tx(h, "setup.diagnose.intro")}</p>
      <button class="btn" ?disabled=${d.loading} @click=${() => loadDiagnose(p)}><ha-icon icon="mdi:refresh"></ha-icon>${tx(h, "setup.diagnose.refresh")}</button>
    </div>
    ${p.dirty ? html`<span class="msg warning">${tx(h, "setup.diagnose.dirty")}</span>` : nothing}
    ${d.error ? html`<span class="msg error">${d.error}</span>` : nothing}
    ${d.loading && !d.issues ? html`<p>${tx(h, "common.loading")}</p>` : nothing}
    ${d.issues?.length === 0 ? html`<p class="empty"><ha-icon icon="mdi:check-circle-outline"></ha-icon>${tx(h, "setup.diagnose.none")}</p>` : nothing}
    <div class="list">
      ${(d.issues ?? []).map((issue) => {
        const k = target(issue.path);
        return html`<div class="row issue ${issue.level}">
          <ha-icon .icon=${issue.level === "error" ? "mdi:alert-circle" : "mdi:alert"}></ha-icon>
          <span class="grow">${issue.message}<small>${tx(h, `setup.level.${issue.level}`)}${issue.path ? ` · ${issue.path}` : ""}</small></span>
          ${k === null ? nothing : html`<button class="btn" @click=${() => p.goto("sites", k)}>${tx(h, "setup.diagnose.goto")}</button>`}
        </div>`;
      })}
    </div>
  </section>`;
}
