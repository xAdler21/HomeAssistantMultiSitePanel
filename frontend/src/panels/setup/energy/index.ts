// Bereich „Energie“: Topologie-Editor (Format docs/energie.md). Knotenliste nach Medium, Formular je Knoten,
// Eltern-Kanten, rechts die Vorschau des Flussbilds. Prüfung beim Tippen über den Rust-Kern (energy_diagnose).
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { EnergyConfig, EnergyNode, Issue, Medium } from "../../../shared/types.ts";
import { createRow, messages, pickList, select, textInput, type Option, type PickItem } from "../form.ts";
import type { SectionModule, SetupPanel } from "../index.ts";
import { suggestId } from "../logic.ts";
import {
  childrenOf, isHeatingIssue, KIND_ICONS, KINDS, MEASUREMENTS, MEDIA, MEDIUM_ICONS, newNode, nodeIssue, parentsOf, removeNode, renameNode, sensorMatches, setParents,
  type SensorKey,
} from "./logic.ts";
import { renderFlowPreview } from "./preview.ts";
import { banners, edit, energyDraft, es, issues, received } from "./state.ts";
import { te } from "./texts.ts";
import { adoptStyles, checkbox, commitInput, entitySelect, fieldAt, groupAt } from "./ui.ts";

export const kindLabel = (p: SetupPanel, kind: string) => te(p.hass, `setup.energy.kind.${kind}`);
export const mediumLabel = (p: SetupPanel, medium: string) => te(p.hass, `setup.energy.medium.${medium}`);

/** Gewählter Knoten (Index), begrenzt auf die Liste; -1 ohne Knoten */
export const currentNode = (p: SetupPanel, cfg: EnergyConfig) => Math.min(es(p).node, cfg.nodes.length - 1);

export function renderEnergy(p: SetupPanel) {
  adoptStyles(p);
  const s = es(p);
  const h = p.hass;
  if (!s.hist) return html`<div class="card">${te(h, "common.loading")}</div>`;
  const cfg = s.hist.present;
  const own = issues(p).filter((i) => !isHeatingIssue(i));
  const unplaced = own.filter((i) => !nodeIssue(cfg, i));
  const i = currentNode(p, cfg);
  return html`
    ${banners(p)}
    ${unplaced.length ? html`<div class="card"><h2>${te(h, "setup.issues")}</h2>${messages(unplaced)}</div>` : nothing}
    ${nodeList(p, cfg, own)}
    ${i >= 0 ? nodeForm(p, cfg, i, own) : nothing}
  `;
}

function nodeList(p: SetupPanel, cfg: EnergyConfig, own: Issue[]) {
  const h = p.hass;
  const s = es(p);
  const i = currentNode(p, cfg);
  const q = s.q.trim().toLowerCase();
  const errors = (k: number) => own.filter((x) => x.level === "error" && nodeIssue(cfg, x)?.index === k).length;
  const siteName = (id: string | null) => (id ? (p.draft.sites.find((x) => x.id === id)?.name ?? id) : "");
  const rows = cfg.nodes
    .map((node, k) => ({ node, k }))
    .filter(({ node }) => (!s.medium || node.medium === s.medium) && (!q || `${node.name} ${node.id}`.toLowerCase().includes(q)));
  const choose = (k: number) => {
    s.node = k;
    p.confirm = null;
    p.requestUpdate();
  };
  const add = (name: string) => {
    const medium = (s.medium || cfg.nodes[i]?.medium || "electricity") as Medium;
    edit(p, { ...cfg, nodes: [...cfg.nodes, newNode(suggestId(name, cfg.nodes.map((n) => n.id)), name, medium)] });
    s.node = cfg.nodes.length;
    s.q = "";
    p.confirm = null;
  };
  const media: Option[] = [["", te(h, "setup.energy.all_media")], ...MEDIA.map((m): Option => [m, mediumLabel(p, m)])];
  return html`<section class="card">
    <h2>${te(h, "setup.energy.nodes")}</h2>
    <p class="help">${te(h, "setup.energy.intro")}</p>
    ${cfg.nodes.length
      ? html`<div class="toolbar">
          <input
            type="search"
            data-local-undo
            .value=${live(s.q)}
            placeholder=${te(h, "setup.energy.search")}
            aria-label=${te(h, "setup.energy.search")}
            @input=${(e: Event) => ((s.q = (e.target as HTMLInputElement).value), p.requestUpdate())}
          />
          ${select(media, s.medium, (v) => ((s.medium = v), p.requestUpdate()), te(h, "setup.energy.medium"))}
        </div>`
      : html`<p class="help">${te(h, "setup.energy.empty")}</p>`}
    ${cfg.nodes.length && !rows.length ? html`<p class="help">${te(h, "setup.energy.no_match")}</p>` : nothing}
    ${MEDIA.filter((m) => rows.some((r) => r.node.medium === m)).map(
      (m) => html`<div class="group">
        <h3><ha-icon .icon=${MEDIUM_ICONS[m]}></ha-icon>${mediumLabel(p, m)}</h3>
        <div class="list">
          ${rows
            .filter((r) => r.node.medium === m)
            .map(
              ({ node, k }) => html`<div class="row ${k === i ? "selected" : ""}">
                <button class="site-btn" aria-pressed=${k === i ? "true" : "false"} @click=${() => choose(k)}>
                  <ha-icon .icon=${KIND_ICONS[node.kind] ?? "mdi:help-circle-outline"}></ha-icon>
                  <span class="grow">${node.name || node.id}<small>${[node.id, kindLabel(p, node.kind), siteName(node.site)].filter(Boolean).join(" · ")}</small></span>
                  ${node.review ? html`<span class="pill">${te(h, "setup.energy.review_badge")}</span>` : nothing}
                  ${errors(k) ? html`<span class="badge" title=${te(h, "setup.sites.errors", { n: errors(k) })}>${errors(k)}</span>` : nothing}
                </button>
              </div>`,
            )}
        </div>
      </div>`,
    )}
    ${unknownMedia(p, rows)}
    <div style="margin-top: 16px">${createRow(p, te(h, "setup.energy.new"), add)}</div>
  </section>`;
}

/** Knoten mit einem Medium, das der Editor nicht kennt (von Hand geändert): trotzdem auswählbar. */
function unknownMedia(p: SetupPanel, rows: { node: EnergyNode; k: number }[]) {
  const odd = rows.filter((r) => !MEDIA.includes(r.node.medium));
  return odd.length
    ? html`<div class="list">
        ${odd.map(({ node, k }) => html`<div class="row"><button class="site-btn" @click=${() => ((es(p).node = k), p.requestUpdate())}>${node.id}</button></div>`)}
      </div>`
    : nothing;
}

function nodeForm(p: SetupPanel, cfg: EnergyConfig, i: number, own: Issue[]) {
  const h = p.hass;
  const s = es(p);
  const node = cfg.nodes[i];
  const at = (field: string) => own.filter((x) => {
    const where = nodeIssue(cfg, x);
    return where?.index === i && where.field === field;
  });
  const key = (field: string) => `nodes[${i}].${field}`;
  const set = (patch: Partial<EnergyNode>, k?: string) => edit(p, { ...cfg, nodes: cfg.nodes.map((n, j) => (j === i ? { ...n, ...patch } : n)) }, k);
  const setSensor = (patch: Partial<EnergyNode["sensors"]>) => set({ sensors: { ...node.sensors, ...patch } });
  const otherIds = cfg.nodes.filter((_, j) => j !== i).map((n) => n.id);

  const rename = (id: string) => {
    if (id === node.id) return;
    const next = renameNode(cfg, i, id);
    if (!next) {
      p.toast(te(h, "setup.energy.id_taken", { id }), true);
      return p.requestUpdate(); // Feld zeigt wieder die alte ID
    }
    edit(p, next);
    followSites(p, node.id, id);
  };
  const changeName = (name: string) => {
    // ID folgt dem Namen, solange sie der Vorschlag ist und der Knoten noch nicht gespeichert wurde
    const auto = !s.saved?.nodes.some((n) => n.id === node.id) && node.id === suggestId(node.name, otherIds);
    const renamed = auto ? renameNode(cfg, i, suggestId(name, otherIds)) : null;
    const base = renamed ?? cfg;
    edit(p, { ...base, nodes: base.nodes.map((n, j) => (j === i ? { ...n, name } : n)) }, key("name"));
  };

  const users = cfg.heating_systems.filter((x) => x.node === node.id).map((x) => x.name || x.id);
  const asking = p.confirm === `energy-node:${i}`;
  const remove = () => {
    edit(p, removeNode(cfg, i));
    s.node = Math.max(0, i - 1);
    p.confirm = null;
  };

  const siteOptions: Option[] = [["", te(h, "setup.none")], ...p.draft.sites.map((x): Option => [x.id, x.name || x.id])];
  if (node.site && !p.draft.sites.some((x) => x.id === node.site)) siteOptions.push([node.site, te(h, "setup.energy.missing_site", { id: node.site })]);
  const floorOptions: Option[] = [["", te(h, "setup.none")], ...Object.values(h.floors).map((f): Option => [f.floor_id, f.name])];
  if (node.floor && !h.floors[node.floor]) floorOptions.push([node.floor, te(h, "setup.missing", { id: node.floor })]);
  const options = <T extends string>(values: readonly T[], label: (v: T) => string, current: string): Option[] => [
    ...values.map((v): Option => [v, label(v)]),
    ...(values.includes(current as T) ? [] : [[current, current] as Option]),
  ];

  const entities = Object.keys(h.states);
  const sensor = (k: SensorKey) => {
    const ids = s.all ? entities : entities.filter((id) => sensorMatches(id, h.states[id], k, node.medium));
    return fieldAt(
      at(`sensors.${k}`),
      te(h, `setup.energy.sensor.${k}`),
      entitySelect(p, ids, node.sensors[k], (v) => setSensor({ [k]: v || null })),
      te(h, `setup.energy.sensor_help.${k}`),
    );
  };

  const parents = parentsOf(cfg, node.id);
  const children = childrenOf(cfg, node.id);
  const candidates: PickItem[] = cfg.nodes
    .filter((n, j) => j !== i && n.id !== node.id)
    .sort((a, b) => Number(b.medium === node.medium) - Number(a.medium === node.medium) || (a.name || a.id).localeCompare(b.name || b.id))
    .map((n) => ({ id: n.id, label: n.name || n.id, icon: KIND_ICONS[n.kind], note: `${n.id} · ${mediumLabel(p, n.medium)}` }));
  const jump = (id: string) => {
    s.node = cfg.nodes.findIndex((n) => n.id === id);
    p.confirm = null;
    p.requestUpdate();
  };

  return html`<section class="card">
    <div class="card-head">
      <ha-icon .icon=${KIND_ICONS[node.kind] ?? "mdi:help-circle-outline"}></ha-icon>
      <h2 class="grow">${node.name || node.id}</h2>
      ${asking ? nothing : html`<button class="btn danger" @click=${() => (p.confirm = `energy-node:${i}`)}><ha-icon icon="mdi:delete-outline"></ha-icon>${te(h, "setup.delete")}</button>`}
    </div>
    ${asking
      ? html`<div class="confirm" role="alert">
          <span class="grow"
            >${te(h, "setup.energy.delete_confirm", { name: node.name || node.id })}${users.length ? ` ${te(h, "setup.energy.delete_used", { names: users.join(", ") })}` : ""}</span
          >
          <button class="btn danger" @click=${remove}>${te(h, "setup.delete")}</button>
          <button class="btn" @click=${() => (p.confirm = null)}>${te(h, "common.cancel")}</button>
        </div>`
      : nothing}
    <div class="grid2">
      ${fieldAt(at("name"), te(h, "setup.energy.name"), textInput(node.name, changeName))}
      ${fieldAt(at("id"), te(h, "setup.energy.id"), commitInput(node.id, rename, te(h, "setup.energy.id")), te(h, "setup.energy.id_help"))}
      ${fieldAt(at("medium"), te(h, "setup.energy.medium"), select(options(MEDIA, (m) => mediumLabel(p, m), node.medium), node.medium, (v) => set({ medium: v as Medium })))}
      ${fieldAt(at("kind"), te(h, "setup.energy.kind"), select(options(KINDS, (k) => kindLabel(p, k), node.kind), node.kind, (v) => set({ kind: v })))}
      ${fieldAt(at("site"), te(h, "setup.energy.site"), select(siteOptions, node.site ?? "", (v) => set({ site: v || null })), te(h, "setup.energy.site_help"))}
      ${fieldAt(at("floor"), te(h, "setup.energy.floor"), select(floorOptions, node.floor ?? "", (v) => set({ floor: v || null })), te(h, "setup.energy.floor_help"))}
    </div>
    ${fieldAt(
      at("measurement"),
      te(h, "setup.energy.measurement"),
      select(options(MEASUREMENTS, (m) => te(h, `setup.energy.measurement.${m}`), node.measurement), node.measurement, (v) => set({ measurement: v as EnergyNode["measurement"] })),
      te(h, "setup.energy.measurement_help"),
    )}
    ${fieldAt(at("note"), te(h, "setup.energy.note"), textInput(node.note, (v) => set({ note: v || null }, key("note"))))}
    ${checkbox(!node.review, (checked) => set({ review: !checked }), te(h, "setup.energy.reviewed"), te(h, "setup.energy.reviewed_help"))}

    <h3>${te(h, "setup.energy.sensors")}</h3>
    <div class="grid2">
      ${sensor("power")}
      ${sensor("energy_in")}
      ${sensor("energy_out")}
      ${node.kind === "battery" || node.sensors.soc ? sensor("soc") : nothing}
    </div>
    ${checkbox(!!node.sensors.power_invert, (power_invert) => setSensor({ power_invert }), te(h, "setup.energy.power_invert"), te(h, "setup.energy.power_invert_help"))}
    ${checkbox(s.all, (all) => ((s.all = all), p.requestUpdate()), te(h, "setup.energy.all_entities"), te(h, "setup.energy.all_entities_help"))}

    <h3>${te(h, "setup.energy.edges")}</h3>
    ${groupAt(
      at("parents"),
      te(h, "setup.energy.parents"),
      candidates.length || parents.length
        ? pickList(p, candidates, parents, (next) => edit(p, setParents(cfg, node.id, next)), false)
        : html`<p class="help">${te(h, "setup.energy.no_candidates")}</p>`,
      te(h, "setup.energy.parents_help"),
    )}
    ${children.length
      ? html`<div class="field">
          <span class="label">${te(h, "setup.energy.children")}</span>
          <div class="children">
            ${children.map((id) => {
              const child = cfg.nodes.find((n) => n.id === id);
              return child ? html`<button class="btn" @click=${() => jump(id)}>${child.name || id}</button>` : html`<span class="msg error">${te(h, "setup.missing", { id })}</span>`;
            })}
          </div>
        </div>`
      : nothing}
  </section>`;
}

/** Standorte verweisen über energy_node auf einen Knoten (Leistung auf der Kachel): Verweis im Standort-Entwurf mitziehen. */
function followSites(p: SetupPanel, old: string, next: string): void {
  if (!p.draft.sites.some((x) => x.energy_node === old)) return;
  p.edit({ ...p.draft, sites: p.draft.sites.map((x) => (x.energy_node === old ? { ...x, energy_node: next } : x)) });
  p.toast(te(p.hass, "setup.energy.sites_followed"));
}

export const energySection: SectionModule = {
  icon: "mdi:lightning-bolt",
  render: renderEnergy,
  preview: renderFlowPreview,
  draft: energyDraft,
  received,
  errors: (p) => issues(p).filter((i) => i.level === "error" && !isHeatingIssue(i)).length,
};
