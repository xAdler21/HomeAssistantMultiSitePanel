import { test } from "node:test";
import assert from "node:assert/strict";
import { VERSION } from "./version.ts";

test("Version passt zum Manifest", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("../../../custom_components/multisite_panel/manifest.json", import.meta.url), "utf8"));
  assert.equal(VERSION, manifest.version);
});
