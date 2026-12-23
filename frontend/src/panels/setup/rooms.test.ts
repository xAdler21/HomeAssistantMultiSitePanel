import { test } from "node:test";
import assert from "node:assert/strict";
import { candidates, inRoom, suggestionsByRoom, things } from "./rooms.ts";

const entity = (entity_id: string, more: object = {}) => ({ entity_id, labels: [], ...more });
const state = (entity_id: string, name: string, device_class?: string) => ({ entity_id, state: "on", attributes: { friendly_name: name, device_class }, last_changed: "" });
const all = [
  [entity("sensor.klima_temp", { device_id: "klima", name: "Temperatur" }), state("sensor.klima_temp", "Klima Temperatur", "temperature")],
  [entity("sensor.klima_feuchte", { device_id: "klima", name: "Feuchte", area_id: "bad" }), state("sensor.klima_feuchte", "Klima Feuchte", "humidity")],
  [entity("sensor.klima_signal", { device_id: "klima", entity_category: "diagnostic" }), state("sensor.klima_signal", "Signal")],
  [entity("light.lampe", { device_id: "lampe" }), state("light.lampe", "Lampe")],
  [entity("light.kueche", { area_id: "kueche" }), state("light.kueche", "Küche Decke")],
  [entity("switch.dose", { device_id: "dose" }), state("switch.dose", "Dose")],
  [entity("person.jemand"), state("person.jemand", "Jemand")],
] as const;
const hass = {
  entities: Object.fromEntries(all.map(([e]) => [e.entity_id, e])),
  states: Object.fromEntries(all.map(([, s]) => [s.entity_id, s])),
  devices: {
    klima: { id: "klima", name: "Klima", area_id: "kueche" },
    lampe: { id: "lampe", name: "Stehlampe", area_id: null },
    leiste: { id: "leiste", name: "Leiste", area_id: "bad" },
    dose: { id: "dose", name: "Dose 1", area_id: null, parent_device_id: "leiste" },
  },
  areas: { kueche: { area_id: "kueche", name: "Küche", floor_id: null, labels: [] }, bad: { area_id: "bad", name: "Bad", floor_id: null, labels: [] } },
  floors: {},
} as unknown as Parameters<typeof things>[0];
const list = things(hass);
const keys = (x: { key: string }[]) => x.map((t) => t.key);

test("things: Geräte mit allen Datenarten, ohne Diagnose und ohne Personen", () => {
  assert.deepEqual(keys(list), ["dose", "klima", "light.kueche", "lampe"]);
  const klima = list[1];
  assert.deepEqual(klima.parts.map((p) => [p.id, p.area, p.solo]), [["sensor.klima_feuchte", "bad", true], ["sensor.klima_temp", "kueche", true]]);
  assert.equal(list[3].parts[0].solo, false, "ohne eigenen Namen nur als ganzes Gerät");
  assert.deepEqual([list[0].area, list[0].inherited], ["bad", true], "Raum vom übergeordneten Gerät");
});

test("inRoom: ganzes Gerät, einzelne Entität im anderen Raum", () => {
  const rows = (area: string) => inRoom(list, area).map((e) => [e.thing.key, e.whole, e.parts.length]);
  assert.deepEqual(rows("kueche"), [["klima", true, 2], ["light.kueche", true, 1]]);
  assert.deepEqual(rows("bad"), [["dose", true, 1], ["klima", false, 1]]);
});

test("candidates: ohne Raum, nach Art und Suche", () => {
  const find = (filter: Partial<Parameters<typeof candidates>[3]>, area = "bad") => keys(candidates(hass, list, area, { q: "", kind: "", open: false, ...filter }));
  assert.deepEqual(find({ open: true }), ["lampe"]);
  assert.deepEqual(find({}), ["klima", "light.kueche", "lampe"]);
  assert.deepEqual(find({ kind: "sensor:temperature" }), ["klima"]);
  assert.deepEqual(find({ kind: "light" }), ["light.kueche", "lampe"]);
  assert.deepEqual(find({ q: "küche decke" }), ["light.kueche"]);
});

test("suggestionsByRoom: mehrdeutige stehen in jedem passenden Raum", () => {
  const map = suggestionsByRoom(list, [
    { device: "lampe", entity: null, area: "kueche", also: ["bad"] },
    { device: null, entity: "person.jemand", area: "bad", also: [] },
  ]);
  assert.deepEqual([...map].map(([area, x]) => [area, x.map((s) => [s.entry.thing.key, s.entry.whole, s.also])]), [
    ["kueche", [["lampe", true, ["bad"]]]],
    ["bad", [["lampe", true, ["kueche"]]]],
  ]);
});
