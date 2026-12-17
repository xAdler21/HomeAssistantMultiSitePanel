import { test } from "node:test";
import assert from "node:assert/strict";
import { apiError } from "./ws.ts";

test("Fehler des Kerns werden gelesen", () => {
  const err = apiError(new Error(JSON.stringify({ code: "invalid", message: "1 Fehler", issues: [{ level: "error", code: "x", path: "", message: "m" }] })));
  assert.equal(err.code, "invalid");
  assert.equal(err.issues.length, 1);
  assert.equal(apiError({ code: "unauthorized", message: "nein" }).code, "unauthorized");
});
