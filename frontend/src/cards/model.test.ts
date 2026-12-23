import { test } from "node:test";
import assert from "node:assert/strict";
import type { HassEntityState, HomeAssistant } from "../shared/types.ts";
import { cardView, entityArea, floorSummary, type Hass, isOpen, navigate, powerText, runnable, siteSummary, stillOn, stubFor, viewPath } from "./model.ts";

const st = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({ entity_id, state, attributes, last_changed: "" });
const ent = (entity_id: string, more: Partial<HomeAssistant["entities"][string]> = {}) => ({ entity_id, labels: [], ...more });

const hass = {
  areas: {
    kueche: { area_id: "kueche", name: "Küche", floor_id: "eg", labels: [] },
    flur: { area_id: "flur", name: "Flur", floor_id: "eg", labels: [] },
    bad: { area_id: "bad", name: "Bad", floor_id: "og", labels: [] },
  },
  floors: {},
  devices: {
    leiste: { id: "leiste", area_id: "kueche" },
    steckdose: { id: "steckdose", area_id: null, parent_device_id: "leiste" },
    hub: { id: "hub", area_id: "flur" },
    funk: { id: "funk", area_id: null, via_device_id: "hub" },
  },
  entities: Object.fromEntries(
    [
      ent("light.decke", { area_id: "kueche" }),
      ent("light.steckdose", { device_id: "steckdose" }), // Bereich vom übergeordneten Gerät
      ent("light.funk", { device_id: "funk" }), // via_device vererbt nichts
      ent("light.versteckt", { area_id: "kueche", hidden: true }),
      ent("light.ausgeblendet", { area_id: "kueche", labels: ["ausblenden"] }),
      ent("switch.config", { area_id: "kueche", entity_category: "config" }),
      ent("switch.kaffee", { area_id: "kueche" }),
      ent("sensor.temp", { area_id: "kueche" }),
      ent("lock.tuer", { area_id: "flur" }),
      ent("binary_sensor.fenster", { area_id: "flur" }),
      ent("binary_sensor.bewegung", { area_id: "flur" }),
      ent("light.bad", { area_id: "bad" }),
    ].map((e) => [e.entity_id, e]),
  ),
  states: Object.fromEntries(
    [
      st("light.decke", "on"), st("light.steckdose", "on"), st("light.funk", "on"), st("light.versteckt", "on"), st("light.ausgeblendet", "on"),
      st("switch.config", "on"), st("switch.kaffee", "off"), st("sensor.temp", "21"), st("lock.tuer", "unlocked"),
      st("binary_sensor.fenster", "on", { device_class: "window" }), st("binary_sensor.bewegung", "on", { device_class: "motion" }), st("light.bad", "off"),
    ].map((s) => [s.entity_id, s]),
  ),
} as unknown as HomeAssistant;

test("Bereich wie Registry::entity_area: Entität, Gerät, übergeordnetes Gerät, nicht der Hub", () => {
  assert.equal(entityArea(hass, hass.entities["light.decke"]), "kueche");
  assert.equal(entityArea(hass, hass.entities["light.steckdose"]), "kueche");
  assert.equal(entityArea(hass, hass.entities["light.funk"]), null);
});

test("Standort: Lichter an ohne ausgeschlossene, offene Türen und Fenster", () => {
  const s = siteSummary(hass, ["kueche", "flur"], "ausblenden");
  assert.equal(s.lights, 2); // decke + steckdose
  assert.deepEqual(s.open, ["lock.tuer", "binary_sensor.fenster"]);
  assert.deepEqual(siteSummary(hass, ["bad"], "ausblenden"), { lights: 0, open: [] });
});

test("Offen je Domain", () => {
  assert.equal(isOpen(st("lock.a", "locked")), false);
  assert.equal(isOpen(st("lock.a", "jammed")), true);
  assert.equal(isOpen(st("cover.tor", "open", { device_class: "garage" })), true);
  assert.equal(isOpen(st("cover.rollo", "open", { device_class: "shutter" })), false);
  assert.equal(isOpen(st("binary_sensor.t", "off", { device_class: "door" })), false);
  assert.equal(isOpen(undefined), false);
});

test("Etage: Räume, Geräte der Domains, davon an", () => {
  assert.deepEqual(floorSummary(hass, "eg", { domains: ["light", "switch", "lock"], hide_label: "ausblenden" }), { rooms: 2, devices: 4, on: 3 });
  assert.deepEqual(floorSummary(hass, "og", { domains: ["light"], hide_label: "ausblenden" }), { rooms: 1, devices: 1, on: 0 });
  assert.deepEqual(floorSummary(hass, "dach", { domains: ["light"], hide_label: "" }), { rooms: 0, devices: 0, on: 0 });
});

test("Leistung: Vorzeichen umkehren, HA formatiert, ohne Zahl nichts", () => {
  const node = (power: string, power_invert = false) => ({ sensors: { power, power_invert } }) as never;
  const h = { states: { "sensor.p": st("sensor.p", "-1200", { unit_of_measurement: "W" }), "sensor.x": st("sensor.x", "unavailable") } } as unknown as Hass;
  assert.equal(powerText(h, node("sensor.p")), "-1200 W");
  assert.equal(powerText(h, node("sensor.p", true)), "1200 W");
  assert.equal(powerText({ ...h, formatEntityState: (_s, v) => `${v} (HA)` }, node("sensor.p", true)), "1200 (HA)");
  assert.equal(powerText(h, node("sensor.x")), undefined);
  assert.equal(powerText(h, undefined), undefined);
});

test("Pfade: View neben dem aktuellen im selben Dashboard", () => {
  assert.equal(viewPath("/zuhause/start", "firma"), "/zuhause/firma");
  assert.equal(viewPath("/dashboard-zuhause/firma-eg", "firma"), "/dashboard-zuhause/firma");
  assert.equal(viewPath("/", "firma"), "/lovelace/firma");
  assert.equal(cardView({ site: "firma" }), "firma");
  assert.equal(cardView({ site: "firma", floor: "eg" }), "firma-eg");
  assert.equal(cardView({ site: "firma", floor: "eg", view: "eigen" }), "eigen");
});

test("Startwert der Kartenauswahl: ohne Entwürfe (fehlen im Dashboard), Etage vom ersten Standort mit Etagen", () => {
  const sites = [{ id: "alt", draft: true }, { id: "feld" }, { id: "haus" }] as never;
  const resolved = { alt: { floors: ["a"], areas: [], extra_areas: [] }, feld: { floors: [], areas: [], extra_areas: [] }, haus: { floors: ["eg", "og"], areas: [], extra_areas: [] } };
  assert.deepEqual(stubFor(sites, resolved, false), { site: "feld" });
  assert.deepEqual(stubFor(sites, resolved, true), { site: "haus", floor: "eg" });
  assert.deepEqual(stubFor([], {}, false), {});
  assert.deepEqual(stubFor(sites, {}, true), {});
});

test("Panik und Alles aus: nur Geräte, die es können und erreichbar sind", () => {
  const state = (entity_id: string, value: string, supported_features?: number) => [entity_id, { entity_id, state: value, attributes: { supported_features }, last_changed: "" }] as const;
  const hass = {
    states: Object.fromEntries([state("light.a", "on"), state("light.weg", "unavailable"), state("cover.a", "closed", 15), state("cover.nur_position", "closed", 4),
      state("media_player.a", "playing", 256), state("media_player.ohne", "playing", 1), state("media_player.aus", "standby", 256), state("script.gute_nacht", "off")]),
  };
  assert.deepEqual(
    runnable(hass, [
      { action: "light.turn_on", entity_id: ["light.a", "light.weg", "light.fehlt"] },
      { action: "cover.open_cover", entity_id: ["cover.a", "cover.nur_position"] },
      { action: "fan.turn_off", entity_id: ["fan.fehlt"] },
    ]),
    [{ action: "light.turn_on", entity_id: ["light.a"] }, { action: "cover.open_cover", entity_id: ["cover.a"] }],
  );
  const off = [
    { action: "light.turn_off", entity_id: ["light.a", "light.weg"] },
    { action: "media_player.turn_off", entity_id: ["media_player.a", "media_player.ohne", "media_player.aus"] },
    { action: "script.turn_on", entity_id: ["script.gute_nacht"] },
  ];
  assert.equal(stillOn(hass, off), 2);
});

test("navigate merkt sich, woher man kam: danach richtet sich der Zurück-Pfeil von HA", () => {
  const pushed: unknown[][] = [];
  const g = globalThis as Record<string, unknown>;
  const before = [g.history, g.location, g.window];
  Object.assign(g, { history: { pushState: (...a: unknown[]) => pushed.push(a) }, location: { pathname: "/zuhause/start", search: "" }, window: new EventTarget() });
  navigate("/zuhause/birkenweg");
  [g.history, g.location, g.window] = before;
  assert.deepEqual(pushed, [[{ from: "/zuhause/start" }, "", "/zuhause/birkenweg"]]);
});
