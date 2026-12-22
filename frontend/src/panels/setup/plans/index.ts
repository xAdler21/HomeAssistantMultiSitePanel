// Bereich „Lagepläne“: Liste je Standort, Formular je Plan, Bild hochladen, Punkte auf dem Bild setzen und verschieben.
// Bild und Gesten kommen aus cards/plan/view.ts (dieselbe Ansicht wie die Karte), die Prüfung aus dem Rust-Kern.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { isPlaced, markerIcon, type Point } from "../../../cards/plan/model.ts";
import "../../../cards/plan/view.ts";
import type { MarkerEvent, MoveEvent, PlaceEvent } from "../../../cards/plan/view.ts";
import type { Issue } from "../../../shared/types.ts";
import { apiError, uploadImage, type Plan, type PlanMarker, type PlansConfig } from "../../../shared/ws.ts";
import { adoptStyles, checkbox, fieldAt } from "../energy/ui.ts";
import { createRow, issueBadge, messages, select, textInput, type Option } from "../form.ts";
import { iconInput } from "../icon-picker.ts";
import type { SectionModule, SetupPanel } from "../index.ts";
import { entityName, suggestId } from "../logic.ts";
import { findEntities, groupBySite, newPlan, patchMarker, patchPlan, planIssue } from "./logic.ts";
import { banners, edit, issues, plansDraft, ps, received } from "./state.ts";
import { tl, type PlansKey } from "./texts.ts";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MB = 1024 * 1024;
const RESULTS = 20;

const unnamed = (p: SetupPanel, plan: Plan) => plan.name || tl(p.hass, "setup.sites.unnamed");

export function renderPlans(p: SetupPanel) {
  adoptStyles(p);
  const s = ps(p);
  const h = p.hass;
  if (!s.hist) return html`<div class="card">${tl(h, "common.loading")}</div>`;
  const cfg = s.hist.present;
  const own = issues(p);
  const unplaced = own.filter((i) => !planIssue(cfg, i));
  const i = Math.min(s.plan, cfg.plans.length - 1);
  return html`
    ${banners(p)}
    ${unplaced.length ? html`<div class="card"><h2>${tl(h, "setup.issues")}</h2>${messages(unplaced)}</div>` : nothing}
    ${planList(p, cfg, own, i)} ${i >= 0 ? planForm(p, cfg, i, own.filter((x) => planIssue(cfg, x)?.plan === i)) : nothing}
  `;
}

/** Auswahl wechseln: Punkt, Suche und Rückfrage gehören zum alten Plan. */
function choose(p: SetupPanel, i: number): void {
  const s = ps(p);
  s.plan = i;
  s.marker = s.pick = undefined;
  p.confirm = null;
  p.requestUpdate();
}

function planList(p: SetupPanel, cfg: PlansConfig, own: Issue[], i: number) {
  const h = p.hass;
  const sites = p.draft.sites;
  const add = (name: string) => {
    const site = cfg.plans[i]?.site ?? sites[0]?.id ?? null;
    edit(p, { ...cfg, plans: [...cfg.plans, newPlan(suggestId(name, cfg.plans.map((x) => x.id)), name, site)] });
    choose(p, cfg.plans.length);
  };
  const info = (plan: Plan) =>
    [
      plan.floor && (h.floors[plan.floor]?.name ?? plan.floor),
      plan.image ? tl(h, `setup.plans.count.${plan.markers.length === 1 ? "one" : "other"}`, { n: plan.markers.length }) : tl(h, "setup.plans.no_image"),
      plan.draft && tl(h, "setup.sites.draft_badge"),
    ].filter(Boolean).join(" · ");
  return html`<section class="card">
    <h2>${tl(h, "setup.nav.plans")}</h2>
    <p class="help">${tl(h, "setup.plans.intro")}</p>
    ${cfg.plans.length ? nothing : html`<p class="help">${tl(h, "setup.plans.empty")}</p>`}
    ${groupBySite(cfg, sites.map((x) => x.id)).map(
      (g) => html`<div class="group">
        <h3>${g.site ? sites.find((x) => x.id === g.site)?.name || g.site : tl(h, "setup.plans.no_site")}</h3>
        <div class="list">
          ${g.plans.map(
            (k) => html`<div class="row ${k === i ? "selected" : ""}">
              <button class="site-btn" aria-pressed=${k === i ? "true" : "false"} @click=${() => choose(p, k)}>
                <ha-icon icon="mdi:map-outline"></ha-icon>
                <span class="grow">${unnamed(p, cfg.plans[k])}<small>${info(cfg.plans[k])}</small></span>
                ${issueBadge(p, own.filter((x) => planIssue(cfg, x)?.plan === k))}
              </button>
            </div>`,
          )}
        </div>
      </div>`,
    )}
    ${createRow(p, tl(h, "setup.plans.new"), add)}
  </section>`;
}

function planForm(p: SetupPanel, cfg: PlansConfig, i: number, own: Issue[]) {
  const h = p.hass;
  const s = ps(p);
  const plan = cfg.plans[i];
  const at = (field: string) => own.filter((x) => {
    const where = planIssue(cfg, x);
    return where?.marker === undefined && where?.field === field;
  });
  const rest = own.filter((x) => {
    const where = planIssue(cfg, x);
    return where?.marker === undefined && !["name", "site", "floor", "image"].includes(where?.field ?? "");
  });
  const set = (patch: Partial<Plan>, key?: string) => edit(p, patchPlan(cfg, i, patch), key);
  const otherIds = cfg.plans.filter((_, k) => k !== i).map((x) => x.id);
  const rename = (name: string) => {
    // ID folgt dem Namen, solange sie der Vorschlag ist, der Plan noch nicht gespeichert wurde und kein Upload auf sie wartet
    const auto = !s.upload && !s.saved?.plans.some((x) => x.id === plan.id) && plan.id === suggestId(plan.name, otherIds);
    set(auto ? { name, id: suggestId(name, otherIds) } : { name }, `plans[${i}].name`);
  };

  const site = p.draft.sites.find((x) => x.id === plan.site);
  const siteOptions: Option[] = [["", tl(h, "setup.none")], ...p.draft.sites.map((x): Option => [x.id, x.name || x.id])];
  if (plan.site && !site) siteOptions.push([plan.site, tl(h, "setup.plans.unknown", { id: plan.site })]);
  const floors = site?.mode === "direct" ? [] : (site?.floors ?? []);
  const floorName = (id: string) => h.floors[id]?.name ?? tl(h, "setup.missing", { id });
  const floorOptions: Option[] = [["", tl(h, "setup.none")], ...floors.map((f): Option => [f, floorName(f)])];
  if (plan.floor && !floors.includes(plan.floor)) floorOptions.push([plan.floor, floorName(plan.floor)]);
  const setSite = (id: string) => {
    const keep = plan.floor && p.draft.sites.find((x) => x.id === id)?.floors.includes(plan.floor);
    set({ site: id || null, floor: keep ? plan.floor : null });
  };

  const asking = p.confirm === `plan:${i}`;
  const remove = () => {
    edit(p, { ...cfg, plans: cfg.plans.filter((_, k) => k !== i) });
    choose(p, Math.max(0, i - 1));
  };

  return html`<section class="card">
    <div class="card-head">
      <ha-icon icon="mdi:map-outline"></ha-icon>
      <h2 class="grow">${unnamed(p, plan)}</h2>
      ${asking ? nothing : html`<button class="btn danger" @click=${() => (p.confirm = `plan:${i}`)}><ha-icon icon="mdi:delete-outline"></ha-icon>${tl(h, "setup.delete")}</button>`}
    </div>
    ${asking
      ? html`<div class="confirm" role="alert">
          <span class="grow">${tl(h, "setup.plans.delete_confirm", { name: plan.name || plan.id })}</span>
          <button class="btn danger" @click=${remove}>${tl(h, "setup.delete")}</button>
          <button class="btn" @click=${() => (p.confirm = null)}>${tl(h, "common.cancel")}</button>
        </div>`
      : nothing}
    ${messages(rest)}
    <div class="grid2">
      ${fieldAt(at("name"), tl(h, "setup.plans.name"), textInput(plan.name, rename))}
      ${fieldAt(at("site"), tl(h, "setup.plans.site"), select(siteOptions, plan.site ?? "", setSite))}
      ${fieldAt(at("floor"), tl(h, "setup.plans.floor"), select(floorOptions, plan.floor ?? "", (v) => set({ floor: v || null })), tl(h, "setup.plans.floor_help"))}
    </div>
    ${checkbox(!!plan.draft, (draft) => set({ draft: draft || undefined }), tl(h, "setup.sites.draft"), tl(h, "setup.plans.draft_help"))}
    ${imageField(p, plan, at("image"))}
    <h3>${tl(h, "setup.plans.markers")}</h3>
    ${plan.image ? html`<p class="help">${tl(h, "setup.plans.markers_help")}</p>` : html`<p class="help">${tl(h, "setup.plans.markers_need_image")}</p>`}
    ${markers(p, cfg, i, own)}
  </section>`;
}

// --- Bild -----------------------------------------------------------------------------------------

function imageField(p: SetupPanel, plan: Plan, own: Issue[]) {
  const h = p.hass;
  const s = ps(p);
  const running = s.upload?.id === plan.id ? s.upload : undefined;
  const error = s.uploadError?.id === plan.id ? s.uploadError.text : "";
  return html`<div class="field">
    <span class="label">${tl(h, "setup.plans.image")}</span>
    <span class="help">${tl(h, "setup.plans.image_help")}</span>
    ${running
      ? html`<label>${tl(h, "setup.plans.uploading", { percent: running.percent })}<progress max="100" .value=${running.percent} style="display: block; width: 100%"></progress></label>`
      : html`<label class="btn" style="justify-self: start; align-self: start">
          <ha-icon icon="mdi:image-plus"></ha-icon>${tl(h, plan.image ? "setup.plans.replace" : "setup.plans.upload")}
          <input
            class="visually-hidden"
            type="file"
            accept=${IMAGE_TYPES.join(",")}
            ?disabled=${!!s.upload}
            @change=${(e: Event) => {
              const input = e.target as HTMLInputElement;
              const file = input.files?.[0];
              input.value = ""; // dieselbe Datei noch einmal wählbar
              if (file) void upload(p, plan.id, file);
            }}
          />
        </label>`}
    ${error ? html`<span class="msg error" role="alert">${error}</span>` : nothing}${messages(own)}
  </div>`;
}

/** Bild samt Maßen wie angezeigt (EXIF-Drehung beachtet). Sehr große werden verkleinert, iPhones zeigen sie sonst nicht an. */
async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject({ code: "unreadable" });
      img.src = url;
    });
    const { naturalWidth: w, naturalHeight: h } = img;
    if (Math.max(w, h) <= 8192 && file.size <= 30 * MB) return { blob: file, width: w, height: h };
    // in Stufen, weil iOS nur kleinere Canvas erlaubt
    for (const max of [8192, 6144, 4096]) {
      const k = Math.min(1, max / Math.max(w, h));
      const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(w * k), height: Math.round(h * k) });
      const g = canvas.getContext("2d");
      if (!g) continue;
      g.fillStyle = "#fff"; // JPEG kennt keine Transparenz
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (blob && blob.size <= 40 * MB) return { blob, width: canvas.width, height: canvas.height };
    }
    throw { code: "too_large" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function upload(p: SetupPanel, id: string, file: File): Promise<void> {
  const s = ps(p);
  const h = p.hass;
  s.uploadError = undefined;
  s.upload = { id, percent: 0 };
  p.requestUpdate();
  try {
    if (!IMAGE_TYPES.includes(file.type)) throw { code: "unsupported_type" };
    const { blob, ...size } = await prepareImage(file);
    const { file: image } = await uploadImage(h, blob, (percent) => {
      s.upload = { id, percent };
      p.requestUpdate();
    });
    const cfg = s.hist!.present;
    const i = cfg.plans.findIndex((x) => x.id === id);
    if (i < 0) p.toast(tl(h, "setup.plans.upload_lost"), true);
    else edit(p, patchPlan(cfg, i, { image, ...size }));
  } catch (err) {
    const { code, message } = apiError(err);
    const known = ["unsupported_type", "too_large", "empty", "unreadable", "unauthorized", "network"].includes(code);
    s.uploadError = { id, text: tl(h, `setup.plans.upload.${known ? code : "error"}` as PlansKey, { message }) };
  } finally {
    s.upload = undefined;
    p.requestUpdate();
  }
}

// --- Punkte ---------------------------------------------------------------------------------------

function markers(p: SetupPanel, cfg: PlansConfig, i: number, own: Issue[]) {
  const h = p.hass;
  const s = ps(p);
  const plan = cfg.plans[i];
  const selected = s.marker !== undefined ? plan.markers[s.marker] : undefined;
  const select = (k: number | undefined) => {
    s.marker = k;
    s.pick = undefined;
    p.requestUpdate();
  };
  const openSearch = (pick: Point | "replace") => {
    s.pick = pick;
    s.q = "";
    if (pick !== "replace") s.marker = undefined;
    p.requestUpdate();
    void p.updateComplete.then(() => p.renderRoot.querySelector<HTMLElement>("[data-pick]")?.focus());
  };
  const place = (at: Point) => {
    if (selected && !isPlaced(selected)) edit(p, patchMarker(cfg, i, s.marker!, { ...at }));
    else openSearch(at);
  };
  const move = ({ index, x, y }: MoveEvent["detail"]) => {
    s.marker = index;
    s.pick = undefined;
    edit(p, patchMarker(cfg, i, index, { x, y }), `plans[${i}].markers[${index}].xy`);
  };
  const markerIssues = (k: number) => own.filter((x) => planIssue(cfg, x)?.marker === k);
  const icon = (m: PlanMarker) => markerIcon(m, h.states[m.entity_id], (h.entities[m.entity_id] as { icon?: string | null } | undefined)?.icon);

  return html`
    ${plan.image
      ? html`<multisite-plan-view
            editable
            .hass=${h}
            .plan=${plan}
            .selected=${s.marker}
            .pin=${typeof s.pick === "object" ? s.pick : undefined}
            @plan-place=${(e: PlaceEvent) => place(e.detail)}
            @plan-move=${(e: MoveEvent) => move(e.detail)}
            @plan-marker=${(e: MarkerEvent) => select(e.detail.index)}
          ></multisite-plan-view>
          <button class="btn" @click=${() => openSearch({ x: 50, y: 50 })}><ha-icon icon="mdi:map-marker-plus"></ha-icon>${tl(h, "setup.plans.marker_add")}</button>`
      : nothing}
    ${s.pick ? entitySearch(p, cfg, i) : nothing} ${selected ? markerForm(p, cfg, i, s.marker!, () => openSearch("replace")) : nothing}
    <div class="list">
      ${plan.markers.map(
        (m, k) => html`<div class="row ${k === s.marker ? "selected" : ""}">
          <button class="site-btn" aria-pressed=${k === s.marker ? "true" : "false"} @click=${() => select(k === s.marker ? undefined : k)}>
            <ha-icon .icon=${icon(m)}></ha-icon>
            <span class="grow name"
              >${m.name || entityName(h, m.entity_id)}<small
                >${[m.entity_id, h.states[m.entity_id] ? "" : tl(h, "setup.missing", { id: "" }).trim(), isPlaced(m) ? "" : tl(h, "setup.plans.unplaced"), m.draft ? tl(h, "setup.sites.draft_badge") : ""]
                  .filter(Boolean)
                  .join(" · ")}</small
              >${messages(markerIssues(k))}</span
            >
          </button>
        </div>`,
      )}
    </div>
  `;
}

function markerForm(p: SetupPanel, cfg: PlansConfig, i: number, k: number, change: () => void) {
  const h = p.hass;
  const s = ps(p);
  const m = cfg.plans[i].markers[k];
  const set = (patch: Partial<PlanMarker>, field?: string) => edit(p, patchMarker(cfg, i, k, patch), field && `plans[${i}].markers[${k}].${field}`);
  const remove = () => {
    s.marker = s.pick = undefined;
    edit(p, patchPlan(cfg, i, { markers: cfg.plans[i].markers.filter((_, j) => j !== k) }));
  };
  return html`<div class="sub">
    <div class="row">
      <span class="grow name"><span class="label">${tl(h, "setup.plans.entity")}</span><br />${entityName(h, m.entity_id)}<small>${m.entity_id}</small></span>
      <button class="btn" @click=${change}>${tl(h, "setup.plans.change")}</button>
    </div>
    ${isPlaced(m) ? nothing : html`<span class="msg warning">${tl(h, "setup.plans.unplaced_help")}</span>`}
    <div class="grid2" style="margin-top: 12px">
      ${fieldAt([], tl(h, "setup.plans.marker_name"), textInput(m.name, (name) => set({ name: name || null }, "name"), entityName(h, m.entity_id)), tl(h, "setup.plans.marker_name_help"))}
      ${fieldAt([], tl(h, "setup.plans.marker_icon"), iconInput(h, m.icon, "mdi:lamp", (icon) => set({ icon: icon || null })), tl(h, "setup.plans.marker_icon_help"))}
    </div>
    ${checkbox(!!m.draft, (draft) => set({ draft: draft || undefined }), tl(h, "setup.sites.draft"), tl(h, "setup.plans.marker_draft_help"))}
    <button class="btn danger" @click=${remove}><ha-icon icon="mdi:delete-outline"></ha-icon>${tl(h, "setup.plans.marker_delete")}</button>
  </div>`;
}

/** Suche über alle Entitäten; die Auswahl legt einen Punkt an oder ersetzt die Entität des gewählten. */
function entitySearch(p: SetupPanel, cfg: PlansConfig, i: number) {
  const h = p.hass;
  const s = ps(p);
  const count = Object.keys(h.states).length;
  if (s.items?.entities !== h.entities || s.items.count !== count) {
    const list = Object.keys(h.states).map((id) => ({ id, name: entityName(h, id) }));
    s.items = { entities: h.entities, count, list: list.sort((a, b) => a.name.localeCompare(b.name)) };
  }
  const found = findEntities(s.items.list, s.q);
  const close = () => {
    s.pick = undefined;
    p.requestUpdate();
  };
  const take = (entity_id: string) => {
    const pick = s.pick;
    s.pick = undefined;
    if (pick === "replace") return edit(p, patchMarker(cfg, i, s.marker!, { entity_id }));
    const list = cfg.plans[i].markers;
    s.marker = list.length;
    edit(p, patchPlan(cfg, i, { markers: [...list, { entity_id, x: pick!.x, y: pick!.y, name: null, icon: null }] }));
  };
  const title = tl(h, s.pick === "replace" ? "setup.plans.pick_replace" : "setup.plans.pick");
  return html`<div class="sub" role="group" aria-label=${title}>
    <div class="card-head"><strong class="grow">${title}</strong><button class="btn" @click=${close}>${tl(h, "common.cancel")}</button></div>
    <input
      type="search"
      data-pick
      data-local-undo
      .value=${live(s.q)}
      placeholder=${tl(h, "setup.plans.search")}
      aria-label=${tl(h, "setup.plans.search")}
      @input=${(e: Event) => ((s.q = (e.target as HTMLInputElement).value), p.requestUpdate())}
      @keydown=${(e: KeyboardEvent) => e.key === "Escape" && close()}
    />
    <div class="list">
      ${found.slice(0, RESULTS).map(
        ({ id, name }) => html`<div class="row">
          <button class="site-btn" @click=${() => take(id)}><ha-icon .icon=${markerIcon({ entity_id: id, icon: null }, h.states[id])}></ha-icon><span class="grow name">${name}<small>${id}</small></span></button>
        </div>`,
      )}
    </div>
    <p class="help">${found.length > RESULTS ? tl(h, "setup.assign.more", { n: found.length - RESULTS }) : found.length ? nothing : tl(h, "setup.assign.empty")}</p>
  </div>`;
}

export const plansSection: SectionModule = {
  icon: "mdi:map-outline",
  render: renderPlans,
  phone: (p) => {
    const plan = ps(p).hist?.present.plans[ps(p).plan];
    const site = p.draft.sites.find((s) => s.id === plan?.site);
    if (!site) return "start";
    return site.mode === "floors" && plan?.floor && site.floors.includes(plan.floor) ? `${site.id}-${plan.floor}` : site.id;
  },
  draft: plansDraft,
  received,
  errors: (p) => issues(p).filter((i) => i.level === "error").length,
};
