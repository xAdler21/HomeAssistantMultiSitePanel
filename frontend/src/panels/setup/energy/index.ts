// Bereich „Energie“: Whiteboard je Reiter (Strom, Heizung, Wasser) mit Knoten, Verbindungen und Gruppen, daneben das
// Formular des gewählten Knotens (Format docs/energie.md). Prüfung beim Tippen über den Rust-Kern (energy_diagnose).
import { html, nothing } from "lit";
import { MEDIUM_COLOR } from "../../../cards/energy-flow/geometry.ts";
import type { EnergyConfig, EnergyNode, Issue, Medium } from "../../../shared/types.ts";
import { apiError } from "../../../shared/ws.ts";
import { iconButton, messages, pickList, select, textInput, type Option, type PickItem } from "../form.ts";
import type { SectionModule, SetupPanel } from "../index.ts";
import { suggestId } from "../logic.ts";
import {
  childrenOf, isHeatingIssue, KIND_ICONS, kindsOf, MEASUREMENTS, MEDIA, newNode, nodeIssue, PARTS, parentsOf, produces, removeNode, renameNode, sensorKeys, sensorMatches, setHidden, setParents, suppliers, tabOf, TABS,
  withSensors,
  type SensorKey, type Tab,
} from "./logic.ts";
import type { EnergyBoard } from "./board.ts";
import "./board.ts";
import type { BoardNode, BoardView } from "./board-canvas.tsx";
import { banners, edit, energyDraft, es, issues, received } from "./state.ts";
import { te } from "./texts.ts";
import { adoptStyles, checkbox, commitInput, entitySelect, fieldAt, groupAt } from "./ui.ts";

export const kindLabel = (p: SetupPanel, kind: string) => te(p.hass, `setup.energy.kind.${kind}`);
export const mediumLabel = (p: SetupPanel, medium: string) => te(p.hass, `setup.energy.medium.${medium}`);

/** Gewählter Knoten (Index); -1, wenn keiner oder mehrere gewählt sind */
export const currentNode = (p: SetupPanel, cfg: EnergyConfig) => (es(p).picked.length === 1 ? cfg.nodes.findIndex((n) => n.id === es(p).picked[0]) : -1);

const HOWTO = ["setup.energy.howto_connect", "setup.energy.howto_disconnect", "setup.energy.howto_edit", "setup.energy.howto_group", "setup.energy.howto_select"] as const;

const pick = (p: SetupPanel, ids: string[]) => {
  es(p).picked = ids;
  p.confirm = null;
  p.requestUpdate();
};

export function renderEnergy(p: SetupPanel) {
  adoptStyles(p);
  const s = es(p);
  const h = p.hass;
  if (!s.hist || !p.core) return html`<div class="card">${te(h, "common.loading")}</div>`;
  const cfg = s.hist.present;
  const own = issues(p).filter((i) => !isHeatingIssue(i));
  const unplaced = own.filter((i) => !nodeIssue(cfg, i));
  const i = currentNode(p, cfg);
  return html`
    ${banners(p)}
    ${unplaced.length ? html`<div class="card"><h2>${te(h, "setup.issues")}</h2>${messages(unplaced)}</div>` : nothing}
    <div class="fit"><div class="workspace">
    <div class="left">
    <div class="tabs" role="tablist">
      ${(Object.keys(TABS) as Tab[]).map((t) => {
        const errors = own.filter((x) => x.level === "error").map((x) => nodeIssue(cfg, x)).filter((at) => at && tabOf(cfg.nodes[at.index].medium) === t).length;
        return html`<button role="tab" style="--tab: ${MEDIUM_COLOR[TABS[t].media[0]]}" aria-selected=${t === s.tab ? "true" : "false"} @click=${() => ((s.tab = t), (s.drag = {}), pick(p, []))}>
          <ha-icon .icon=${TABS[t].icon}></ha-icon>${te(h, `setup.energy.tab.${t}`)}${errors ? html`<span class="badge">${errors}</span>` : nothing}
        </button>`;
      })}
    </div>
      ${whiteboard(p, cfg, own)}
    </div>
      ${i >= 0 ? nodeForm(p, cfg, i, own) : html`<section class="card inspector"><h2>${te(h, "setup.energy.howto")}</h2><ul class="help">${HOWTO.map((k) => html`<li>${te(h, k)}</li>`)}</ul></section>`}
    </div></div>
  `;
}

/** Alle Plätze des Reiters festschreiben, damit sich bei einer Änderung nichts neu ordnet */
const freeze = (p: SetupPanel, cfg: EnergyConfig): EnergyConfig => {
  try {
    return JSON.parse(p.core!.energy_move(JSON.stringify(cfg), JSON.stringify(TABS[es(p).tab].media), "{}"));
  } catch {
    return cfg; // Entwurf mit falschen Typen: Löschen muss trotzdem gehen
  }
};

function whiteboard(p: SetupPanel, cfg: EnergyConfig, own: Issue[]) {
  const s = es(p);
  const h = p.hass;
  const core = p.core!;
  const { media } = TABS[s.tab];
  const json = JSON.stringify;
  let places: Record<string, { x: number; y: number; width: number; height: number }> = {};
  try {
    places = JSON.parse(core.energy_board(json(cfg), json(media), json(s.drag)));
  } catch {
    // Entwurf mit falschen Typen: leere Fläche, den Fehler nennt die Prüfung
  }
  const siteName = (id: string | null) => (id ? (p.draft.sites.find((x) => x.id === id)?.name ?? id) : "");
  const color = (n?: EnergyNode) => MEDIUM_COLOR[n?.medium ?? ""] ?? "var(--primary-color)";
  const byId = new Map(cfg.nodes.map((n) => [n.id, n]));
  /** Regel aus dem Kern anwenden */
  const apply = (change: (cfg: EnergyConfig) => string) => {
    try {
      edit(p, JSON.parse(change(freeze(p, cfg))) as EnergyConfig);
      return true;
    } catch (err) {
      const { code, message } = apiError(err);
      p.toast(code === "cycle" ? te(h, "setup.energy.cycle") : message, true);
      return false;
    }
  };

  const nodes = cfg.nodes
    .filter((n, k) => places[n.id] && cfg.nodes.findIndex((x) => x.id === n.id) === k)
    .map((n): BoardNode => {
      const found = own.filter((x) => cfg.nodes[nodeIssue(cfg, x)?.index ?? -1] === n);
      const state = n.sensors.power ? h.states[n.sensors.power] : undefined;
      const value = state && [state.state, state.attributes.unit_of_measurement].filter(Boolean).join(" ");
      return {
        ...places[n.id],
        id: n.id,
        group: n.kind === "group",
        icon: KIND_ICONS[n.kind] ?? "mdi:help-circle-outline",
        name: n.name || n.id,
        hidden: !!n.hidden,
        caption: n.review ? te(h, "setup.energy.review_badge") : (value ?? (n.kind === "group" ? "" : siteName(n.site) || kindLabel(p, n.kind))),
        color: color(n),
        open: n.measurement === "none" || n.measurement === "planned",
        level: found.find((x) => x.level === "error")?.level ?? (found.length ? "warning" : undefined),
      };
    });
  const view: BoardView = {
    session: `${s.tab}:${s.arranged}`,
    nodes,
    // Kanten einer Gruppe zeigt der Rahmen
    edges: cfg.edges.filter((e) => places[e.from] && places[e.to] && byId.get(e.from)?.kind !== "group").map((e) => ({ from: e.from, to: e.to, color: color(byId.get(e.from)), hidden: !!(byId.get(e.from)?.hidden || byId.get(e.to)?.hidden) })),
    selected: s.picked,
    removeLabel: te(h, "setup.energy.disconnect"),
    onNudge: (to) => {
      const at = JSON.parse(core.energy_board(json(cfg), json(media), json(to))) as typeof places;
      edit(p, { ...cfg, nodes: cfg.nodes.map((n) => (at[n.id] ? { ...n, position: { ...n.position, x: at[n.id].x, y: at[n.id].y } } : n)) }, "board-keys");
    },
    onMove: (to, done) => {
      s.drag = done ? {} : to;
      if (done) edit(p, JSON.parse(core.energy_move(json(cfg), json(media), json(to))) as EnergyConfig);
      else p.requestUpdate();
    },
    onSelect: (ids) => pick(p, ids.filter((id) => places[id])), // ohne Gelöschtes und Umbenanntes
    onConnect: (from, to) => void apply((c) => core.energy_connect(json(c), from, to)),
    onDelete: (ids, edges) => {
      const gone = new Set(edges.map((e) => `${e.from}>${e.to}`));
      let next = ids.reduce((c, id) => removeNode(c, c.nodes.findIndex((n) => n.id === id)), freeze(p, cfg));
      next = { ...next, edges: next.edges.filter((e) => !gone.has(`${e.from}>${e.to}`)) };
      edit(p, next);
      if (ids.length) pick(p, []);
      const used = cfg.heating_systems.filter((x) => ids.includes(x.node)).map((x) => x.name || x.id);
      if (used.length) p.toast(te(h, "setup.energy.delete_used", { names: used.join(", ") }), true);
    },
  };

  /** Freie Stelle in der Mitte des Ausschnitts, sonst darunter */
  const free = (width: number, height: number) => {
    const at = (p.renderRoot.querySelector("multisite-energy-board") as EnergyBoard | null)?.center() ?? { x: 0, y: 0 };
    const x = Math.round((at.x - width / 2) / 20) * 20;
    const taken = Object.values(places).filter((b) => b.x < x + width + 20 && b.x + b.width > x - 20).sort((a, b) => a.y - b.y);
    const y = taken.reduce((v, b) => (b.y < v + height + 20 && b.y + b.height > v - 20 ? Math.ceil((b.y + b.height) / 20) * 20 + 20 : v), Math.round(at.y / 20) * 20 - 40);
    return { x, y };
  };
  /** Neue Knoten; mehrere kommen in eine Gruppe */
  const add = (parts: Partial<EnergyNode>[], groupName?: string) => {
    const [x, y] = groupName ? [20, 40] : [0, 0]; // Rand und Kopf des Rahmens
    const at = free(160 + 2 * x, parts.length * 84 - 20 + y + x);
    const ids = cfg.nodes.map((n) => n.id);
    const fresh = parts.map((part, k) => {
      const id = suggestId(part.name ?? "", ids);
      ids.push(id);
      return { ...newNode(id, part.name ?? id, media[0]), ...part, position: { x: at.x + x, y: at.y + y + k * 84 } };
    });
    const added = fresh.map((n) => n.id);
    const group = groupName ? suggestId(groupName, ids) : "";
    const ok = apply((c) => {
      const next = json({ ...c, nodes: [...c.nodes, ...fresh] });
      return groupName ? core.energy_group(next, json(media), json(added), group, groupName) : next;
    });
    if (ok) pick(p, [group || added[0]]);
  };
  const buildings = p.draft.sites.map((site) => ({
    site,
    parts: site.floors.map((floor): Partial<EnergyNode> => ({ kind: "building", site: site.id, floor, name: h.floors[floor]?.name ?? floor })),
  }));
  const addBuilding = (value: string) => {
    if (value === "new") return add([{ kind: "building", name: te(h, "setup.energy.kind.building") }]);
    const [k, floor] = value.split(":").map(Number);
    const { site, parts } = buildings[k];
    const name = site.name || site.id;
    if (floor >= 0) return add([parts[floor]]);
    if (floor === -2) return add(parts, name);
    add([{ kind: "building", site: site.id, name }]);
  };
  const members = s.picked.filter((id) => places[id] && byId.get(id)?.kind !== "group");
  const makeGroup = () => {
    const name = te(h, "setup.energy.kind.group");
    const id = suggestId(name, cfg.nodes.map((n) => n.id));
    const position = members.length ? null : free(200, 124);
    const ok = apply((c) => {
      const next = JSON.parse(core.energy_group(json(c), json(media), json(members), id, name)) as EnergyConfig;
      return json({ ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, position } : n)) });
    });
    if (ok) pick(p, [id]);
  };
  const arrange = () => {
    s.arranged++;
    edit(p, { ...cfg, nodes: cfg.nodes.map((n) => ((media as readonly string[]).includes(n.medium) ? { ...n, position: null } : n)) });
  };

  return html`<section class="card board">
    <div class="parts">
      ${PARTS[s.tab].map(
        ([key, kind, medium]) => html`<button class="part" @click=${() => add([{ kind, medium, name: te(h, `setup.energy.part.${key}`) }])}>
          <ha-icon .icon=${KIND_ICONS[kind]}></ha-icon>${te(h, `setup.energy.part.${key}`)}
        </button>`,
      )}
      <select
        class="part"
        aria-label=${te(h, "setup.energy.add_building")}
        @change=${(e: Event) => {
          const el = e.target as HTMLSelectElement;
          const { value } = el;
          el.value = "";
          addBuilding(value);
        }}
      >
        <option value="">${te(h, "setup.energy.add_building")}</option>
        ${buildings.map(
          ({ site, parts }, k) => html`<optgroup label=${site.name || site.id}>
            ${parts.length > 1 ? html`<option value="${k}:-2">${te(h, "setup.energy.add_as_group", { n: parts.length })}</option>` : nothing}
            <option value="${k}:-1">${site.name || site.id}</option>
            ${parts.map((part, f) => html`<option value="${k}:${f}">${part.name}</option>`)}
          </optgroup>`,
        )}
        <option value="new">${te(h, "setup.energy.other_building")}</option>
      </select>
      <span class="grow"></span>
      <button class="part" @click=${makeGroup}><ha-icon icon="mdi:select-group"></ha-icon>${members.length ? te(h, "setup.energy.group_picked", { n: members.length }) : te(h, "setup.energy.group_new")}</button>
      <button class="part" ?disabled=${!nodes.length} @click=${arrange}><ha-icon icon="mdi:auto-fix"></ha-icon>${te(h, "setup.energy.arrange")}</button>
    </div>
    <div class="canvas">
      <multisite-energy-board .view=${view}></multisite-energy-board>
      ${nodes.length ? nothing : html`<p class="empty">${te(h, "setup.energy.empty")}</p>`}
    </div>
    ${unknownMedia(p, cfg)}
  </section>`;
}

/** Knoten mit einem Medium, das der Editor nicht kennt (von Hand geändert): trotzdem auswählbar. */
function unknownMedia(p: SetupPanel, cfg: EnergyConfig) {
  const odd = cfg.nodes.filter((n) => !MEDIA.includes(n.medium));
  return odd.length ? html`<div class="children">${odd.map((n) => html`<button class="btn" @click=${() => pick(p, [n.id])}>${n.name || n.id}</button>`)}</div>` : nothing;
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
  const changeKind = (kind: string) => {
    // Gruppen gehören zu keiner Gruppe: deren Versorgung direkt übernehmen
    const own = parents.filter((id) => !grouped(id));
    const base = kind === "group" ? setParents(cfg, node.id, own.length ? own : [...new Set(parents.flatMap((id) => parentsOf(cfg, id)))]) : cfg;
    edit(p, { ...base, nodes: base.nodes.map((n, j) => (j === i ? { ...n, kind } : n)) });
  };
  const setSensor = (patch: Partial<EnergyNode["sensors"]>) => set(withSensors(node, patch));
  const tab = tabOf(node.medium);
  const otherIds = cfg.nodes.filter((_, j) => j !== i).map((n) => n.id);

  const rename = (id: string) => {
    if (id === node.id) return;
    const next = renameNode(cfg, i, id);
    if (!next) {
      p.toast(te(h, "setup.energy.id_taken", { id }), true);
      return p.requestUpdate(); // Feld zeigt wieder die alte ID
    }
    edit(p, next);
    s.picked = [id];
    followSites(p, node.id, id);
  };
  const changeName = (name: string) => {
    // ID folgt dem Namen, solange sie der Vorschlag ist und der Knoten noch nicht gespeichert wurde
    const auto = !s.saved?.nodes.some((n) => n.id === node.id) && node.id === suggestId(node.name, otherIds);
    const renamed = auto ? renameNode(cfg, i, suggestId(name, otherIds)) : null;
    const base = renamed ?? cfg;
    edit(p, { ...base, nodes: base.nodes.map((n, j) => (j === i ? { ...n, name } : n)) }, key("name"));
    s.picked = [base.nodes[i].id];
  };

  const users = cfg.heating_systems.filter((x) => x.node === node.id).map((x) => x.name || x.id);
  const asking = p.confirm === `energy-node:${i}`;
  const remove = () => {
    edit(p, removeNode(freeze(p, cfg), i));
    pick(p, []);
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
    const produced = k === "energy_out" && produces(node.kind);
    return fieldAt(
      at(`sensors.${k}`),
      te(h, produced ? "setup.energy.sensor.produced" : `setup.energy.sensor.${k}`),
      entitySelect(p, ids, node.sensors[k], (v) => setSensor({ [k]: v || null })),
      te(h, produced ? "setup.energy.sensor_help.produced" : `setup.energy.sensor_help.${k}`),
    );
  };

  const parents = parentsOf(cfg, node.id);
  const children = childrenOf(cfg, node.id);
  const grouped = (id: string) => cfg.nodes.some((n) => n.id === id && n.kind === "group");
  const candidates: PickItem[] = suppliers(cfg, node)
    // höchstens eine Gruppe, und keine in einer anderen: mehr zeigt der Rahmen nicht
    .filter((n) => n.kind !== "group" || parents.includes(n.id) || (node.kind !== "group" && !parents.some(grouped)))
    .sort((a, b) => Number(b.medium === node.medium) - Number(a.medium === node.medium) || (a.name || a.id).localeCompare(b.name || b.id))
    .map((n) => ({ id: n.id, label: n.name || n.id, icon: KIND_ICONS[n.kind], note: [kindLabel(p, n.kind), ...(n.medium === node.medium ? [] : [mediumLabel(p, n.medium)])].join(" · ") }));
  const jump = (id: string) => {
    const target = cfg.nodes.find((n) => n.id === id);
    if (target) s.tab = tabOf(target.medium);
    pick(p, [id]);
  };

  return html`<section class="card inspector">
    <div class="card-head">
      <ha-icon .icon=${KIND_ICONS[node.kind] ?? "mdi:help-circle-outline"}></ha-icon>
      <h2 class="grow">${node.name || node.id}</h2>
      ${asking ? nothing : html`<button class="btn danger" @click=${() => (p.confirm = `energy-node:${i}`)}><ha-icon icon="mdi:delete-outline"></ha-icon>${te(h, "setup.delete")}</button>`}
      ${iconButton("mdi:close", te(h, "setup.energy.close"), () => pick(p, []))}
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
    ${checkbox(!node.hidden, (visible) => edit(p, setHidden(cfg, node.id, !visible)), te(h, "setup.energy.visible"), te(h, "setup.energy.visible_help"))}
    <div class="grid2">
      ${fieldAt(at("name"), te(h, "setup.energy.name"), textInput(node.name, changeName))}
      ${fieldAt(at("id"), te(h, "setup.energy.id"), commitInput(node.id, rename, te(h, "setup.energy.id")), te(h, "setup.energy.id_help"))}
      ${TABS[tab].media.length > 1 || at("medium").length
        ? fieldAt(at("medium"), te(h, "setup.energy.medium"), select(options<string>(TABS[tab].media, (m) => mediumLabel(p, m), node.medium), node.medium, (v) => set({ medium: v as Medium })))
        : nothing}
      ${fieldAt(at("kind"), te(h, "setup.energy.kind"), select(options(kindsOf(tab), (k) => kindLabel(p, k), node.kind), node.kind, changeKind))}
      ${fieldAt(at("site"), te(h, "setup.energy.site"), select(siteOptions, node.site ?? "", (v) => set({ site: v || null })), te(h, "setup.energy.site_help"))}
      ${fieldAt(at("floor"), te(h, "setup.energy.floor"), select(floorOptions, node.floor ?? "", (v) => set({ floor: v || null })), te(h, "setup.energy.floor_help"))}
    </div>
    ${fieldAt(at("note"), te(h, "setup.energy.note"), textInput(node.note, (v) => set({ note: v || null }, key("note"))))}
    ${checkbox(!node.review, (checked) => set({ review: !checked }), te(h, "setup.energy.reviewed"), te(h, "setup.energy.reviewed_help"))}

    <h3>${te(h, "setup.energy.sensors")}</h3>
    ${node.kind === "boiler" ? html`<p class="help">${te(h, "setup.energy.boiler_help")}</p>` : nothing}
    <div class="grid2">${sensorKeys(node).map(sensor)}</div>
    ${fieldAt(
      at("measurement"),
      te(h, "setup.energy.measurement"),
      select(options(MEASUREMENTS, (m) => te(h, `setup.energy.measurement.${m}`), node.measurement), node.measurement, (v) => set({ measurement: v as EnergyNode["measurement"] })),
      te(h, "setup.energy.measurement_help"),
    )}
    ${node.medium !== "electricity" && !node.sensors.power_invert ? nothing : checkbox(!!node.sensors.power_invert, (power_invert) => setSensor({ power_invert }), te(h, "setup.energy.power_invert"), te(h, "setup.energy.power_invert_help"))}
    ${checkbox(s.all, (all) => ((s.all = all), p.requestUpdate()), te(h, "setup.energy.all_entities"), te(h, "setup.energy.all_entities_help"))}

    <h3>${te(h, "setup.energy.edges")}</h3>
    ${groupAt(
      at("parents"),
      te(h, "setup.energy.parents"),
      candidates.length || parents.length
        ? pickList(p, candidates, parents, (next) => edit(p, setParents(freeze(p, cfg), node.id, next)), false)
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
  roomy: true,
  render: renderEnergy,
  phone: (p) => (es(p).tab === "electricity" ? "strom" : "waerme"),
  draft: energyDraft,
  received,
  errors: (p) => issues(p).filter((i) => i.level === "error" && !isHeatingIssue(i)).length,
};
