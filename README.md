# Multi-Site Panel für Home Assistant

Macht Home Assistant brauchbar für **mehrere Standorte mit vielen Gebäuden**, eingebettet in die normale HA-Oberfläche:

- **Zuhause-Dashboard** (für alle): Übersicht der Standorte → Etagen/Gebäude → Räume, erzeugt von der Dashboard-Strategie `custom:multisite` aus normalen Karten.
- **Energie**: Strom und Wärme über alle Standorte, mit Live-Flussbild, Bilanzen pro Gebäude und Schema der Heizanlagen.
- **Lagepläne**: Luftbild oder Grundriss mit Punkten zum Schalten.
- **Automaton** (für Admins): Logik mit Blöcken und Leitungen wie die Logikgatter aus Scrap Mechanic, läuft direkt in Home Assistant.
- **Einrichtung** (für Admins): Standorte, Räume zuordnen, Energie-Topologie, Heizanlagen, Lagepläne, Import/Export, Diagnose.

Umstieg von Version 0.4: siehe [docs/umstieg.md](docs/umstieg.md). Die alte Version bleibt als Tag `v0.4.0` erhalten.

## Aufbau

Die Logik (Automaton, Energie, Standorte) ist in **Rust** geschrieben und läuft zweimal: in Home Assistant als vorkompiliertes Python-Modul und im Browser als WebAssembly. Die Integration in Python verbindet sie mit Home Assistant, die Oberfläche ist TypeScript mit Lit. Mehr in [docs/architektur.md](docs/architektur.md), Entwicklung in [docs/entwicklung.md](docs/entwicklung.md).

## Installation

Ab Home Assistant 2026.11 über den **Marketplace**: **Einstellungen → Marketplace → Aus Link hinzufügen** → `https://github.com/xAdler21/HomeAssistantMultiSitePanel`. Installiert wird die ZIP aus dem jeweiligen Release (sie enthält den Rust-Kern für HA OS auf x86_64 und ARM).

Danach Home Assistant neu starten und **Einstellungen → Geräte & Dienste → Integration hinzufügen → „Multi-Site Panel“**.

Wie es danach weitergeht, steht in der [Anleitung zur Einrichtung](docs/einrichtung.md).
