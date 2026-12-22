import { test } from "node:test";
import assert from "node:assert/strict";
import { clip, compact, dotSeconds, edgePath, strokeWidth } from "./geometry.ts";

test("edgePath: rechter Rand → linker Rand, Mitte der Höhe", () => {
  assert.equal(edgePath({ x: 0, y: 0 }, { x: 240, y: 88 }), "M160 32C200 32 200 120 240 120");
});

test("edgePath: Ziel links vom Quellknoten holt weiter aus", () => {
  assert.equal(edgePath({ x: 300, y: 0 }, { x: 0, y: 0 }), "M460 32C690 32 -230 32 0 32");
});

test("compact: füllt die Breite genau, niedriger, ohne leere Reihen", () => {
  // zwei Ebenen, oberste Reihe (Platz für „nicht erfasst“) wird nicht gezeichnet
  const at = { rest: { x: 240, y: 0 }, z: { x: 0, y: 132 }, a: { x: 240, y: 88 }, b: { x: 240, y: 176 } };
  const p = compact(at, ["z", "a", "b"], 340);
  assert.equal(p.width, 340);
  assert.equal(p.height, 86);
  assert.deepEqual(p.at.a, { x: 190, y: 0 });
  assert.equal(p.at.rest, undefined);
  assert.equal(compact({ z: { x: 0, y: 0 } }, ["z"], 340).width, 340);
  // vier Ebenen passen auf ein iPhone (358 px Karte − 32 px Rand) fast ohne Verkleinern
  const four = Object.fromEntries([0, 1, 2, 3].map((k) => [k, { x: k * 240, y: 0 }]));
  assert.ok(compact(four, Object.keys(four), 326).width <= 345);
});

test("strokeWidth: dünn ohne Wert, dick bei der größten Leistung, Vorzeichen egal", () => {
  assert.equal(strokeWidth(null, 1000), 1.5);
  assert.equal(strokeWidth(500, 0), 1.5);
  assert.equal(strokeWidth(0, 1000), 1.5);
  assert.equal(strokeWidth(-1000, 1000), 8);
  assert.equal(strokeWidth(4000, 1000), 8); // gekappt
  assert.ok(strokeWidth(250, 1000) > 1.5 && strokeWidth(250, 1000) < 8);
});

test("dotSeconds: schneller bei mehr Leistung", () => {
  assert.equal(dotSeconds(0, 1000), 2.5);
  assert.equal(dotSeconds(-1000, 1000), 0.5);
  assert.equal(dotSeconds(10, 0), 2.5);
  assert.ok(dotSeconds(100, 1000) > dotSeconds(900, 1000));
});

test("clip: kürzt mit …", () => {
  assert.equal(clip("Werkstatt", 20), "Werkstatt");
  assert.equal(clip("Zähler Lindenstraße Hinterhaus", 20), "Zähler Lindenstraße…");
});
