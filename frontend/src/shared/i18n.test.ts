import { test } from "node:test";
import assert from "node:assert/strict";
import { t } from "./i18n.ts";

test("Sprache und Platzhalter", () => {
  assert.equal(t({ language: "en" }, "common.save"), "Save");
  assert.equal(t({ language: "fr" }, "common.save"), "Speichern");
  assert.equal(t({ language: "de", locale: { language: "en-GB" } }, "common.cancel"), "Cancel");
});
