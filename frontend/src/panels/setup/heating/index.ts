// Bereich „Heizanlagen“: heating_systems der Energie-Konfiguration (gemeinsamer Entwurf mit „Energie“).
// Vorlagen aus dem Rust-Kern (heating_templates), Vorschläge über multisite_panel/energy/ems_suggest.
import { html, nothing } from "lit";
import type { EnergyConfig, Issue } from "../../../shared/types.ts";
import { apiError } from "../../../shared/ws.ts";
import { choices, createRow, iconButton, issueBadge, messages, select, textInput, editHead, type Option } from "../form.ts";
import type { SectionModule, SetupPanel } from "../index.ts";
import { suggestId } from "../logic.ts";
import { isHeatingIssue } from "../energy/logic.ts";
import { banners, edit, energyDraft, es, issues } from "../energy/state.ts";
import { te } from "../energy/texts.ts";
import { adoptStyles, checkbox, entitySelect, fieldAt } from "../energy/ui.ts";
import { applySuggestion, freeKeys, newSystem, setMapping, valueMatches, type HeatingCircuit, type HeatingSystem, type Suggestion, type Templates, type ValueDef } from "./logic.ts";
import { emsSuggest } from "./ws.ts";

const PLACED = /^heating_systems\[\d+\]\.(id|name|node|template|mapping\..+|circuits\[\d+\]\.(name|mapping\..+))$/;
// Domains für frei benannte Werte (Eingabe-Helfer und übliche Sensoren)
const FREE_DOMAINS = /^(sensor|binary_sensor|input_number|number|switch|select|input_select)\./;

const lang = (p: SetupPanel) => ((p.hass.locale?.language ?? p.hass.language ?? "de").startsWith("en") ? "en" : "de");

function templates(p: SetupPanel): Templates {
  const s = es(p);
  s.templates ??= JSON.parse(p.core!.heating_templates()) as Templates;
  return s.templates;
}

export function renderHeating(p: SetupPanel) {
  adoptStyles(p);
  const s = es(p);
  const h = p.hass;
  if (!s.hist || !p.core) return html`<div class="card">${te(h, "common.loading")}</div>`;
  const cfg = s.hist.present;
  const own = issues(p).filter(isHeatingIssue);
  const unplaced = own.filter((i) => !PLACED.test(i.path) || !cfg.heating_systems[Number(/\[(\d+)\]/.exec(i.path)?.[1])]);
  const i = Math.min(s.system, cfg.heating_systems.length - 1);
  return html`
    ${banners(p)}
    ${unplaced.length ? html`<div class="card"><h2>${te(h, "setup.issues")}</h2>${messages(unplaced)}</div>` : nothing}
    ${systemList(p, cfg, own, i)} ${suggestions(p, cfg, i)} ${i >= 0 ? systemForm(p, cfg, i, own) : nothing} ${withoutSensors(p)}
  `;
}

function systemList(p: SetupPanel, cfg: EnergyConfig, own: Issue[], i: number) {
  const h = p.hass;
  const s = es(p);
  const tpl = templates(p);
  const nodeName = (id: string) => cfg.nodes.find((n) => n.id === id)?.name || id;
  const add = (name: string) => {
    edit(p, { ...cfg, heating_systems: [...cfg.heating_systems, newSystem(cfg, suggestId(name, cfg.heating_systems.map((x) => x.id)), name)] });
    s.system = cfg.heating_systems.length;
    p.confirm = null;
  };
  return html`<section class="card">
    <h2>${te(h, "setup.heating.list")}</h2>
    <p class="help">${te(h, "setup.heating.intro")}</p>
    ${cfg.heating_systems.length ? nothing : html`<p class="help">${te(h, "setup.heating.empty")}</p>`}
    ${choices(
      cfg.heating_systems.map((x, k) => ({
        id: String(k),
        label: x.name || x.id,
        icon: "mdi:water-boiler",
        note: [tpl[x.template]?.name[lang(p)] ?? x.template, x.node ? nodeName(x.node) : te(h, "setup.heating.no_node")].join(" · "),
        badge: issueBadge(p, own.filter((x) => x.path.startsWith(`heating_systems[${k}]`))),
      })),
      String(i),
      (k) => ((s.system = Number(k)), (p.confirm = null), p.requestUpdate()),
    )}
    ${createRow(p, te(h, "setup.heating.new"), add)}
  </section>`;
}

function suggestions(p: SetupPanel, cfg: EnergyConfig, i: number) {
  const h = p.hass;
  const s = es(p);
  const target = cfg.heating_systems[i];
  const fetch = async () => {
    s.loading = true;
    p.requestUpdate();
    try {
      const { suggestions, templates } = await emsSuggest(h);
      s.suggestions = suggestions.systems;
      s.templates = templates;
    } catch (err) {
      p.toast(te(h, "setup.heating.suggest_failed", { message: apiError(err).message }), true);
    } finally {
      s.loading = false;
      p.requestUpdate();
    }
  };
  const take = (suggestion: Suggestion) => {
    if (target) {
      edit(p, { ...cfg, heating_systems: cfg.heating_systems.map((x, k) => (k === i ? applySuggestion(x, suggestion) : x)) });
    } else {
      const name = te(h, "setup.heating.new_name");
      const system = applySuggestion(newSystem(cfg, suggestId(name, cfg.heating_systems.map((x) => x.id)), name), suggestion);
      edit(p, { ...cfg, heating_systems: [...cfg.heating_systems, system] });
      s.system = cfg.heating_systems.length;
    }
    p.toast(te(h, "setup.heating.taken"));
  };
  return html`<section class="card">
    <div class="card-head">
      <h2 class="grow">${te(h, "setup.heating.suggest_title")}</h2>
      <button class="btn" ?disabled=${s.loading} @click=${fetch}><ha-icon icon="mdi:magnify"></ha-icon>${te(h, "setup.heating.suggest")}</button>
    </div>
    <p class="help">${te(h, "setup.heating.suggest_help")}</p>
    ${s.loading ? html`<p>${te(h, "common.loading")}</p>` : nothing}
    ${s.suggestions && !s.suggestions.length ? html`<p class="empty"><ha-icon icon="mdi:information-outline"></ha-icon>${te(h, "setup.heating.suggest_none")}</p>` : nothing}
    <div class="list">
      ${(s.suggestions ?? []).map(
        (x, k) => html`<div class="row">
          <ha-icon icon="mdi:auto-fix"></ha-icon>
          <span class="grow name"
            >${te(h, "setup.heating.suggestion")} ${k + 1}<small
              >${te(h, "setup.heating.suggest_found", { n: Object.keys(x.mapping).length + x.circuits.reduce((n, c) => n + Object.keys(c.mapping).length, 0) })} · ${Object.values(x.mapping)[0] ?? ""}${x.circuits.length
                ? ` · ${x.circuits.map((c) => c.name).join(", ")}`
                : ""}</small
            ></span
          >
          <button class="btn" @click=${() => take(x)}>${target ? te(h, "setup.heating.take_into", { name: target.name || target.id }) : te(h, "setup.heating.take_new")}</button>
        </div>`,
      )}
    </div>
  </section>`;
}

function systemForm(p: SetupPanel, cfg: EnergyConfig, i: number, own: Issue[]) {
  const h = p.hass;
  const s = es(p);
  const system = cfg.heating_systems[i];
  const path = `heating_systems[${i}]`;
  const at = (field: string) => own.filter((x) => x.path === `${path}.${field}`);
  const tpl = templates(p)[system.template] ?? templates(p).generic;
  const set = (patch: Partial<HeatingSystem>, key?: string) => edit(p, { ...cfg, heating_systems: cfg.heating_systems.map((x, k) => (k === i ? { ...x, ...patch } : x)) }, key);
  const setCircuit = (c: number, patch: Partial<HeatingCircuit>, key?: string) => set({ circuits: system.circuits.map((x, k) => (k === c ? { ...x, ...patch } : x)) }, key);
  const otherIds = cfg.heating_systems.filter((_, k) => k !== i).map((x) => x.id);
  const rename = (name: string) => {
    const auto = !s.saved?.heating_systems.some((x) => x.id === system.id) && system.id === suggestId(system.name ?? "", otherIds);
    set(auto ? { name, id: suggestId(name, otherIds) } : { name }, `${path}.name`);
  };
  const boilers = cfg.nodes.filter((n) => n.kind === "boiler");
  const nodeOptions: Option[] = [["", te(h, "setup.none")], ...boilers.map((n): Option => [n.id, n.name || n.id])];
  if (system.node && !boilers.some((n) => n.id === system.node)) nodeOptions.push([system.node, te(h, "setup.heating.not_boiler", { id: system.node })]);
  const templateOptions: Option[] = Object.entries(templates(p)).map(([k, t]): Option => [k, t.name[lang(p)]]);
  if (!templates(p)[system.template]) templateOptions.push([system.template, system.template]);

  const entities = Object.keys(h.states);
  const valueField = (def: ValueDef, mapping: Record<string, string>, issuePath: string, onChange: (m: Record<string, string>) => void) => {
    const ids = s.all ? entities : entities.filter((id) => valueMatches(id, h.states[id], def));
    return fieldAt(
      own.filter((x) => x.path === `${issuePath}.${def.key}`),
      def.label[lang(p)],
      entitySelect(p, ids, mapping[def.key], (v) => onChange(setMapping(mapping, def.key, v))),
    );
  };
  // Werte, die die Vorlage nicht kennt: frei benannt (generic) oder von einer anderen Vorlage übrig
  const freeField = (key: string, mapping: Record<string, string>, issuePath: string, onChange: (m: Record<string, string>) => void) => {
    const ids = s.all ? entities : entities.filter((id) => FREE_DOMAINS.test(id));
    const without = { ...mapping };
    delete without[key];
    const empty = !mapping[key]; // gerade angelegt: statt „keine Entitäts-ID“ nur die Bitte, eine zu wählen
    return html`<div class="row">
      <div class="grow">
        ${fieldAt(
          empty ? [] : own.filter((x) => x.path === `${issuePath}.${key}`),
          labelOf(key),
          entitySelect(p, ids, mapping[key] || null, (v) => onChange(v ? { ...mapping, [key]: v } : without)),
          empty ? te(h, "setup.heating.free_pick") : undefined,
        )}
      </div>
      ${iconButton("mdi:close", te(h, "setup.heating.remove_value", { name: key }), () => onChange(without))}
    </div>`;
  };
  /** Werte einer Gruppe der Vorlage zum Aufklappen; mit einem Fehler darin offen */
  const group = (title: string, prefixes: string[], extra: unknown = nothing) => {
    const defs = tpl.values.filter((d) => prefixes.some((x) => d.key.startsWith(x)));
    const n = defs.filter((d) => system.mapping[d.key]).length;
    return defs.length
      ? html`<details class="sub fold" ?open=${defs.some((d) => at(`mapping.${d.key}`).length)}>
          <summary>${title}<small>${te(h, "setup.heating.assigned", { n, of: defs.length })}</small></summary>
          ${extra}
          <div class="grid2">${defs.map((def) => valueField(def, system.mapping, `${path}.mapping`, (mapping) => set({ mapping })))}</div>
        </details>`
      : nothing;
  };
  // Schlüssel einer anderen Vorlage (nach Vorlagenwechsel) mit deren Beschriftung
  const labelOf = (key: string) =>
    Object.values(templates(p))
      .flatMap((t) => [...t.values, ...t.circuit_values])
      .find((d) => d.key === key)?.label[lang(p)] ?? key;
  const asking = p.confirm === `heating:${i}`;
  const remove = () => {
    edit(p, { ...cfg, heating_systems: cfg.heating_systems.filter((_, k) => k !== i) });
    s.system = Math.max(0, i - 1);
    p.confirm = null;
  };

  return html`<section class="card edit">
    ${editHead(
      p,
      "mdi:water-boiler",
      system.name || system.id,
      "",
      asking ? nothing : html`<button class="btn danger" @click=${() => (p.confirm = `heating:${i}`)}><ha-icon icon="mdi:delete-outline"></ha-icon>${te(h, "setup.delete")}</button>`,
    )}
    ${asking
      ? html`<div class="confirm" role="alert">
          <span class="grow">${te(h, "setup.heating.delete_confirm", { name: system.name || system.id })}</span>
          <button class="btn danger" @click=${remove}>${te(h, "setup.delete")}</button>
          <button class="btn" @click=${() => (p.confirm = null)}>${te(h, "common.cancel")}</button>
        </div>`
      : nothing}
    <div class="grid2">
      ${fieldAt(at("name"), te(h, "setup.heating.name"), textInput(system.name, rename))}
      ${fieldAt(at("id"), te(h, "setup.heating.id"), textInput(system.id, (id) => set({ id }, `${path}.id`)), te(h, "setup.energy.id_help_short"))}
      ${fieldAt(at("node"), te(h, "setup.heating.node"), select(nodeOptions, system.node, (node) => set({ node })), te(h, "setup.heating.node_help"))}
      ${fieldAt(at("template"), te(h, "setup.heating.template"), select(templateOptions, system.template, (v) => set({ template: v as HeatingSystem["template"] })), te(h, `setup.heating.template_help`))}
    </div>
    ${boilers.length
      ? nothing
      : html`<div class="confirm"><span class="grow">${te(h, "setup.heating.no_boiler")}</span><button class="btn" @click=${() => p.goto("energy")}>${te(h, "setup.heating.to_energy")}</button></div>`}

    <h3>${te(h, "setup.heating.values")}</h3>
    ${system.template === "ems_esp" ? html`<p class="help">${te(h, "setup.heating.values_help")}</p>` : nothing}
    ${group(te(h, "setup.heating.group_boiler"), ["boiler.", "outdoor."])}
    ${group(
      system.source_name || te(h, "setup.heating.group_source"),
      ["source."],
      html`<p class="help">${te(h, "setup.heating.source_help")}</p>
        ${fieldAt(at("source_name"), te(h, "setup.heating.source_name"), textInput(system.source_name ?? "", (v) => set({ source_name: v || undefined }, `${path}.source_name`)))}`,
    )}
    ${freeKeys(system.mapping, tpl.values).map((key) => freeField(key, system.mapping, `${path}.mapping`, (mapping) => set({ mapping })))}
    ${tpl.free_values
      ? html`<p class="help">${te(h, "setup.heating.free_help")}</p>
          ${createRow(p, te(h, "setup.heating.free_new"), (name) => {
            if (name in system.mapping || tpl.values.some((d) => d.key === name)) throw new Error(te(h, "setup.heating.free_taken", { name }));
            set({ mapping: { ...system.mapping, [name]: "" } });
          })}`
      : nothing}
    ${checkbox(s.all, (all) => ((s.all = all), p.requestUpdate()), te(h, "setup.energy.all_entities"), te(h, "setup.heating.all_entities_help"))}

    <h3>${te(h, tpl.values.some((d) => d.key.startsWith("dhw.")) ? "setup.heating.circuits_dhw" : "setup.heating.circuits")}</h3>
    ${system.circuits.length ? nothing : html`<p class="help">${te(h, "setup.heating.circuits_empty")}</p>`}
    ${system.circuits.map(
      (c, k) => html`<div class="sub">
        <div class="card-head">
          <div class="grow">${fieldAt(at(`circuits[${k}].name`), te(h, "setup.heating.circuit_name"), textInput(c.name, (name) => setCircuit(k, { name }, `${path}.circuits[${k}].name`)))}</div>
          ${iconButton("mdi:delete-outline", te(h, "setup.heating.circuit_remove", { name: c.name || String(k + 1) }), () =>
            set({ circuits: system.circuits.filter((_, j) => j !== k) }),
          )}
        </div>
        <div class="grid2">${tpl.circuit_values.map((def) => valueField(def, c.mapping, `${path}.circuits[${k}].mapping`, (mapping) => setCircuit(k, { mapping })))}</div>
        ${freeKeys(c.mapping, tpl.circuit_values).map((key) => freeField(key, c.mapping, `${path}.circuits[${k}].mapping`, (mapping) => setCircuit(k, { mapping })))}
      </div>`,
    )}
    <button class="btn" @click=${() => set({ circuits: [...system.circuits, { name: `HK${system.circuits.length + 1}`, mapping: {} }] })}>
      <ha-icon icon="mdi:plus"></ha-icon>${te(h, "setup.heating.circuit_add")}
    </button>
    ${group(te(h, "setup.heating.group_dhw"), ["dhw."])}
  </section>`;
}

/** Erklärung für Anlagen ohne Sensoren (Holz, Öl): Eingabe-Helfer anlegen und als Wert zuordnen. */
function withoutSensors(p: SetupPanel) {
  const h = p.hass;
  return html`<section class="card">
    <h2>${te(h, "setup.heating.manual_title")}</h2>
    <p>${te(h, "setup.heating.manual_text")}</p>
    <ol>
      <li>${te(h, "setup.heating.manual_step1")}</li>
      <li>${te(h, "setup.heating.manual_step2")}</li>
      <li>${te(h, "setup.heating.manual_step3")}</li>
    </ol>
    <a class="btn" href="/config/helpers"><ha-icon icon="mdi:open-in-app"></ha-icon>${te(h, "setup.heating.manual_link")}</a>
  </section>`;
}

export const heatingSection: SectionModule = {
  icon: "mdi:radiator",
  render: renderHeating,
  phone: () => "waerme",
  draft: energyDraft,
  errors: (p) => issues(p).filter((i) => i.level === "error" && isHeatingIssue(i)).length,
};
