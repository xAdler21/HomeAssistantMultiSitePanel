import { test } from "node:test";
import assert from "node:assert/strict";
import { clip, dotSeconds, edgePath, strokeWidth } from "./geometry.ts";

const at = (x: number, y: number) => ({ x, y, width: 160, height: 64 });

test("edgePath: rechter Rand → linker Rand, Mitte der Höhe", () => {
  assert.equal(edgePath(at(0, 0), at(240, 88)), "M160 32C200 32 200 120 240 120");
});

test("edgePath: Ziel links vom Quellknoten holt weiter aus", () => {
  assert.equal(edgePath(at(300, 0), at(0, 0)), "M460 32C690 32 -230 32 0 32");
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
