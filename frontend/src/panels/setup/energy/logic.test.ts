import { test } from "node:test";
import assert from "node:assert/strict";
import type { EnergyConfig, Issue } from "../../../shared/types.ts";
import {
  childrenOf, emptyEnergy, energyDraftKey, KINDS, kindsOf, MEDIA, newNode, nodeIssue, PARTS, parentsOf, readEnergyDraft, removeNode, renameNode, sensorKeys, sensorMatches, setHidden, setParents,
  suppliers, tabOf, TABS, withSensors, writeEnergyDraft,
} from "./logic.ts";

const cfg = (): EnergyConfig => ({
  nodes: [newNode("netz", "Netz", "electricity"), newNode("zaehler", "Zähler", "electricity"), { ...newNode("kessel", "Kessel", "heat"), kind: "boiler" }],
  edges: [
    { from: "netz", to: "zaehler", extra: 1 } as EnergyConfig["edges"][number],
    { from: "zaehler", to: "kessel" },
  ],
  heating_systems: [{ id: "h", node: "kessel", template: "generic", mapping: {}, circuits: [] }],
});

test("Umbenennen zieht Kanten und Heizanlagen mit", () => {
  const next = renameNode(cfg(), 2, "therme")!;
  assert.equal(next.nodes[2].id, "therme");
  assert.deepEqual(next.edges[1], { from: "zaehler", to: "therme" });
  assert.equal(next.heating_systems[0].node, "therme");
  assert.equal((next.edges[0] as { extra?: number }).extra, 1, "unbeteiligte Kante bleibt unverändert");
  const z = renameNode(cfg(), 1, "z")!;
  assert.deepEqual(z.edges.map((e) => [e.from, e.to]), [["netz", "z"], ["z", "kessel"]]);
  assert.equal(renameNode(cfg(), 1, "netz"), null, "vergebene ID: abgelehnt");
  const c = cfg();
  assert.equal(renameNode(c, 1, "zaehler"), c, "gleiche ID: unverändert");
  assert.equal(renameNode(c, 9, "x"), null);
});

test("Umbenennen bei doppelter ID lässt Kanten beim anderen Knoten", () => {
  const c = cfg();
  c.nodes.push(newNode("zaehler", "Zweiter", "electricity"));
  const next = renameNode(c, 3, "zaehler_2")!;
  assert.equal(next.nodes[3].id, "zaehler_2");
  assert.deepEqual(next.edges, c.edges);
});

test("Löschen entfernt die Kanten des Knotens, Heizanlagen bleiben", () => {
  const next = removeNode(cfg(), 1);
  assert.deepEqual(next.nodes.map((n) => n.id), ["netz", "kessel"]);
  assert.deepEqual(next.edges, []);
  assert.equal(next.heating_systems.length, 1);
  assert.equal(removeNode(emptyEnergy(), 0).nodes.length, 0);
});

test("Reiter: jedes Medium hat genau einen, Bausteine passen dazu", () => {
  assert.deepEqual(Object.values(TABS).flatMap((t) => t.media as readonly string[]).sort(), [...MEDIA].sort());
  for (const [tab, parts] of Object.entries(PARTS))
    for (const [key, kind, medium] of parts) assert.ok((KINDS as readonly string[]).includes(kind) && tabOf(medium) === tab, key);
});

test("Formular: nur, was zu Reiter, Art und Medium passt", () => {
  assert.ok(!kindsOf("electricity").includes("boiler") && kindsOf("heating").includes("boiler") && kindsOf("water").includes("building"));
  const node = (kind: string, medium: EnergyConfig["nodes"][number]["medium"]) => ({ ...newNode("x", "X", medium), kind });
  assert.deepEqual(sensorKeys(node("meter", "gas")), ["power", "energy_in"]);
  assert.deepEqual(sensorKeys(node("meter", "electricity")), ["power", "energy_in", "energy_out"]);
  assert.deepEqual(sensorKeys(node("boiler", "heat")), ["power", "energy_out"]);
  assert.deepEqual(sensorKeys({ ...node("meter", "gas"), sensors: { energy_out: "sensor.x" } }), ["power", "energy_in", "energy_out"], "Eingetragenes bleibt");

  const c = cfg();
  c.nodes.push(node("meter", "gas"), { ...node("generator", "water"), id: "brunnen" });
  const ids = (id: string) => suppliers(c, c.nodes.find((n) => n.id === id)!).map((n) => n.id);
  assert.deepEqual(ids("zaehler"), ["netz"], "Strom nur von Strom");
  assert.deepEqual(ids("kessel"), ["netz", "zaehler", "x"], "Kessel auch von Strom, nie von Wasser");
  c.edges.push({ from: "brunnen", to: "netz" });
  assert.deepEqual(ids("netz"), ["zaehler", "brunnen"], "vorhandene Verbindung bleibt abwählbar");
});

test("Ausblenden: der Rahmen nimmt seine Mitglieder mit", () => {
  const c = cfg();
  c.nodes.push({ ...newNode("g", "Hof", "electricity"), kind: "group" });
  c.edges.push({ from: "g", to: "zaehler" });
  const off = setHidden(c, "g", true);
  assert.deepEqual(off.nodes.filter((n) => n.hidden).map((n) => n.id), ["zaehler", "g"]);
  assert.equal(JSON.stringify(setHidden(off, "g", false)), JSON.stringify(c), "wieder gezeigt: wie vorher");
});

test("Messung folgt den Sensoren", () => {
  const n = newNode("x", "X", "gas");
  const full = { ...n, ...withSensors(n, { energy_in: "sensor.gas" }) };
  assert.equal(full.measurement, "full");
  assert.equal(withSensors(full, { energy_in: null }).measurement, "none");
  assert.equal(withSensors({ ...full, measurement: "partial" }, { energy_in: null }).measurement, "partial");
  assert.equal(withSensors({ ...n, measurement: "planned" }, { power: "sensor.p" }).measurement, "planned");
});

test("Gruppe löschen: ihre Versorgung geht auf die Mitglieder über", () => {
  const c = cfg();
  c.nodes.push({ ...newNode("g", "Hof", "electricity"), kind: "group" });
  c.edges = [{ from: "netz", to: "g" }, { from: "g", to: "zaehler" }, { from: "g", to: "kessel" }];
  const next = removeNode(c, 3);
  assert.deepEqual(next.edges, [{ from: "netz", to: "zaehler" }, { from: "netz", to: "kessel" }]);
  // mit eigener Leitung bleibt es bei der
  c.edges.push({ from: "zaehler", to: "kessel" });
  assert.deepEqual(removeNode(c, 3).edges, [{ from: "zaehler", to: "kessel" }, { from: "netz", to: "zaehler" }]);
});

test("Eltern setzen", () => {
  let c = setParents(cfg(), "kessel", ["netz", "zaehler"]);
  assert.deepEqual(parentsOf(c, "kessel"), ["zaehler", "netz"]);
  c = setParents(c, "zaehler", []);
  assert.deepEqual(childrenOf(c, "netz"), ["kessel"]);
  assert.equal(c.edges.some((e) => e.to === "zaehler"), false);
  const kept = setParents(cfg(), "zaehler", ["netz"]);
  assert.equal((kept.edges[0] as { extra?: number }).extra, 1, "vorhandene Kante behält ihre Schlüssel");
});

test("Hinweise an den Feldern", () => {
  const c = cfg();
  const at = (path: string, node: string | null = null) => nodeIssue(c, { level: "error", code: "x", path, message: "", node } as Issue);
  assert.deepEqual(at("nodes[1].id"), { index: 1, field: "id" });
  assert.deepEqual(at("nodes[0].sensors.power"), { index: 0, field: "sensors.power" });
  assert.equal(at("nodes[0].position"), null, "kein Feld im Formular");
  assert.equal(at("nodes[7].id"), null);
  assert.deepEqual(at("edges[1].from"), { index: 2, field: "parents" });
  assert.deepEqual(at("edges[0]"), { index: 1, field: "parents" });
  assert.deepEqual(at("edges", "zaehler"), { index: 1, field: "parents" }, "Zyklus");
  assert.equal(at("edges", "fehlt"), null);
  c.edges.push({ from: "netz", to: "fehlt" });
  assert.equal(at("edges[2].to"), null, "Ziel unbekannt: oben in der Liste");
  assert.equal(at("heating_systems[0].node"), null);
});

test("Sensor-Filter nach device_class und Einheit", () => {
  const s = (attributes: Record<string, unknown>) => ({ attributes });
  assert.equal(sensorMatches("sensor.p", s({ device_class: "power", unit_of_measurement: "W" }), "power", "electricity"), true);
  assert.equal(sensorMatches("sensor.p", s({ unit_of_measurement: "kW" }), "power", "heat"), true);
  assert.equal(sensorMatches("sensor.t", s({ device_class: "temperature", unit_of_measurement: "°C" }), "power", "electricity"), false);
  assert.equal(sensorMatches("binary_sensor.p", s({ device_class: "power" }), "power", "electricity"), false);
  assert.equal(sensorMatches("sensor.e", s({ device_class: "energy", unit_of_measurement: "kWh" }), "energy_in", "electricity"), true);
  assert.equal(sensorMatches("sensor.g", s({ device_class: "gas", unit_of_measurement: "m³" }), "energy_in", "gas"), true);
  assert.equal(sensorMatches("sensor.g", s({ device_class: "gas", unit_of_measurement: "m³" }), "energy_in", "electricity"), false);
  assert.equal(sensorMatches("input_number.oel", s({ unit_of_measurement: "L" }), "energy_in", "oil"), true, "Eingabe-Helfer für Öl");
  assert.equal(sensorMatches("sensor.b", s({ device_class: "battery", unit_of_measurement: "%" }), "soc", "electricity"), true);
  assert.equal(sensorMatches("sensor.h", s({ device_class: "humidity", unit_of_measurement: "%" }), "soc", "electricity"), false);
  assert.equal(sensorMatches("sensor.x", undefined, "power", "electricity"), false);
});

test("Entwurf im Speicher je Benutzer", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  const saved = cfg();
  const draft = removeNode(saved, 0);
  writeEnergyDraft(storage, "u1", draft, saved, 42);
  assert.deepEqual(readEnergyDraft(storage, "u1"), { draft, base: saved, at: 42 });
  assert.equal(readEnergyDraft(storage, "u2"), null);
  writeEnergyDraft(storage, "u1", structuredClone(saved), saved);
  assert.equal(data.has(energyDraftKey("u1")), false, "gleich dem gespeicherten Stand: entfernt");
  for (const bad of ["{kaputt", "[]", JSON.stringify({ draft: { nodes: [] }, at: 1 }), JSON.stringify({ draft: emptyEnergy() })]) {
    data.set(energyDraftKey("u1"), bad);
    assert.equal(readEnergyDraft(storage, "u1"), null, bad);
  }
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => undefined };
  assert.doesNotThrow(() => writeEnergyDraft(full, "u1", draft, saved));
});
