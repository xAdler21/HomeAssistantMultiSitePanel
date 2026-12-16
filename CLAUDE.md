# Multi-Site Panel – Arbeitsregeln

- Plan: `docs/NEUBAU-PLAN.md` ist verbindlich. Abweichungen erst mit dem Nutzer klären und dort in Abschnitt 14 nachtragen.
- Aufbau: Logik in Rust (`rust/`, Crates `msp_automaton`, `msp_energy`, `msp_sites`), als Python-Modul `multisite_core` (`rust/py`) für die Integration und als WASM (`rust/wasm`) fürs Frontend. Python (`custom_components/multisite_panel`) ist nur die Verbindung zu HA, TypeScript + Lit (`frontend/`) nur die Darstellung. Neue reine Logik gehört nach Rust. Details: `docs/architektur.md`.
- Oberfläche Deutsch, Code/Schlüssel Englisch. Texte nur über `translations/` bzw. `frontend/src/shared/i18n.ts`.
- HA-APIs vor der Nutzung im aktuellen Core-/Frontend-Quellcode prüfen. Ziel: HA >= 2026.11.
- Keine privaten Daten committen (`privat/` und `CLAUDE.local.md` sind gitignored). Demodaten sind erfunden. Vor jedem Commit die geänderten Dateien auf echte Adressen, Namen und Entitäts-IDs prüfen.
- Vor jedem Commit: `cargo fmt --check`, `cargo clippy`, `cargo test` (in `rust/`), `ruff check`, `ruff format --check`, `mypy`, `pytest`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (in `frontend/`). Befehle siehe `docs/entwicklung.md`.
- Automaton-Semantik (Plan 8.4) nicht ändern ohne neue Tests.
- Der Nutzer arbeitet unter Windows, das Repo liegt auf dem Netzlaufwerk V:. Von dort startet Windows keine Programme: Python-venv und Cargo-Build-Ordner liegen unter `C:\Users\User\.cache\multisite` (Cargo über die lokale, gitignorierte `.cargo/config.toml`), Frontend-Werkzeuge nur reines JS/WASM, `npm install` nur mit `--ignore-scripts`. Kein Klon und kein Worktree auf C:.
- Deployment: über den Marketplace (Release-ZIP) oder `werkzeuge/deploy.ps1`, kein Samba.
