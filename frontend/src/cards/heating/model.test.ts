import { test } from "node:test";
import assert from "node:assert/strict";
import { controllable, emsEntities, emsPart, isActive, schema, tone, valueName, type HeatingSystem, type Template, type ValueDef } from "./model.ts";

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
  assert.deepEqual(s, { boiler: [], dhw: [], source: [], outdoor: undefined, free: [], circuits: [] });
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

test("Alle Werte: die Geräte am Gateway der Anlage, ohne Verstecktes und ohne fremde Zentralen", () => {
  const e = (entity_id: string, device_id: string, hidden = false) => ({ entity_id, device_id, hidden, labels: [] });
  const list = [e("sensor.boiler_a", "boiler"), e("sensor.boiler_b", "boiler"), e("sensor.boiler_versteckt", "boiler", true), e("sensor.water_dhw_temp", "wasser"),
    e("sensor.gateway_wlan", "ems"), e("sensor.aussen_funk", "fuehler"), e("light.flur", "lampe")];
  const via = (id: string, via_device_id: string | null) => [id, { id, via_device_id }] as const;
  const hass = {
    entities: Object.fromEntries(list.map((x) => [x.entity_id, x])),
    states: Object.fromEntries(list.map((x) => [x.entity_id, { state: "1" }])),
    devices: Object.fromEntries([via("ems", null), via("boiler", "ems"), via("wasser", "ems"), via("zigbee", null), via("fuehler", "zigbee"), via("lampe", "zigbee")]),
  } as unknown as Parameters<typeof emsEntities>[0];
  const s = system({ mapping: { "outdoor.temp": "sensor.aussen_funk", "boiler.flow_temp": "sensor.boiler_a", "boiler.return_temp": "sensor.boiler_b" }, circuits: [] });
  assert.deepEqual(emsEntities(hass, s), ["sensor.boiler_a", "sensor.boiler_b", "sensor.water_dhw_temp"]);
  assert.deepEqual(emsEntities(hass, { ...s, template: "generic" }), []);
  assert.deepEqual(emsEntities(hass, { ...s, mapping: {} }), []);
});

test("EMS-Werte nach Zugehörigkeit, kurze Namen, bedienbar oder nur Messwert", () => {
  assert.deepEqual(
    ["sensor.ems_esp_boiler_curflowtemp", "sensor.boiler_dhw_curtemp", "sensor.boiler_wwcurtemp", "sensor.water_dhw1_temp", "sensor.mixer_hc2_flowtemphc",
      "sensor.heatsource_ahs1_altflowtemp", "sensor.thermostat_dampedoutdoortemp"].map(emsPart),
    ["boiler", "dhw", "dhw", "dhw", "hc2", "source", null],
  );
  assert.equal(valueName("dhw circulation active"), "Circulation active");
  assert.equal(valueName("HK1 Betriebsart"), "Betriebsart");
  assert.equal(valueName("DHW"), "DHW");
  assert.deepEqual(["sensor.a", "binary_sensor.a", "switch.a", "number.a", "select.a", "climate.a"].map(controllable), [false, false, true, true, true, true]);
});
