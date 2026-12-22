import { test } from "node:test";
import assert from "node:assert/strict";
import type { PlansConfig } from "../../../shared/ws.ts";
import { findEntities, groupBySite, newPlan, patchMarker, planIssue, plansDraftKey, readPlansDraft, writePlansDraft } from "./logic.ts";

const marker = (entity_id: string) => ({ entity_id, x: 1, y: 2, name: null, icon: null });
const cfg = (): PlansConfig => ({
  plans: [
    { ...newPlan("hof", "Hof", "a"), draft: true, extra: 1, markers: [{ ...marker("light.a"), draft: true, note: "x" }, marker("light.b")] },
    newPlan("lose", "Lose", null),
    newPlan("weg", "Weg", "gibt_es_nicht"),
    newPlan("eg", "EG", "a"),
  ],
});

test("Punkt ändern behält draft und unbekannte Schlüssel, Eingabe unverändert", () => {
  const before = cfg();
  const next = patchMarker(before, 0, 0, { x: 50, y: 60 });
  assert.deepEqual(next.plans[0].markers[0], { ...marker("light.a"), x: 50, y: 60, draft: true, note: "x" });
  assert.deepEqual([next.plans[0].draft, next.plans[0].extra, next.plans[0].markers[1]], [true, 1, marker("light.b")]);
  assert.deepEqual(before, cfg());
});

test("Pfade der Prüfung", () => {
  assert.deepEqual(planIssue(cfg(), { path: "plans[0].markers[1].entity_id" }), { plan: 0, marker: 1, field: "entity_id" });
  assert.deepEqual(planIssue(cfg(), { path: "plans[0].markers[1]" }), { plan: 0, marker: 1, field: "" });
  assert.deepEqual(planIssue(cfg(), { path: "plans[1].name" }), { plan: 1, field: "name" });
  assert.equal(planIssue(cfg(), { path: "plans[9].name" }), null);
  assert.equal(planIssue(cfg(), { path: "" }), null);
});

test("Gruppen nach Standort, Rest am Ende", () => {
  assert.deepEqual(groupBySite(cfg(), ["b", "a"]), [{ site: "a", plans: [0, 3] }, { site: null, plans: [1, 2] }]);
});

test("Entitätssuche: alle Wörter in Name oder ID", () => {
  const items = [{ id: "light.hof", name: "Hofbeleuchtung" }, { id: "cover.hoftor", name: "Hoftor" }];
  assert.deepEqual(findEntities(items, "HOF light").map((x) => x.id), ["light.hof"]);
  assert.equal(findEntities(items, " ").length, 2);
});

test("Entwurf im Browser", () => {
  const memory = new Map<string, string>();
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) };
  writePlansDraft(storage, "u", cfg(), { plans: [] }, 5);
  assert.deepEqual(readPlansDraft(storage, "u"), { draft: cfg(), base: { plans: [] }, at: 5 });
  writePlansDraft(storage, "u", cfg(), cfg());
  assert.equal(memory.size, 0);
  memory.set(plansDraftKey("u"), JSON.stringify({ draft: { plans: [{}] }, at: 1 }));
  assert.equal(readPlansDraft(storage, "u"), null, "Punkte fehlen: verwerfen");
});
