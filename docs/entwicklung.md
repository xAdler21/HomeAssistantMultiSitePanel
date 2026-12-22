# Entwicklung

## Aufbau

| Ordner | Inhalt |
|---|---|
| `rust/` | Logik in Rust: `automaton/`, `energy/`, `sites/` (reine Bibliotheken mit Tests), `py/` (Python-Modul `multisite_core`), `wasm/` (WASM fürs Frontend) |
| `custom_components/multisite_panel/` | Integration (Python): verbindet den Rust-Kern mit Home Assistant |
| `frontend/` | Karten, Dashboard-Strategie und Panels (TypeScript + Lit, Automaton-Leinwand mit React Flow) |
| `tests/` | pytest für die Integration |
| `docs/` | Plan, Architektur, Doku |

## Einmalig einrichten (Windows)

Das Repo liegt auf einem Netzlaufwerk; von dort startet Windows keine Programme. Werkzeuge und
Build-Ausgaben liegen deshalb unter `C:\Users\User\.cache\multisite`.

1. Rust (rustup) mit den Zielen `wasm32-unknown-unknown`, `x86_64-unknown-linux-musl`,
   `aarch64-unknown-linux-musl`; dazu `cargo install wasm-bindgen-cli --version 0.2.130` und zig +
   `cargo-zigbuild` für die Linux-Builds.
2. Lokale Cargo-Einstellung `.cargo/config.toml` (gitignored):
   ```toml
   [build]
   target-dir = "C:/Users/User/.cache/multisite/target"
   ```
3. Python 3.14 und eine venv in `C:\Users\User\.cache\multisite\venv`:
   `uv venv -p 3.14 C:\Users\User\.cache\multisite\venv` und
   `uv pip install -p C:\Users\User\.cache\multisite\venv -r requirements_test.txt`.
   Home Assistant läuft nicht unter Windows; für die Tests liegen in der venv Platzhalter für
   `fcntl` und `resource` sowie eine `sitecustomize.py`, die die Socket-Sperre von pytest aufhebt
   (asyncio braucht unter Windows TCP-Socketpaare). Maßgeblich ist die CI unter Linux.
4. Frontend: in `frontend/` `npm install --ignore-scripts` (langsam auf dem Netzlaufwerk).

## Prüfen

```powershell
$venv = "C:\Users\User\.cache\multisite\venv\Scripts"
cd rust; cargo fmt --all --check; cargo clippy --workspace --all-targets --exclude msp_py; cargo test --workspace --exclude msp_py --exclude msp_wasm; cd ..
$env:VIRTUAL_ENV = "C:\Users\User\.cache\multisite\venv"; & "$venv\maturin.exe" develop -m rust/py/Cargo.toml
& "$venv\ruff.exe" check .; & "$venv\ruff.exe" format --check .; & "$venv\mypy.exe"; & "$venv\python.exe" -m pytest -q
cd frontend; npm run build; npm run lint; npm run typecheck; npm test; cd ..
```

## Lokale Vorschau

Panels, Strategie und Karten laufen ohne Home Assistant im Browser, mit nachgebautem `hass` und erfundenen
Demodaten (`frontend/dev/`). Voraussetzung: der WASM-Kern ist gebaut (`npm run build:wasm`, liegt in
`frontend/src/wasm/pkg`).

```powershell
cd frontend; npm run dev          # oder: node dev/server.mjs --port 8765
```

Dann http://localhost:8765/ öffnen. In Claude Code startet die Konfiguration `vorschau` aus
`.claude/launch.json` denselben Server. Der Server bündelt bei jedem Aufruf einer Seite neu (esbuild-wasm, nur im
Speicher, schreibt nichts) und zeigt Build-Fehler als Seite. Die Panels und `multisite.js` kommen unter derselben
Adresse wie in HA (`/multisite_panel/dist/…`).

| Seite | Inhalt |
|---|---|
| `/dev/index.html` | Übersicht |
| `/dev/setup.html` | Einrichtungs-Panel `multisite-setup-panel` (wie von `ha-panel-custom` mit `hass`, `narrow`, `route`, `panel`) |
| `/dev/automaton.html` | Automaton-Panel `multisite-automaton-panel` |
| `/dev/dashboard.html` | ruft die Strategie `ll-strategy-dashboard-multisite` auf und zeigt die Views als Tabs; eigene Karten laufen echt, HA-Karten erscheinen als Platzhalter (Typ, Entität, Name) |

URL-Parameter (kombinierbar): `?reset` Demodaten wiederherstellen · `?user=gast` Benutzer ohne Admin-Rechte ·
`?dark` dunkles Thema · `?lang=en` Englisch · `?narrow` schmale Ansicht (sonst unter 870 px wie in HA) ·
`?view=<pfad>` Ansicht des Dashboards.

- `dev/mock-hass.ts` bildet alle Websocket-Befehle aus [architektur.md](architektur.md) Abschnitt 3 nach, dazu die
  HA-Register (Entitäten, Geräte, Bereiche, Etagen, Labels) und Schalten über `callService`. Die Logik kommt wie im
  Backend aus dem WASM-Kern; was er (noch) nicht exportiert, antwortet mit dem Fehler `not_supported`. Gespeichert
  wird im localStorage (Schlüssel `msp-dev-store`), andere Tabs übernehmen Änderungen sofort.
- Abweichungen vom Backend: Export und Import nur als JSON (gültiges YAML); Bilanzsummen sind erfunden; die
  Live-Werte des Automaton rechnet `automaton_simulate` zum aktuellen Zeitpunkt neu (Latch und Timer ohne Gedächtnis),
  Aktionen werden nicht ausgeführt.
- In der Browser-Konsole steht das aktuelle Objekt als `hass`, z. B.
  `await hass.callWS({ type: "multisite_panel/diagnose" })`.
- Icons lädt `<ha-icon>` aus `@mdi/js` (jsDelivr); ohne Internet erscheinen Platzhalter.

## Paket bauen

`werkzeuge/deploy.ps1` baut dieselbe ZIP wie das Release (Frontend, Rust-Kern für HA OS) nach
`C:\Users\User\.cache\multisite\paket\multisite_panel.zip`. Inhalt nach
`/homeassistant/custom_components/multisite_panel/` hochladen (Web-Add-on), dann HA neu starten.

## Probe im echten Home Assistant

`.github/workflows/release.yml` baut das Paket und startet es vor dem Anhängen ans Release im offiziellen
HA-Container (2026.11 auf x86_64, die neueste Version auf ARM). Schlägt etwas fehl, kommt keine ZIP ans Release.

- `werkzeuge/ha_probe.py`: Start mit einer erfundenen 0.4-Konfiguration, Übernahme, Neustart, Protokoll ohne Fehler.
- `werkzeuge/ha_browser.py`: Chrome in iPhone-Größe, alle Ansichten und Bereiche, ein Schaltplan schaltet ein Licht,
  Raum zuordnen, navbar-card mit den Rändern eines iPhones, Handy-Vorschau, Neuladen und HA-Neustart mit offenem
  Dashboard. Bildschirmfotos liegen am Lauf als `bilder`.

Ohne Release starten: eine der drei Dateien ändern und pushen, oder (sobald der Ablauf auf `main` liegt)
**Actions → Release → Run workflow**.
