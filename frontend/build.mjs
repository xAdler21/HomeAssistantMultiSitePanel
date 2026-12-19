// Baut den Rust-Kern als WASM und bündelt das Frontend nach custom_components/multisite_panel/frontend/dist.
// Nur reines JS/WASM (esbuild-wasm): V: ist ein Netzlaufwerk, von dem Windows keine nativen Programme startet.
// Optionen: --wasm-only (nur WASM), --no-wasm (WASM-Schritt überspringen, src/wasm/pkg muss existieren),
// --out=<Ordner> (statt dist). dev/server.mjs nutzt bundleOptions für die Vorschau im Speicher.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild-wasm";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Karten + Strategie (wird auf jeder Seite geladen, darum klein halten), Panels lazy. */
export const bundleOptions = (outdir, extraEntries = {}) => ({
  absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
  entryPoints: {
    multisite: "src/multisite.ts",
    setup: "src/panels/setup/index.ts",
    automaton: "src/panels/automaton/index.ts",
    ...extraEntries,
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

if (import.meta.main) {
  const rust = `${root}rust`;
  const arg = (name) => process.argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
  const outdir = arg("--out") ? resolve(arg("--out")) : `${root}custom_components/multisite_panel/frontend/dist`;
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: rust, stdio: ["ignore", "pipe", "inherit"] }).toString();

  // 1. Rust → WASM (+ JS-Hülle von wasm-bindgen nach src/wasm/pkg)
  if (!process.argv.includes("--no-wasm")) {
    run("cargo", ["build", "-p", "msp_wasm", "--profile", "wasm", "--target", "wasm32-unknown-unknown"]);
    const target = JSON.parse(run("cargo", ["metadata", "--format-version", "1", "--no-deps"])).target_directory;
    run("wasm-bindgen", [
      "--target", "web", "--omit-default-module-path", "--remove-name-section", "--remove-producers-section",
      "--out-dir", fileURLToPath(new URL("src/wasm/pkg", import.meta.url)),
      `${target}/wasm32-unknown-unknown/wasm/msp_wasm.wasm`,
    ]);
  }
  if (process.argv.includes("--wasm-only")) process.exit(0);

  // 2. Bündeln
  rmSync(outdir, { recursive: true, force: true });
  await esbuild.build(bundleOptions(outdir));
  await esbuild.stop?.();
  // HA komprimiert nicht selbst; aiohttp liefert <datei>.gz aus, wenn der Browser gzip annimmt
  for (const file of readdirSync(outdir, { recursive: true })) {
    if (/\.(js|wasm)$/.test(file)) {
      const path = join(outdir, file);
      writeFileSync(`${path}.gz`, gzipSync(readFileSync(path), { level: 9 }));
    }
  }
  console.log(`Gebaut nach ${outdir}`);
}
