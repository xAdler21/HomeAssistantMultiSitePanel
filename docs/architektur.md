# Architektur

Ergänzt den Plan ([NEUBAU-PLAN.md](NEUBAU-PLAN.md), Entscheidungen in Abschnitt 14). Dieses Dokument ist
der Vertrag zwischen Rust-Kern, Integration (Python) und Frontend (TypeScript). Wer eine Schnittstelle
ändert, ändert sie hier mit.

```
┌─ Browser ─────────────────────────────┐   ┌─ Home Assistant (Python) ──────────────────┐
│ Lit: Karten, Strategie, Panels         │   │ custom_components/multisite_panel           │
│  └─ shared/core.ts → WASM (msp_wasm)   │   │  ├─ Stores, Websocket, Panels, Entitäten    │
│      Strategie-Regeln, Fluss, Layout,  │◄─►│  ├─ automaton/runtime.py (Ereignisse, Zeit) │
│      Validator, Probelauf, Katalog     │ ws│  └─ core.py → multisite_core (PyO3)         │
└────────────────────────────────────────┘   └────────────────────────────────────────────┘
                 ▲                                            ▲
                 └──────────── rust/ (eine Logik) ────────────┘
                  msp_sites · msp_energy · msp_automaton
```

## 1. Grundregeln für den Rust-Kern

- Drei reine Bibliotheken ohne HA-Bezug: `msp_sites`, `msp_energy`, `msp_automaton`. Sie kennen weder
  Python noch JS. Alles, was über eine Grenze geht, ist **JSON** (serde). Die Hüllen `rust/py` und
  `rust/wasm` reichen nur Text durch.
- Fehler an der Grenze: Python bekommt `ValueError(<json>)`, JS einen `Error` mit `message = <json>`.
  Das JSON ist immer `{"code": str, "message": str, "issues": [Issue]}`.
- `Issue = {"level": "error"|"warning", "code": str, "path": str, "message": str, "node": str|null}`.
  `path` im Stil `sites[0].floors[2]`. `message` ist Deutsch (Oberfläche), `code` englisch und stabil.
- Zeit: immer Millisekunden seit 1970 UTC (`i64`, JSON-Zahl). Ortszeit nur über die IANA-Zeitzone
  (`jiff` mit eingebauter Zeitzonen-Datenbank), nie über feste Versätze.
- Normalisieren heißt: Standardwerte ergänzen, unbekannte Schlüssel **an ihrer Stelle behalten** (serde `flatten` in ein `extra`-Feld), Typen
  prüfen. `normalize(normalize(x)) == normalize(x)`.
- Jede Funktion ist deterministisch (gleiche Eingabe → gleiche Ausgabe). Kein Zufall, keine Uhr im Kern:
  „jetzt“ kommt immer als Parameter.

## 2. Schnittstelle des Rust-Kerns

Gleiche Namen in Python (`multisite_core.<name>`) und WASM (`core.<name>`, camelCase nur für die
Engine-Klasse). Alle Argumente und Rückgaben sind JSON-Strings, außer Zeiten (`i64`) und Schalter (`bool`).

### 2.1 Standorte (`msp_sites`)

| Funktion | Eingabe | Ausgabe |
|---|---|---|
| `sites_normalize(config)` | `SitesConfig` | `SitesConfig` (normalisiert) oder Fehler mit Issues |
| `sites_check(config)` (nur WASM) | `SitesConfig` | `{"config": SitesConfig, "issues": [Issue]}`: wie `sites_normalize`, dazu die Warnungen (`duplicate_floor`, `floors_ignored`, `icon_prefix`, `default_domains`); bei Fehlern derselbe Fehler wie `sites_normalize` (Fehler und Warnungen in `issues`) |
| `sites_resolve(config, registry)` | `SitesConfig`, `Registry` | `{site_id: {"floors": [floor_id], "areas": [area_id], "extra_areas": [area_id]}}`; `extra_areas` = Bereiche aus `areas`, die nicht schon über eine eigene Etage dazugehören |
| `sites_diagnose(config, registry)` | dito | `[Issue]` (leere Standorte, unbekannte Etagen/Bereiche, doppelte Zuordnung) |
| `assign_suggest(config, registry, own)` (nur WASM) | dazu `[entity_id]`, die einen eigenen Bereich haben dürfen | `[{"device": id\|null, "entity": id\|null, "area": area_id, "also": [area_id]}]`: Räume für Geräte und Entitäten ohne Raum, nach dem Namen; `also` passt genauso gut |
| `plans_normalize(config)` | `PlansConfig` | `PlansConfig` (normalisiert) oder Fehler mit Issues |
| `plans_diagnose(config, sites)` | `PlansConfig`, `SitesConfig` | `[Issue]` der Lagepläne (Fehler und Warnungen) |
| `strategy_generate(input)` | `StrategyInput` | Lovelace-Dashboard-Konfiguration (JSON) |
| `migrate_v04(old, registry)` | alte `config` aus `.storage/multisite_panel.config`, `Registry` | `{"sites": SitesConfig, "energy": EnergyConfig, "plans": [Plan], "issues": [Issue]}` |

```jsonc
// SitesConfig (Store multisite_panel.sites, Version 1)
{
  "sites": [{
    "id": "firma",                 // [a-z0-9_]+, eindeutig, nicht start/orte/strom/waerme, nicht nur Ziffern (reserved_id)
    "name": "Firma",
    "icon": "mdi:domain",          // Standard mdi:home
    "image": null,                 // Bild-Datei (Upload wie in 0.4) oder null
    "mode": "floors",              // floors | direct
    "floors": ["werkstatt"],       // floor_ids, Reihenfolge = Anzeige
    "areas": ["hof"],              // Bereiche ohne Etage („Außen“), bei direct alle Bereiche
    "areas_title": "Außen",
    "important_label": "favorit",  // null = keine Sektion „Wichtig“
    "users": [],                   // leer = alle, sonst user_ids
    "energy_node": null,
    
  }],
  "general": {
    "weather": null, "outdoor_temperature": null,
    "hide_label": "ausblenden", "favorite_label": "favorit",
    "domains": ["light","switch","cover","climate","fan","lock","valve","media_player","scene","script","button","input_boolean"],
    "panic": ["lights_on"],        // dazu sirens_on, covers_open, locks_lock, script.…
    "all_off": ["lights_off"]      // dazu switches_off, fans_off, media_off, sirens_off, script.…
  },
  // mindestens eines (sonst ergänzt sites_normalize „zuhause“); das erste gilt für Dashboards ohne `strategy.dashboard`
  "dashboards": [{
    "id": "zuhause", "name": "Zuhause", "icon": "mdi:home",   // Fehler invalid_id, duplicate_id, missing_name
    "phone": {                     // Handy-Version; "desktop" (PC) genauso
      "pages": ["start", "orte", "strom", "waerme"],   // dazu alle-lichter, alle-zugaenge und Standort-IDs
      "sites": [],                 // leer = alle; Unbekanntes bleibt stehen (Warnung unknown_entry)
      "start": ["greeting", "weather", "sites", "favorites", "alerts"],   // dazu electricity, heat, plans, outdoor, panic, all_off
      "bar": true, "labels": false
    },
    "desktop": {}
  }]
}

// Registry (aus hass.entities/devices/areas/floors/labels bzw. den Registern im Backend)
{
  "entities": [{"entity_id": "light.x", "device_id": "d1"|null, "area_id": "a1"|null, "labels": [],
                "hidden": false, "disabled": false, "entity_category": null|"config"|"diagnostic",
                "name": "Anzeigename"|null,
                "device_class": "door"}],            // optional, nur StrategyInput (Seite „Zugang“)
  "devices":  [{"id": "d1", "area_id": "a1"|null, "via_device_id": null, "parent_device_id": null, "name": "…"}],
  "areas":    [{"area_id": "a1", "name": "Küche", "floor_id": "f1"|null, "labels": [], "icon": null,
                "temperature_entity_id": null, "humidity_entity_id": null}],   // beide optional
  "floors":   [{"floor_id": "f1", "name": "EG", "level": 0, "icon": null}],
  "labels":   [{"label_id": "favorit", "name": "Favorit"}],
  "users":    [{"id": "…", "name": "…"|null}]   // optional, aktive echte Benutzer; nur migrate_v04
}

// StrategyInput – alle Felder optional, config muss normalisiert sein
{ "config": SitesConfig, "registry": Registry, "user": {"id": "…", "is_admin": true},
  "options": {"navbar": false, "energy": true}, "dashboard": "zuhause"|null, "device": "phone"|"desktop", "energy": EnergyConfig|null, "language": "de"|"en"|null,
  "plans": [Plan] }                // normalisiert, wie `plans` aus config/subscribe

// PlansConfig (Store multisite_panel.plans, Version 1); unbekannte Schlüssel bleiben erhalten (auch je Plan/Punkt)
{ "plans": [{
    "id": "hof",                   // [a-z0-9_]+, eindeutig; fehlt sie, entsteht sie aus dem Namen (hof, hof_2, …; sonst plan)
    "name": "Hof",                 // Pflicht
    "site": "firma"|null,          // Standort-ID (unbekannt: Warnung unknown_site, ohne: plan_without_site)
    "floor": "eg"|null,            // Etage des Standorts → Karte in deren Subview (fremde Etage: floor_not_in_site)
    "image": "plan-0123456789abcdef.jpg"|null,   // nur plan-[0-9a-f]{16}.(jpg|png|webp), sonst Fehler invalid_image
    "width": 1600|null, "height": 900|null,      // Bildgröße in Pixeln (> 0, sonst null)
    "markers": [{"entity_id": "light.hof",       // Pflicht (missing_entity)
                 "x": 48.5|null, "y": 61.2|null, // Prozent der Bildbreite/-höhe 0–100 (wie 0.4); null = nicht platziert;
                                                 // außerhalb 0–100: Warnung marker_outside
                 "name": null, "icon": null}]
}] }
```

Lagepläne: Fehler (`invalid_id`, `duplicate_id`, `missing_name`, `invalid_image`, `missing_entity`) verhindern
das Speichern; `plans_diagnose` liefert dazu die Warnungen zu Standort, Etage und Punkten. `draft: true` (aus 0.4
`entwurf`, an Plan oder Punkt) bleibt als unbekannter Schlüssel erhalten; Pläne mit `draft: true` fehlen im
Dashboard, Punkte mit `draft: true` blendet die Karte aus.

Regeln der Strategie (Plan 5.2): Domains aus `general.domains`; ausgeschlossen sind versteckte und
deaktivierte Entitäten, `entity_category` config/diagnostic und das Label `general.hide_label`. Der Bereich
kommt von der Entität, sonst vom Gerät, sonst vom übergeordneten Gerät (`parent_device_id`, Child Devices
ab HA 2026.11, eine Ebene; wie `getEntityAreaId` im HA-Frontend). `via_device_id` (Hub) vererbt keinen Bereich.
Sortierung nach Domain-Reihenfolge, dann Name auf Deutsch (Groß/klein egal, ä/ö/ü wie a/o/u, ß wie ss),
Gleichstand nach Originaltext, dann entity_id; leerer Name = Teil der Entitäts-ID. Views: `start`, `orte`
(alle Standortkarten), je Standort `<site>`, je Etage `<site>-<floor>` (Subview), `strom`, `waerme`.
Standorte mit `draft: true` (aus 0.4 `entwurf`) fehlen im Dashboard. `users` → `visible: [{user: id}]`.
Ausgabe nur normale Karten (`tile`, `heading`, `statistics-graph`, …) und `custom:multisite-*`; eigene Karten
tragen den View-Pfad im Feld `view` (`multisite-site-card {site, view}`, `multisite-floor-card {site, floor,
view}`) und navigieren relativ. Lagepläne: je Plan eines Standorts (ohne Entwürfe und Pläne ohne Bild) eine Karte
`{"type": "custom:multisite-plan-card", "plan": <id>}` in einer Sektion „Lageplan“ am Ende des Standort-Views; mit
`floor` einer Etage des Standorts (Modus `floors`) stattdessen am Ende von deren Subview. Pläne ohne oder mit
unbekanntem Standort erscheinen nicht. Ohne Standorte (Entwürfe zählen nicht) steht im View `start` statt der
Sektion „Standorte“ eine `markdown`-Karte, für Admins mit dem Weg zur Einrichtung. Die `repairs`-Karte
kommt nur bei `user.is_admin` und braucht keine `visibility` (docs/dashboard.md, „Hinweise“).

Übernahme aus 0.4 (`migrate_v04`, Einzelheiten in `rust/sites/src/migrate.rs`): `standorte` → `sites` (IDs
werden bei Bedarf umbenannt, Warnung `site_id_changed`; Etagen nach ID oder Name; eine Etage nur beim ersten
Standort; `entwurf` → `draft: true`). `wetter`, `aussentemperatur`, `favoriten_label` → `general`.
`benutzer` → `sites[].users` (genau, wenn `registry.users` mitkommt, sonst Warnung `users_review`).
`versorgung` → Energie-Knoten `meter` je Anschluss, PV als `<id>_pv` dahinter, `versorgt` → `building`; alle
Knoten `review: true`; `internet`/`sonstiges` werden übersprungen. `plaene` → `plans`: `standort` → `site` (neue
ID), `bild`/`breite`/`hoehe` → `image`/`width`/`height`, `punkte` → `markers` (`entity` → `entity_id`, x/y bleiben
Prozent), `entwurf` → `draft: true`; IDs wie bei Standorten (`plan_id_changed`), ungültige Bildnamen
(`invalid_image`) und Punkte ohne Entität werden nicht übernommen, das Ergebnis besteht `plans_normalize`. Alles andere wird
verworfen und als `dropped_keys` gemeldet (auch `favoriten` und `ausblenden`: 1.0 arbeitet nur mit Labels).

### 2.2 Energie (`msp_energy`)

| Funktion | Eingabe | Ausgabe |
|---|---|---|
| `energy_normalize(config)` | `EnergyConfig` | `EnergyConfig` oder Fehler (Zyklen, unbekannte Knoten, Kante auf sich selbst, ungültige/doppelte IDs, Heizanlage ohne Kessel-Knoten); anderes Medium an einer Kante ist nur eine Warnung |
| `energy_diagnose(config)` | `EnergyConfig` | `[Issue]` (Fehler und Warnungen); scheitert nur an kaputtem JSON. Reicht für die Oberfläche, darum gibt es kein `energy_check` |
| `energy_flow(config, values, filter)` | `EnergyConfig`, `{node_id: Watt|null}`, `{"medium": str, "site": str|null, "root": str|null}` | `Flow` |
| `energy_layout(config, filter)` | dito | `{"nodes": {node_id: {"x": f64, "y": f64, "width": f64, "height": f64, "layer": u32}}, "width": f64, "height": f64, "groups": [{"parent": node_id|null, "nodes": [node_id]}]}`; das Bild beginnt immer bei 0/0 |
| `energy_board`, `energy_move`, `energy_connect`, `energy_group` | siehe [energie.md](energie.md) | Whiteboard der Einrichtung, nur WASM |
| `energy_balance(config, sums, previous, filter)` | `EnergyConfig`, `{node_id: {"in": kWh|null, "out": kWh|null}}` ×2 | `Balance` |
| `heating_templates()` | – | Vorlagen `ems_esp`, `generic` mit ihren Werten |
| `ems_suggest(entities)` | `[{"entity_id", "name", "device_name", "unit"}]` | `{"systems": [{"mapping": {key: entity_id}, "circuits": [...], "score": f64}]}` |

```jsonc
// EnergyConfig (Store multisite_panel.energy, Version 1) – Plan 7.1
{ "nodes": [{"id", "medium", "kind", "name", "site", "floor", "measurement", "note",
             "sensors": {"power", "power_invert", "energy_in", "energy_out", "soc"},
             "position": null|{"x","y"}, "review": false}],
  "edges": [{"from": "netz", "to": "zaehler2"}],
  "heating_systems": [{"id", "name", "node", "template": "ems_esp"|"generic", "mapping": {}, "circuits": [{"name", "mapping"}]}] }

// Flow
{ "nodes": {id: {"power": W|null, "measured": bool, "status": "ok"|"planned"|"none"|"estimated"|"partial"|"unavailable"}},
  "edges": [{"from", "to", "power": W|null, "direction": 1|-1|0}],
  "rest":  [{"parent": id, "power": W}] }   // „nicht erfasst“ = Eltern − Summe bekannter Kinder, nur wenn Eltern einen Wert hat;
                                            // gezeigt, wenn ein Kind unbekannt ist oder |Rest| > max(1 % der Eltern, 5 W)

// Balance – Summen nur für measurement full/partial/estimated (none/planned: in/out/previous_in = null)
{ "nodes": {id: {"in": kWh|null, "out": kWh|null, "untracked": kWh|null, "complete": bool,
                 "previous_in": kWh|null, "change_pct": f64|null}},
  "total": {"in", "out"} }   // untracked nur, wenn alle Kinder einen Wert haben und |Rest| > max(1 %, 0,05 kWh)
```

Filter: genau ein Medium (Pflicht); eine Liste, ein fehlendes oder unbekanntes Medium oder `null` ergeben
`invalid_filter`. Mit `site` enthält die Ansicht die Knoten des Standorts, ihre Nachkommen ohne eigenen
Standort (z. B. Heizkreis unter dem Kessel) und alle Vorfahren davon; Rest und Vollständigkeit werden über
das ganze Medium gerechnet.

Mit `root` (Knoten-ID, `null` oder weggelassen = aus) enthält die Ansicht nur diesen Knoten und seine
Nachkommen im gewählten Medium; ein Kessel hinter dem Gaszähler gehört also nicht zum Teilbaum von Gas. Regeln:

- Eine ID, die es nicht gibt, die leer ist oder die zu einem anderen Medium gehört, ergibt `invalid_filter`.
- Mit `site` gilt die Schnittmenge: Knoten der Standort-Ansicht, die im Teilbaum liegen (Vorfahren nur bis
  zum Startknoten). Sie kann leer sein, das ist kein Fehler. Ob ein Knoten ohne eigenen Standort dazugehört,
  entscheidet weiter der ganze Graph, auch wenn der vererbende Eltern-Knoten über dem Startknoten liegt.
- Zyklen erreichen den Filter nicht: Sie sind wie ohne `root` der Fehler `invalid` (`cycle`).
- Fluss und Bilanz sind ein Ausschnitt des ganzen Bilds: Leistung, Status, Rest, `untracked` und `complete`
  je Knoten sind dieselben wie ohne `root`. `total` zählt die obersten Knoten mit Wert im Ausschnitt, bei
  gemessenem Startknoten also genau ihn. Im Layout steht der Startknoten auf Ebene 0.

Woher die Summen kommen, entscheidet das Backend (Recorder-Statistik Typ `change` über den Zeitraum, siehe
`energy.py`); der Kern rechnet nur.

### 2.3 Automaton (`msp_automaton`)

| Funktion | Ausgabe |
|---|---|
| `automaton_catalog()` | `[BlockDef]`: `type`, `category` (input/logic/memory/output/note), `inputs`/`outputs` (Ports), `fields` (Formular), `label`/`description` (de, en) |
| `automaton_normalize(circuit)` | `Circuit` normalisiert, Fehler bei kaputter Struktur |
| `automaton_validate(circuit)` | `[Issue]` (Zyklus, offener Pflicht-Eingang, unbekannter Typ, Ausgang ohne Ziel …; Warnungen `input_open`, `pulse_too_short`) |
| `automaton_simulate(circuit, scenario, env)` | Zeitleiste: `[{"t": ms, "nodes": {id: bool}, "edges": {id: bool}, "actions": [Action]}]` |
| `time_window_preview(config, env, from_ms, days)` | `[{"on": ms, "off": ms}]` |
| `Engine` (Klasse) | siehe unten |

```jsonc
// Env (Umgebung, kommt von hass.config)
{ "time_zone": "Europe/Berlin", "latitude": 48.1, "longitude": 11.6, "elevation": 500 }

// Circuit (Store multisite_panel.automaton, Version 1, Liste unter "circuits") – Plan 8.2
{ "id", "name", "site", "category": "light"|"heating"|"security"|"other", "enabled": true,
  "nodes": [{"id", "type", "position": [x, y], "config": {}}],
  "edges": [{"id", "source", "source_port": "out", "target", "target_port": "in"}],
  "notes": [] }

// Action (Rückgabe der Engine, das Backend führt sie aus)
{ "circuit", "node", "value": bool, "service": "homeassistant.turn_on",
  "target": {"entity_id": [], "area_id": [], "floor_id": [], "label_id": []}, "exclude": [entity_id], "data": {} }

// Output (Rückgabe jeder Engine-Methode)
{ "actions": [Action], "changes": [{"circuit", "node", "value": bool}],   // Ausgangssignale (binary_sensor)
  "dirty": [circuit_id],                                                    // Live-Werte geändert
  "errors": [{"circuit", "node", "code", "message"}],
  "next_wakeup": ms|null }

// Scenario (Probelauf)
{ "start": ms, "end": ms, "states": {entity_id: {"state", "attributes"}},
  "forced": [{"t": ms, "node": id, "value": bool|null}],   // null = Zwang aufheben
  "presses": [{"t": ms, "node": id}] }
```

Engine (`Engine(env)` in Python, `new Engine(env)` in JS):

| Methode | Zweck |
|---|---|
| `load(circuits, snapshot|null, states, now)` | alle Schaltpläne laden; `states` = aktuelle Zustände der benötigten Entitäten (`{entity_id: {"state","attributes"}|null}`) |
| `upsert(circuit, states, now)` / `remove(id, now)` / `set_enabled(id, bool, now)` | einzelnen Schaltplan ändern |
| `state_changed(entity_id, state|null, now)` | Zustandswechsel (null = Entität entfernt) |
| `press(circuit_id, node_id, now)` | virtueller Tastendruck (Dienst `automaton_trigger_button`) |
| `advance(now)` | fällige Zeitpunkte abarbeiten (Timer, Zeitfenster, Sonne, Impulse) |
| `entities()` | `[entity_id]`, die das Backend beobachten muss |
| `snapshot()` | zu speichernder Zustand (Latch, laufende Timer mit Deadline, Entitäten mit Hysterese); je Knoten `type`, `value`, `inputs` und `pending` (leer = weggelassen) |
| `values(circuit_id)` | `{"enabled", "nodes": {id: bool}, "edges": {id: bool}, "errors": [..]}` |

Semantik (verbindlich, Plan 8.4) und die Festlegungen dazu:

1. Ereignisgesteuert: Die Engine rechnet nur bei `load/upsert/state_changed/press/advance`. Sie meldet über
   `next_wakeup` den nächsten Zeitpunkt, zu dem sich ohne äußeres Ereignis etwas ändert; das Backend plant
   genau diesen einen Rückruf (`async_track_point_in_utc_time`) und ruft dann `advance(now)`.
2. Ohne Glitches: Nach einem Ereignis werden alle betroffenen Knoten eines Schaltplans in topologischer
   Reihenfolge in einem Durchgang neu berechnet, erst danach werden Ausgänge verglichen.
3. Keine Zyklen (Validator). Gatter ohne Eingang sind aus (alle Modi, wie im Spiel). `xor` = ungerade
   Anzahl an, `xnor` = gerade Anzahl an (bei ≥ 1 Eingang). `not` ohne Eingang ist aus, sonst `!(oder aller Eingänge)`.
4. Ausgänge handeln nur bei Signalwechsel. `on_start: none` (Standard): beim Laden wird der berechnete
   Wert still übernommen; `sync`: einmal die passende Aktion, bei `load`, `upsert` (Speichern im Editor) und
   `set_enabled(true)`. `notify_out` hat kein `on_start`.
5. `timer`: `delay` verschiebt jeden Wechsel um X (Warteschlange), `on_delay`, `off_delay`, `pulse`
   (steigende Flanke → X lang an, erneute Flanke verlängert). Laufende Timer stehen mit Deadline im Snapshot.
   `duration_s` darf Bruchteile haben; für `pulse` und `button` mindestens 0,1 s (normalize hebt an, validate
   warnt, die Engine erzwingt es auch für alte Schaltpläne). Bei `delay`/`on_delay`/`off_delay` schaltet 0 s
   im selben Durchgang.
6. `latch`: steigende Flanke an `set` → an, an `reset` → aus, an `toggle` → umschalten; `reset` gewinnt
   bei gleichzeitigen Flanken. Zustand im Snapshot.
7. `time_window`: an, wenn der letzte Start (an einem erlaubten Wochentag, Wochentag = Tag des Starts) vor
   jetzt liegt und das dazugehörige Ende noch nicht erreicht ist. Start/Ende: `{"kind":"time","time":"HH:MM"}`
   oder `{"kind":"sun","event":"sunrise|sunset|dawn|dusk","offset_min":±n}`.
   Ob ein Fenster über Mitternacht geht, steht je Konfiguration fest: Start und Ende werden am 20. März
   (Tagundnachtgleiche) des Startjahres in Ortszeit verglichen, Ende ≤ Start ⇒ „über Mitternacht“, sonst
   „gleicher Tag“ (fehlt dort ein Sonnenereignis, nur jenseits ~84° Breite: „gleicher Tag“).
   „Gleicher Tag“: liegt das Ende an einem Tag nicht nach dem Start oder fehlt ein Ereignis (Polartag/-nacht),
   gibt es an dem Tag kein Fenster (Sonnenuntergang–21:00 im Juni: kein Fenster). „Über Mitternacht“: Ende am
   Folgetag; fehlt es dort, endet das Fenster um 24:00 des Starttags; liegt es nicht nach dem Start oder mehr
   als 24 h (Ortszeit) danach, gibt es kein Fenster. Fehlt der Start, gibt es kein Fenster. Wochentag eines
   Sonnenereignisses ± Versatz = Tag des Ereignisses (Sonnentag, dessen Mittag auf das Ortsdatum fällt).
   Nicht existierende Ortszeiten (Sommerzeit) werden nach vorn verschoben, doppelte nehmen das erste Vorkommen.
   Sonnenhöhe (Block `sun`) wie im Attribut `elevation` von `sun.sun` (astral, mit Refraktion, ohne
   Beobachterhöhe); genau auf der Schwelle zählt als „darunter“.
8. `entity`: `mode` = `on_like` (on/open/home/playing/unlocked/heat/…), `equals` (`value`), `above`/`below`
   (`threshold`, `hysteresis`, optional `attribute`). `on_unavailable`: `keep` (letzter Wert) | `off`.
   Mit Hysterese > 0 steht der letzte Wert im Snapshot (`{"type":"entity","value":b}`); beim Laden entscheidet
   er im Band und dient als letzter Wert für `keep`; ohne gespeicherten Wert ist es im Band aus. `upsert`
   behält ihn, wenn ID, Typ und Konfiguration des Knotens gleich bleiben.
9. `button`: Druck = Wechsel des Zustandstexts zwischen zwei Werten → Impuls `duration_s`; bei den Domains
   `event`, `button`, `input_button` zählt auch unknown → Wert (erster Druck). Kein Druck: von/zu
   unavailable, zu unknown, nur Attribute geändert, Entität neu oder entfernt.
10. Deaktivierter Schaltplan: Werte laufen weiter, `actions` bleibt leer, `changes` wird gemeldet.
11. Fehler isoliert: ungültiger Schaltplan wird nicht geladen (Fehler in `errors`), die anderen laufen.
12. Robust: Zeiten (`now`, Szenario, Deadlines im Snapshot) sind beliebige i64 aus JSON; an den Grenzen
    rechnet die Engine gesättigt. Über die Schnittstelle ist kein Panic erreichbar.

## 3. Integration (Python)

```
custom_components/multisite_panel/
  __init__.py        Einrichtung: Kern laden, Stores, Websocket, Panels/JS, Automaton starten
  core.py            lädt multisite_core (installiert oder native/<plattform>/multisite_core.abi3.so)
  const.py           Konstanten
  store.py           Stores (sites, energy, automaton, automaton_state, plans) + Import aus 0.4
  plans.py           Lagepläne: Bild hochladen/ausliefern, speichern, ungenutzte Bilder aufräumen, Diagnose
  frontend.py        statische Pfade, Extra-JS, Panels
  websocket.py       alle Befehle (Lesen: alle, Schreiben: require_admin)
  sites.py           Speichern + Labels standort_<id> abgleichen
  energy.py          Bilanz aus Recorder-Statistiken
  automaton.py       Laufzeit: Ereignisse → Engine, Aktionen ausführen, Log, Reparaturen
  switch.py, binary_sensor.py, logbook.py, diagnostics.py, repairs.py
  services.yaml, translations/, brand/
```

- Stores: `multisite_panel.sites`, `.energy`, `.automaton`, `.automaton_state` (Snapshot + gekürztes Log),
  `.plans` (`PlansConfig`, Lagepläne). Alle mit `version` 1, Migrationen über eine `Store`-Unterklasse. Beim
  Laden laufen die Lagepläne durch `plans_normalize`; Einträge noch im 0.4-Format (frühere 1.0-Stände übernahmen
  `plaene` unverändert; erkannt an `bild`, `punkte`, `standort`, `breite`, `hoehe`) vorher durch `migrate_v04`
  mit den heutigen Standorten als `standorte`.
- Import aus 0.4: Fehlt der Store `sites` und gibt es `.storage/multisite_panel.config`, ruft die Einrichtung
  `migrate_v04` auf, speichert das Ergebnis, meldet „bitte prüfen“ als Reparaturen-Hinweis und lässt die alte
  Datei liegen.
- Websocket (Präfix `multisite_panel/`; Lesen alle angemeldeten Benutzer, sonst `require_admin`):

  | Befehl | Felder | Antwort |
  |---|---|---|
  | `config/subscribe` | – | Ereignisse `{"sites", "energy", "plans", "version"}` sofort und nach jedem Speichern |
  | `sites/save` (Admin) | `config` | `{"config"}` normalisiert; Fehler `invalid` mit `issues` |
  | `sites/diagnose` | – | `{"issues"}` der Standorte |
  | `diagnose` (Admin) | – | `{"issues"}` aller Bereiche, Pfade mit Präfix `sites.`, `energy.`, `plans.`, `automaton.<id>.`; zu den Lageplänen auch `missing_image` (Datei fehlt) und `unknown_entity` (Punkt) |
  | `energy/save` (Admin) | `config` | `{"config"}` |
  | `plans/save` (Admin) | `config` (`PlansConfig`) | `{"config"}` normalisiert; Fehler `invalid` mit `issues`; danach Aufräumen der Bilder |
  | `energy/balance` | `medium`, `period` (`day`/`week`/`month`/`year`), `offset` (≤ 0), `site` (kein `root`: das nutzt nur die Flusskarte) | `{"start", "end", "balance"}` |
  | `energy/ems_suggest` (Admin) | – | `{"suggestions", "templates"}` |
  | `automaton/list` (Admin) | – | `{"circuits": [Kurzfassung], "catalog": [BlockDef]}` |
  | `automaton/get` (Admin) | `circuit_id` | `{"circuit", "issues"}` |
  | `automaton/save` (Admin) | `circuit` | `{"circuit", "issues"}`; Fehler `invalid` mit `issues` |
  | `automaton/set_enabled` (Admin) | `circuit_id`, `enabled` (bool) | –; schreibt ins Log (`{"kind": "enabled", "value"}`), der Schalter `switch.automaton_<id>` zieht mit; unbekannte ID: `not_found` |
  | `automaton/delete` (Admin) | `circuit_id` | – |
  | `automaton/subscribe` (Admin) | `circuit_id` | Ereignisse `{"values", "log"}` zuerst vollständig, dann nur Änderungen |
  | `export` (Admin) | `format` (`yaml`/`json`) | `{"text"}` mit `sites`, `energy`, `plans`, `automaton` |
  | `import` (Admin) | `text`, `source` (`export`/`v04`) | `{"issues"}`; ersetzt Standorte, Energie und (falls im Text) Lagepläne |

  `config/subscribe` liefert `plans` als Liste (`PlansConfig.plans`).
- Bilder der Lagepläne (HTTP, `requires_auth`), abgelegt in `hass.config.path("multisite_panel")`:

  | Aufruf | Zweck |
  |---|---|
  | `POST /api/multisite_panel/image` (Admin, sonst 401) | Bild roh im Body, `Content-Type` `image/jpeg`, `image/png` oder `image/webp` (sonst 415 `unsupported_type`), bis 40 MB (beim Lesen geprüft, sonst 413 `too_large`), leer 400 `empty`; Antwort `{"file": "plan-<sha256:16>.<ext>", "bytes"}` |
  | `GET /api/multisite_panel/image/{file}` | Bild an angemeldete Benutzer (im Browser mit `hass.fetchWithAuth` geholt und als Blob-URL gezeigt, nicht über `auth/sign_path`: HA verwirft die Unterschriften bei jedem Neustart); nur Namen im Muster, sonst 404; `Cache-Control: immutable` |

  Beim Speichern der Lagepläne (`plans/save`, `import`) werden Bilder gelöscht, die weder ein Plan noch
  `sites[].image` noch die 0.4-Sicherung nutzt. Die Frist von 30 Tagen beginnt mit dem Hochladen bzw. mit dem
  Speichern, das das Bild aus den Plänen entfernt. So bleiben Rückgängig, Entwürfe im Browser und ältere Exporte heil.

  Prüfen, Probelauf und Blockkatalog des Automaton laufen im Browser über WASM (Entscheidung E4), darum gibt
  es dafür keine Websocket-Befehle.
- Frontend: `/multisite_panel/dist` → `frontend/dist`; `multisite.js?v=<hash>` per `add_extra_js_url`; Panels
  `multisite` (Element `multisite-setup-panel`) und `automaton` (`multisite-automaton-panel`), beide `require_admin`.
- Aktionen des Automaton laufen mit einem eigenen `Context`; vorher wird das Ereignis `multisite_panel_automaton`
  im selben Kontext gefeuert, `logbook.py` beschreibt es („ausgelöst durch Automaton: <Name>“).

## 4. Frontend

```
frontend/src/
  multisite.ts            Einstieg auf jeder Seite: registriert Strategie + Karten (WASM erst bei Bedarf)
  shared/                 core.ts (WASM), ws.ts, i18n.ts, types.ts, format.ts
  strategy/               ll-strategy-dashboard-multisite
  cards/                  multisite-site-card, -floor-card, -energy-flow-card, -energy-balance-card, -heating-card, -plan-card, -header-card
  panels/setup/           Einrichtung
  panels/automaton/       Automaton (Lit-Hülle, React-Flow-Insel)
frontend/dev/             lokale Vorschau mit Mock-hass und erfundenen Demodaten
```

`multisite.js` muss klein bleiben (wird auf jeder HA-Seite geladen): Karten und Strategie laden den
WASM-Kern über `loadCore()` erst, wenn sie gebraucht werden.
