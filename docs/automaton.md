# Automaton

Signal-Logik für Home Assistant (Plan Abschnitt 8). Der Kern ist die Crate `msp_automaton` (`rust/automaton`):
Blockkatalog, Modell, Prüfung, Engine und Probelauf. Zeit und Sonne kommen aus `msp_time`. Die Schnittstelle
(JSON, Engine-Methoden, `Output`) steht in [architektur.md](architektur.md) 2.3; dieses Dokument beschreibt die
Blöcke und die genaue Semantik, auch dort, wo der Vertrag nichts festlegt.

## Schaltplan

Ein Schaltplan (`Circuit`) hat `id` (`[a-z0-9_]+`), `name`, `site`, `category` (`light`, `heating`, `security`,
`other`), `enabled`, `nodes`, `edges` und `notes`. Knoten: `{"id", "type", "position": [x, y], "config": {}}`,
Leitungen: `{"id", "source", "source_port": "out", "target", "target_port": "in"}`. Unbekannte Schlüssel bleiben
auf jeder Ebene erhalten (auch in `config`). Normalisieren ergänzt die Standardwerte des Katalogs, hebt
Impulsdauern (`button`, `timer` mit `pulse`) von 0 bis unter 0,1 s auf 0,1 s an und ist idempotent; ein Fehler
kommt nur, wenn eine `config` kein Objekt ist (`bad_config`).

Jede Leitung führt dauerhaft **an** oder **aus**. Mehrere Leitungen an einem Eingang werden verodert
(Ausnahme: das Gatter, das jede Leitung einzeln zählt). Der Wert einer Leitung ist der Wert ihres Quellblocks.

## Blöcke

Ports: Eingang `in`, Ausgang `out`; der Speicher hat `set`, `reset`, `toggle`. Eingabeblöcke haben nur `out`,
Ausgabeblöcke nur `in`, Notizen keine Ports. Kategorien: `input`, `logic`, `memory` (Timer, Speicher), `output`,
`note`. Feldschlüssel mit Punkt sind verschachtelt (`on.hvac_mode` = `config.on.hvac_mode`).

| Typ | Felder (Standard) | Verhalten |
|---|---|---|
| `entity` | `entity_id`*, `mode` (`on_like`), `value`, `threshold`, `hysteresis` (0), `attribute`, `on_unavailable` (`keep`) | siehe unten |
| `button` | `entity_id` (optional), `duration_s` (1; 0,1 s bis 1 Jahr, Bruchteile erlaubt) | Impuls bei einem Druck (Zustandswechsel der Entität, siehe unten) oder virtuellem Tastendruck |
| `time_window` | `start`, `end`, `weekdays` (alle) | an im Zeitfenster |
| `sun` | `elevation` (0), `above` (true) | an, wenn die Sonne über (bzw. unter) der Höhe steht (wie `elevation` von `sun.sun`) |
| `constant` | `value` (false) | fest an oder aus |
| `gate` | `mode` (`and`) | `and`, `or`, `xor`, `nand`, `nor`, `xnor` über beliebig viele Leitungen |
| `not` | – | `!(oder aller Eingänge)` |
| `timer` | `mode` (`delay`), `duration_s` (60; 0 bis 1 Jahr, bei `pulse` ab 0,1 s) | `delay`, `on_delay`, `off_delay`, `pulse` |
| `latch` | `initial` (false) | Speicher, Flanken an `set`/`reset`/`toggle` |
| `switch_out` | `target`*, `exclude` ([]), `on_action` (`turn_on`), `off_action` (`turn_off`), `on_start` (`none`), `data` ({}) | `homeassistant.turn_on/turn_off/toggle` |
| `scene_out` | `on_entity`*, `off_entity`, `on_start` (`none`) | `scene.turn_on` bzw. `script.turn_on` |
| `notify_out` | `service`*, `title` (""), `message`*, `edge` (`rising`) | Benachrichtigung bei Flanke |
| `climate_out` | `target`*, `on.hvac_mode` (`heat`), `on.temperature`, `off.hvac_mode` (`off`), `off.temperature`, `on_start` (`none`) | Betriebsart und/oder Sollwert |
| `comment` | `text` | Notiz, zur Laufzeit ignoriert |

\* Pflichtfeld. `value` ist nur bei `mode: equals` Pflicht, `threshold` nur bei `above`/`below`.

Formular-Feldtypen im Katalog: `entity`, `target`, `select`, `number`, `duration_s`, `time_point`, `weekdays`
(0 = Montag … 6 = Sonntag), `text`, `boolean`, `service`, `json`. Ein Feld mit `when` ist nur sichtbar (und nur
dann Pflicht), wenn das genannte Feld einen der Werte hat.

## Prüfung (`automaton_validate`)

Fehler (der Schaltplan wird nicht geladen): `invalid_id`, `duplicate_id` (Block oder Leitung), `unknown_type`,
`bad_config`, `required`, `no_target` (Pflicht-Ziel eines Ausgangs fehlt), `invalid_value` (falscher Typ, Option,
Bereich, Entitäts-ID ohne Punkt oder mit nicht erlaubter Domain, Wochentag > 6), `invalid_config`,
`invalid_window` (Uhrzeit nicht `HH:MM`, Versatz außerhalb ±720 min, keine Wochentage), `unknown_node`,
`unknown_port` (auch jede Leitung an einer Notiz), `duplicate_edge`, `cycle`.
Warnungen (der Schaltplan läuft): `input_open` – Logik- oder Ausgabeblock ohne eine einzige Leitung;
`pulse_too_short` – Impulsdauer (`button`, `timer` mit `pulse`) unter 0,1 s. Ein kürzerer Impuls endete im selben
Durchgang und wäre wegen der Glitch-Freiheit nie sichtbar; Normalisieren hebt auf 0,1 s an, die Engine rechnet
auch bei nicht normalisiert gespeicherten Schaltplänen mit mindestens 0,1 s.

Zyklen: Gemeldet werden nur die Blöcke, die selbst auf einem Zyklus liegen (auch Schleifen auf sich selbst),
nicht die dahinter. Auch eine Rückkopplung über einen Speicher ist in v1 ein Zyklus.

## Engine

Methoden und Ausgabe siehe Vertrag 2.3. Die Festlegungen 1–11 dort gelten unverändert; hier die Einzelheiten.

### Rechnen

- Ein Ereignis (`load`, `upsert`, `set_enabled`, `state_changed`, `press`, `advance`) rechnet jeden betroffenen
  Schaltplan **in einem Durchgang** in topologischer Reihenfolge neu; erst danach werden die Ausgänge mit ihrem
  vorigen Wert verglichen. So kann `A UND NICHT A` nie kurz an gehen.
- `advance(now)` rechnet nur Schaltpläne, deren Weckzeit erreicht ist. `next_wakeup` ist das Minimum über alle
  Schaltpläne: Ende eines Taster-Impulses, nächste Timer-Deadline, nächster Wechsel eines Zeitfensters, nächster
  Durchgang der Sonne durch die eingestellte Höhe. Findet die Suche keinen Wechsel (Polartag/-nacht), wird beim
  Sonnenblock nach 2 Tagen und beim Zeitfenster nach 8 Tagen neu gerechnet.
- Zeiten (`now`, Szenario, Deadlines im Snapshot) sind beliebige `i64` aus JSON; am Rand des Wertebereichs rechnet
  die Engine sättigend, über die Schnittstelle gibt es keine Panik.
- Direkt nach `load` kann `next_wakeup` in der Vergangenheit liegen (Timer-Deadline während des Neustarts
  verpasst). Das Backend ruft dann sofort `advance(now)`; erst dort schaltet der Timer, mit Aktion.

### Ausgänge

- Aktionen nur bei Signalwechsel. Jeder Wechsel steht in `changes` (auch bei deaktiviertem Schaltplan und bei
  Aktion `none`). Nach `load` und `upsert` stehen **alle** Ausgänge des Schaltplans mit ihrem Wert in `changes`
  (Startwert für die `binary_sensor`-Entitäten).
- `on_start: none`: beim Laden wird der berechnete Wert still übernommen. `sync`: einmal die zum Wert passende
  Aktion. Das gilt bei `load`, bei `upsert` (Speichern im Editor) und beim Aktivieren (`set_enabled(true)`).
  `notify_out` hat kein `on_start`.
- `switch_out`: an → `on_action`, aus → `off_action`; `none` = keine Aktion. `data` wird nur bei an mitgeschickt,
  `target` und `exclude` immer.
- `scene_out`: an → `<domain>.turn_on` für `on_entity` (Domain `scene` oder `script`), aus → dasselbe für
  `off_entity`, falls gesetzt.
- `notify_out`: der konfigurierte Dienst mit `data = {"message", "title"}` (`title` nur, wenn nicht leer), leeres
  Target. `edge`: `rising`, `falling` oder `both`.
- `climate_out`: Ist für den Wert eine Solltemperatur gesetzt → `climate.set_temperature` mit `temperature` und
  (falls gesetzt) `hvac_mode` in einem Aufruf; sonst → `climate.set_hvac_mode`; ist beides leer → keine Aktion.
- Deaktivierter Schaltplan: Werte und `changes` laufen weiter, `actions` bleibt leer.

### Eingänge

- **`entity`**: Zustände ohne Aussage sind `unavailable` und `unknown`; ebenso eine fehlende Entität, ein fehlendes
  Attribut oder ein nicht-numerischer Wert bei `above`/`below`. Dann gilt `on_unavailable`: `keep` = letzter Wert
  (beim Laden ohne gespeicherten Wert aus), `off` = aus. Eine fehlende Entität meldet zusätzlich `entity_missing`
  (in `errors` und in `values`).
  - `on_like`: an bei `on`, `open`, `opening`, `home`, `playing`, `unlocked`, `heat`, `cool`, `heat_cool`, `auto`,
    `dry`, `fan_only`, `active`, `detected`, `true` (Liste `ON_LIKE` in `engine.rs`).
  - `equals`: Zustand (bzw. Attribut, als Text) gleich `value`; sind beide Zahlen, wird numerisch verglichen
    (`21.0` = „21“).
  - `above`: an bei Wert > `threshold`, aus bei Wert ≤ `threshold − hysteresis`, dazwischen bleibt der Wert.
    `below`: an bei Wert < `threshold`, aus bei Wert ≥ `threshold + hysteresis`. Genau auf der Schwelle ist weder
    darüber noch darunter. Mit Hysterese > 0 steht der Wert im Snapshot: beim Laden gilt er im Band (und als
    letzter Wert für `keep`), ohne gespeicherten Wert (alter Snapshot, erster Start) im Band aus. `upsert` behält
    ihn, wenn ID, Typ und Konfiguration des Knotens gleich sind (nach Standardwerten); sonst wird neu gerechnet
    wie beim ersten Laden.
- **`button`**: Druck = Wechsel des Zustandstexts zwischen zwei Werten → Impuls `duration_s`; ein neuer Impuls
  während eines laufenden verlängert ihn. Bei den Domains `event`, `button` und `input_button` (Zustand =
  Zeitstempel des letzten Drucks, vorher `unknown`) zählt auch der Wechsel von `unknown` auf einen Wert. Kein
  Druck: Wechsel von oder zu `unavailable`, zu `unknown`, von `unknown` bei anderen Domains, reine
  Attributänderungen, Entität neu oder entfernt. Virtueller Druck über `press` (Dienst
  `automaton_trigger_button`). Laufende Impulse stehen nicht im Snapshot.
- **`time_window`**: an, wenn der letzte Start (an einem erlaubten Wochentag; Wochentag = Tag des Starts) vor
  jetzt liegt und sein Ende noch nicht erreicht ist (`on ≤ t < off`). Einzelheiten in `rust/time/src/lib.rs`.
  - Typ je Konfiguration, nicht je Tag: Start und Ende werden am 20. März (Tagundnachtgleiche) des jeweiligen
    Jahres in Ortszeit verglichen, Sonnenereignisse am Ort der Umgebung. Ende ≤ Start ⇒ „über Mitternacht“,
    sonst „gleicher Tag“; fehlt dort ein Ereignis (nur jenseits von etwa 84° Breite) ⇒ „gleicher Tag“. Bei zwei
    festen Uhrzeiten ist das der Vergleich der Uhrzeiten (Verhalten wie bisher).
  - „Gleicher Tag“: Liegt das Ende an einem Tag nicht nach dem Start (ein Sonnenereignis hat die feste Zeit
    überholt: Sonnenuntergang–21:00 im Juni, Sonnenaufgang–08:00 an Wintertagen mit Aufgang nach 08:00) oder fehlt
    ein Ereignis (Polartag/-nacht), gibt es an dem Tag kein Fenster.
  - „Über Mitternacht“: Ende am Folgetag; fehlt es dort, endet das Fenster um 24:00 Ortszeit des Starttags. Liegt
    das Ende nicht nach dem Start oder mehr als 24 h (Ortszeit) danach, gibt es an dem Tag kein Fenster.
  - Ohne Start (Sonnenereignis fehlt) gibt es an dem Tag kein Fenster.
  - Sonnenereignis ± Versatz: der Tag des Starts ist der Tag des Sonnenereignisses, ein Versatz über Mitternacht
    ändert den Wochentag nicht (freitags Sonnenuntergang + 8 h startet Samstag früh und gehört zum Freitag).
  - Tag eines Sonnenereignisses: der Sonnentag, dessen Mittag auf das lokale Datum fällt (wie astral/HA; nahe der
    Datumsgrenze, etwa Samoa, sonst einen Tag versetzt).
  - Nicht existierende Ortszeiten (Sommerzeit) werden nach vorn verschoben, doppelte nehmen das erste Vorkommen.
- **`sun`**: Sonnenhöhe wie im Attribut `elevation` von `sun.sun` (astral, mit Refraktion; die Höhe des Orts
  zählt nicht); genau auf der Schwelle gilt als „unter“.

### Logik

- **`gate`**: ohne Eingang aus (alle Modi). `xor` = ungerade Anzahl an, `xnor` = gerade Anzahl an (also auch an,
  wenn alle Eingänge aus sind), `nand`/`nor` entsprechend.
- **`not`**: ohne Eingang aus, sonst `!(oder aller Eingänge)`.
- **`timer`** (Eingang = Oder aller Leitungen):
  - `delay`: jeder Wechsel kommt `duration_s` später (Warteschlange, kurze Impulse bleiben erhalten).
  - `on_delay`: an erst nach `duration_s` ununterbrochen an; aus sofort.
  - `off_delay`: an sofort; aus erst nach `duration_s` ununterbrochen aus (Nachlauf).
  - `pulse`: steigende Flanke → `duration_s` lang an; eine erneute steigende Flanke startet die Dauer neu.
  - `duration_s: 0` schaltet bei `delay`, `on_delay` und `off_delay` im selben Durchgang; `pulse` dauert
    mindestens 0,1 s (siehe `pulse_too_short`). Erster Start ohne Snapshot: der Eingang gilt als lange stabil
    (`delay`, `on_delay`, `off_delay` übernehmen ihn, `pulse` ist aus).
- **`latch`**: nur steigende Flanken zählen (der Pegel nicht): `set` → an, `reset` → aus, `toggle` → umschalten.
  Gleichzeitige Flanken: `reset` vor `set` vor `toggle`. Erster Start ohne Snapshot: Wert `initial`, anliegende
  Eingänge sind keine Flanke.

### Neustart (Snapshot, Version 1)

```jsonc
{ "version": 1,
  "circuits": { "<circuit>": { "<node>": {
      "type": "timer",           // latch, timer und entity mit Hysterese > 0 (above/below)
      "value": true,             // berechneter Wert
      "inputs": [true],          // letzte Eingangswerte (timer [in], latch [set, reset, toggle]), fehlt wenn leer
      "pending": [{"t": ms, "value": false}] } } } }   // laufender Timer, fehlt wenn leer
```

- Wiederhergestellt wird ein Knoten nur bei gleicher ID und gleichem Typ. Hat sich ein Eingang während des
  Neustarts geändert, wirkt das beim Laden wie eine Flanke zu diesem Zeitpunkt.
- `upsert` behält den Zustand gleichnamiger Speicher und Timer (gleiche ID und gleicher Typ) und den Wert einer
  Entität mit Hysterese, wenn auch ihre Konfiguration gleich ist.
- Einträge für `entity` sind mit 1.0 dazugekommen (Version bleibt 1): ältere Snapshots ohne sie laden weiter, die
  Entität rechnet dann wie beim ersten Start.
- Ein Schaltplan, der sich nicht laden lässt, behält seinen gespeicherten Zustand für den nächsten Snapshot.
- Unlesbarer Snapshot oder andere Version → Fehler `snapshot_invalid`, Start ohne ihn.

### Fehler (`errors`)

`{"circuit", "node": id|null, "code", "message"}`. Codes: alle Fehler-Codes der Prüfung, `bad_json`
(Schaltplan unlesbar; `circuit` ist dann die ID oder `circuits[i]`), `duplicate_id` (Schaltplan-ID doppelt, der
zweite wird ignoriert), `snapshot_invalid` (`circuit` leer), `entity_missing`. Ein fehlerhafter Schaltplan wird
nicht geladen (`values` liefert dann leere Werte und die Fehler); alle anderen laufen weiter.

## Probelauf (`automaton_simulate`)

Rechnet eine Kopie mit derselben Engine. Der Schaltplan gilt als aktiv, Aktionen werden nur aufgezeichnet.
Entitäten haben die Zustände aus `scenario.states` (fest für den ganzen Lauf). `forced` setzt den sichtbaren
Wert eines Blocks ab `t` (`null` hebt den Zwang auf), `presses` drückt einen Taster. Die Zeit läuft von `start`
bis `end` über alle Weckzeitpunkte und Szenario-Ereignisse. Ein Eintrag der Zeitleiste entsteht bei `start` und
bei jedem Zeitpunkt, an dem sich Werte ändern oder Aktionen anfallen. Ungültiger Schaltplan → Fehler `invalid`
mit den Issues, `end < start` → `bad_range`, mehr als 10 000 Schritte → `simulation_too_long`.

`time_window_preview(config, env, from_ms, days)` liefert die Fenster `[{"on", "off"}]`, die sich mit
`[from, from + days)` überschneiden (höchstens 366 Tage).
