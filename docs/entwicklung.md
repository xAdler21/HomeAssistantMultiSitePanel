# Entwicklung

## Aufbau

| Ordner | Inhalt |
|---|---|
| `rust/` | Logik in Rust: `automaton/`, `energy/`, `sites/` (reine Bibliotheken mit Tests), `py/` (Python-Modul `multisite_core`), `wasm/` (WASM fürs Frontend) |
| `custom_components/multisite_panel/` | Integration (Python): verbindet den Rust-Kern mit Home Assistant |
| `frontend/` | Karten, Dashboard-Strategie und Panels (TypeScript + Lit, Automaton-Leinwand mit React Flow) |
| `tests/` | pytest für die Integration |
| `docs/` | Plan, Architektur, Doku |
| `legacy/` | Version 0.4 als Referenz, wird vor 1.0 gelöscht |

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

## Paket bauen

`werkzeuge/deploy.ps1` baut dieselbe ZIP wie das Release (Frontend, Rust-Kern für HA OS) nach
`C:\Users\User\.cache\multisite\paket\multisite_panel.zip`. Inhalt nach
`/homeassistant/custom_components/multisite_panel/` hochladen (Web-Add-on), dann HA neu starten.
