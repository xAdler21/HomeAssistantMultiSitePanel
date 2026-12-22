# Umstieg von 0.4 auf 1.0

Version 1.0 ist ein Neubau. Die Integration heißt weiter `multisite_panel`, darum bleibt die Installation
über den Marketplace erhalten und die Einrichtung (Config Entry) wird weiterverwendet.

Vor dem Update ein Backup machen: **Einstellungen → System → Backups**. Damit kommst du am einfachsten zurück.

## Was passiert beim ersten Start

1. Die Integration liest die alte Konfiguration aus `.storage/multisite_panel.config` und übernimmt sie
   einmalig:
   - `standorte` → Standorte (Etagen werden über ihren Namen den HA-Etagen zugeordnet),
   - `versorgung` → Energie-Topologie (Zähler, Gebäude, Kanten; alle Knoten als „bitte prüfen“ markiert),
   - `plaene` → Lagepläne mit Bildern und Punkten,
   - alles andere wird verworfen.
2. Unter **Einstellungen → Reparaturen** erscheint der Hinweis „Konfiguration aus Version 0.4
   übernommen“ mit allen Hinweisen der Übernahme (z. B. Etagen, die es in HA nicht gibt).
3. Die alte Datei bleibt als Sicherung liegen. Ein zweiter Import ist jederzeit möglich:
   **Multi-Site → Import/Export → Quelle „Version 0.4“**.

## Was du danach tun musst

1. **Alte Panels und Karte entfernen:** `/zuhause`, `/zuhause-editor` und die Karte
   `custom:multisite-start` gibt es nicht mehr. Steht die Karte noch auf einem Dashboard, dort entfernen.
   Falls noch vorhanden: `panel_custom` für das Panel aus der YAML-Konfiguration löschen, ebenso die alte
   Datei `www/art_custom/multisite-panel.js` und deren Dashboard-Ressource.
2. **Standorte prüfen:** **Multi-Site → Standorte** (Seitenleiste, nur für Admins). Etagen und Bereiche
   kontrollieren, Benutzer-Sichtbarkeit pro Standort setzen. Die alte Regel „Benutzer sieht nur …“ wird
   bestmöglich übernommen; Standorte ohne Benutzerliste sieht jeder.
3. **Energie prüfen:** **Multi-Site → Energie**. Jeder übernommene Knoten ist als „bitte prüfen“
   markiert. Sensoren zuordnen und das Häkchen „geprüft“ setzen.
4. **Lagepläne prüfen:** **Multi-Site → Lagepläne**. Pläne ohne Standort erscheinen nirgends im Dashboard.
5. **Dashboard anlegen:** **Einstellungen → Dashboards → Dashboard hinzufügen → Neues Dashboard von
   Grund auf**, öffnen, **Bearbeiten → Raw-Konfigurationseditor** und eintragen:
   ```yaml
   strategy:
     type: custom:multisite
   ```
   Das Dashboard erzeugt sich selbst aus Standorten, Etagen und Räumen. In der Companion-App unter
   **Einstellungen → Companion App → Standard-Dashboard** als Startseite wählen.
6. **Diagnose:** **Multi-Site → Diagnose** zeigt fehlende Entitäten, leere Standorte, Energie-Knoten
   ohne Sensoren und Automaton-Fehler.

## Zurück zu 0.4

Am einfachsten das Backup von vor dem Umstieg wiederherstellen. Ohne Backup: den Ordner
`custom_components/multisite_panel` löschen, durch den gleichnamigen aus dem
[Tag v0.4.0](https://github.com/xAdler21/HomeAssistantMultiSitePanel/tree/v0.4.0) ersetzen und HA neu starten
(der Marketplace bietet 0.4.0 nicht an, weil es dafür kein Release gibt). Die alte Datei
`.storage/multisite_panel.config` ist unverändert; die neuen Stores (`multisite_panel.sites`, `.energy`,
`.automaton`, `.automaton_state`, `.plans`) werden von 0.4 ignoriert.
