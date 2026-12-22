import { test } from "node:test";
import assert from "node:assert/strict";
import type { EnergyNode } from "../../shared/types.ts";
import { balanceRows, bars, changeText, incomplete, rangeLabel, tableRows, type BalanceNode } from "./model.ts";

const node = (id: string, kind: string, name = ""): EnergyNode =>
  ({ id, medium: "electricity", kind, name, site: null, floor: null, measurement: "full", sensors: {}, position: null }) as EnergyNode;
const value = (v: Partial<BalanceNode>): BalanceNode => ({ in: null, out: null, untracked: null, complete: true, previous_in: null, change_pct: null, ...v });

const nodes = [node("netz", "grid", "Netz"), node("zaehler", "meter", "Zähler"), node("pv", "pv", "PV"), node("werkstatt", "building", "Werkstatt"),
  node("halle", "building", "Halle"), node("plan", "building")];
const balance = {
  nodes: {
    zaehler: value({ in: 120, out: 30, untracked: 12.5, complete: true, change_pct: 8 }),
    pv: value({ out: 45 }),
    werkstatt: value({ in: 40 }),
    halle: value({ in: 55, change_pct: -3 }),
    netz: value({ complete: false }),
    plan: value({}),
  },
  total: { in: 120, out: 30 },
};

test("balanceRows: Reihenfolge der Konfiguration, Name fällt auf die ID zurück, fehlende Knoten weg", () => {
  const rows = balanceRows([...nodes, node("fremd", "building")], balance);
  assert.deepEqual(rows.map((r) => r.id), ["netz", "zaehler", "pv", "werkstatt", "halle", "plan"]);
  assert.equal(rows.at(-1)!.name, "plan");
});

test("tableRows: nur Knoten mit Wert", () => {
  assert.deepEqual(tableRows(balanceRows(nodes, balance)).map((r) => r.id), ["zaehler", "pv", "werkstatt", "halle"]);
});

test("bars: Gebäude, Erzeuger und Rest, absteigend", () => {
  assert.deepEqual(bars(balanceRows(nodes, balance)).map((b) => [b.id, b.type, b.value]), [
    ["halle", "in", 55],
    ["pv", "out", 45],
    ["werkstatt", "in", 40],
    ["zaehler", "rest", 12.5],
  ]);
});

test("bars: ohne Gebäude alle Knoten mit Verbrauch; negativer Rest bleibt weg", () => {
  const only = { nodes: { zaehler: value({ in: 10, untracked: -2 }), gas: value({ in: 3 }) }, total: { in: 10, out: null } };
  const rows = balanceRows([node("zaehler", "meter"), node("gas", "meter")], only);
  assert.deepEqual(bars(rows).map((b) => [b.id, b.type]), [["zaehler", "in"], ["gas", "in"]]);
  assert.deepEqual(bars([]), []);
});

test("bars: Gruppe mit eigenem Zähler zählt wie ein Gebäude, ohne Wert fehlt sie", () => {
  const values = { nodes: { hof: value({ in: 8 }), feld: value({}) }, total: { in: 8, out: null } };
  assert.deepEqual(bars(balanceRows([node("hof", "group"), node("feld", "group")], values)).map((b) => b.id), ["hof"]);
});

test("incomplete: Knoten ohne Werte aller Abnehmer", () => {
  assert.deepEqual(incomplete(balanceRows(nodes, balance)), ["Netz"]);
});

test("rangeLabel: Tag, Woche (Ende exklusiv), Monat, Jahr in der Zeitzone von HA", () => {
  const tz = "Europe/Berlin";
  assert.match(rangeLabel("day", "2026-12-21T00:00:00+01:00", "2026-12-22T00:00:00+01:00", "de", tz), /21\. Dez\. 2026/);
  const week = rangeLabel("week", "2026-12-21T00:00:00+01:00", "2026-12-28T00:00:00+01:00", "de", tz);
  assert.match(week, /21\./);
  assert.match(week, /27\. Dez\. 2026/);
  assert.equal(rangeLabel("month", "2026-12-01T00:00:00+01:00", "2027-01-01T00:00:00+01:00", "de", tz), "Dezember 2026");
  assert.equal(rangeLabel("month", "2026-12-01T00:00:00+01:00", "2027-01-01T00:00:00+01:00", "en", tz), "December 2026");
  assert.equal(rangeLabel("year", "2026-01-01T00:00:00+01:00", "2027-01-01T00:00:00+01:00", "de", tz), "2026");
});

test("changeText: Vorzeichen und ganze Prozent", () => {
  assert.equal(changeText(12.4, "de"), "+12 %");
  assert.equal(changeText(-5.6, "de"), "−6 %");
  assert.equal(changeText(0.2, "de"), "±0 %");
});
