import { test } from "node:test";
import assert from "node:assert/strict";
import type { HomeAssistant, SitesConfig } from "../../shared/types.ts";
import {
  canon, diagnoseTarget, draftKey, fieldOf, followSite, history, issuesByField, placed, readDraft, record, redo, registryFromHass, replace, siteIndex, suggestId, undo, writeDraft,
} from "./logic.ts";

test("Vergleich unabhängig von der Reihenfolge der Schlüssel", () => {
  assert.equal(canon({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: 3 } }), canon({ a: { c: 3, d: [2, { x: 2, y: 1 }] }, b: 1 }));
  assert.notEqual(canon({ a: [1, 2] }), canon({ a: [2, 1] }));
});

test("Verlauf: Schritte, Zusammenfassen beim Tippen, Rückgängig und Wiederholen", () => {
  let h = history("a");
  h = record(h, "ab", "name", 1000);
  h = record(h, "abc", "name", 2000); // gleiches Feld kurz danach: ein Schritt
  h = record(h, "abc!", "id", 2100);
  assert.deepEqual(h.past, ["a", "abc"]);
  h = undo(h);
  assert.equal(h.present, "abc");
  h = undo(h);
  assert.equal(h.present, "a");
  assert.equal(undo(h), h, "nichts mehr rückgängig zu machen");
  h = redo(h);
  assert.equal(h.present, "abc");
  h = record(h, "x", "name", 3000);
  assert.deepEqual(h.future, [], "neue Änderung verwirft Wiederholen");
  assert.equal(redo(h), h);
  // nach einer Pause wird es ein eigener Schritt, auch im selben Feld
  assert.equal(record(record(history(1), 2, "k", 0), 3, "k", 5000).past.length, 2);
  // ohne Schlüssel immer ein eigener Schritt
  assert.equal(record(record(history(1), 2, undefined, 0), 3, undefined, 1).past.length, 2);
  const r = replace(h, "saved");
  assert.equal(r.present, "saved");
  assert.equal(r.past, h.past);
  assert.equal(r.key, undefined, "nach dem Ersetzen beginnt Tippen einen neuen Schritt");
});

test("Entwurf im Speicher je Benutzer", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  const saved = { sites: [], general: { domains: ["light"] } } as unknown as SitesConfig;
  const draft = { general: { domains: ["light", "switch"] }, sites: [] } as unknown as SitesConfig;
  writeDraft(storage, "u1", draft, saved, 42);
  assert.deepEqual(readDraft(storage, "u1"), { draft, base: saved, at: 42 });
  assert.equal(readDraft(storage, "u2"), null);
  writeDraft(storage, "u1", { ...saved }, saved);
  assert.equal(data.has(draftKey("u1")), false, "gleich dem gespeicherten Stand: Entwurf entfernt");
  data.set(draftKey("u1"), "{kaputt");
  assert.equal(readDraft(storage, "u1"), null);
  data.set(draftKey("u1"), "[]");
  assert.equal(readDraft(storage, "u1"), null);
  // Entwurf ohne Standortliste oder Allgemein (alte Version, von Hand geändert): sonst stürzt das Formular ab
  data.set(draftKey("u1"), JSON.stringify({ draft: {}, at: 1 }));
  assert.equal(readDraft(storage, "u1"), null);
  data.set(draftKey("u1"), JSON.stringify({ draft: { sites: [], general: null }, at: 1 }));
  assert.equal(readDraft(storage, "u1"), null);
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => undefined };
  assert.doesNotThrow(() => writeDraft(full, "u1", draft, saved));
});

test("ID-Vorschlag aus dem Namen", () => {
  assert.equal(suggestId("Lindenstraße 4a"), "lindenstrasse_4a");
  assert.equal(suggestId("  Am Feld 1 "), "am_feld_1");
  assert.equal(suggestId("Bäckerei Süd-Öst"), "baeckerei_sued_oest");
  assert.equal(suggestId("Café Élan"), "cafe_elan");
  assert.equal(suggestId("!!!"), "standort");
  assert.equal(suggestId("Gartenhaus", ["gartenhaus", "gartenhaus_2"]), "gartenhaus_3");
});

test("Dashboards folgen den Standorten", () => {
  const profile = (pages: string[], sites: string[]) => ({ pages, sites, start: [], bar: true, labels: false });
  const list = [{ id: "a", name: "A", icon: "", phone: profile(["start", "haus"], ["haus", "hof"]), desktop: profile(["start"], ["haus"]) }];
  const [renamed] = followSite(list, "haus", "villa");
  assert.deepEqual([renamed.phone.pages, renamed.phone.sites, renamed.desktop.sites], [["start", "villa"], ["villa", "hof"], ["villa"]]);
  const [removed] = followSite(list, "haus", null);
  assert.deepEqual([removed.phone.pages, removed.phone.sites, removed.desktop.sites], [["start"], ["hof"], ["haus"]]);
  const [last] = followSite([{ ...list[0], phone: profile(["haus"], ["haus"]) }], "haus", null);
  assert.deepEqual([last.phone.pages, last.phone.sites], [["start"], ["haus"]], "war er die einzige Seite, bleibt die Startseite");
});

test("Registry aus hass im Format des Kerns", () => {
  const hass = {
    states: { "light.a": { entity_id: "light.a", state: "on", attributes: { friendly_name: "Licht A" }, last_changed: "" } },
    entities: {
      "light.a": { entity_id: "light.a", device_id: "d1", labels: ["fav"], entity_category: null },
      "switch.b": { entity_id: "switch.b", area_id: "hof", labels: [], hidden: true, name: "Pumpe" },
    },
    devices: { d1: { id: "d1", area_id: "kueche", name: "Gerät", name_by_user: "Mein Gerät", parent_device_id: "p1" } },
    areas: { kueche: { area_id: "kueche", name: "Küche", floor_id: "eg", labels: [] }, hof: { area_id: "hof", name: "Hof", labels: [] } },
    floors: { eg: { floor_id: "eg", name: "EG", level: 0 } },
  } as unknown as HomeAssistant;
  const reg = registryFromHass(hass, [{ label_id: "fav", name: "Favorit", color: "red" }]);
  assert.deepEqual(reg.entities, [
    { entity_id: "light.a", device_id: "d1", area_id: null, labels: ["fav"], hidden: false, disabled: false, entity_category: null, name: "Licht A" },
    { entity_id: "switch.b", device_id: null, area_id: "hof", labels: [], hidden: true, disabled: false, entity_category: null, name: "Pumpe" },
  ]);
  assert.deepEqual(reg.devices, [{ id: "d1", area_id: "kueche", via_device_id: null, parent_device_id: "p1", name: "Mein Gerät" }]);
  assert.deepEqual(reg.areas[1], { area_id: "hof", name: "Hof", floor_id: null, labels: [], icon: null });
  assert.deepEqual(reg.floors, [{ floor_id: "eg", name: "EG", level: 0, icon: null }]);
  assert.deepEqual(reg.labels, [{ label_id: "fav", name: "Favorit" }]);
  // mit formatEntityName (HA ab 2026.4)
  const named = registryFromHass({ ...hass, formatEntityName: () => "Küche Licht A" }, []);
  assert.equal(named.entities[0].name, "Küche Licht A");
});

test("Hinweise den Feldern zuordnen", () => {
  assert.equal(fieldOf("sites[0].floors[2]"), "sites[0].floors");
  assert.equal(fieldOf("sites[1].id"), "sites[1].id");
  assert.equal(fieldOf("sites[3]"), "sites[3]");
  assert.equal(fieldOf(""), "");
  assert.equal(placed("sites[0].floors[2]"), true);
  assert.equal(placed("sites[2]"), true);
  assert.equal(placed("general.domains"), true);
  assert.equal(placed("sites[0].energy_node"), false);
  assert.equal(placed("dashboards[0].phone.pages"), true);
  assert.equal(placed("dashboards[0].id"), false);
  assert.equal(placed(""), false);
  assert.equal(siteIndex("sites[12].areas[0]"), 12);
  assert.equal(siteIndex("general.weather"), null);
  const map = issuesByField([
    { level: "error", code: "floor_in_two_sites", path: "sites[1].floors[0]", message: "a" },
    { level: "warning", code: "duplicate_floor", path: "sites[1].floors[3]", message: "b" },
    { level: "error", code: "missing_name", path: "sites[0].name", message: "c" },
  ]);
  assert.deepEqual(map.get("sites[1].floors")?.map((i) => i.message), ["a", "b"]);
  assert.equal(map.get("sites[0].name")?.length, 1);
});

test("Ziel eines Diagnose-Hinweises", () => {
  assert.deepEqual(diagnoseTarget("sites.sites[2].floors[0]"), { section: "sites", site: 2 });
  assert.deepEqual(diagnoseTarget("sites"), { section: "sites", site: null });
  assert.deepEqual(diagnoseTarget("sites.general.weather"), { section: "general" });
  assert.deepEqual(diagnoseTarget("sites.dashboards[1].phone.pages"), { section: "dashboards" });
  assert.deepEqual(diagnoseTarget("energy.nodes.netz.sensors.power"), { section: "energy" });
  assert.deepEqual(diagnoseTarget("energy"), { section: "energy" });
  assert.deepEqual(diagnoseTarget("automaton.flur.nodes[1]"), { section: "automaton" });
  assert.equal(diagnoseTarget(""), null);
  assert.deepEqual(diagnoseTarget("plans.plans[1].markers[0].entity_id"), { section: "plans" });
  assert.deepEqual(diagnoseTarget("plans"), { section: "plans" });
  assert.equal(diagnoseTarget("fremd.x"), null);
});
