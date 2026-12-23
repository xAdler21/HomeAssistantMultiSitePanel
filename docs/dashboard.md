# Dashboard-Strategie `custom:multisite`

Ergänzt Plan 5.2/5.3 und den Vertrag in [architektur.md](architektur.md) 2.1. Die Regeln stehen in Rust
(`rust/strategy`, Crate `msp_strategy`), das Frontend ruft im Browser `strategy_generate(input)` (WASM) auf
und gibt das Ergebnis unverändert an HA zurück. Geprüft gegen das HA-Frontend 20261028.x (HA 2026.11) und
20261125.x (HA 2026.12).

## Eingabe

```jsonc
// StrategyInput (alle Felder optional: weglassen; null nur bei energy, language und dashboard, sonst Fehler bad_json)
{ "config": SitesConfig, "registry": Registry, "user": {"id": "…", "is_admin": false},
  "options": {"navbar": false, "energy": true},
  "dashboard": "zuhause" | null,   // ID aus config.dashboards; null = das erste, unbekannt = Standardprofil
  "device": "phone" | "desktop",   // welche Version des Dashboards (Standard desktop)
  "energy": EnergyConfig | null,   // Plan 7.1; gelesen werden nur nodes[].medium, nodes[].sensors, heating_systems[].id
  "language": "de" | "en",         // Überschriften; "en…" → Englisch, alles andere → Deutsch (Standard)
  "plans": [Plan] }                // Lagepläne (docs/architektur.md 2.1), normalisiert
```

`config` muss normalisiert sein (`sites_normalize`, so liegt sie im Store): Die Strategie prüft IDs nicht
noch einmal.

Die Ausgabe hängt vom Benutzer ab (Admin-Hinweise), das Frontend erzeugt sie darum pro Benutzer.

## Views

Alle Views sind `type: sections` mit Sektionen `type: grid` (keine `max_columns`, also HA-Standard).

| Pfad | Inhalt |
|---|---|
| `start` | Abschnitte und Reihenfolge aus `profile.start` (siehe unten), Standard: Kopf `markdown` „Hallo {{ user }}“ und die Sektionen Wetter (nur mit `general.weather`, und wenn es die Entität gibt), Standorte (`multisite-site-card` je Standort; ohne Standorte stattdessen der Hinweis unten), Favoriten (Label `general.favorite_label`), Hinweise |
| `orte` | alle `multisite-site-card` |
| `alle-lichter`, `alle-zugaenge` | nur wenn das Profil sie nennt: je Standort eine Sektion, darin je Bereich die Lichter bzw. die Schlösser sowie `cover`/`binary_sensor` mit `device_class` `door`, `garage`, `garage_door`, `gate`, `opening`. Bereiche außerhalb aller Standorte fehlen |
| `<site>` | `floors`: „Wichtig“ (Label `important_label` in den Bereichen des Standorts), „Gebäude und Etagen“ (`multisite-floor-card` je Etage), eine Sektion `areas_title` mit je zusätzlichem Bereich (`extra_areas`: ohne die Bereiche der eigenen Etagen) einer Unterüberschrift. `direct`: je Bereich eine Sektion mit Überschrift |
| `<site>-<floor>` | Subview (`subview: true`, am PC `back_path: <site>`), je Bereich der Etage eine Sektion mit Überschrift und den Badges Temperatur und Luftfeuchte |
| Lagepläne | Sektion „Lageplan“ (`multisite-plan-card` je Plan) am Ende des Standort-Views, bei `floor` einer Etage des Standorts (Modus `floors`) am Ende von deren Subview; ohne Entwürfe, Pläne ohne Bild und Pläne ohne Standort |
| `strom` | nur wenn `energy` Knoten mit `medium: electricity` hat: Flusskarte, Bilanzkarte, Verläufe |
| `waerme` | nur wenn `energy` Knoten mit `heat`, `gas`, `oil` oder `wood` hat: Heizungskarte je Anlage, Bilanzkarten (Wärme, dann je vorhandenem Brennstoff), Verläufe der Zähler, je Anlage die Temperaturen (7 Tage) und die Laufzeiten von Brenner und Pumpen (24 h) |

### Dashboards und Profile

`config.dashboards[]` hat je Gerät ein Profil (`phone`, `desktop`); Format in architektur.md 2.1.

- `pages`: Reihenfolge der Views und die Knöpfe der Leiste, der erste View öffnet sich. Seiten, für die es nichts
  zu zeigen gibt, entfallen; bleibt keine übrig, die der Benutzer sehen darf, kommt `start` dazu.
- Standorte, die nicht in `pages` stehen, bekommen einen Reiter hinter `orte`, wenn das Dashboard sie zeigt
  (`sites` leer = alle). Alle übrigen Views gibt es mit `visible: false`: ohne Reiter, aber über Verweise erreichbar
  (auch für die Handy-Vorschau der Einrichtung).
- `sites` begrenzt Standort-Kacheln, Favoriten, Hinweise, Lagepläne und die Seiten Licht und Zugang. Die Energie-Seiten
  zeigen immer die ganze Topologie. Geräte in Bereichen ohne Standort bleiben auf der Startseite, die
  von Entwürfen nicht.
- `start`: `greeting` (immer im Kopf, egal an welcher Stelle), `weather`, `sites`, `favorites`, `alerts`, `electricity` (Flusskarte), `heat` (Heizungskarten),
  `plans` (alle Lagepläne), `outdoor` (Tile `general.outdoor_temperature`), `panic` und `all_off`
  (`multisite-action-card`). Die drei letzten stehen in halber Breite nebeneinander, wenn sie aufeinander folgen.
- Am Handy mit Leiste ist jeder View, der nicht in der Leiste steht, ein Subview ohne `back_path`: Der Pfeil von HA geht
  im Verlauf zurück. Mit `back_path` ersetzte er den Eintrag nur und führte vom Standort noch einmal zum Standort. Dafür
  schreiben die Karten wie HA `from` in den Verlauf (`navigate()` in `src/cards/model.ts`).
- Badges eines Raums: der in HA beim Bereich gewählte Sensor (`temperature_entity_id`, `humidity_entity_id`), sonst der
  einzige mit dieser `device_class` im Raum.
- Ausgeblendete Energieknoten (`hidden`) und ihre Heizanlagen fehlen in allen Views.

**Panik und Alles aus:** `{"type": "custom:multisite-action-card", "kind": "panic" | "all_off", "calls": [{"action",
"entity_id": […]}]}`. Die Strategie rechnet die Entitäten aus `general.panic` und `general.all_off`: Geräte der gezeigten
Standorte, die der Benutzer sehen darf; zeigt das Dashboard alle Standorte, auch die ohne Raum. Ausnahmen: das Label
`hide_label`, Schalter ohne Raum, zugeordnete Schalter der Heizanlagen und alle an deren Geräten (bei EMS-ESP alle am
Gateway, auch bei ausgeblendetem Kessel), `cover` außer Rollläden und Jalousien. Die Karte lässt beim Auslösen weg, was nicht erreichbar ist oder die Funktion nicht hat
(`supported_features`), denn HA lehnt sonst den ganzen Aufruf ab. Schlägt einer der Aufrufe fehl, laufen die anderen
trotzdem und die Karte meldet es.
- Ein Knopf der Leiste zu einem Standort fehlt bei Benutzern, die den Standort nicht sehen.

**Ohne Standorte** (auch wenn es nur Entwürfe gibt) steht im View `start` an der Stelle der Standorte eine
`markdown`-Karte. Admins: „Noch keine Standorte eingerichtet – Einrichtung über **Multi-Site** in der
Seitenleiste.“ („Multi-Site“ ist `SETUP_PANEL_TITLE` in `const.py`). Alle anderen: „Hier gibt es noch nichts zu
sehen. Ein Administrator muss zuerst Standorte einrichten.“ Englisch entsprechend. Der View `orte` bleibt leer.

`options.energy: false` lässt `strom` und `waerme` weg. Bereiche ohne angezeigte Geräte bekommen keine
Sektion, ein leerer Standort-View bleibt bestehen.

## Gerätelisten (verbindlich)

- Domains aus `general.domains`, deren Reihenfolge ist die Sortierung, danach der Name (`registry.entities[].name`,
  leer oder fehlend: der Teil der Entitäts-ID nach dem Punkt) wie im Deutschen: ohne Groß/Klein, ä/ö/ü wie
  a/o/u, ß wie ss (Apfel, Äpfelbaum, Öl, Zaun). Bei Gleichstand entscheidet der Originaltext (nach
  Codepunkten), dann die Entitäts-ID. Andere Akzente (é, å …) werden nicht gefaltet. Gilt auch für die Hinweise.
- Ausgeschlossen: `hidden`, `disabled`, `entity_category` `config`/`diagnostic`, Label `general.hide_label` **an
  der Entität** (ein Label am Bereich oder Gerät blendet nichts aus).
- Bereich über `Registry::entity_area` (Entität, sonst Gerät, sonst übergeordnetes Gerät über
  `parent_device_id`; `via_device_id` vererbt nichts). Entitäten ohne Bereich stehen nur in Favoriten und Hinweisen.
- Tiles ohne `name`: HA zeigt dann den Standardnamen (`hass.formatEntityName`, `DEFAULT_ENTITY_NAME` =
  übergeordnetes Gerät, Gerät, Entität, ohne Bereich), also die HA-Namensregeln ab 2026.11.

## Sichtfilter

- `sites[].users` nicht leer → `visible: [{"user": id}]` am Standort-View und an seinen Subviews.
- Zusätzlich (sonst führten Kacheln ins Leere): Standort-Kacheln auf `start`/`orte` und Favoriten aus Bereichen
  eingeschränkter Standorte bekommen `visibility: [{"condition": "user", "users": [...]}]`, Hinweise eine
  `user`-Bedingung. Liegt ein Bereich in mehreren Standorten, sieht ihn jeder, der einen davon sieht; ein
  Bereich ohne Standort ist für alle.
- Das ist Bequemlichkeit, kein Rechteschutz: jeder Benutzer kann in HA alle Zustände lesen.

## Hinweise (Startseite)

- `entity-filter` mit `show_empty: false` und innerer `entities`-Karte (Titel „Hinweise“), damit die Sektion
  verschwindet, wenn nichts offen ist. Jede Entität trägt ihre eigene Bedingung:
  - `lock`: Zustand `unlocked`, `unlocking`, `open`, `opening`, `jammed`
  - `cover`: `open`, `opening`
  - `binary_sensor`: `and` aus Attribut `device_class` ∈ `door`, `garage_door`, `opening` und Zustand `on`
    (das Register kennt keine `device_class`, die Karte prüft sie zur Laufzeit; `entity-filter` stempelt die
    Entität auch in verschachtelte Bedingungen, geprüft in `validate-condition.ts`).
- Kandidaten: alle Entitäten dieser drei Domains mit den Ausschlussregeln oben, unabhängig von
  `general.domains` und vom Bereich. Bei vielen `binary_sensor` wird die Liste lang (nur Konfiguration,
  gefiltert wird im Browser).
- Nur für Admins (`user.is_admin`): `repairs`-Karte mit `hide_empty: true`, Antippen öffnet
  `/config/repairs?historyBack=1`. Automaton-Fehler meldet die Integration als Reparatur-Hinweis; die Karte
  zeigt allerdings alle Reparaturen von HA, nicht nur unsere.
- Die Karte braucht keine `visibility`: HAs `repairs`-Karte blendet sich bei Benutzern ohne `is_admin` selbst aus
  (`willUpdate`: `hidden = !user.is_admin || …`, geprüft im gebauten Frontend 20261125.5). Das gilt auch, wenn ein
  Admin „Kontrolle übernehmen“ wählt und das Dashboard fest gespeichert wird, und auch für später ernannte
  Admins. Eine `user`-Bedingung mit den Admin-IDs wäre schlechter: Die IDs stünden im gespeicherten Dashboard, das
  jeder Benutzer lesen kann, und die Liste würde veralten.

## Kartenformate

| Karte | Konfiguration | Stand im HA-Frontend |
|---|---|---|
| View | `{"type": "sections", "path", "title", "sections", "visible"?, "subview"?, "back_path"?, "header"?}` | `data/lovelace/config/view.ts`; `back_path` relativ, `navigate()` löst ihn wie `pushState` auf |
| Sektion | `{"type": "grid", "cards": [...]}` | `data/lovelace/config/section.ts` (`title` an der Sektion ist abgekündigt → `heading`) |
| Überschrift | `{"type": "heading", "heading", "icon"?, "heading_style": "subtitle"?, "badges"?: [{"type": "entity", "entity", "color"}]}` | Standardstil `title` |
| Tile | `{"type": "tile", "entity"}` | 2026.11: `name`, `state_content`; ab 2026.12 zusätzlich `primary`/`secondary` (die alten Felder sind abgekündigt, gehen aber weiter). Wir setzen nur `name` bei der Außentemperatur der Startseite. |
| Wetter | `{"type": "weather-forecast", "entity", "forecast_type": "daily"}` | |
| Begrüßung | View-`header.card`: `{"type": "markdown", "text_only": true, "content": "## Hallo {{ user }}"}` | wie die HA-Strategie `home` |
| Hinweise | `{"type": "entity-filter", "entities": [{"entity", "conditions"}], "show_empty": false, "card": {"type": "entities", "title"}}` | `entities` darf nicht leer sein, darum nur mit Kandidaten |
| Reparaturen | `{"type": "repairs", "hide_empty": true, "tap_action"}` | ab 2026.11 |
| Verlauf Leistung | `{"type": "statistics-graph", "entities", "stat_types": ["mean"], "chart_type": "line", "period": "5minute", "days_to_show": 1}` | Sensoren `sensors.power` der Knoten |
| Verlauf Energie | `{"type": "statistics-graph", "entities", "stat_types": ["change"], "chart_type": "bar", "period": "day", "days_to_show": 30}` | Sensoren `energy_in`/`energy_out` |
| Verlauf Heizung | `statistics-graph` (`period: hour`, `days_to_show: 7`) und `{"type": "history-graph", "entities", "hours_to_show": 24}` | Werte aus `mapping` der Anlage und ihrer Heizkreise; Laufzeiten nur von `binary_sensor`, weil ein Tipp auf den Namen sonst den Dialog zum Umschalten öffnet |
| eigene Karten | `custom:multisite-site-card {site, view}`, `custom:multisite-floor-card {site, floor, view}`, `custom:multisite-energy-flow-card {medium}`, `custom:multisite-energy-balance-card {medium}`, `custom:multisite-heating-card {system}`, `custom:multisite-plan-card {plan}` | siehe unten |

**Verlinkung:** Die Strategie kennt den Pfad des Dashboards nicht. Die eigenen Karten bekommen darum den
View-Pfad als Feld `view` (z. B. `firma`, `firma-eg`) und navigieren innerhalb des aktuellen Dashboards: Ziel
ist `/<erster Teil von location.pathname>/<view>` (Dashboard-Pfade haben in HA genau einen Teil). Das geht
auch, solange die Adresse noch `/<dashboard>` ohne View ist. `back_path` der Subviews und die Routen der
navbar-card sind dagegen echte relative Pfade; die löst HA neben dem aktuellen View auf, weil es beim Öffnen
ohne View-Pfad sofort auf `/<dashboard>/<erster View>` umleitet (`hui-root.ts`).

## Entscheidung: automatische Sektionen werden nicht genutzt

HA hat seit 2026.11 (Frontend 20261028.x, unverändert in 20261125.x) Sektions-Strategien:
`{"strategy": {"type": "entities", "target": {"area_id", "floor_id", "label_id", "exclude": {...}},
"entity_types": [...], "group_by": "none"|"area"|"floor"|"type", "title", "name"}}`, dazu `device` und
`common-controls`. Sie erzeugen zur Laufzeit eine `grid`-Sektion mit Tiles. Wir erzeugen die Tile-Listen
trotzdem selbst, weil:

1. **Sortierung:** `entities` sortiert nur nach Namen. Die verbindliche Reihenfolge „Domain, dann Name“ gibt es
   nur mit `group_by: type`, und das fügt je Domain eine Unterüberschrift ein.
2. **Ausblenden:** `exclude: {label_id}` wird wie ein Ziel aufgelöst und nimmt auch Entitäten von Geräten und
   Bereichen mit dem Label heraus. Unsere Regel gilt nur für das Label an der Entität.
3. **„Wichtig“** braucht „Label UND Bereich des Standorts“, ein Ziel ist aber immer eine Vereinigung.
4. **Leere Bereiche:** Die Strategie zeigt dann eine Markdown-Meldung; wir lassen die Sektion weg.
5. Die Regeln bleiben an einer Stelle (Rust) und sind getestet. Nach „Kontrolle übernehmen“ steht echtes YAML
   mit Tiles statt Strategie-Verweisen da.

**Tile-Features** (`light-brightness`, `cover-open-close`, `target-temperature`) setzen wir ebenfalls nicht: Die
Strategie kennt die Fähigkeiten der Geräte nicht (das Register hat keine `supported_features`), und ein
nicht unterstütztes Feature zeichnet nichts, reserviert aber eine Zeile (`getGridOptions` zählt die Features).
`features_position: inline` vermeidet das nur mit voller Breite (`min_columns: 12`). Die HA-Strategie `areas`
prüft dafür die Zustände. Wer Features will, kann sie nach dem Erzeugen im Frontend anhand von `hass.states`
ergänzen.

## navbar-card

Marketplace-Karte [`joseluis9595/lovelace-navbar-card`](https://github.com/joseluis9595/lovelace-navbar-card),
geprüft mit v1.8.0 (Doku `docs/content/docs/configuration/routes.md`, Quelltext `src/utils/dom.ts`). Mit
`options.navbar: true` bekommt **jeder** View (auch Subviews) als letzte Sektion:

```yaml
type: grid
cards:
  - type: custom:navbar-card
    routes:
      - { url: start,  label: Start, icon: mdi:home }
      - { url: orte,   label: Orte,  icon: mdi:map-marker-multiple }
      - { url: strom,  label: Strom, icon: mdi:flash }   # nur wenn der View existiert
      - { url: waerme, label: Wärme, icon: mdi:fire }    # nur wenn der View existiert
      - { label: Menü, icon: mdi:dots-horizontal, tap_action: { action: toggle-menu }, hidden: "[[[ return navbar.isDesktop; ]]]" }
    mobile: { mode: floating, safe_area: true, show_labels: false }   # show_labels = profile.labels
    desktop: { show_labels: false }
    layout: { auto_padding: { mobile_px: 64 } }
    styles: …   # NAVBAR_STYLES in rust/strategy/src/lib.rs
  - type: custom:multisite-header-card   # nicht in Subviews
```

- Die Routen folgen `profile.pages`; `profile.bar: false` lässt die Leiste weg.
- **Aussehen:** `styles` macht daraus eine schwebende, durchscheinende Leiste mit runden Ecken (52 px hoch, 28 px Abstand
  links und rechts), die offene Seite als farbige Pille. `safe_area` setzt die Klasse, auf der der Abstand zum Home-Strich
  des iPhones aufbaut.
- **Kopfleiste:** `multisite-header-card` ist unsichtbar und blendet unter 768 px (Grenze von navbar-card) die
  Kopfleiste von HA aus, solange ihr View offen ist. Dafür gibt es in HA keine Einstellung; die Karte hängt ein
  `<style>` in `hui-root`. Ändert HA den Aufbau, erscheint nur die Kopfleiste wieder. Subviews behalten sie wegen
  des Zurück-Pfeils, beim Bearbeiten ist sie ebenfalls da. Der Knopf „Menü“ öffnet die Seitenleiste von HA, der
  Name des Standorts steht als Überschrift im View. `navbar: false` stellt Kopfleiste und Tabs wieder her.

- Format: `routes` (Pflicht) mit `url`, `icon` oder `image`, `label`, optional `icon_selected`, `badge`,
  `tap_action`, `popup`, `hidden`; daneben `desktop`, `mobile`, `layout`, `styles`, `template`, `haptic`. Die
  Karte stellt sich selbst fest an den Rand und polstert den View (`layout.auto_padding`).
- **Relative Routen gehen:** `matchesCurrentNavigationPath` vergleicht eine URL ohne führenden `/` mit dem Ende
  des aktuellen Pfads, die Navigation läuft über HAs `navigate()`. Ein `options.dashboard_path` ist darum
  nicht nötig.
- Ob die Karte installiert ist, weiß der Rust-Kern nicht. Plan 5.2 („nur wenn installiert“) setzt darum das
  Frontend um: `options.navbar` ist `true`, wenn `navbar-card` definiert ist oder als Dashboard-Ressource
  (`lovelace/resources`, URL enthält `navbar-card`) eingetragen ist; dann wartet die Strategie bis zu 5 s auf
  die Definition, weil HA Ressourcen lädt, ohne darauf zu warten.

## Festlegungen (nicht im Vertrag)

- Zusätzlicher View `orte`; Sektion „Außen“ als **eine** Sektion `areas_title` mit Unterüberschriften je Bereich
  (Plan 5.2) statt einer Sektion je Bereich.
- „Wichtig“ nur im Modus `floors` (wie Plan 5.2), Labels gelten nur direkt an der Entität.
- Views ohne Icon, damit die HA-Tabs die Namen zeigen.
- Reservierte Standort-IDs (`msp_sites::normalize::is_reserved`, Fehler `reserved_id`): `start`, `orte`,
  `strom`, `waerme` (Pfade der festen Views) und reine Ziffern, denn `hui-root.ts` wählt einen View auch
  über seine Nummer (`views[i].path === pfad || i === Number(pfad)`, erster Treffer). `migrate_v04` benennt
  solche IDs in `standort_<id>` um. Subviews `<site>-<floor>` können nicht kollidieren, weil Standort-IDs
  kein `-` enthalten.
- `sites[].energy_node` nutzt die Strategie nicht; die Karten lesen es selbst aus der Konfiguration.

## Frontend

**Strategie-Optionen** (im Dashboard, Editor unter „Dashboard bearbeiten“):

```yaml
strategy:
  type: custom:multisite
  dashboard: zuhause   # ID aus der Einrichtung (Seite „Dashboards“); Standard: das erste
  navbar: false   # Standard: navbar-card einfügen, wenn installiert
  energy: false   # Standard: Views strom/waerme, wenn die Topologie passende Knoten hat
```

**Handy oder PC** entscheidet `deviceOf` (`src/strategy/input.ts`): Handy unter 768 px Breite (wie navbar-card) oder bei
einem Touchgerät, dessen kurze Bildschirmseite unter 600 px liegt (Handy im Querformat). Überschreitet das Fenster die
Grenze, erzeugt die Strategie das Dashboard neu (`config-refresh` an `hui-root`).

**Dashboards in HA** legt die Einrichtung nach dem Speichern selbst an, benennt sie um und löscht sie
(`src/shared/ha-dashboards.ts`, `lovelace/dashboards/*`): Adresse `multisite-<id>`, `strategy.dashboard: <id>`. Ein
fremdes Dashboard unter derselben Adresse wird nie überschrieben, Dashboards aus YAML bleiben unberührt.

`dashboard_path` gibt es nicht (Routen und Karten navigieren relativ, siehe oben).

**Ablauf von `generate(config, hass)`** (`src/strategy/generate.ts`): `config/subscribe` einmal abonnieren und
nach der ersten Nachricht beenden, parallel WASM laden und navbar-card erkennen; `StrategyInput` aus
`hass.entities/devices/areas/floors` (Name = `hass.formatEntityName`, sonst Registername), `hass.user` und
`hass.locale.language` bauen (`src/strategy/input.ts`), `strategy_generate` aufrufen. Jeder Fehler ergibt
ein Dashboard mit einem View und einer Markdown-Karte, die ihn erklärt. Neu erzeugt wird, wenn sich die
Register ändern (HA-Standard `registryDependencies`); nach dem Speichern der Standorte beim nächsten Öffnen
des Dashboards.

**Lazy Loading (Entscheidung):** `multisite.js` wird auf jeder HA-Seite geladen und registriert darum nur
schlanke Hüllen ohne Lit und ohne WASM (`src/strategy/shell.ts`, `src/cards/shell.ts`). HA nutzt von der
Strategie nur die statischen Methoden des registrierten Elements; `generate` und `getConfigElement` laden
erst dann per `import()` ihren Chunk. Eine Karte muss dagegen sofort ein echtes Element sein (`setConfig`,
`getCardSize`, `getGridOptions` synchron): Die Hülle merkt sich `hass`, `config` und `preview`, lädt beim
ersten `connectedCallback` den Chunk `src/cards/cards.ts` (Lit, Inhalt, Editor) und hängt das eigentliche
Element (`multisite-site-card-content` bzw. `-floor-card-content`) in ihr Shadow DOM. „Lazy definition“
(Element erst später definieren) scheidet aus, weil HA ein unbekanntes Element sofort als Fehlerkarte zeigt.
Der WASM-Kern lädt erst, wenn die Strategie erzeugt oder eine Standort-Kachel bzw. der Editor
`sites_resolve` braucht. Größe (Dezember 2026, minifiziert): `multisite.js` 2,2 KB plus ein statischer Chunk
mit den Texten 3,6 KB (zusammen 2,3 KB gzip); Lit 15 KB, Karten 10 KB, Strategie 2 KB erst bei Bedarf.

**Karten:**

- `multisite-site-card {site, view?}`: Bild (`sites[].image` als URL, Hintergrund mit Verlauf) oder Icon, Name,
  „n Lichter an“ (Domain `light`, Zustand `on`, in den Bereichen aus `sites_resolve`, Bereich der Entität wie
  `Registry::entity_area`, ohne versteckte, `entity_category` und `hide_label`), Leistung des `energy_node`
  (Sensor `power`, `power_invert` beachtet, formatiert mit `hass.formatEntityState`), Warnsymbol mit den Namen
  bei Schlössern nicht verriegelt und Türen/Toren/Fenstern offen (`binary_sensor`/`cover` mit `device_class`
  `door`, `garage_door`, `opening`, `window`, `garage`, `gate`; Rollos zählen nicht).
- `multisite-floor-card {site, floor, view?}`: Name und Icon der Etage, Räume (Bereiche mit dieser `floor_id`),
  Geräte (Domains aus `general.domains`, dieselben Ausschlüsse) und wie viele davon an sind.
- Antippen: `history.pushState` auf `/<erster Pfadteil>/<view>` und `location-changed` wie HAs `navigate()`;
  ohne `view` gilt `<site>` bzw. `<site>-<floor>`.
- Beide: halbe Breite und zwei Zeilen im sections-View (`getGridOptions`), `getCardSize` 2, Editor mit Auswahl
  Standort/Etage und optionalem Pfad, `getStubConfig` mit dem ersten Standort bzw. der ersten Etage (ohne Entwürfe), Einträge in
  `window.customCards` mit Vorschau. Die Konfiguration der Integration teilen sich alle Karten über ein
  gemeinsames Abo je Verbindung (`src/cards/config.ts`).

**Energie- und Heizungskarten** (`src/cards/energy-flow`, `energy-balance`, `heating`): Hüllen wie oben
(`LazyEnergyCard`), im sections-View volle Breite (`columns: 12`, `min_columns: 6`) und Höhe nach Inhalt, `getCardSize` 6
(Heizung 8), Einträge in `window.customCards`. Fehlt die Pflichtoption, wirft `setConfig` und HA zeigt eine
Fehlerkarte. Ein unbekannter Standort, ein unbekannter Startknoten oder eine
unbekannte Anlage ergibt eine Meldung in der Karte.

| Karte | Option | Bedeutung |
|---|---|---|
| `multisite-energy-flow-card` | `medium` (Pflicht) | `electricity`, `heat`, `gas`, `oil`, `wood` oder `water` |
| | `site` | Standort-ID: nur dessen Teil des Bilds (Filter, architektur.md 2.2); Standard alle |
| | `root` | Knoten-ID: nur der Teilbaum ab diesem Knoten (Filter `root`); nur per YAML |
| `multisite-energy-balance-card` | `medium` (Pflicht) | wie oben |
| | `site` | Standort-ID, Standard alle |
| `multisite-heating-card` | `system` (Pflicht) | ID einer Anlage aus `energy.heating_systems` |

- **Fluss:** Layout aus `energy_layout` (neu nur bei geänderter Konfiguration), Werte aus `energy_flow` (neu nur, wenn
  sich ein Leistungssensor des Mediums ändert). Linienstärke und Tempo der Punkte nach Leistung, Richtung nach
  Vorzeichen (bei „Bewegung reduzieren“ ohne Animation). Knoten ohne Messung gestrichelt mit Status, geschätzte
  Werte mit „≈“, „nicht erfasst“ als eigener Knoten. Antippen öffnet „Weitere Infos“ des Leistungssensors. Auf
  schmalen Karten wird waagerecht gescrollt.
- **Bilanz:** Tag, Woche, Monat oder Jahr mit Vor und Zurück (startet mit dem laufenden Tag, die Wahl wird nicht
  gespeichert), Daten aus `energy/balance`; der laufende Zeitraum wird nach 5 Minuten neu geladen. Summen, Balken
  je Gebäude/Verbraucher, Erzeuger und „nicht erfasst“, Tabelle mit Änderung zum Vorzeitraum (Spalten ohne
  Werte entfallen), Hinweis auf Knoten mit unvollständig gemessenen Abnehmern. Antippen eines Balkens öffnet
  „Weitere Infos“ des Energiesensors.
- **Heizung:** Schema nach der Vorlage der Anlage (`heating_templates`, bei `generic` auch frei benannte Werte): Kessel,
  zweiter Wärmeerzeuger, darunter Heizkreise und Warmwasser an Vor- und Rücklauf, Außentemperatur im Kopf. Rohre: ab
  45 °C heiß, ab 30 °C warm, darunter kalt, ohne Wert grau. Laufende Pumpen drehen sich (nicht bei „Bewegung
  reduzieren“). „Alle Werte“ zeigt den Rest von EMS-ESP. Messwerte öffnen „Weitere Infos“, Verstellbares geht nur
  entsperrt ([energie.md](energie.md)).
- Editor: Medium und Standort bzw. Heizanlage. `getStubConfig`: erstes vorhandene Medium (Reihenfolge wie in der
  Tabelle) bzw. erste Anlage.

**Lageplan** (`multisite-plan-card {plan}`, `src/cards/plan`): Hülle wie oben, volle Breite (`columns: 12`,
`min_columns: 6`), Höhe nach Inhalt, `getCardSize` 6. `plan` (Pflicht) ist die ID eines Lageplans, ohne sie wirft
`setConfig`. Editor: Auswahl des Plans; `getStubConfig`: erster Plan.

- Punkte zeigen Icon und Zustand: an = leuchtend, aus = grau, nicht verfügbar oder unbekannt = gestrichelt.
  Messwerte stehen immer dabei, Namen ab zweifacher Vergrößerung. Punkte ohne Position und Entwürfe erscheinen nicht.
- Antippen schaltet Licht, Schalter, Ventilator, `input_boolean`, Luftbefeuchter und Beschattung (cover mit
  `device_class` awning, blind, curtain, shade oder shutter). Alles andere, auch Schlösser, Alarmanlagen, Tore und
  cover ohne `device_class`, öffnet „Weitere Infos“, ebenso langes Drücken und Rechtsklick.
- Vergrößern mit zwei Fingern, den Knöpfen +/− oder Strg+Mausrad (vergrößert auch das Rad allein), Doppeltippen
  setzt zurück. Ohne Vergrößerung scrollt die Seite normal. Während einer Geste wird nicht neu gezeichnet.
