# Multi-Site Panel 1.0 – Neubauplan

> **An Claude Code:** Dieses Dokument ist der verbindliche Plan für den kompletten Neubau des Repos
> `xAdler21/HomeAssistantMultiSitePanel`. Lies es ganz, bevor du anfängst. Arbeite Phase für Phase
> (Abschnitt 11). Die offenen Fragen in Abschnitt 12 klärst du mit dem Nutzer, bevor die jeweilige Phase
> beginnt. Wo dieser Plan Home-Assistant-APIs nennt, prüfst du sie vor der Nutzung im aktuellen
> Quellcode von `home-assistant/core` und `home-assistant/frontend`, statt dich auf dein Gedächtnis
> zu verlassen. Stand des Plans: Dezember 2026, Ziel ist HA ≥ 2026.11.

---

## 1. Ausgangslage

- Es gibt eine Integration `custom_components/multisite_panel` (Version 0.4). Sie bringt eine eigene,
  app-artige Oberfläche mit (`/zuhause`, rund 2000 Zeilen JS) und einen Editor (`/zuhause-editor`,
  rund 1500 Zeilen JS), ohne Build-Schritt.
- Nützlich davon und weiterzuverwenden: Config Entry, `Store` in `.storage`, Websocket-Befehle mit
  `require_admin`, Panel-Registrierung über `panel_custom`, automatisches Laden von JS über
  `frontend.add_extra_js_url`, die Installation über den Marketplace (`hacs.json`), das Kopierskript
  `werkzeuge/deploy.ps1` (der Nutzer arbeitet unter Windows, der HA-Ordner ist per Samba erreichbar),
  dazu die Idee der lokalen Vorschau mit Mock-`hass` (`dev/`).
- Fachlich weiterzuverwenden: das Standort-Modell (Standort → Etagen + Bereiche), das
  Versorgungsmodell (`versorgung`: ein Anschluss versorgt **mehrere Standorte**, Messstatus
  voll/teilweise/geplant/offen), das Werkzeug „Räume zuordnen“ und die Lagepläne.
- Problem der alten Version: Sie ist eine zweite App neben HA und baut alles selbst nach. Der Nutzer
  ist damit nicht zufrieden.

## 2. Ziel

Eine Integration, die Home Assistant für **mehrere Standorte mit vielen Gebäuden** brauchbar macht.
Alles ist in die HA-Oberfläche eingebettet, und es werden so viele normale Lovelace-Karten wie möglich
genutzt:

1. **Zuhause-Dashboard** (für die ganze Familie): Übersicht der 4 Standorte → je Standort entweder
   direkt die Geräte oder die Etagen/Gebäude → Räume. Es wird von einer **Dashboard-Strategie**
   erzeugt und besteht aus normalen Karten.
2. **Energie** (eigene Lösung, nicht das HA-Energy-Dashboard, das nur *ein* Haus kennt): ein Bereich
   **Strom** und ein Bereich **Wärme**, mit Live-Flussbild, Bilanzen pro Gebäude und Zeitraum und
   einem Schema der Heizanlagen (eine Anlage ist per EMS-ESP vollständig eingebunden).
3. **Automaton** (für Admins): ein eigener Automationseditor mit Blöcken und Leitungen per Drag &
   Drop, optisch und logisch an die **Logikgatter aus Scrap Mechanic** angelehnt. Er ist deutlich
   einfacher als Node-RED, und die Logik läuft in HA selbst (eigene Engine in der Integration).
4. **Einrichtung** (für Admins): ein Panel für Standorte, Räume zuordnen, Energie-Topologie,
   Heizanlagen, Import/Export und Diagnose.

### Nicht-Ziele (Version 1)
- Kein Nachbau von HA-eigenen Funktionen (Dialoge, Verlauf, Geräteseiten). Dafür auf HA verlinken bzw. den Dialog „Weitere Infos“ (more-info) öffnen.
- Keine Rechte pro Gerät (HA kann das nicht). Sichtfilter pro Benutzer sind erlaubt, werden aber
  als solche dokumentiert.
- Automaton v1: nur boolesche Signale, keine Zahlenleitungen, keine Rückkopplungsschleifen.
- Kein Ersatz für normale HA-Automationen. Beides existiert nebeneinander.

## 3. Grundprinzipien

1. **HA ist die Wahrheit für die Struktur.** Etage = Gebäude oder Gebäudeteil, Bereich = Raum oder
   Zone, Labels für Querschnitte. Die Integration speichert nur, was HA nicht kennt: Standorte, die
   Energie-Topologie und die Automaton-Schaltpläne.
2. **Normale Karten zuerst.** Eigene Karten gibt es nur, wo HA nichts Passendes hat: Standort-Kachel,
   Etagen-Kachel, Energiefluss, Energiebilanz, Heizungsschema (Lageplan optional).
3. **Ein Repo, eine Integration, ein Frontend-Build.** TypeScript + Lit (wie HA). React kommt nur als
   Insel für die Leinwand des Automaton-Editors (React Flow / `@xyflow/react`) zum Einsatz.
4. **Die Oberfläche ist Deutsch, Code und Datenschlüssel sind Englisch.** Übersetzungen liegen in
   `translations/de.json` (führend) und `en.json`.
5. **Alles mit Versionsnummer.** Jeder Store hat eine Schema-Version und Migrationen.
6. **Ausfallsicher.** Fehler (fehlende Entität, ungültiger Schaltplan) werden sichtbar gemeldet
   (Persistent Notification, Reparaturen-Hinweis, Diagnose-Seite) und legen nie die ganze
   Integration lahm.

## 4. Architektur

```
┌──────────────────────── Home Assistant ─────────────────────────┐
│  Dashboard „Zuhause“ (Strategie custom:multisite)               │
│   Start · Standorte · Etagen · Energie Strom · Energie Wärme     │
│   → normale Karten + multisite-*-Karten                         │
│                                                                  │
│  Panel „Automaton“ (Admin)     Panel „Multi-Site“ (Admin)        │
│                                                                  │
│  Integration multisite_panel                                     │
│   ├─ sites      Standorte, Zuordnung zu Etagen/Bereichen         │
│   ├─ energy     Topologie, Bilanz-Berechnung aus Statistiken     │
│   ├─ automaton  Engine, Blöcke, Entitäten, Log                   │
│   └─ websocket  API für alle Frontends                           │
│  Floors · Areas · Labels · Entities · Recorder (HA-Kern)         │
└──────────────────────────────────────────────────────────────────┘
```

### 4.1 Repo-Struktur (Ziel)

```
custom_components/multisite_panel/
  __init__.py            Setup, startet die Module, registriert Panels/JS
  manifest.json          version 1.0.0, dependencies: frontend, http, panel_custom,
                         websocket_api, recorder
  const.py
  config_flow.py         ein Eintrag (single_config_entry), Optionen minimal
  store.py               versionierte Stores + Migrationen (auch Import aus 0.x)
  diagnostics.py         HA-Diagnose (Konfiguration ohne Geheimnisse)
  repairs.py             Reparaturen-Hinweise (fehlende Entitäten etc.)
  sites/      model.py   Schemas (voluptuous), Auflösen Standort → Etagen/Bereiche
  energy/     model.py, balance.py, ems.py
  automaton/  model.py, engine.py, blocks/ (ein Modul je Blocktyp), runtime.py, log.py
  websocket/  sites.py, energy.py, automaton.py, common.py
  switch.py              Automaton: ein Schalter pro Schaltplan (aktiv/inaktiv)
  binary_sensor.py       Automaton: ein Sensor pro Ausgang
  services.yaml
  translations/de.json, en.json
  brand/
  frontend/dist/         gebaute Dateien (werden committet, CI prüft Aktualität)
frontend/
  package.json, vite.config.ts, tsconfig.json
  src/shared/            Typen, Websocket-Client, i18n, Formatierung, Basiskomponenten
  src/strategy/          Dashboard-Strategie
  src/cards/             site-card, floor-card, energy-flow-card, energy-balance-card,
                         heating-card, (lageplan-card)
  src/panels/setup/      Einrichtungs-Panel (Lit)
  src/panels/automaton/  Automaton-Panel (Lit-Hülle + React-Flow-Insel)
  dev/                   Vite-Dev-Server mit Mock-hass und erfundenen Demodaten
tests/                   pytest (pytest-homeassistant-custom-component)
frontend/src/**/*.test.ts  vitest
docs/                    Nutzerdoku (Deutsch)
legacy/                  alte 0.4 als Referenz, wird vor 1.0 gelöscht
werkzeuge/deploy.ps1     angepasst an die neue Struktur
```

### 4.2 Registrierung im Frontend
- Alle Karten und die Strategie liegen in **einem** Bundle `multisite.js`. Es wird über
  `frontend.add_extra_js_url` geladen, dadurch braucht es keine Dashboard-Ressource.
- Panels: `/multisite` (Einrichtung) und `/automaton` (Editor), beide `require_admin`, eigene
  Bundles (Lazy Loading, das Automaton-Bundle enthält React).
- Cache-Busting über einen Hash oder ein Dateidatum als `?v=`, wie bisher (wichtig für die iOS-App).

### 4.3 Websocket-API (Präfix `multisite_panel/`)
Lesen dürfen alle angemeldeten Benutzer, Schreiben nur Admins (`@websocket_api.require_admin`).

| Befehl | Zweck |
|---|---|
| `config/subscribe` | Gesamtkonfiguration (Standorte, Energie-Topologie) + Updates |
| `sites/save` | Standorte speichern |
| `energy/save` | Topologie speichern |
| `energy/balance` | Bilanz für Medium + Zeitraum (siehe 7.3) |
| `energy/ems_suggest` | Vorschläge für die EMS-ESP-Zuordnung |
| `automaton/blocks` | Blockkatalog (Ports, Konfigurationsschema, Texte) |
| `automaton/list`, `get`, `save`, `delete` | Schaltpläne verwalten |
| `automaton/validate` | Schaltplan prüfen, ohne zu speichern |
| `automaton/subscribe` | Live-Werte aller Knoten + Log-Ereignisse eines Schaltplans |
| `automaton/simulate` | Probelauf mit erzwungenen Eingängen, **ohne** Aktionen auszuführen |
| `export`, `import` | Alles als YAML/JSON, Import der 0.x-Konfiguration |

## 5. Standorte und Zuhause-Dashboard

### 5.1 Datenmodell `sites` (Store `multisite_panel.sites`)
```yaml
sites:
  - id: firma
    name: Firma                    # Anzeigename
    icon: mdi:domain
    image: null                    # optionales Bild für die Kachel (Upload wie bisher)
    mode: floors                   # floors | direct
    floors: [werkstatt, buero, halle_neu, lager]   # floor_ids in Anzeigereihenfolge
    areas: [hof, parkplatz]        # zusätzliche Bereiche ohne Etage („Außen“)
    areas_title: Außen
    important_label: favorit       # Geräte mit diesem Label + Standort → „Wichtig“
    users: []                      # leer = alle; sonst user_ids (Sichtfilter)
    energy_node: null              # optional: Knoten aus der Topologie für Kachel-Leistung
general:
  weather: weather.forecast_home
  outdoor_temperature: null
  hide_label: ausblenden           # Entitäten mit diesem Label erscheinen nirgends
```
Ein Standort gehört über seine Etagen und Bereiche zu HA. Die Integration setzt **zusätzlich**
automatisch ein Label `standort_<id>` auf alle Bereiche des Standorts. Damit können Automationen und
Automaton-Ausgänge einen ganzen Standort ansprechen. Das Label wird beim Speichern abgeglichen und
nie für die Anzeige gebraucht.

### 5.2 Dashboard-Strategie `custom:multisite`
Registriert als Custom Element nach der HA-Konvention für Dashboard-Strategien (vorher im Frontend-
Quellcode prüfen: Benennung `ll-strategy-dashboard-…`, statische `generate()`-Methode, View-
Strategien analog). Der Nutzer legt ein Dashboard an mit:
```yaml
strategy:
  type: custom:multisite
```
Erzeugte Views:

| View | Inhalt |
|---|---|
| **Start** (`/start`) | 4 × `multisite-site-card` (2×2), darunter Favoriten (Label `favorit`), Hinweise (offene Tore, Automaton-Fehler nur für Admins) |
| **Standort** (`/<site>`) | `mode: direct` → eine Sektion pro Bereich mit Tile-Karten. `mode: floors` → Sektion „Wichtig“ + eine `multisite-floor-card` pro Etage + Sektion „Außen“ |
| **Etage** (`/<site>-<floor>`, Subview) | eine Sektion pro Bereich, Überschrift = Bereichsname, Tile-Karten |
| **Energie Strom** (`/strom`) | View vom Typ `panel` oder sections: Flusskarte, Bilanzkarte, native `statistics-graph` für Verläufe |
| **Energie Wärme** (`/waerme`) | Heizungskarte je Anlage, Bilanz Wärme/Brennstoff, Verläufe |

Regeln für die Gerätelisten (aus `hass.entities`, `hass.devices`, `hass.areas`, `hass.floors`):
- Domains: `light, switch, cover, climate, fan, lock, valve, media_player, scene, script,
  button, input_boolean` (konfigurierbar in `general`)
- Ausgeschlossen: versteckte und deaktivierte Entitäten, `entity_category` config/diagnostic, Label `ausblenden`
- Bereich wird über die Entität ermittelt, sonst über ihr Gerät (auch Child Devices ab 2026.11).
- Sortierung: Domain-Reihenfolge, dann Name. Namen ohne den Bereichs-Präfix (HA-Namensregeln ab 2026.11).

Prüfe außerdem die **automatischen Sektionen** (HA 2026.11, filterbar nach Bereich/Etage/Label). Sind
sie per Konfiguration erzeugbar und optisch passend, dürfen sie die selbst erzeugten Tile-Listen
ersetzen. Die Entscheidung dokumentierst du in `docs/`.

Navigation: Ist `navbar-card` (Marketplace) installiert, fügt die Strategie sie mit den Routen
Start · Orte · Strom · Wärme ein. Sonst bleiben die normalen View-Tabs von HA. Sichtfilter:
`sites[].users` → `visible` der Views. Der Nutzer kann das Dashboard jederzeit über „Kontrolle
übernehmen“ in normales YAML umwandeln. Das ist gewollt.

### 5.3 Eigene Karten
- `multisite-site-card`: Bild/Icon, Name, „n Lichter an“, optional aktuelle Leistung, Warnsymbol.
  Antippen öffnet den Standort-View.
- `multisite-floor-card`: Etagenname, Anzahl Räume und Geräte, „n an“, Antippen öffnet die Etage.
- Beide mit visuellem Karteneditor (`getConfigElement`) und `getStubConfig`, beide hell/dunkel tauglich.

## 6. Einrichtungs-Panel `/multisite`

Bereiche (links Navigation, Mitte Formular, rechts Live-Vorschau, wo es sinnvoll ist):
1. **Allgemein**: Wetter, Außentemperatur, Domains, Labels.
2. **Standorte**: anlegen, sortieren, Modus, Etagen und Bereiche zuordnen (Auswahl direkt aus HA,
   neue Etagen/Bereiche anlegen), Bild, Benutzer.
3. **Räume zuordnen** (aus 0.4 übernehmen): alle relevanten Entitäten mit Bereichsauswahl, Filter
   „nicht zugeordnet“, Knopf „kurz umschalten zum Finden“, speichert sofort im HA-Register.
4. **Energie**: Topologie-Editor (Knotenliste + Formular + Live-Vorschau der Flusskarte).
5. **Heizanlagen**: EMS-Zuordnung mit Vorschlägen (`energy/ems_suggest`).
6. **Import/Export**: YAML/JSON, Import aus 0.x (`.storage/multisite_panel.config`).
7. **Diagnose**: fehlende Entitäten, leere Standorte, Knoten ohne Sensoren, Automaton-Fehler.

Ungespeicherte Änderungen bleiben im Browser erhalten, dazu Rückgängig/Wiederholen und Strg+S (wie in 0.4).

## 7. Energie

### 7.1 Datenmodell (Store `multisite_panel.energy`)
Die Topologie ist ein **Graph über alle Standorte**, denn ein Zähler kann mehrere Standorte versorgen.
```yaml
nodes:
  - id: zaehler2
    medium: electricity        # electricity | heat | gas | oil | wood | water
    kind: meter                # grid | pv | battery | meter | distribution | building |
                               # consumer | generator | boiler | heating_circuit | dhw | fuel_store
    name: Zähler 2 Birkenweg
    site: null                 # optional, für Filter und Kacheln
    floor: null                # optional: verknüpft ein Gebäude mit einer HA-Etage
    measurement: partial       # full | partial | estimated | none | planned
    note: Gesamtverbrauch noch nicht gemessen
    sensors:
      power: sensor.x          # W/kW, Vorzeichen: + Bezug/Verbrauch
      power_invert: false
      energy_in: sensor.y      # kWh, total_increasing (Bezug/Verbrauch)
      energy_out: null         # kWh (Einspeisung/Erzeugung)
      soc: null                # Speicher
    position: null             # optionale manuelle Position im Flussbild
edges:
  - { from: netz, to: zaehler2 }
  - { from: zaehler2, to: gaestehaus }
heating_systems:
  - id: therme_4a
    node: kessel_4a            # Knoten kind=boiler
    template: ems_esp          # ems_esp | generic
    mapping: { boiler.flow_temp: sensor.boiler_curflowtemp, ... }
    circuits: [ { name: HK1 Fußboden, mapping: {...} } ]
```
Bausteine Wärme: `fuel_store/gas → boiler → heating_circuit | dhw → building`.

### 7.2 Live-Flussbild (`multisite-energy-flow-card`)
- Konfiguration: `medium`, optional `site`, `root`.
- Automatisches Layout von links nach rechts in Ebenen (elkjs oder dagre). Manuelle Positionen
  überschreiben das Layout.
- Linienstärke und Animation nach aktueller Leistung, Richtung nach Vorzeichen. Knoten ohne Messung
  erscheinen gestrichelt mit Status (geplant/offen). Antippen öffnet den Dialog „Weitere Infos“ des
  Leistungssensors.
- Rest-Knoten „nicht erfasst“ = Eltern-Leistung − Summe der gemessenen Kinder, aber nur wenn das Elternteil gemessen wird.

### 7.3 Bilanz (`energy/balance` + `multisite-energy-balance-card`)
- Backend rechnet aus den Langzeitstatistiken des Recorders (Funktionen dafür im Core prüfen:
  Statistik über einen Zeitraum, Typ „change“). Voraussetzung sind Sensoren mit `state_class`. Fehlt
  sie, gibt es einen Diagnose-Hinweis.
- Eingabe: `medium`, `period` (`day | week | month | year | custom`, mit Offset), optional `site`.
- Ausgabe pro Knoten: `energy_in`, `energy_out`, `untracked` (Eltern − Summe der Kinder),
  `completeness` (alle Kinder gemessen?), dazu Vergleich mit dem Vorzeitraum.
- Karte: Zeitraum-Umschalter, Balken pro Gebäude bzw. Verbraucher, Tabelle, Sankey optional (v1.1).
- Für Verläufe die native Karte `statistics-graph` in die Views einbauen, kein Nachbau.

### 7.4 Heizungsschema (`multisite-heating-card`)
- Vorlage `ems_esp`: Kessel (Brenner an/aus, Modulation, Vorlauf ist/soll, Rücklauf), Warmwasser
  (ist/soll, Ladepumpe), n Heizkreise (Vorlauf, Pumpe, Modus, Raumtemperatur), Außentemperatur.
  Rohrleitungen werden warm oder kalt eingefärbt, aktive Pumpen animiert.
- Vorlage `generic`: Kessel + frei benannte Werte (für Holz, Öl und Anlagen ohne Bus).
- `energy/ems_suggest` schlägt Zuordnungen anhand der Entitäts-IDs der EMS-ESP-Entitäten vor. Das
  genaue Namensschema beim Nutzer erst ansehen (offene Frage).
- Anlagen ohne Sensoren (Holz, Öl): Füllstand/Verbrauch über Eingabe-Helfer, im Panel erklärt.

## 8. Automaton

### 8.1 Idee
Signal-Logik wie in Scrap Mechanic: Jede Leitung führt dauerhaft **an** oder **aus**, Blöcke rechnen
ständig. Ein Schaltplan („Schaltung“) gehört zu einem Standort und einer Kategorie (Licht, Heizung,
Sicherheit, Sonstiges). Beispiel: `Zeitfenster(Dämmerung+10 min … 23:00) ODER Timer(Taster Hof,
10 min)`, verknüpft per UND mit `NICHT Urlaub` → Ausgang „schalten“ auf Label `aussenlicht_firma`.

### 8.2 Datenmodell (Store `multisite_panel.automaton`)
```json
{
  "id": "aussenlicht_firma",
  "name": "Außenlicht Firma",
  "site": "firma",
  "category": "light",
  "enabled": true,
  "nodes": [
    { "id": "n1", "type": "time_window", "position": [80, 40],
      "config": { "start": { "kind": "sun", "event": "sunset", "offset_min": 10 },
                  "end":   { "kind": "time", "time": "23:00" },
                  "weekdays": [0,1,2,3,4,5,6] } },
    { "id": "n2", "type": "gate", "position": [300, 60], "config": { "mode": "or" } }
  ],
  "edges": [ { "id": "e1", "source": "n1", "source_port": "out", "target": "n2", "target_port": "in" } ],
  "notes": []
}
```
Validierung mit voluptuous im Backend. Typen für das Frontend kommen aus dem Blockkatalog
(`automaton/blocks`), damit Blockdefinitionen nur **einmal** (in Python) existieren.

### 8.3 Blockkatalog v1
Alle Ports sind boolesch. Eingänge eines Gatters nehmen beliebig viele Leitungen an (wie im Spiel).

| Typ | Kategorie | Verhalten |
|---|---|---|
| `entity` | Eingang | an, wenn: Zustand „ein-artig“ (on/open/home/…) **oder** = Wert **oder** Zahl über/unter Schwelle mit Hysterese. `on_unavailable: keep | off` |
| `button` | Eingang | Ereignis (Entitätszustand oder `event`-Entität) → Impuls von `duration_s` (Standard 1 s) |
| `time_window` | Eingang | an zwischen Start und Ende. Start/Ende jeweils Uhrzeit oder Sonnenereignis ± Versatz, Wochentage, über Mitternacht erlaubt |
| `sun` | Eingang | an, wenn Sonnenhöhe über/unter X° |
| `constant` | Eingang | fest an/aus (zum Testen und Überbrücken) |
| `gate` | Logik | Modus `and | or | xor | nand | nor | xnor`, Klick auf den Block schaltet den Modus weiter (wie im Spiel) |
| `not` | Logik | Invertierung |
| `timer` | Logik | Modus `delay` (beide Flanken um X verzögert, wie im Spiel), `on_delay`, `off_delay` (Nachlauf), `pulse` (steigende Flanke → X lang an) |
| `latch` | Logik | Speicher: Ports `set`, `reset`, `toggle`. Zustand übersteht Neustarts |
| `switch_out` | Ausgang | Ziel = HA-Target (`entity_id`, `area_id`, `floor_id`, `label_id`, `exclude`). Beim Wechsel auf an: `on_action` (Standard `turn_on`), auf aus: `off_action` (Standard `turn_off`), je abschaltbar |
| `scene_out` | Ausgang | bei an Szene/Skript A, bei aus optional B |
| `notify_out` | Ausgang | Benachrichtigung bei Flanke (Dienst + Text) |
| `climate_out` | Ausgang | Sollwert/Modus für an und aus |
| `comment` | – | Notizzettel auf der Leinwand |

### 8.4 Semantik (verbindlich)
1. **Ereignisgesteuert, keine Ticks.** Zustandsänderungen der Eingangs-Entitäten abonnieren,
   Zeitpunkte für Zeitfenster und Sonnenereignisse mit den Zeit-/Sonnen-Helfern des Cores planen
   (immer das *nächste* Ereignis, danach neu planen; Sommerzeitwechsel testen). Timer über geplante
   Rückrufe mit gespeicherter Deadline.
2. **Auswertung ohne Glitches:** Bei einer Änderung alle abhängigen Knoten in topologischer
   Reihenfolge in *einem* Durchgang neu rechnen, erst danach die Ausgänge vergleichen.
3. **Keine Zyklen** in v1. Der Validator lehnt sie ab. Speicher entsteht nur über `latch`.
4. **Ausgänge handeln nur bei einem Signalwechsel** und erzwingen den Zustand nie dauerhaft. Wer
   von Hand schaltet, wird erst beim nächsten Wechsel „überstimmt“.
5. **Neustart:** Zustände von `latch` und `timer` werden wiederhergestellt. Pro Ausgang gilt
   `on_start: sync | none` (Standard `none`). `sync` führt die zum aktuellen Signal passende Aktion einmal aus.
6. **Schaltplan deaktiviert** → keine Aktionen, die Live-Werte laufen weiter (grau dargestellt).
7. **Fehler** (Entität fehlt, Dienst schlägt fehl) → Ereignis im Log, Reparaturen-Hinweis, der
   Schaltplan läuft für die übrigen Pfade weiter.
8. Ausführung von Aktionen über `hass.services.async_call` mit Target. Aktionen werden im Kontext
   der Integration ausgeführt, damit sie im Logbuch als „ausgelöst durch Automaton: <Name>“ erscheinen.

### 8.5 Entitäten und Dienste
- `switch.automaton_<id>`: Schaltplan aktiv/inaktiv (kann aufs Familien-Dashboard, z. B. „Außenlicht-Automatik“).
- `binary_sensor.automaton_<id>_<node>`: Signal jedes Ausgangs (auch für normale Automationen nutzbar).
- Dienste: `multisite_panel.automaton_reload`, `multisite_panel.automaton_trigger_button`
  (virtueller Tastendruck für `button`-Blöcke).
- Log: Ringpuffer mit 500 Ereignissen pro Schaltplan (Signalwechsel der Ausgänge, Aktionen, Fehler),
  im Speicher und gekürzt persistent.

### 8.6 Editor `/automaton`
**Optik (Scrap Mechanic als Vorbild, keine Assets daraus übernehmen):** dunkles Raster als
Hintergrund, kräftige quadratische Blöcke mit Farbe nach Kategorie (Eingang, Logik, Timer/Speicher,
Ausgang), großes Symbol in der Mitte (Gattersymbol bzw. Modus-Kürzel), Ports als runde Anschlüsse
(Eingänge links, Ausgang rechts). Leitungen als Kurven: **aus** = dunkelgrau, **an** = leuchtende
Akzentfarbe (Live-Werte). Gilt auch im hellen HA-Theme, die Leinwand bleibt dunkel.

**Aufbau:**
- Übersicht: Liste der Schaltpläne, gruppiert nach Standort → Kategorie, mit Status (aktiv,
  Fehler, letzter Schaltvorgang), Suche, Duplizieren, Vorlagen.
- Editor: links Blockpalette (ziehen oder antippen), Mitte Leinwand (React Flow: Zoom, Pan,
  Mehrfachauswahl, Kopieren/Einfügen, Ausrichten am Raster), rechts Inspektor (Formular aus dem
  Blockkatalog, Entitätsauswahl mit HA-Komponenten soweit möglich), oben: Name, Standort, Kategorie,
  Aktiv, Speichern, Rückgängig/Wiederholen, **Probelauf**, Log.
- **Probelauf:** Eingänge per Klick erzwingen (an/aus), Zeit simulieren („heute 22:59“). Das Backend
  rechnet eine Kopie (`automaton/simulate`), es werden keine Aktionen ausgeführt.
- **Wochenvorschau** im Inspektor von `time_window`: die nächsten 7 Tage mit konkreten Ein- und Ausschaltzeiten.
- Validierung live: rote Ports bei fehlender Verbindung, Hinweis bei Zyklen oder fehlender Entität.
- Vorlagen: „Außenlicht Abend“, „Außenlicht Abend + Morgen“, „Treppenlicht (Taster + Nachlauf)“,
  „Bewegungsmelder mit Nachlauf, nur nachts“, „Heizung Zeitfenster mit Urlaubssperre“.
- Bedienung mit Maus und Touch (iPad). Auf dem Handy nur Ansicht und Aktiv-Schalter.

## 9. Migration aus 0.4
- Neue Stores anlegen. Beim ersten Start mit Version 1.0 die alte `.storage/multisite_panel.config`
  lesen und übernehmen: `standorte` → `sites` (Etagennamen → floor_ids), `versorgung` → Energie-
  Knoten und -Kanten (bestmöglich, Markierung „bitte prüfen“), `plaene` aufheben (für die optionale
  Lageplan-Karte), den Rest verwerfen. Die alte Datei bleibt als Sicherung liegen.
- Die alten Panels `/zuhause` und `/zuhause-editor` und die Karte `multisite-start` entfallen.
  `docs/umstieg.md` erklärt die Schritte.
- Domain bleibt `multisite_panel`, damit die Installation über den Marketplace erhalten bleibt.
  `hacs.json` bekommt `homeassistant: 2026.11.0`.

## 10. Qualität und Werkzeuge
- Python: ruff (Lint + Format), mypy für die eigenen Module, pytest mit
  `pytest-homeassistant-custom-component`. **Die Automaton-Engine hat die meisten Tests:** jeder
  Blocktyp, Flanken, Glitches, Neustart, Sommerzeit, Mitternacht, Zyklusprüfung.
- Frontend: TypeScript strict, eslint, vitest für Layout/Logik, Vite-Build.
- CI (GitHub Actions): Lint, Tests, Build, Prüfung „dist aktuell“, hassfest, aktuelle
  Marketplace-/HACS-Validierung (passende Action zum Zeitpunkt prüfen).
- Lokale Vorschau: `npm run dev` mit Mock-`hass` und **erfundenen** Demodaten (4 Standorte, Topologie,
  EMS-Werte, 2 Schaltpläne). Echte Daten des Nutzers nur in `privat/` (gitignored).
- Deployment: `werkzeuge/deploy.ps1` kopiert `custom_components/multisite_panel` per Samba.
  Bei reinen Frontend-Änderungen reicht ein Neuladen der Integration.
- Commits klein und pro Phase. Die README wird je Phase aktualisiert.

## 11. Phasen

Jede Phase endet mit grünem CI, einer aktualisierten Doku und einer kurzen Demo-Anleitung für den Nutzer.

**Phase 0 – Neuaufstellung**
Branch `neubau`, alte Version als Tag `v0.4.0` sichern und nach `legacy/` verschieben, Tooling
(Python + Frontend), CI, leeres Gerüst nach 4.1.
*Fertig, wenn:* CI grün ist und die Integration in HA lädt (leer, ohne Fehler).

**Phase 1 – Kern**
Config Entry, versionierte Stores, Websocket-Grundgerüst (`config/subscribe`), Registrierung von
Bundle und Panels, i18n, Diagnose, Import aus 0.4 (nur Lesen + Umwandeln, mit Tests auf Basis
der Beispielkonfiguration in `legacy/beispiel/`).
*Fertig, wenn:* die alte Konfiguration korrekt in die neuen Stores übersetzt wird (Test) und beide Panels leer erscheinen.

**Phase 2 – Standorte + Einrichtung (Teil 1)**
Datenmodell `sites`, Panel-Bereiche Allgemein, Standorte, Räume zuordnen, Diagnose, Abgleich der Standort-Labels.
*Fertig, wenn:* der Nutzer seine 4 Standorte im Panel vollständig anlegen kann.

**Phase 3 – Zuhause-Dashboard**
Strategie, `site-card`, `floor-card`, Gerätelisten-Regeln, navbar-card-Einbindung, Sichtfilter.
*Fertig, wenn:* ein Dashboard mit `strategy: custom:multisite` alle Standorte, Etagen und Räume zeigt und auf dem iPhone flüssig läuft.

**Phase 4 – Automaton-Engine (ohne Editor)**
Modell, Validator, alle Blöcke aus 8.3, Laufzeit, Entitäten, Dienste, Log, `simulate`. Schaltpläne
vorerst per `import` (JSON) oder als Datei.
*Fertig, wenn:* die Testsuite grün ist und der Nutzer die Außenlichter eines Standorts zwei Wochen lang über Automaton betreibt.

**Phase 5 – Automaton-Editor**
Panel nach 8.6, Live-Leitungen, Probelauf, Wochenvorschau, Vorlagen.
*Fertig, wenn:* der Nutzer das Beispiel aus 8.1 ohne JSON in unter 5 Minuten baut.

**Phase 6 – Energie Strom**
Topologie-Modell, Editor im Panel, `energy/balance`, Fluss- und Bilanzkarte, View „Strom“.
*Fertig, wenn:* die echte Stromtopologie des Nutzers live und als Monatsbilanz pro Gebäude stimmt (Abgleich mit den Zählerständen).

**Phase 7 – Energie Wärme**
Heizanlagen, EMS-Vorlage + Vorschläge, Heizungskarte, View „Wärme“, Brennstoffe ohne Sensoren.
*Fertig, wenn:* die EMS-ESP-Anlage vollständig im Schema erscheint.

**Phase 8 – Abschluss 1.0**
Optional die Lageplan-Karte (Zoom/Pan, Lichter als Punkte, aus 0.4 übernommen), Feinschliff,
`legacy/` löschen, Doku, Release 1.0.0 über den Marketplace.

## 12. Offene Fragen an den Nutzer (vor der jeweiligen Phase klären)

| # | Frage | vor Phase |
|---|---|---|
| 1 | Welche 4 Standorte genau, mit welchen Etagen/Gebäuden? (Antwort steht lokal in `privat/`, nicht im Repo) Welcher Standort `direct`, welcher `floors`? | 2 |
| 2 | Bleibt `navbar-card` gesetzt, oder lieber eine eigene, einfache Navbar? | 3 |
| 3 | Welche Benutzer sollen welche Standorte sehen? | 3 |
| 4 | Liste der Außenlichter mit heutigen Zeiten/Regeln (für die ersten Schaltpläne und Vorlagen) | 4 |
| 5 | Stromtopologie: Netzanschlüsse, Haupt- und Unterzähler, PV, Speicher, Wallbox, welche Sensoren (Leistung, kWh) es jeweils gibt | 6 |
| 6 | Heizanlagen: wie viele, welche Brennstoffe, welche Gebäude versorgt jede? Wie ist EMS-ESP eingebunden (MQTT oder Integration), und Beispiel-Entitäts-IDs | 7 |
| 7 | Wird die Lageplan-Karte gebraucht? | 8 |

## 13. Vorschlag für `CLAUDE.md` im Repo

```markdown
# Multi-Site Panel – Arbeitsregeln
- Plan: docs/NEUBAU-PLAN.md ist verbindlich. Abweichungen erst mit dem Nutzer klären und im Plan nachtragen.
- Oberfläche Deutsch, Code/Schlüssel Englisch. Texte nur über translations/ bzw. frontend i18n.
- HA-APIs vor der Nutzung im aktuellen Core-/Frontend-Quellcode prüfen. Ziel: HA >= 2026.11.
- Keine privaten Daten committen (privat/ ist gitignored). Demodaten sind erfunden.
- Vor jedem Commit: ruff, mypy, pytest, npm run lint, npm test, npm run build.
- Automaton-Semantik (Plan 8.4) nicht ändern ohne neue Tests.
- Der Nutzer arbeitet unter Windows, Deployment über werkzeuge/deploy.ps1 (Samba).
```

## 14. Entscheidungen und Abweichungen

Stand 2026-12-16. Abweichungen vom Plan oben, mit dem Nutzer geklärt oder aus seinen Vorgaben abgeleitet.

| # | Entscheidung | Grund |
|---|---|---|
| E1 | **Logik-Kern in Rust** (Nutzer: „wir bauen alles was geht in Rust“, gewählt: „Logik-Kern in Rust“). Ein Workspace `rust/` mit den Crates `msp_automaton` (Modell, Validator, Engine, Zeitfenster/Sonne, Probelauf, Blockkatalog), `msp_energy` (Modell, Fluss, Layout, Bilanz, EMS-Vorschläge) und `msp_sites` (Modell, Regeln der Dashboard-Strategie, Import aus 0.4). Gebaut als Python-Modul `multisite_core` (PyO3, abi3) für die Integration und als WASM (`msp_wasm`) für das Frontend. | HA lädt Integrationen nur als Python und Oberflächen nur als JavaScript. Beides bleibt als dünne Hülle: Python verbindet mit HA (Ereignisse, Dienste, Stores, Websocket, Entitäten), Lit zeichnet. |
| E2 | Blockdefinitionen existieren einmal, **in Rust** (Plan 8.2 sagte Python). | folgt aus E1 |
| E3 | Prüfung der Store-Inhalte in Rust (serde); im Backend nur noch die Websocket-Nachrichten mit **probatio** (HA 2026.12 hat voluptuous durch probatio ersetzt). | eine Prüfung für Backend und Browser |
| E4 | Blockkatalog, Validierung und Probelauf laufen im Editor über WASM (derselbe Rust-Code wie im Backend) statt über `automaton/blocks`, `automaton/validate`, `automaton/simulate`. Beim Speichern prüft das Backend erneut. | sofortige Rückmeldung, kein zweiter Weg |
| E5 | Layout des Flussbilds in Rust (Ebenen-Layout) statt elkjs/dagre. | folgt aus E1, spart rund 1 MB JavaScript |
| E6 | Frontend-Werkzeuge: **esbuild-wasm** statt Vite, **`node --test`** statt vitest; Vorschau über einen kleinen Node-Server statt Vite-Dev-Server. | Das Repo liegt beim Nutzer auf einem Netzlaufwerk, von dem Windows keine nativen Programme startet (esbuild, rollup, rolldown nativ). Reines JS und WASM laufen. Build-Ausgaben von Rust und die Python-Testumgebung liegen lokal unter `C:\Users\User\.cache\multisite`. |
| E7 | Gebaute Dateien (`frontend/dist/`, `native/`) werden **nicht committet**. Das Release (GitHub Actions) baut alles und hängt `multisite_panel.zip` an, `hacs.json` nutzt `zip_release`. Die CI baut bei jedem Push. | Der Rust-Kern ist pro Plattform eine Binärdatei; ein „dist aktuell“-Vergleich bräuchte bitgleiche Builds auf Windows und Linux. |
| E8 | Testpaket **`pytest-homeassistant`** (offiziell aus dem Core) statt `pytest-homeassistant-custom-component` (eingestellt). Die Automaton-Tests stehen überwiegend in Rust (`cargo test`). | Stand Dezember 2026 |
| E9 | Deployment über das Web-Add-on oder den Marketplace, kein Samba. `werkzeuge/deploy.ps1` baut das Paket wie das Release; mit `-Ziel` kopiert es zusätzlich. | Vorgabe des Nutzers (siehe lokale Notizen) |
| E10 | Plattformen des Rust-Kerns im Release: musllinux x86_64 und aarch64 (HA OS, Container), manylinux x86_64 und aarch64 (Core-Installationen). Fehlt die passende Datei, meldet die Integration das beim Einrichten. | |
| E11 | `time_window` (8.4): ob ein Fenster über Mitternacht geht, wird **je Konfiguration am 20. März** entschieden, nicht täglich mit „Ende ≤ Start“. Liegt bei „gleicher Tag“ das Ende an einem Tag vor dem Start, fällt das Fenster an dem Tag aus. Regeln: `docs/architektur.md` 2.3 Punkt 7. | Sonnenuntergang–21:00 wäre im Juni sonst fast 24 h an gewesen. |
| E12 | Sonnenhöhe **mit Refraktion** wie das Attribut `elevation` von `sun.sun`. | Was der Nutzer in HA sieht, gilt auch im Schaltplan. |
| E13 | `button` (8.4): bei `event`, `button`, `input_button` zählt auch unknown → Wert als Druck; Impulse mindestens 0,1 s. | Der erste Druck nach dem Anlegen einer Event-Entität ging sonst verloren; 0 s wäre ohne Glitches nie sichtbar. |
| E14 | `entity` mit Hysterese: der letzte Wert steht im Snapshot. | Nach einem Neustart im Band bliebe die Heizung sonst aus. |
| E15 | Standort-IDs `start`, `orte`, `strom`, `waerme` und reine Zahlen sind gesperrt; der Import aus 0.4 benennt sie um. | Sie sind View-Pfade der Strategie; Zahlen wählt HA als View-Index. |
| E16 | Energie-Filter nimmt genau ein Medium; ein anderes Medium an einer Kante ist nur eine Warnung (`energy_diagnose`). | Flussbild und Bilanz sind je Medium; gemischte Kanten (Gas → Kessel → Wärme) sind normal. |
| E17 | 0.4-`entwurf`: Standorte kommen als `draft: true` an und fehlen im Dashboard (nur im Einrichtungs-Panel). `favoriten`/`ausblenden` (Entitätslisten) werden nicht übernommen, nur als `dropped_keys` gemeldet. | Verhalten wie in 0.4; 1.0 arbeitet mit Labels statt Listen. |
| E18 | Python-Klasse `Engine` ist thread-sicher (kein `unsendable`). | HA kann das Objekt in einem anderen Thread freigeben; sonst bliebe es mit Warnung im Speicher. |
| E19 | Die Lageplan-Karte (Phase 8, „optional“) wird gebaut: `multisite-plan-card`, Einrichtung im Bereich „Lagepläne“, der Import übersetzt `plaene`. | 0.4 hatte sie; ohne Karte gingen die eingerichteten Pläne beim Umstieg verloren. |
| E20 | Punkte auf Lageplänen stehen in **Prozent** der Bildbreite/-höhe (0–100), nicht in Pixeln. | So speicherte es 0.4; unabhängig von der Bildgröße, die in 0.4 oft fehlt. |
| E21 | Die ID eines gespeicherten Standorts ist fest. | Dashboard, Energie, Lagepläne und Schaltpläne verweisen darauf; nach einer Änderung fehlten z. B. die Lagepläne ohne Meldung. |
| E22 | Mit `navbar-card` ist die Kopfleiste von HA am Handy ausgeblendet (`multisite-header-card`), außer in Subviews; dafür gibt es in der Leiste den Knopf „Menü“. | Rückmeldung des Nutzers am iPhone: zwei Leisten sind eine zu viel. `navbar: false` stellt sie wieder her. |
| E23 | Die Einrichtung zeigt am PC das echte Dashboard in einem Handy-Rahmen (`multisite-phone`, iframe) mit dem ungespeicherten Entwurf. | Wunsch des Nutzers, wie die Vorschau im Editor von 0.4. |
| E24 | Am Handy zeigt die Flusskarte Kacheln je Zähler statt des Flussbilds, die Tabelle der Bilanz ist zugeklappt. | Rückmeldung des Nutzers: die Energieansicht war viel zu hoch. Am PC bleibt das Flussbild. |
| E25 | Der Bereich Energie ist ein Whiteboard je Reiter (Strom, Heizung, Wasser) statt Knotenliste, Formular und Vorschau; neue Knotenart `group` (Rahmen, eine Verbindung für alle Mitglieder). | Wunsch des Nutzers. Die Zeichenfläche nutzt React Flow wie der Automaton-Editor. |
| E26 | Beliebig viele Dashboards (`sites.dashboards[]`), jedes mit Handy- und PC-Profil: Seiten, Standorte, Abschnitte der Startseite, Leiste. Die Einrichtung legt sie in HA selbst an, benennt sie um und löscht sie. | Wunsch des Nutzers. Dashboards von vorher zeigen ohne Umbau das erste. |
| E27 | Die Leiste schwebt mit runden Ecken und nur mit Symbolen, die offene Seite als farbige Pille; Beschriftung je Profil zuschaltbar. | Wunsch des Nutzers (Bildschirmfoto als Vorlage), flache Höhe und Durchsicht bleiben. |
| E28 | Neue Seiten „Licht“ und „Zugang“ über alle Standorte, nur auf Wunsch. | In der Vorlage der Leiste des Nutzers vorhanden. |
| E29 | Die Handy-Vorschau schiebt den Inhalt zur Seite, statt ihn zu überdecken. | Rückmeldung des Nutzers. |
| E30 | „Räume zuordnen“ geht vom Raum aus: Raum wählen, dann Geräte und Entitäten jeder Art hinzufügen, mit Vorschlägen aus den Namen (`assign_suggest` in Rust). | Wunsch des Nutzers; die Liste nach Entität zeigte nur Schaltbares. |
| E31 | Startseite mit Außentemperatur, Panik-Knopf (gedrückt halten) und „Alles aus“; was sie schalten, steht in `general.panic` und `general.all_off`. | Wunsch des Nutzers. |
| E32 | Am Handy sind alle Views außerhalb der Leiste Subviews mit dem Zurück-Pfeil von HA. | Rückmeldung des Nutzers: Im Standort fehlte der Weg zurück (Folge von E22). |
| E33 | Energieknoten lassen sich ausblenden (`hidden`): eingerichtet und im Whiteboard ausgegraut, in den Dashboards nicht vorhanden. | Wunsch des Nutzers. |
| E34 | Heizungskarte: alle Werte von EMS-ESP, zweiter Wärmeerzeuger (AWE-Modul, Kachelofen), Warmwasser bei den Heizkreisen, Bedienen nur nach dem Entsperren. | Wunsch des Nutzers. |
