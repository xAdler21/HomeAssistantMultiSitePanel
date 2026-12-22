import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import type { HassEntityState } from "../../shared/types.ts";
import { BlobImage, HOME, MAX_ZOOM, markerIcon, pan, pinch, tapToggles, tone, toPercent, wheelFactor, zoomAt } from "./model.ts";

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

test("Bild: freigeben beim Wechsel, späte Antworten verfallen, Fehler melden", async () => {
  const shown: { url?: string; error?: unknown }[] = [];
  const last = () => shown.at(-1)!;
  const image = new BlobImage((url, error) => shown.push({ url, error }));
  await image.load(async () => new Blob(["a"]));
  const first = last().url!;
  assert.ok(resolveObjectURL(first));

  let late!: (blob: Blob) => void;
  let signal!: AbortSignal;
  const old = image.load((s) => ((signal = s), new Promise((resolve) => (late = resolve))));
  assert.equal(last().url, undefined, "altes Bild weg, solange das neue lädt");
  assert.equal(resolveObjectURL(first), undefined, "freigegeben");
  await image.load(async () => new Blob(["c"]));
  const current = last().url;
  assert.equal(signal.aborted, true);
  late(new Blob(["b"]));
  await old;
  assert.equal(last().url, current, "späte Antwort zählt nicht");

  image.clear();
  assert.deepEqual([last().url, resolveObjectURL(current!)], [undefined, undefined]);
  await image.load(() => Promise.reject(new Error("HTTP 404")));
  assert.match(String(last().error), /404/);
});
