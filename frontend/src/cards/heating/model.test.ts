import { test } from "node:test";
import assert from "node:assert/strict";
import { isActive, schema, tone, type HeatingSystem, type Template, type ValueDef } from "./model.ts";

const def = (key: string, de: string, en = de): ValueDef => ({ key, label: { de, en }, domains: ["sensor"], unit: null });
const ems: Template = {
  name: { de: "EMS", en: "EMS" },
  values: [def("boiler.burner", "Brenner", "Burner"), def("boiler.flow_temp", "Vorlauf"), def("dhw.temp", "Warmwasser"), def("dhw.charge_pump", "Ladepumpe"),
    def("outdoor.temp", "Außentemperatur")],
  circuit_values: [def("flow_temp", "Vorlauf"), def("pump", "Pumpe")],
  free_values: false,
};
const system = (more: Partial<HeatingSystem> = {}): HeatingSystem => ({
  id: "t", node: "kessel", template: "ems_esp",
  mapping: { "boiler.burner": "binary_sensor.b", "dhw.temp": "sensor.ww", "outdoor.temp": "sensor.aussen", "puffer oben": "sensor.p" },
  circuits: [{ name: "HK1", mapping: { pump: "binary_sensor.p1" } }, { name: "", mapping: {} }],
  ...more,
});

test("schema: Abschnitte nach Vorlage, nur zugeordnete Werte, Sprache", () => {
  const s = schema(system(), ems, "de");
  assert.deepEqual(s.boiler, [{ key: "boiler.burner", label: "Brenner", entity: "binary_sensor.b" }]);
  assert.deepEqual(s.dhw.map((i) => i.key), ["dhw.temp"]);
  assert.equal(s.outdoor?.entity, "sensor.aussen");
  assert.deepEqual(s.free, []); // ems_esp hat keine freien Werte
  assert.deepEqual(s.circuits, [{ name: "HK1", items: [{ key: "pump", label: "Pumpe", entity: "binary_sensor.p1" }] }, { name: "HK2", items: [] }]);
  assert.equal(schema(system(), ems, "en-GB").boiler[0].label, "Burner");
});

test("schema: frei benannte Werte bei generic, leere Zuordnungen fallen weg", () => {
  const s = schema(system({ mapping: { "boiler.burner": "", "puffer oben": "sensor.p" } }), { ...ems, free_values: true }, "de");
  assert.deepEqual(s.boiler, []);
  assert.deepEqual(s.free, [{ key: "puffer oben", label: "puffer oben", entity: "sensor.p" }]);
});

test("schema: unbekannte Vorlage zeigt alles frei, fehlende Felder schaden nicht", () => {
  const s = schema({ id: "x", node: "k", template: "generic" } as HeatingSystem, undefined, "de");
  assert.deepEqual(s, { boiler: [], dhw: [], outdoor: undefined, free: [], circuits: [] });
  assert.equal(schema(system(), undefined, "de").free.length, 4);
});

test("isActive: an, Zahl > 0", () => {
  for (const s of ["on", "On", "true", "heating", "38", "0.5"]) assert.equal(isActive(s), true, s);
  for (const s of ["off", "0", "unavailable", "unknown", "", undefined]) assert.equal(isActive(s), false, String(s));
});

test("tone: heiß, warm, kalt, ohne Wert", () => {
  assert.equal(tone(52.4), "hot");
  assert.equal(tone(45), "hot");
  assert.equal(tone(36), "warm");
  assert.equal(tone(29.9), "cold");
  assert.equal(tone(null), "idle");
});
