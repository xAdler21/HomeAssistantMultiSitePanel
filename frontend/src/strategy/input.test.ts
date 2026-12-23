import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as core from "../wasm/pkg/msp_wasm.js";
import type { ConfigPayload, HomeAssistant } from "../shared/types.ts";
import { deviceOf, errorDashboard, hasNavbarResource, registrySnapshot, strategyInput } from "./input.ts";

core.initSync({ module: readFileSync(new URL("../wasm/pkg/msp_wasm_bg.wasm", import.meta.url)) });

const hass = {
  floors: { eg: { floor_id: "eg", name: "Erdgeschoss", level: 0, aliases: [] } },
  areas: {
    kueche: { area_id: "kueche", name: "Küche", floor_id: "eg", icon: null, labels: [], picture: null },
    garten: { area_id: "garten", name: "Garten", floor_id: null, labels: [] },
  },
  devices: { lampe: { id: "lampe", area_id: "kueche", name: "Lampe", name_by_user: "Deckenlampe", via_device_id: null, parent_device_id: null } },
  entities: {
    "light.lampe": { entity_id: "light.lampe", device_id: "lampe", labels: ["favorit"], platform: "demo" },
    "switch.pumpe": { entity_id: "switch.pumpe", area_id: "garten", labels: [], name: "Pumpe" },
  },
  states: { "light.lampe": { entity_id: "light.lampe", state: "on", attributes: {}, last_changed: "" } },
  user: { id: "u1", name: "Demo", is_admin: true },
  language: "de",
  formatEntityName: () => "Deckenlampe",
} as unknown as HomeAssistant;

const payload = {
  sites: {
    sites: [{ id: "birkenweg", name: "Birkenweg 7", icon: "mdi:home", image: null, mode: "floors", floors: ["eg"], areas: ["garten"],
      areas_title: "Außen", important_label: null, users: [], energy_node: null }],
    general: { weather: null, outdoor_temperature: null, hide_label: "ausblenden", favorite_label: "favorit", domains: ["light", "switch"] },
  },
  energy: { nodes: [], edges: [], heating_systems: [] },
  plans: [],
  version: "1.2.0",
} as unknown as ConfigPayload;

test("Registry-Schnappschuss im Format des Kerns", () => {
  const r = registrySnapshot(hass);
  assert.deepEqual(r.entities[0], { entity_id: "light.lampe", device_id: "lampe", area_id: null, labels: ["favorit"], hidden: false, disabled: false, entity_category: null, name: "Deckenlampe" });
  assert.equal(r.entities[1].name, "Pumpe"); // ohne Zustand: Registername
  assert.deepEqual(r.devices[0], { id: "lampe", area_id: "kueche", via_device_id: null, parent_device_id: null, name: "Deckenlampe" });
  assert.deepEqual(r.areas[1], { area_id: "garten", name: "Garten", floor_id: null, labels: [], icon: null });
});

test("Der Rust-Kern nimmt die Eingabe an: Standort-View, Etagen-Subview, navbar", () => {
  const generate = (navbar: boolean) =>
    JSON.parse(core.strategy_generate(JSON.stringify(strategyInput(payload, hass, { navbar, energy: true })))) as {
      views: { path: string; subview?: boolean; sections: { cards: { type: string }[] }[] }[];
    };
  const { views } = generate(false);
  assert.deepEqual(views.map((v) => v.path), ["start", "orte", "birkenweg", "birkenweg-eg"]);
  assert.equal(views[3].subview, true);
  const cards = views.flatMap((v) => v.sections.flatMap((s) => s.cards.map((c) => c.type)));
  assert.ok(cards.includes("custom:multisite-site-card") && cards.includes("custom:multisite-floor-card"));
  assert.ok(!cards.includes("custom:navbar-card"));
  assert.ok(generate(true).views.every((v) => v.sections.at(-1)?.cards[0].type === "custom:navbar-card"));
});

test("Handy- und PC-Version", () => {
  assert.equal(deviceOf(393, true, 393), "phone");
  assert.equal(deviceOf(852, true, 393), "phone"); // Querformat
  assert.equal(deviceOf(700, false, 1080), "phone"); // schmales Fenster
  assert.equal(deviceOf(1024, true, 768), "desktop"); // Tablet
  const profile = { pages: ["start"], sites: [], start: ["sites"], bar: true, labels: false };
  const dashboards = [{ id: "a", name: "A", icon: "mdi:home", phone: { ...profile, pages: ["birkenweg"] }, desktop: profile }];
  const first = (device: "phone" | "desktop") => {
    const input = strategyInput({ ...payload, sites: { ...payload.sites, dashboards } }, hass, { navbar: false, energy: true }, "a", device);
    return (JSON.parse(core.strategy_generate(JSON.stringify(input))) as { views: { path: string }[] }).views[0].path;
  };
  assert.deepEqual([first("phone"), first("desktop")], ["birkenweg", "start"]);
});

test("Wetterkarte nur, wenn es die Entität gibt", () => {
  const sites = (weather: string) => ({ ...payload, sites: { ...payload.sites, general: { ...payload.sites.general, weather } } }) as typeof payload;
  const weather = (id: string) => strategyInput(sites(id), hass, { navbar: false, energy: true }).config.general.weather;
  assert.equal(weather("weather.fehlt"), null);
  assert.equal(weather("light.lampe"), "light.lampe");
  assert.equal(strategyInput({ ...payload, sites: { ...payload.sites, general: { ...payload.sites.general, outdoor_temperature: "sensor.fehlt" } } }, hass, { navbar: false, energy: true }).config.general.outdoor_temperature, null);
});

test("navbar-card als Ressource, Fehler-Dashboard", () => {
  assert.equal(hasNavbarResource([{ url: "/hacsfiles/lovelace-navbar-card/navbar-card.js?hacstag=1" }]), true);
  assert.equal(hasNavbarResource([{ url: "/local/andere.js" }]), false);
  const content = (code: string) => errorDashboard({ language: "de" }, { code, message: "kaputt", issues: [] }).views[0].sections[0].cards[0].content;
  assert.match(content("unknown_command"), /Integration/);
  assert.match(content("bad_json"), /> kaputt/);
});
