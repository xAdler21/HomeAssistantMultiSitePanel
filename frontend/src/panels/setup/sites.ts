// Bereich „Standorte“: Liste (anlegen, sortieren, löschen), Formular je Standort, Vorschau der aufgelösten Bereiche.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { Site } from "../../shared/types.ts";
import { createLabel, createRow, field, group, iconButton, issueBadge, labelOptions, messages, pickList, select, textInput, type PickItem } from "./form.ts";
import { renderGuide } from "./guide.ts";
import { iconInput } from "./icon-picker.ts";
import type { SetupPanel } from "./index.ts";
import { followSite, siteIndex, suggestId } from "./logic.ts";
import { tx } from "./texts.ts";

const current = (p: SetupPanel) => Math.min(p.site, p.draft.sites.length - 1);

export function renderSites(p: SetupPanel) {
  const h = p.hass;
  const sites = p.draft.sites;
  const i = current(p);
  const move = (k: number, d: number) => {
    const next = [...sites];
    [next[k], next[k + d]] = [next[k + d], next[k]];
    p.edit({ ...p.draft, sites: next });
    p.site = k + d;
  };
  const add = (name: string) => {
    const site = { ...p.defaults!.sites[0], name, id: suggestId(name, p.draft.sites.map((s) => s.id)) };
    p.edit({ ...p.draft, sites: [...p.draft.sites, site] });
    p.site = p.draft.sites.length - 1;
    p.confirm = null;
  };
  return html`
    ${renderGuide(p)}
    <section class="card">
      <h2>${tx(h, "setup.sites.list")}</h2>
      ${sites.length ? nothing : html`<p class="help">${tx(h, "setup.sites.empty")}</p>`}
      <div class="list">
        ${sites.map(
          (s, k) => html`<div class="row ${k === i ? "selected" : ""}">
            <button class="site-btn" aria-pressed=${k === i ? "true" : "false"} @click=${() => ((p.site = k), (p.confirm = null))}>
              <ha-icon .icon=${s.icon || "mdi:home"}></ha-icon>
              <span class="grow">${s.name || tx(h, "setup.sites.unnamed")}<small>${s.id}${s.draft ? ` · ${tx(h, "setup.sites.draft_badge")}` : ""}</small></span>
              ${issueBadge(p, p.issues.filter((x) => siteIndex(x.path) === k))}
            </button>
            ${iconButton("mdi:arrow-up", tx(h, "setup.up"), () => move(k, -1), k === 0)}
            ${iconButton("mdi:arrow-down", tx(h, "setup.down"), () => move(k, 1), k === sites.length - 1)}
          </div>`,
        )}
      </div>
      ${createRow(p, tx(h, "setup.sites.new"), add)}
    </section>
    ${i >= 0 ? siteForm(p, i) : nothing}
  `;
}

function siteForm(p: SetupPanel, i: number) {
  const h = p.hass;
  const site = p.draft.sites[i];
  const path = `sites[${i}]`;
  const direct = site.mode === "direct";
  const set = (patch: Partial<Site>, key?: string) => {
    // Beim Tippen kann die ID kurz die eines anderen Standorts sein; dessen Verweise nicht mitnehmen
    const follow = patch.id !== undefined && ![site.id, patch.id].some((id) => otherIds.includes(id));
    const dashboards = follow ? followSite(p.draft.dashboards, site.id, patch.id!) : p.draft.dashboards;
    p.edit({ ...p.draft, dashboards, sites: p.draft.sites.map((s, k) => (k === i ? { ...s, ...patch } : s)) }, key);
  };
  const others = p.draft.sites.filter((_, k) => k !== i);
  const otherIds = others.map((s) => s.id);
  // Energie, Lagepläne und Schaltpläne verweisen auf die ID. Ein neuer Standort mit derselben ID bleibt änderbar.
  const fixedId = !!p.saved?.sites.some((s) => s.id === site.id) && p.draft.sites.findIndex((s) => s.id === site.id) === i;
  const rename = (name: string) => {
    // ID folgt dem Namen, solange sie der Vorschlag ist und der Standort noch nicht gespeichert wurde (Adresse bleibt stabil)
    const auto = !p.saved?.sites.some((s) => s.id === site.id) && site.id === suggestId(site.name, otherIds);
    set(auto ? { name, id: suggestId(name, otherIds) } : { name }, `${path}.name`);
  };

  const taken = (owner: string | undefined) => (owner ? tx(h, "setup.sites.floor_taken", { site: owner }) : undefined);
  const floorOwner = new Map(others.filter((s) => s.mode !== "direct").flatMap((s) => s.floors.map((f) => [f, s.name || s.id] as const)));
  const floors: PickItem[] = Object.values(h.floors).map((f) => ({ id: f.floor_id, label: f.name, icon: f.icon, note: taken(floorOwner.get(f.floor_id)) }));
  const resolved = p.resolved();
  const areaOwner = new Map(others.flatMap((s) => (resolved[s.id]?.areas ?? []).map((a) => [a, s.name || s.id] as const)));
  const areas: PickItem[] = Object.values(h.areas)
    .filter((a) => direct || p.showAllAreas || !a.floor_id || site.areas.includes(a.area_id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((a) => ({
      id: a.area_id,
      label: a.name,
      icon: a.icon,
      note: [a.floor_id ? (h.floors[a.floor_id]?.name ?? a.floor_id) : "", taken(areaOwner.get(a.area_id)) ?? ""].filter(Boolean).join(" · ") || undefined,
    }));

  const newFloor = async (name: string) => {
    const floor = await h.callWS<{ floor_id: string }>({ type: "config/floor_registry/create", name });
    set({ floors: [...p.draft.sites[i].floors, floor.floor_id] });
  };
  const newArea = async (name: string) => {
    const area = await h.callWS<{ area_id: string }>({ type: "config/area_registry/create", name });
    set({ areas: [...p.draft.sites[i].areas, area.area_id] });
  };
  const remove = () => {
    const dashboards = otherIds.includes(site.id) ? p.draft.dashboards : followSite(p.draft.dashboards, site.id, null);
    p.edit({ ...p.draft, dashboards, sites: p.draft.sites.filter((_, k) => k !== i) });
    p.site = Math.max(0, i - 1);
    p.confirm = null;
  };
  const asking = p.confirm === `site:${i}`;

  return html`<section class="card">
    <div class="card-head">
      <ha-icon .icon=${site.icon || "mdi:home"}></ha-icon>
      <h2 class="grow">${site.name || tx(h, "setup.sites.unnamed")}</h2>
      ${asking ? nothing : html`<button class="btn danger" @click=${() => (p.confirm = `site:${i}`)}><ha-icon icon="mdi:delete-outline"></ha-icon>${tx(h, "setup.delete")}</button>`}
    </div>
    ${asking
      ? html`<div class="confirm" role="alert">
          <span class="grow">${tx(h, "setup.sites.delete_confirm", { name: site.name || site.id })}</span>
          <button class="btn danger" @click=${remove}>${tx(h, "setup.delete")}</button>
          <button class="btn" @click=${() => (p.confirm = null)}>${tx(h, "common.cancel")}</button>
        </div>`
      : nothing}
    ${messages(p.fieldIssues(path))}
    <div class="grid2">
      ${field(p, `${path}.name`, tx(h, "setup.sites.name"), textInput(site.name, rename))}
      ${field(
        p,
        `${path}.id`,
        tx(h, "setup.sites.id"),
        fixedId ? html`<input type="text" readonly .value=${live(site.id)} />` : textInput(site.id, (id) => set({ id }, `${path}.id`)),
        tx(h, fixedId ? "setup.sites.id_fixed" : "setup.sites.id_help"),
      )}
      ${field(
        p,
        `${path}.icon`,
        tx(h, "setup.sites.icon"),
        iconInput(h, site.icon, "mdi:home", (icon) => set({ icon })),
      )}
      ${field(p, `${path}.image`, tx(h, "setup.sites.image"), textInput(site.image, (image) => set({ image: image || null }, `${path}.image`)), tx(h, "setup.sites.image_help"))}
    </div>
    <label class="check draft"
      ><input type="checkbox" .checked=${live(!!site.draft)} @change=${(e: Event) => set({ draft: (e.target as HTMLInputElement).checked || undefined })} /><span class="grow"
        >${tx(h, "setup.sites.draft")}<small>${tx(h, "setup.sites.draft_help")}</small></span
      ></label
    >
    ${field(
      p,
      `${path}.mode`,
      tx(h, "setup.sites.mode"),
      select(
        [
          ["floors", tx(h, "setup.sites.mode_floors")],
          ["direct", tx(h, "setup.sites.mode_direct")],
        ],
        site.mode,
        (mode) => set({ mode: mode as Site["mode"] }),
      ),
    )}
    ${direct
      ? messages(p.fieldIssues(`${path}.floors`))
      : html`${group(p, `${path}.floors`, tx(h, "setup.sites.floors"), pickList(p, floors, site.floors, (v) => set({ floors: v })), tx(h, "setup.sites.floors_help"))}
        ${createRow(p, tx(h, "setup.sites.floor_new"), newFloor)}`}
    ${group(
      p,
      `${path}.areas`,
      tx(h, direct ? "setup.sites.areas_direct" : "setup.sites.areas_extra"),
      html`${direct
        ? nothing
        : html`<label class="check"
            ><input type="checkbox" .checked=${p.showAllAreas} @change=${(e: Event) => (p.showAllAreas = (e.target as HTMLInputElement).checked)} />${tx(
              h,
              "setup.sites.areas_all",
            )}</label
          >`}${pickList(p, areas, site.areas, (v) => set({ areas: v }))}`,
      tx(h, direct ? "setup.sites.areas_help_direct" : "setup.sites.areas_help"),
    )}
    ${createRow(p, tx(h, "setup.sites.area_new"), newArea)}
    ${direct ? nothing : field(p, `${path}.areas_title`, tx(h, "setup.sites.areas_title"), textInput(site.areas_title, (v) => set({ areas_title: v }, `${path}.areas_title`)))}
    ${field(
      p,
      `${path}.important_label`,
      tx(h, "setup.sites.important_label"),
      select(labelOptions(p, site.important_label, tx(h, "setup.sites.important_none")), site.important_label ?? "", (v) => set({ important_label: v || null })),
      tx(h, "setup.sites.important_label_help"),
    )}
    ${createRow(p, tx(h, "setup.label.new"), async (name) => set({ important_label: await createLabel(p, name) }))}
    ${group(
      p,
      `${path}.users`,
      tx(h, "setup.sites.users"),
      pickList(p, p.users.map((u) => ({ id: u.id, label: u.name })), site.users, (v) => set({ users: v }), false),
      tx(h, "setup.sites.users_help"),
    )}
  </section>`;
}

/** Rechts: Etagen und Bereiche des gewählten Standorts, wie der Kern sie auflöst (sites_resolve). */
export function renderPreview(p: SetupPanel) {
  const h = p.hass;
  const site = p.draft.sites[current(p)];
  const r = p.resolved()[site.id];
  const area = (id: string) => html`<li><ha-icon .icon=${h.areas[id]?.icon || "mdi:texture-box"}></ha-icon>${h.areas[id]?.name ?? id}</li>`;
  const list = (ids: string[]) => (ids.length ? html`<ul>${ids.map(area)}</ul>` : html`<p class="help">${tx(h, "setup.preview.floor_empty")}</p>`);
  return html`<section class="card preview">
    <h2>${tx(h, "setup.preview.title")}</h2>
    <div class="pv-site"><ha-icon .icon=${site.icon || "mdi:home"}></ha-icon><strong>${site.name || tx(h, "setup.sites.unnamed")}</strong></div>
    ${site.draft ? html`<span class="msg warning">${tx(h, "setup.sites.draft_help")}</span>` : nothing}
    ${r?.areas.length ? nothing : html`<p class="help">${tx(h, "setup.preview.empty")}</p>`}
    ${r?.floors.map(
      (f) => html`<h3><ha-icon .icon=${h.floors[f]?.icon || "mdi:floor-plan"}></ha-icon>${h.floors[f]?.name ?? f}</h3>
        ${list(r.areas.filter((a) => h.areas[a]?.floor_id === f))}`,
    )}
    ${r?.extra_areas.length
      ? html`<h3>${site.mode === "direct" ? tx(h, "setup.sites.areas_direct") : site.areas_title}</h3>
          ${list(r.extra_areas)}`
      : nothing}
  </section>`;
}
