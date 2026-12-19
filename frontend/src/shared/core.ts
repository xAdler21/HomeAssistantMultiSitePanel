// Lädt den Rust-Kern (WASM) einmal und erst, wenn ihn etwas braucht.
import init, * as core from "../wasm/pkg/msp_wasm.js";
import wasmUrl from "../wasm/pkg/msp_wasm_bg.wasm";

let ready: Promise<typeof core> | undefined;

export function loadCore(): Promise<typeof core> {
  ready ??= init({ module_or_path: wasmUrl }).then(
    () => core,
    (err: unknown) => {
      ready = undefined; // nächster Aufruf versucht es erneut (z. B. nach Netzfehler)
      throw err;
    },
  );
  return ready;
}
