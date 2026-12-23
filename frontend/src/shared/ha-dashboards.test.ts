import { test } from "node:test";
import assert from "node:assert/strict";
import { createHaDashboard, haDashboards, orphans, showing, syncHaDashboards, urlPath } from "./ha-dashboards.ts";
import type { Dashboard, HomeAssistant } from "./types.ts";

const dash = (id: string, name = id): Dashboard => ({ id, name, icon: "mdi:home" }) as Dashboard;

/** HA mit einem alten Dashboard ohne `dashboard:`, einem fremden und einem aus YAML */
function fakeHass() {
  const list = [
    { id: "haus_app", url_path: "haus-app", title: "Haus", mode: "storage" },
    { id: "multisite_licht", url_path: "multisite-licht", title: "Fremd", mode: "storage" },
    { url_path: "yaml-app", title: "YAML", mode: "yaml" },
  ] as { id?: string; url_path: string; title: string; mode: string }[];
  const configs: Record<string, unknown> = {
    "haus-app": { strategy: { type: "custom:multisite" } },
    "multisite-licht": { views: [] },
    "yaml-app": { strategy: { type: "custom:multisite" } },
  };
  const log: string[] = [];
  const broken = new Set<string>();
  const callWS = async (msg: Record<string, unknown>) => {
    const url = String(msg.url_path);
    if (msg.type === "lovelace/dashboards/list") return [...list];
    if (msg.type === "lovelace/config") {
      if (!configs[url]) throw { code: "config_not_found", message: "" };
      return configs[url];
    }
    if (broken.has(String(msg.dashboard_id))) throw { code: "unknown_error", message: "kaputt" };
    log.push([msg.type, msg.dashboard_id ?? url, msg.title ?? "", msg.type === "lovelace/dashboards/update" ? (msg.icon ?? "") : ""].join(" ").trim());
    if (msg.type === "lovelace/dashboards/create") list.push({ id: url.replaceAll("-", "_"), url_path: url, title: String(msg.title), mode: "storage" });
    if (msg.type === "lovelace/config/save") configs[url] = msg.config;
    if (msg.type === "lovelace/dashboards/delete") list.splice(list.findIndex((d) => d.id === msg.dashboard_id), 1);
    return null;
  };
  return { hass: { callWS } as unknown as HomeAssistant, log, list, configs, broken };
}

test("Adresse in HA", () => {
  assert.equal(urlPath("licht"), "multisite-licht");
  assert.equal(urlPath("haus__am_see_"), "multisite-haus-am-see");
});

test("Anlegen, Umbenennen und Löschen folgen der Einrichtung", async () => {
  const { hass, log } = fakeHass();
  assert.deepEqual((await haDashboards(hass)).map((d) => d.url_path), ["haus-app", "yaml-app"]);
  assert.equal(await syncHaDashboards(hass, [dash("zuhause")], [dash("zuhause")]), undefined);

  await syncHaDashboards(hass, [dash("zuhause")], [dash("zuhause", "Daheim"), dash("firma", "Firma")]);
  assert.deepEqual(log.splice(0), [
    "lovelace/dashboards/update haus_app Daheim", // ohne `dashboard:` das erste; YAML bleibt, wie es ist
    "lovelace/dashboards/create multisite-firma Firma",
    "lovelace/config/save multisite-firma",
  ]);
  const list = await haDashboards(hass);
  assert.deepEqual(showing(list, "firma", "zuhause").map((d) => d.url_path), ["multisite-firma"]);

  await syncHaDashboards(hass, [dash("zuhause"), dash("firma")], [dash("zuhause")]);
  assert.deepEqual(log.splice(0), ["lovelace/dashboards/delete multisite_firma"]);
});

test("Ein fremdes Dashboard mit derselben Adresse bleibt unberührt", async () => {
  const { hass, log } = fakeHass();
  const errors = await syncHaDashboards(hass, [dash("zuhause")], [dash("zuhause"), dash("licht"), dash("firma")]);
  assert.match(String(errors), /multisite-licht/);
  assert.deepEqual(log, ["lovelace/dashboards/create multisite-firma firma", "lovelace/config/save multisite-firma"], "das andere wird trotzdem angelegt");
});

test("Nur das Symbol geändert: der Name in HA bleibt", async () => {
  const { hass, log } = fakeHass();
  await syncHaDashboards(hass, [dash("zuhause")], [{ ...dash("zuhause"), icon: "mdi:star" }]);
  assert.deepEqual(log, ["lovelace/dashboards/update haus_app  mdi:star"]);
});

test("Misslungenes Löschen bleibt als verwaister Eintrag sichtbar", async () => {
  const { hass, broken } = fakeHass();
  const both = [dash("zuhause"), dash("firma")];
  await syncHaDashboards(hass, both.slice(0, 1), both);
  assert.deepEqual(orphans(await haDashboards(hass), both), []);
  broken.add("multisite_firma");
  assert.equal((await syncHaDashboards(hass, both, both.slice(0, 1)))?.length, 1);
  assert.deepEqual(orphans(await haDashboards(hass), both.slice(0, 1)).map((x) => x.url_path), ["multisite-firma"]);
});

test("Standard-Dashboard nur einmal, abgerissene Verbindung überschreibt nichts", async () => {
  const { hass, log, list, configs } = fakeHass();
  configs["null"] = configs["lovelace"] = { strategy: { type: "custom:multisite" } };
  assert.equal((await haDashboards(hass)).filter((d) => d.url_path === null).length, 1);
  list.push({ id: "lovelace", url_path: "lovelace", title: "Übersicht", mode: "storage" });
  assert.deepEqual((await haDashboards(hass)).map((d) => d.url_path), ["haus-app", "yaml-app", "lovelace"]);
  const { callWS } = hass;
  hass.callWS = (async (msg: { type: string }) => {
    if (msg.type === "lovelace/config") throw { code: 3, message: "Connection lost" };
    return callWS(msg);
  }) as typeof callWS;
  await assert.rejects(createHaDashboard(hass, dash("licht")));
  assert.deepEqual(log, []);
});
