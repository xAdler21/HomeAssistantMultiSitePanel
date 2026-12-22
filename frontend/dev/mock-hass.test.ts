import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as core from "../src/wasm/pkg/msp_wasm.js";
import type { ConfigPayload, Issue } from "../src/shared/types.ts";
import { apiError } from "../src/shared/ws.ts";
import { createMockHass, type MockHass } from "./mock-hass.ts";

core.initSync({ module: readFileSync(new URL("../src/wasm/pkg/msp_wasm_bg.wasm", import.meta.url)) });
const memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) },
});

test("Demodaten passen zum Rust-Kern, der Mock antwortet wie das Backend", async () => {
  let latest: MockHass | undefined;
  const hass = createMockHass(core, (next) => (latest = next), { ticking: false });
  const ws = <T>(msg: Record<string, unknown>) => hass.callWS<T>(msg);

  const payload = await new Promise<ConfigPayload>((resolve) => void hass.connection.subscribeMessage(resolve, { type: "multisite_panel/config/subscribe" }));
  assert.equal(payload.sites.sites.length, 5);
  await ws({ type: "multisite_panel/sites/save", config: payload.sites });
  await ws({ type: "multisite_panel/energy/save", config: payload.energy });
  assert.deepEqual(latest?.areas.werkstatt.labels, ["standort_lindenstrasse_4"]);

  // nur die absichtlich eingebauten Hinweise (Etage und Bereich ohne Standort)
  const { issues } = await ws<{ issues: Issue[] }>({ type: "multisite_panel/diagnose" });
  assert.deepEqual(issues.map((i) => i.code).sort(), ["area_unassigned", "floor_unassigned"]);

  // Fehler im Format des Backends: code + ApiError-JSON in message
  const invalid = await ws({ type: "multisite_panel/sites/save", config: { sites: [{ id: "Falsch!", name: "x" }] } }).then(() => null, apiError);
  assert.equal(invalid?.code, "invalid");
  assert.equal(invalid?.issues[0].path, "sites[0].id");
  await assert.rejects(ws({ type: "multisite_panel/automaton/get", circuit_id: "gibt_es_nicht" }), { code: "not_found" });

  // Automaton: Live-Werte aus dem Kern, Schaltplan der Demo ohne Fehler
  const { issues: circuitIssues } = await ws<{ issues: Issue[] }>({ type: "multisite_panel/automaton/get", circuit_id: "hoflicht" });
  assert.deepEqual(circuitIssues.filter((i) => i.level === "error"), []);
  const live = await new Promise<{ values: { nodes: Record<string, boolean> } }>(
    (resolve) => void hass.connection.subscribeMessage(resolve, { type: "multisite_panel/automaton/subscribe", circuit_id: "hoflicht" }),
  );
  assert.equal(typeof live.values.nodes.dunkel, "boolean");

  // Aktiv-Schalter: Entität zieht mit, Abonnenten bekommen zuerst die Werte, dann das Log
  const events: { values?: { enabled: boolean }; log?: { kind: string; value: boolean }[] }[] = [];
  await hass.connection.subscribeMessage<(typeof events)[number]>((e) => events.push(e), { type: "multisite_panel/automaton/subscribe", circuit_id: "hoflicht" });
  await ws({ type: "multisite_panel/automaton/set_enabled", circuit_id: "hoflicht", enabled: false });
  assert.deepEqual(events.slice(-2).map((e) => e.values?.enabled ?? [e.log?.[0].kind, e.log?.[0].value]), [false, ["enabled", false]]);
  assert.equal(latest?.states["switch.automaton_hoflicht"].state, "off");
  await hass.callService("switch", "turn_on", { entity_id: "switch.automaton_hoflicht" });
  assert.equal((await ws<{ circuit: { enabled: boolean } }>({ type: "multisite_panel/automaton/get", circuit_id: "hoflicht" })).circuit.enabled, true);
  await assert.rejects(ws({ type: "multisite_panel/automaton/set_enabled", circuit_id: "gibt_es_nicht", enabled: true }), { code: "not_found" });

  // Taster-Dienst: Ausgang an, nach dem Impuls wieder aus; Schalter entsteht und verschwindet mit dem Schaltplan
  const output = { id: "aus", type: "switch_out", position: [200, 0], config: { target: { entity_id: ["light.hof"] } } };
  const taster = { id: "taster", type: "button", position: [0, 0], config: { entity_id: null, duration_s: 0.2 } };
  await ws({ type: "multisite_panel/automaton/save", circuit: { id: "klingel", name: "Klingel", site: "", category: "other", enabled: true, nodes: [taster, output], edges: [{ id: "e", source: "taster", source_port: "out", target: "aus", target_port: "in" }], notes: [] } });
  assert.equal(latest?.states["switch.automaton_klingel"].state, "on");
  const nodes: unknown[] = [];
  await hass.connection.subscribeMessage<{ values?: { nodes: Record<string, boolean> } }>((e) => e.values && nodes.push(e.values.nodes.aus), { type: "multisite_panel/automaton/subscribe", circuit_id: "klingel" });
  await hass.callService("multisite_panel", "automaton_trigger_button", { circuit: "klingel", node: "taster" });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.deepEqual(nodes, [false, true, false]);
  await assert.rejects(hass.callService("multisite_panel", "automaton_trigger_button", { circuit: "klingel", node: "aus" }));
  await ws({ type: "multisite_panel/automaton/delete", circuit_id: "klingel" });
  assert.equal(latest?.entities["switch.automaton_klingel"], undefined);

  // Schalten ändert Zustände und löst onChange aus
  await hass.callService("homeassistant", "toggle", { entity_id: "light.hof" });
  assert.equal(latest?.states["light.hof"].state, "on");

  // Export → Import ohne Hinweise
  const { text } = await ws<{ text: string }>({ type: "multisite_panel/export", format: "json" });
  assert.deepEqual((await ws<{ issues: Issue[] }>({ type: "multisite_panel/import", text })).issues, []);

  // Funktionen, die das WASM (noch) nicht exportiert, melden not_supported statt still zu fehlen
  for (const [name, msg] of [
    ["energy_balance", { type: "multisite_panel/energy/balance", medium: "electricity", period: "day" }],
    ["ems_suggest", { type: "multisite_panel/energy/ems_suggest" }],
  ] as const) {
    const result = (await ws(msg).catch(apiError)) as { code?: string };
    assert.equal(result.code, name in core ? undefined : "not_supported");
  }
});
