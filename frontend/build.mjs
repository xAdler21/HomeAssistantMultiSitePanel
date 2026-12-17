// Baut den Rust-Kern als WASM und bündelt das Frontend nach custom_components/multisite_panel/frontend/dist.
// Nur reines JS/WASM (esbuild-wasm): V: ist ein Netzlaufwerk, von dem Windows keine nativen Programme startet.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild-wasm";

const root = fileURLToPath(new URL("..", import.meta.url));
const rust = `${root}rust`;
const outdir = `${root}custom_components/multisite_panel/frontend/dist`;
const run = (cmd, args) => execFileSync(cmd, args, { cwd: rust, stdio: ["ignore", "pipe", "inherit"] }).toString();

// 1. Rust → WASM (+ JS-Hülle von wasm-bindgen nach src/wasm/pkg)
run("cargo", ["build", "-p", "msp_wasm", "--profile", "wasm", "--target", "wasm32-unknown-unknown"]);
const target = JSON.parse(run("cargo", ["metadata", "--format-version", "1", "--no-deps"])).target_directory;
run("wasm-bindgen", [
  "--target", "web", "--omit-default-module-path", "--remove-name-section", "--remove-producers-section",
  "--out-dir", fileURLToPath(new URL("src/wasm/pkg", import.meta.url)),
  `${target}/wasm32-unknown-unknown/wasm/msp_wasm.wasm`,
]);
if (process.argv.includes("--wasm-only")) process.exit(0);

// 2. Bündeln: Karten + Strategie (wird auf jeder Seite geladen, darum klein halten), Panels lazy
rmSync(outdir, { recursive: true, force: true });
await esbuild.build({
  absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
  entryPoints: {
    multisite: "src/multisite.ts",
    setup: "src/panels/setup/index.ts",
    automaton: "src/panels/automaton/index.ts",
  },
  outdir,
  bundle: true,
  splitting: true,
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "none",
  chunkNames: "chunks/[name]-[hash]",
  assetNames: "assets/[name]-[hash]",
  loader: { ".wasm": "file" },
  publicPath: "/multisite_panel/dist",
  logLevel: "warning",
});
await esbuild.stop?.();
console.log(`Gebaut nach ${outdir}`);
