// Bereich „Diagnose“: alle Hinweise des Backends (multisite_panel/diagnose, nur Admins) mit Sprung zur Stelle.
import { html, nothing } from "lit";
import type { HomeAssistant, Issue } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import type { SetupPanel } from "./index.ts";
import { diagnoseTarget } from "./logic.ts";
import { tx } from "./texts.ts";

export interface DiagnoseState {
  issues?: Issue[];
  loading: boolean;
  error?: string;
}

export const diagnoseState = (): DiagnoseState => ({ loading: false });

// Fehlt in shared/ws.ts (Admin-Befehl aus docs/architektur.md 3)
const diagnoseAll = (hass: HomeAssistant) => hass.callWS<{ issues: Issue[] }>({ type: "multisite_panel/diagnose" });

export async function loadDiagnose(p: SetupPanel): Promise<void> {
  const d = p.diag;
  d.loading = true;
  p.requestUpdate();
  try {
    d.issues = (await diagnoseAll(p.hass)).issues;
    d.error = undefined;
  } catch (err) {
    d.error = apiError(err).message;
  } finally {
    d.loading = false;
    p.requestUpdate();
  }
}

function jump(p: SetupPanel, path: string) {
  const h = p.hass;
  const target = diagnoseTarget(path);
  if (!target) return nothing;
  const section = target.section;
  if (section === "automaton") {
    // HA fängt Klicks auf Links der eigenen Adresse ab und navigiert ohne Neuladen
    return html`<a class="btn" href="/automaton">${tx(h, "setup.diagnose.goto_section", { name: tx(h, "setup.diagnose.automaton") })}</a>`;
  }
  if (section !== "sites") {
    return html`<button class="btn" @click=${() => p.goto(section)}>${tx(h, "setup.diagnose.goto_section", { name: tx(h, `setup.nav.${section}`) })}</button>`;
  }
  // Pfade zählen im gespeicherten Stand; der Entwurf kann anders sortiert sein, darum über die ID
  const id = target.site === null ? undefined : p.saved?.sites[target.site]?.id;
  const k = p.draft.sites.findIndex((s) => s.id === id);
  return html`<button class="btn" @click=${() => p.goto("sites", k >= 0 ? k : undefined)}>${tx(h, k >= 0 ? "setup.diagnose.goto" : "setup.diagnose.goto_sites")}</button>`;
}

export function renderDiagnose(p: SetupPanel) {
  const h = p.hass;
  const d = p.diag;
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
      ${(d.issues ?? []).map(
        (issue) => html`<div class="row issue ${issue.level}">
          <ha-icon .icon=${issue.level === "error" ? "mdi:alert-circle" : "mdi:alert"}></ha-icon>
          <span class="grow name">${issue.message}<small>${tx(h, `setup.level.${issue.level}`)}${issue.path ? ` · ${issue.path}` : ""}</small></span>
          ${jump(p, issue.path)}
        </div>`,
      )}
    </div>
  </section>`;
}
