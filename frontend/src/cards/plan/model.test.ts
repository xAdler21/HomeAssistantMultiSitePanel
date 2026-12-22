import { test } from "node:test";
import assert from "node:assert/strict";
import type { HassEntityState } from "../../shared/types.ts";
import { HOME, MAX_ZOOM, markerIcon, pan, pinch, signedPath, SIGN_SECONDS, tapToggles, tone, toPercent, wheelFactor, zoomAt } from "./model.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("Zoom: der Punkt unter dem Zeiger bleibt, das Bild deckt immer den Rahmen", () => {
  const at = { x: 0.75, y: 0.5 };
  const v = zoomAt(HOME, at, 2);
  assert.deepEqual(v, { s: 2, x: -0.75, y: -0.5 });
  assert.deepEqual(toPercent(v, at), { x: 75, y: 50 });
  assert.deepEqual(zoomAt(v, { x: 0, y: 0 }, 0.1), { s: 1, x: 0, y: 0 }, "herausgezoomt = Ausgangslage");
  assert.equal(zoomAt(HOME, at, 100).s, MAX_ZOOM);
  assert.deepEqual(pan(v, -5, 5), { s: 2, x: -1, y: 0 }, "nicht über den Rand");
  assert.deepEqual(pan(HOME, 0.3, 0.3), HOME, "ohne Zoom nichts zu verschieben");
});

test("Zwei Finger: Abstand zoomt, Mitte verschiebt; Pixel statt Anteile", () => {
  const size = { w: 400, h: 200 };
  const v = pinch(HOME, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.5 }, { x: 1, y: 0.5 }, size);
  near(v.s, 2);
  // senkrecht 100 px gegen waagrecht 100 px: gleicher Abstand, kein Zoom
  near(pinch({ s: 2, x: -0.5, y: -0.5 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.5 }, { x: 0.5, y: 1 }, size).s, 2);
});

test("Rad: ein Raster zoomt spürbar, aber begrenzt; Zeilen wie Pixel", () => {
  assert.ok(wheelFactor({ deltaY: -100, deltaMode: 0 }) > 1.2 && wheelFactor({ deltaY: -100, deltaMode: 0 }) < 1.3);
  assert.equal(wheelFactor({ deltaY: 3, deltaMode: 1 }), wheelFactor({ deltaY: 100, deltaMode: 0 }));
});

test("Prozent: gerundet und auf das Bild begrenzt", () => {
  assert.deepEqual(toPercent(HOME, { x: 1 / 3, y: 1.2 }), { x: 33.33, y: 100 });
});

const s = (state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: "x.y", state, attributes, last_changed: "" }) as HassEntityState;

test("Zustand der Punkte", () => {
  assert.equal(tone(undefined), "unavailable");
  assert.equal(tone(s("unavailable")), "unavailable");
  assert.equal(tone(s("unknown")), "off");
  assert.equal(tone(s("21.4")), "off");
  assert.equal(tone(s("on")), "on");
  assert.equal(tone(s("armed_away")), "on");
  assert.equal(tone(s("locked")), "off");
});

test("Antippen schaltet nur Harmloses", () => {
  assert.equal(tapToggles("light.hof", s("off")), true);
  assert.equal(tapToggles("light.hof", s("unavailable")), false);
  assert.equal(tapToggles("cover.rollladen", s("open", { device_class: "shutter" })), true);
  for (const [id, attributes] of [
    ["cover.tor", { device_class: "garage" }], ["cover.tor", { device_class: "gate" }], ["cover.tor", { device_class: "door" }], ["cover.tor", {}],
    ["lock.haus", {}], ["alarm_control_panel.haus", {}], ["valve.wasser", {}], ["sensor.temperatur", {}], ["button.tor", {}], ["group.alles", {}],
  ] as const) {
    assert.equal(tapToggles(id, s("on", attributes)), false, id);
  }
});

test("Icon: Punkt vor Register vor Attribut vor Domain", () => {
  const m = { entity_id: "light.hof", icon: null };
  assert.equal(markerIcon({ ...m, icon: "mdi:a" }, s("on", { icon: "mdi:c" }), "mdi:b"), "mdi:a");
  assert.equal(markerIcon(m, s("on", { icon: "mdi:c" }), "mdi:b"), "mdi:b");
  assert.equal(markerIcon(m, s("on", { icon: "mdi:c" })), "mdi:c");
  assert.equal(markerIcon(m, s("on")), "mdi:lightbulb-on");
  assert.equal(markerIcon({ entity_id: "cover.tor", icon: null }, s("closed", { device_class: "gate" })), "mdi:garage-variant");
  assert.equal(markerIcon({ entity_id: "foo.bar", icon: null }, undefined), "mdi:map-marker");
});

test("Signierte Pfade: merken, abgelaufen oder fehlgeschlagen neu signieren", async () => {
  const memory = new Map<string, string>();
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };
  let n = 0;
  const sign = async () => `/bild?authSig=${++n}`;
  const get = (fresh = false, now = 1000, user = "u") => signedPath(storage, user, "plan-1.png", sign, fresh, now);
  assert.deepEqual(await Promise.all([get(), get()]), ["/bild?authSig=1", "/bild?authSig=1"], "gleichzeitig nur einmal");
  assert.equal(await get(), "/bild?authSig=1");
  assert.equal(await get(true), "/bild?authSig=2", "nach einem Ladefehler");
  assert.equal(await get(), "/bild?authSig=2");
  assert.equal(await get(false, 1000 + SIGN_SECONDS * 1000), "/bild?authSig=3", "abgelaufen");
  assert.equal(await get(false, 1000, "anderer"), "/bild?authSig=4", "je Benutzer");
  memory.set("multisite-image:u:plan-1.png", "{kaputt");
  assert.equal(await get(), "/bild?authSig=5");
  await assert.rejects(signedPath(storage, "u", "weg.png", () => Promise.reject(new Error("offline"))));
  assert.equal(await signedPath(storage, "u", "weg.png", sign), "/bild?authSig=6", "Fehler wird nicht gemerkt");
});
