import { test } from "node:test";
import type { HomeAssistant } from "./types.ts";
import assert from "node:assert/strict";
import { apiError, subscribe, subscribeLabels } from "./ws.ts";

test("Fehler des Kerns werden gelesen", () => {
  const err = apiError(new Error(JSON.stringify({ code: "invalid", message: "1 Fehler", issues: [{ level: "error", code: "x", path: "", message: "m" }] })));
  assert.equal(err.code, "invalid");
  assert.equal(err.issues.length, 1);
  assert.equal(apiError({ code: "unauthorized", message: "nein" }).code, "unauthorized");
});

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

test("Abo übersteht einen Neustart von HA, bei dem die Integration erst später lädt", async () => {
  const ready = new Set<() => void>();
  let loaded = true;
  let calls = 0;
  let closed = 0;
  let send: ((msg: string) => void) | undefined;
  const connection = {
    subscribeMessage: async (cb: (msg: string) => void) => {
      calls++;
      if (!loaded) throw { code: "unknown_command" };
      send = cb;
      return () => void closed++;
    },
    addEventListener: (_: string, l: () => void) => ready.add(l),
    removeEventListener: (_: string, l: () => void) => ready.delete(l),
  };
  const hass = { connection } as unknown as HomeAssistant;
  const got: string[] = [];
  const unsub = await subscribe<string>(hass, (m) => got.push(m), { type: "x" }, 1);
  send!("vorher");
  loaded = false;
  send = undefined;
  ready.forEach((l) => l());
  await tick(20);
  assert.ok(calls > 2, "versucht es weiter");
  loaded = true;
  await tick(20);
  send!("nachher");
  assert.deepEqual(got, ["vorher", "nachher"]);
  unsub();
  assert.equal(closed, 1);
  assert.equal(ready.size, 0);

  loaded = false;
  await assert.rejects(subscribe(hass, () => {}, { type: "x" }, 1));
});

test("Abmelden bei abgerissener Verbindung bleibt still", async () => {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", note);
  const connection = {
    subscribeMessage: async () => () => Promise.reject({ code: "connection_lost" }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const hass = { connection } as unknown as HomeAssistant;
  (await subscribe(hass, () => {}, { type: "x" }))();
  (await subscribeLabels(hass, () => {}))();
  await tick();
  process.off("unhandledRejection", note);
  assert.deepEqual(unhandled, []);
});
