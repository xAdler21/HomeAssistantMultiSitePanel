import { test } from "node:test";
import assert from "node:assert/strict";
import type { EnergyConfig } from "../../../shared/types.ts";
import { applySuggestion, freeKeys, newSystem, setMapping, valueMatches, type HeatingSystem } from "./logic.ts";

const s = (unit?: string) => ({ attributes: unit === undefined ? {} : { unit_of_measurement: unit } });

test("Werte-Filter: Domain und Einheit (°C = C)", () => {
  const temp = { domains: ["sensor"], unit: "°C" };
  assert.equal(valueMatches("sensor.vorlauf", s("°C"), temp), true);
  assert.equal(valueMatches("sensor.vorlauf", s("C"), temp), true);
  assert.equal(valueMatches("sensor.vorlauf", s(), temp), true, "Einheit unbekannt: zulassen");
  assert.equal(valueMatches("sensor.leistung", s("W"), temp), false);
  assert.equal(valueMatches("binary_sensor.pumpe", s(), temp), false);
  assert.equal(valueMatches("binary_sensor.pumpe", undefined, { domains: ["binary_sensor", "switch"], unit: null }), true);
});

test("Freie Werte und Zuordnung ändern", () => {
  const defs = [{ key: "boiler.burner", label: { de: "", en: "" }, domains: [], unit: null }];
  assert.deepEqual(freeKeys({ "boiler.burner": "a.b", Füllstand: "input_number.oel" }, defs), ["Füllstand"]);
  assert.deepEqual(setMapping({ a: "x.y" }, "b", "x.z"), { a: "x.y", b: "x.z" });
  assert.deepEqual(setMapping({ a: "x.y" }, "a", ""), {}, "leer entfernt den Schlüssel");
});

test("Vorschlag übernehmen", () => {
  const system: HeatingSystem = {
    id: "t", name: "Therme", node: "kessel", template: "generic", extra: true,
    mapping: { "boiler.burner": "binary_sensor.alt", Füllstand: "input_number.x" },
    circuits: [{ name: "HK2 Fußboden", mapping: { room_temp: "sensor.raum" } }, { name: "Garage", mapping: {} }],
  };
  const next = applySuggestion(system, {
    score: 0.8,
    mapping: { "boiler.burner": "binary_sensor.boiler_burngas", "outdoor.temp": "sensor.boiler_outdoortemp" },
    circuits: [{ name: "HK1", mapping: { pump: "binary_sensor.hk1" } }, { name: "HK2", mapping: { flow_temp: "sensor.hk2" } }],
  });
  assert.equal(next.template, "ems_esp");
  assert.equal(next.extra, true, "unbekannte Schlüssel bleiben");
  assert.deepEqual(next.mapping, { "boiler.burner": "binary_sensor.boiler_burngas", "outdoor.temp": "sensor.boiler_outdoortemp", Füllstand: "input_number.x" });
  assert.deepEqual(next.circuits, [
    { name: "HK2 Fußboden", mapping: { room_temp: "sensor.raum", flow_temp: "sensor.hk2" } },
    { name: "Garage", mapping: {} },
    { name: "HK1", mapping: { pump: "binary_sensor.hk1" } },
  ]);
  assert.deepEqual(system.circuits[0].mapping, { room_temp: "sensor.raum" }, "Eingabe unverändert");
});

test("Neue Anlage nimmt den ersten freien Kessel", () => {
  const node = (id: string, kind: string) => ({ id, kind }) as EnergyConfig["nodes"][number];
  const cfg = { nodes: [node("netz", "grid"), node("k1", "boiler"), node("k2", "boiler")], edges: [], heating_systems: [{ node: "k1" }] } as unknown as EnergyConfig;
  assert.equal(newSystem(cfg, "a", "A").node, "k2");
  assert.equal(newSystem({ ...cfg, heating_systems: [{ node: "k1" }, { node: "k2" }] } as unknown as EnergyConfig, "a", "A").node, "k1");
  assert.deepEqual(newSystem({ nodes: [], edges: [], heating_systems: [] }, "a", "A"), { id: "a", name: "A", node: "", template: "generic", mapping: {}, circuits: [] });
});
