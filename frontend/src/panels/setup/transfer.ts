// Bereich „Import/Export“: Export als YAML/JSON (Herunterladen, Kopieren), Import aus Text oder Datei (Export oder 0.4).
import { html, nothing } from "lit";
import type { Issue } from "../../shared/types.ts";
import { apiError, exportConfig, importConfig } from "../../shared/ws.ts";
import { messages, select } from "./form.ts";
import { syncAfterSave } from "./dashboards.ts";
import type { SetupPanel } from "./index.ts";
import { tx, type SetupKey } from "./texts.ts";

export interface TransferState {
  format: "yaml" | "json";
  exported: string;
  source: "export" | "v04";
  text: string;
  busy: boolean;
  /** Hinweise der letzten Import-Antwort */
  result?: Issue[];
}

export const transferState = (): TransferState => ({ format: "yaml", exported: "", source: "export", text: "", busy: false });

export function renderTransfer(p: SetupPanel) {
  const h = p.hass;
  const s = p.transfer;
  const update = (patch: Partial<TransferState>) => {
    Object.assign(s, patch);
    p.requestUpdate();
  };
  const run = async (job: () => Promise<Partial<TransferState>>, failed: SetupKey) => {
    update({ busy: true });
    try {
      update(await job());
    } catch (err) {
      p.toast(tx(h, failed, { message: apiError(err).message }), true);
    } finally {
      update({ busy: false });
    }
  };
  const doExport = () => run(async () => ({ exported: (await exportConfig(h, s.format)).text }), "setup.transfer.export_failed");
  const doImport = () => {
    p.confirm = null;
    return run(async () => {
      const old = p.saved!;
      const { issues } = await importConfig(h, s.text, s.source);
      void syncAfterSave(p, old, p.saved!); // der neue Stand kommt über das Abo, vor der Antwort
      p.toast(tx(h, "setup.transfer.done"));
      return { result: issues };
    }, "setup.transfer.failed");
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([s.exported], { type: s.format === "json" ? "application/json" : "application/yaml" }));
    a.download = `multisite_panel.${s.format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const copy = async (e: Event) => {
    const area = (e.currentTarget as HTMLElement).closest("section")!.querySelector("textarea")!;
    try {
      await navigator.clipboard.writeText(s.exported);
    } catch {
      // ohne HTTPS gibt es keine Clipboard-API (HA im lokalen Netz)
      area.select();
      document.execCommand("copy");
    }
    p.toast(tx(h, "setup.transfer.copied"));
  };
  const loadFile = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) update({ text: await file.text(), result: undefined });
  };

  return html`
    <section class="card">
      <h2>${tx(h, "setup.transfer.export")}</h2>
      <p class="help">${tx(h, "setup.transfer.export_help")}</p>
      <div class="toolbar">
        ${select(
          [
            ["yaml", "YAML"],
            ["json", "JSON"],
          ],
          s.format,
          (format) => update({ format: format as TransferState["format"], exported: "" }),
          tx(h, "setup.transfer.format"),
        )}
        <button class="btn primary" ?disabled=${s.busy} @click=${doExport}><ha-icon icon="mdi:export"></ha-icon>${tx(h, "setup.transfer.run_export")}</button>
      </div>
      ${s.exported
        ? html`<textarea readonly rows="10" .value=${s.exported} aria-label=${tx(h, "setup.transfer.export")}></textarea>
            <div class="toolbar">
              <button class="btn" @click=${download}><ha-icon icon="mdi:download"></ha-icon>${tx(h, "setup.transfer.download")}</button>
              <button class="btn" @click=${copy}><ha-icon icon="mdi:content-copy"></ha-icon>${tx(h, "setup.transfer.copy")}</button>
            </div>`
        : nothing}
    </section>
    <section class="card">
      <h2>${tx(h, "setup.transfer.import")}</h2>
      <p class="help">${tx(h, "setup.transfer.import_help")}</p>
      <label class="field"
        ><span class="label">${tx(h, "setup.transfer.source")}</span>${select(
          [
            ["export", tx(h, "setup.transfer.source_export")],
            ["v04", tx(h, "setup.transfer.source_v04")],
          ],
          s.source,
          (source) => update({ source: source as TransferState["source"] }),
        )}</label
      >
      <label class="field"
        ><span class="label">${tx(h, "setup.transfer.text")}</span
        ><textarea rows="10" spellcheck="false" .value=${s.text} @input=${(e: Event) => update({ text: (e.target as HTMLTextAreaElement).value, result: undefined })}></textarea
      ></label>
      <div class="toolbar">
        <label class="btn"
          ><ha-icon icon="mdi:file-upload-outline"></ha-icon>${tx(h, "setup.transfer.file")}<input
            class="visually-hidden"
            type="file"
            accept=".yaml,.yml,.json,.config,text/*,application/json"
            @change=${loadFile}
        /></label>
        ${p.confirm === "import"
          ? html`<span class="grow msg warning">${tx(h, "setup.transfer.confirm")}</span>
              <button class="btn danger" ?disabled=${s.busy} @click=${doImport}>${tx(h, "setup.transfer.run_import")}</button>
              <button class="btn" @click=${() => (p.confirm = null)}>${tx(h, "common.cancel")}</button>`
          : html`<button class="btn primary" ?disabled=${!s.text.trim() || s.busy} @click=${() => (p.confirm = "import")}>
              <ha-icon icon="mdi:import"></ha-icon>${tx(h, "setup.transfer.run_import")}
            </button>`}
      </div>
      ${s.result
        ? html`<span class="msg ${s.result.length ? "warning" : "ok"}">${tx(h, s.result.length ? "setup.transfer.done_issues" : "setup.transfer.done")}</span>${messages(s.result)}`
        : nothing}
    </section>
  `;
}
