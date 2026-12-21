import { test } from "node:test";
import assert from "node:assert/strict";
import type { EnergyNode, HassEntityState } from "../../shared/types.ts";
import { balanceUnit, formatEnergy, formatPower, numeric, powerSensors, powerValues, sensorsChanged, toWatts } from "./units.ts";

const st = (entity_id: string, state: string, unit?: string): HassEntityState => ({
  entity_id, state, attributes: unit === undefined ? {} : { unit_of_measurement: unit }, last_changed: "",
});
const node = (id: string, medium: string, sensors: EnergyNode["sensors"]): EnergyNode =>
  ({ id, medium, kind: "meter", name: id, site: null, floor: null, measurement: "full", sensors, position: null }) as EnergyNode;

test("numeric: Zahlen, sonst null", () => {
  assert.equal(numeric("12.5"), 12.5);
  assert.equal(numeric("-3"), -3);
  for (const s of ["unavailable", "unknown", "", " ", undefined, "NaN", "Infinity"]) assert.equal(numeric(s), null, String(s));
});

test("toWatts: Einheiten nach W, Vorzeichen bleibt", () => {
  assert.equal(toWatts(st("sensor.a", "850", "W")), 850);
  assert.equal(toWatts(st("sensor.a", "4.2", "kW")), 4200);
  assert.equal(toWatts(st("sensor.a", "-0.5", "kW")), -500);
  assert.equal(toWatts(st("sensor.a", "1.5", "MW")), 1_500_000);
  assert.equal(toWatts(st("sensor.a", "300")), 300); // ohne Einheit: W
  assert.equal(toWatts(st("sensor.a", "3", "kWh")), null); // keine Leistung
  assert.equal(toWatts(st("sensor.a", "unavailable", "W")), null);
  assert.equal(toWatts(undefined), null);
});

test("powerSensors/powerValues: nur das Medium, fehlende Entität = null; power_invert rechnet erst der Kern", () => {
  const nodes = [
    node("zaehler", "electricity", { power: "sensor.z" }),
    node("pv", "electricity", { power: "sensor.pv", power_invert: true }),
    node("ohne", "electricity", {}),
    node("kessel", "heat", { power: "sensor.k" }),
  ];
  const sensors = powerSensors(nodes, "electricity");
  assert.deepEqual(sensors, { zaehler: "sensor.z", pv: "sensor.pv" });
  assert.deepEqual(powerValues(sensors, { "sensor.pv": st("sensor.pv", "4.2", "kW") }), { zaehler: null, pv: 4200 });
});

test("sensorsChanged: nur relevante Zustandsobjekte zählen", () => {
  const a = st("sensor.z", "1");
  const before = { "sensor.z": a, "light.x": st("light.x", "on") };
  assert.equal(sensorsChanged({ z: "sensor.z" }, undefined, before), true);
  assert.equal(sensorsChanged({ z: "sensor.z" }, before, { ...before, "light.x": st("light.x", "off") }), false);
  assert.equal(sensorsChanged({ z: "sensor.z" }, before, { ...before, "sensor.z": st("sensor.z", "2") }), true);
  assert.equal(sensorsChanged({}, before, {}), false);
});

test("formatPower: W, kW, MW", () => {
  assert.equal(formatPower(849.6, "de"), "850 W");
  assert.equal(formatPower(0, "de"), "0 W");
  assert.equal(formatPower(-4200, "de"), "-4,20 kW");
  assert.equal(formatPower(2350, "en"), "2.35 kW");
  assert.equal(formatPower(12_345, "de"), "12,3 kW");
  assert.equal(formatPower(1_250_000, "de"), "1,25 MW");
});

test("formatEnergy: Wh, kWh, MWh und m³", () => {
  assert.equal(formatEnergy(0.35, "kWh", "de"), "350 Wh");
  assert.equal(formatEnergy(12.34, "kWh", "de"), "12,3 kWh");
  assert.equal(formatEnergy(1234, "kWh", "de"), "1.234 kWh");
  assert.equal(formatEnergy(12_345, "kWh", "de"), "12,3 MWh");
  assert.equal(formatEnergy(1.234, "m³", "de"), "1,23 m³");
  assert.equal(formatEnergy(150, "m³", "en"), "150 m³");
});

test("balanceUnit: m³ bei Volumen-Zählern, sonst kWh", () => {
  const gas = node("gas", "gas", { energy_in: "sensor.gas" });
  assert.equal(balanceUnit(gas, { "sensor.gas": st("sensor.gas", "1", "m³") }), "m³");
  assert.equal(balanceUnit(gas, { "sensor.gas": st("sensor.gas", "1", "kWh") }), "kWh");
  assert.equal(balanceUnit(gas, {}), "kWh");
  assert.equal(balanceUnit(undefined, {}), "kWh");
});
