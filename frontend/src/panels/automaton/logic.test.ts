import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as core from "../../wasm/pkg/msp_wasm.js";
import type { Issue } from "../../shared/types.ts";
import {
  applyLive, circuitId, connect, copy, cycleForce, entityRefs, forcedAt, fromLocalInput, groupCircuits, history, lastSwitch, localInput, paste,
  readDrafts, rebaseDraft, record, redo, removeElements, scenario, setConfig, slug, stepIndex, symbol, undo, unknownEntities, visible, weekRows, withEnabled, writeDraft,
  type BlockDef, type Circuit,
} from "./logic.ts";
import { TEMPLATES } from "./templates.ts";

core.initSync({ module: readFileSync(new URL("../../wasm/pkg/msp_wasm_bg.wasm", import.meta.url)) });
const catalog = new Map((JSON.parse(core.automaton_catalog()) as BlockDef[]).map((b) => [b.type, b]));

const circuit = (): Circuit => ({
  id: "c", name: "C", site: "s", category: "light", enabled: true, notes: [],
  nodes: [
    { id: "a", type: "entity", position: [0, 0], config: { entity_id: "binary_sensor.hof" } },
    { id: "g", type: "gate", position: [200, 0], config: { mode: "and" } },
    { id: "o", type: "switch_out", position: [400, 0], config: { target: { entity_id: ["light.hof"], area_id: [], floor_id: [], label_id: [] }, exclude: ["light.x"] } },
  ],
  edges: [{ id: "a_g", source: "a", source_port: "out", target: "g", target_port: "in" }],
});

test("IDs: Umlaute, eindeutig", () => {
  assert.equal(slug("Außenlicht Höfe – Süd!"), "aussenlicht_hoefe_sued");
  assert.equal(circuitId("Hoflicht", new Set(["hoflicht", "hoflicht_2"])), "hoflicht_3");
  assert.equal(circuitId("!!!", new Set()), "schaltplan");
});

test("Bearbeiten: verbinden, kopieren, einfügen, löschen", () => {
  let c = connect(circuit(), { source: "g", sourceHandle: "out", target: "o", targetHandle: "in" });
  assert.equal(c.edges.length, 2);
  assert.equal(connect(c, { source: "g", target: "o" }), c, "doppelte Leitung");
  assert.equal(connect(c, { source: "g", target: "g" }), c, "Schleife auf sich selbst");
  const { circuit: pasted, ids } = paste(c, copy(c, ["a", "g"]));
  assert.deepEqual(ids, ["a_2", "g_2"]);
  assert.deepEqual(pasted.nodes.at(-1)?.position, [240, 40]);
  assert.deepEqual(pasted.edges.at(-1), { id: "a_g_2", source: "a_2", source_port: "out", target: "g_2", target_port: "in" });
  c = removeElements(pasted, ["g"]);
  assert.deepEqual(c.edges.map((e) => e.id), ["a_g_2"]);
  assert.deepEqual(setConfig(c, "o", "on.hvac_mode", "heat").nodes.find((n) => n.id === "o")?.config.on, { hvac_mode: "heat" });
});

test("Katalog: sichtbare Felder, Entitäten, Symbole", () => {
  const entity = catalog.get("entity")!;
  const threshold = entity.fields.find((f) => f.key === "threshold")!;
  assert.equal(visible(threshold, {}, entity.fields), false);
  assert.equal(visible(threshold, { mode: "above" }, entity.fields), true);
  const c = circuit();
  assert.deepEqual(entityRefs(c.nodes[2], catalog.get("switch_out")!), ["light.hof", "light.x"]);
  assert.deepEqual(unknownEntities(c, catalog, { "light.hof": {}, "binary_sensor.hof": {} }), [{ node: "o", entity: "light.x" }]);
  assert.deepEqual(symbol(c.nodes[1], catalog.get("gate")), { icon: "mdi:gate-and" });
  assert.deepEqual(symbol({ ...c.nodes[1], type: "timer", config: {} }, catalog.get("timer")), { text: "DLY" });
});

test("Rückgängig: Tippen und Ziehen sind ein Schritt", () => {
  let h = history(1);
  h = record(h, 2, "k");
  h = record(h, 3, "k");
  h = record(h, 4);
  assert.deepEqual(h.past, [1, 3]);
  h = undo(undo(h));
  assert.equal(h.present, 1);
  assert.equal(redo(h).present, 3);
});

test("Übersicht: Gruppen, Suche, letzter Schaltvorgang, Live-Ereignisse", () => {
  const items = [
    { id: "b", name: "Beta", site: "zwei", category: "heating" as const },
    { id: "a", name: "Alpha", site: "eins", category: "light" as const },
    { id: "x", name: "Xylo", site: "fremd", category: "light" as const },
  ];
  assert.deepEqual(groupCircuits(items, ["eins", "zwei"], "").map((g) => g.site), ["eins", "zwei", "fremd"]);
  assert.deepEqual(groupCircuits(items, [], "alp").map((g) => g.categories[0].items[0].id), ["a"]);
  const log = [{ t: 1, kind: "change" as const, node: "o", value: true }, { t: 2, kind: "error" as const }];
  assert.equal(lastSwitch(log)?.t, 1);
  const first = applyLive(undefined, { values: { enabled: true, nodes: {}, edges: {} }, log }, true);
  const next = applyLive(first, { log: [{ t: 3, kind: "enabled", value: false }] }, false, 2);
  assert.deepEqual(next.log.map((e) => e.t), [2, 3]);
  assert.equal(next.values?.enabled, true);
  // Nach einem Reconnect abonniert HA neu und schickt das ganze Log noch einmal
  const again = applyLive(first, { values: first.values, log: [...log, { t: 4, kind: "action", node: "o", service: "light.turn_on", value: true }] }, false);
  assert.deepEqual(again.log.map((e) => e.t), [1, 2, 4]);
});

test("Entwürfe im localStorage", () => {
  const memory = new Map<string, string>();
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };
  writeDraft(storage, "c", { circuit: circuit(), at: 1, isNew: true });
  assert.equal(readDrafts(storage).c.isNew, true);
  writeDraft(storage, "c", null);
  assert.deepEqual(readDrafts(storage), {});
  memory.set("msp-automaton-drafts", "kaputt");
  assert.deepEqual(readDrafts(storage), {});
});

test("Aktiv-Schalter außerhalb umgelegt: Entwurf und Verlauf drehen ihn nicht zurück", () => {
  const saved = circuit(); // enabled: true
  const edited = { ...saved, name: "Neu" };
  const h = withEnabled(record(history(saved), edited), false);
  assert.deepEqual([h.present.name, h.present.enabled, undo(h).present.enabled], ["Neu", false, false]);
  // Entwurf im Browser: nur ein eigener, seither nicht überholter Schalter bleibt
  const draft = { circuit: { ...edited, enabled: false }, at: 1, isNew: false, base: true };
  assert.equal(rebaseDraft(draft, saved).enabled, false, "im Entwurf umgelegt");
  assert.equal(rebaseDraft({ ...draft, circuit: edited }, { ...saved, enabled: false }).enabled, false, "seither außerhalb umgelegt");
  assert.equal(rebaseDraft({ ...draft, base: undefined }, saved).enabled, true, "alter Entwurf ohne base");
});

test("Probelauf: Zwang frei → an → aus → frei, Szenario mit festen Zuständen", () => {
  let f = cycleForce([], "a", 10);
  assert.equal(forcedAt(f, "a", 10), true);
  f = cycleForce(f, "a", 20);
  assert.equal(forcedAt(f, "a", 15), true);
  assert.equal(forcedAt(f, "a", 20), false);
  f = cycleForce(f, "a", 20);
  assert.equal(forcedAt(f, "a", 25), null);
  assert.equal(stepIndex([{ t: 0 }, { t: 10 }, { t: 30 }], 20), 1);

  const c = circuit();
  const states = { "binary_sensor.hof": { state: "on", attributes: {} }, "sensor.anders": { state: "1", attributes: {} } };
  const s = scenario(c, catalog, states, 0, 3_600_000, f, []);
  assert.deepEqual(Object.keys(s.states), ["binary_sensor.hof"]);
  const timeline = JSON.parse(core.automaton_simulate(JSON.stringify(connect(c, { source: "g", target: "o" })), JSON.stringify(s), JSON.stringify({ time_zone: "Europe/Berlin", latitude: 48.1, longitude: 11.6, elevation: 500 }))) as { nodes: Record<string, boolean> }[];
  assert.equal(timeline[0].nodes.a, true);
});

test("Zeit in der Zeitzone von HA, Wochenvorschau mit leeren Tagen", () => {
  const tz = "Europe/Berlin";
  const ms = fromLocalInput("2026-03-29T03:30", tz); // Sommerzeit: 02:00 → 03:00
  assert.equal(localInput(ms, tz), "2026-03-29T03:30");
  assert.equal(localInput(fromLocalInput("2026-12-19T22:59", tz), tz), "2026-12-19T22:59");
  assert.equal(localInput(Date.UTC(2026, 11, 19, 12), "America/New_York"), "2026-12-19T07:00");

  const from = fromLocalInput("2026-12-19T12:00", tz); // Samstag
  const on = (day: string, time: string) => fromLocalInput(`${day}T${time}`, tz);
  const rows = weekRows([{ on: on("2026-12-18", "18:00"), off: on("2026-12-19", "13:00") }, { on: on("2026-12-21", "18:00"), off: on("2026-12-21", "23:00") }], from, 7, tz);
  assert.deepEqual(rows.map((r) => r.day), ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"]);
  assert.equal(rows[0].weekday, 5);
  assert.deepEqual(rows.map((r) => r.windows.length), [1, 0, 1, 0, 0, 0, 0]);
});

test("Vorlagen sind bis auf die leeren Entitätsfelder gültig", () => {
  for (const tpl of TEMPLATES) {
    const c = JSON.parse(core.automaton_normalize(JSON.stringify({ id: tpl.key, name: tpl.key, site: "s", category: tpl.category, enabled: true, nodes: tpl.nodes, edges: tpl.edges, notes: [] }))) as Circuit;
    const issues = JSON.parse(core.automaton_validate(JSON.stringify(c))) as Issue[];
    assert.ok(issues.length, tpl.key);
    assert.deepEqual([...new Set(issues.map((i) => i.code))].filter((code) => code !== "required" && code !== "no_target"), [], tpl.key);
  }
});
