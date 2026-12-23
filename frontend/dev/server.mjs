// Lokale Vorschau ohne Home Assistant: bündelt Panels, Karten, Strategie und dev/ mit esbuild-wasm im Speicher
// (nichts wird geschrieben) und liefert /dev/*.html sowie /multisite_panel/dist/* aus. Jede HTML-Seite baut neu.
// Aufruf in frontend/: npm run dev  oder  node dev/server.mjs --port 8765. src/wasm/pkg muss gebaut sein.
/* global process, console, URL, Buffer, fetch */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild-wasm";
import { bundleOptions } from "../build.mjs";

const DEV = fileURLToPath(new URL(".", import.meta.url));
const DIST = "/multisite_panel/dist";
const OUT = join(DEV, ".out"); // nur als Bezug für die Pfade im Speicher, wird nie geschrieben
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".map": "application/json",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png",
};
const portArg = process.argv.indexOf("--port");
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 8765;

const ctx = await esbuild.context({
  ...bundleOptions(OUT, { "dev/main": "dev/main.ts" }),
  write: false,
  minify: false,
  sourcemap: "linked",
  logLevel: "silent",
});

let latest; // { files: Map<Pfad, Uint8Array> } oder { error: string }
let previous = new Map(); // Dateien des vorigen Builds, falls eine offene Seite noch alte Chunks nachlädt
let pending;
let icons;
const rebuild = () =>
  (pending ??= ctx
    .rebuild()
    .then(
      (result) => ({ files: new Map(result.outputFiles.map((f) => [relative(OUT, f.path).split(sep).join("/"), f.contents])) }),
      async (err) => ({ error: err.errors ? (await esbuild.formatMessages(err.errors, { kind: "error", color: false })).join("\n") : String(err) }),
    )
    .then((build) => {
      if (latest?.files) previous = latest.files;
      latest = build;
      pending = undefined;
      if (build.error) console.error(build.error);
      return build;
    }));

// Dashboards wie in HA: /<url_path>/<view>
const DASHBOARD = /^\/(zuhause|multisite-[a-z0-9-]+)(\/|$)/;

// Bilder der Lagepläne wie plans.py: Upload nur im Speicher; Demo-Bild ist ein SVG unter dem Namen aus demo-data.ts
const IMAGE_URL = "/api/multisite_panel/image";
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const images = new Map([["plan-00000000000000d0.png", { type: "image/svg+xml", body: await readFile(join(DEV, "demo-plan.svg")) }]]);
async function image(req, res, path) {
  const json = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const error = (status, code, message) => json(status, { code, message });
  if (req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const ext = IMAGE_TYPES[req.headers["content-type"]];
    if (req.headers.authorization !== "Bearer dev-admin") return error(401, undefined, "401: Unauthorized");
    if (!ext) return error(415, "unsupported_type", "Nur JPG, PNG oder WebP.");
    if (body.length > 40 * 1024 * 1024) return error(413, "too_large", "Das Bild ist größer als 40 MB.");
    if (!body.length) return error(400, "empty", "Leere Datei.");
    const file = `plan-${createHash("sha256").update(body).digest("hex").slice(0, 16)}.${ext}`;
    images.set(file, { type: req.headers["content-type"], body });
    return json(200, { file, bytes: body.length });
  }
  if (!["Bearer dev-admin", "Bearer dev-gast"].includes(req.headers.authorization)) return error(401, undefined, "401: Unauthorized");
  const found = images.get(path.slice(IMAGE_URL.length + 1));
  if (!found) return error(404, undefined, "404: Not Found");
  res.writeHead(200, { "Content-Type": found.type, "Cache-Control": "private, max-age=31536000, immutable" });
  res.end(found.body);
}

const send = (res, status, ext, body) => {
  res.writeHead(status, { "Content-Type": TYPES[ext] ?? "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
};
const escape = (text) => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const errorPage = (error) =>
  `<!doctype html><meta charset="utf-8"><title>Build-Fehler</title><body style="font-family:monospace;padding:16px">` +
  `<h1>Build-Fehler</h1><pre style="white-space:pre-wrap">${escape(error)}</pre>`;

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = decodeURIComponent(url.pathname);
  try {
    if (path === "/" || path === "/dev" || path === "/dev/") {
      res.writeHead(302, { Location: `/dev/index.html${url.search}` }).end();
    } else if ((path.startsWith("/dev/") && path.endsWith(".html")) || DASHBOARD.test(path)) {
      const file = normalize(join(DEV, DASHBOARD.test(path) ? "dashboard.html" : path.slice("/dev/".length)));
      if (!file.startsWith(DEV)) return send(res, 404, "", "Nicht gefunden");
      const html = await readFile(file); // vor dem Build: fehlende Seite → 404
      const build = await rebuild();
      if (build.error) send(res, 500, ".html", errorPage(build.error));
      else send(res, 200, ".html", html);
    } else if (path === "/static/mdi/iconList.json") {
      // liefert in HA das Frontend; hier aus derselben Quelle wie die Symbole (jsDelivr)
      icons ??= fetch("https://cdn.jsdelivr.net/npm/@mdi/svg@7/meta.json").then((r) => r.json());
      send(res, 200, ".map", JSON.stringify((await icons).map((i) => ({ name: i.name, keywords: [...i.aliases, ...i.tags.map((t) => t.toLowerCase())] }))));
    } else if (path === IMAGE_URL || path.startsWith(`${IMAGE_URL}/`)) {
      await image(req, res, path);
    } else if (path.startsWith(`${DIST}/`)) {
      const build = pending ? await pending : (latest ?? (await rebuild()));
      const name = path.slice(DIST.length + 1);
      const body = build.files?.get(name) ?? previous.get(name);
      if (body) send(res, 200, extname(name), body);
      else send(res, 404, "", build.error ?? "Nicht gefunden");
    } else {
      send(res, 404, "", "Nicht gefunden");
    }
  } catch (err) {
    if (err?.code === "ENOENT") send(res, 404, "", "Nicht gefunden");
    else send(res, 500, "", String(err?.stack ?? err));
  }
}).listen(port, "127.0.0.1", () => console.log(`Vorschau: http://localhost:${port}/dev/index.html`));
