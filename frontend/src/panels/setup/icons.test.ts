import { test } from "node:test";
import assert from "node:assert/strict";
import { searchIcons } from "./icons.ts";

const icons = [
  { name: "greenhouse" }, { name: "home-group", keywords: ["house group"] }, { name: "home", keywords: ["house"] },
  { name: "lightbulb", keywords: ["bulb"] }, { name: "lightbulb-group" },
];

test("Symbolsuche: Name vor Stichwort vor Wortteil, alle Wörter nötig", () => {
  assert.deepEqual(searchIcons(icons, "home"), ["mdi:home", "mdi:home-group"]);
  assert.deepEqual(searchIcons(icons, "house"), ["mdi:home", "mdi:greenhouse", "mdi:home-group"]);
  assert.deepEqual(searchIcons(icons, "mdi:lightbulb-gr"), ["mdi:lightbulb-group"]);
  assert.deepEqual(searchIcons(icons, "gibtsnicht"), []);
  assert.equal(searchIcons(icons, "").length, icons.length);
});
