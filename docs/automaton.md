# Automaton

Signal-Logik für Home Assistant (Plan Abschnitt 8). Der Kern ist die Crate `msp_automaton` (`rust/automaton`):
Blockkatalog, Modell, Prüfung, Engine und Probelauf. Zeit und Sonne kommen aus `msp_time`. Die Schnittstelle
(JSON, Engine-Methoden, `Output`) steht in [architektur.md](architektur.md) 2.3; dieses Dokument beschreibt die
Blöcke und die genaue Semantik, auch dort, wo der Vertrag nichts festlegt.

## Schaltplan

Ein Schaltplan (`Circuit`) hat `id` (`[a-z0-9_]+`), `name`, `site`, `category` (`light`, `heating`, `security`,
`other`), `enabled`, `nodes`, `edges` und `notes`. Knoten: `{"id", "type", "position": [x, y], "config": {}}`,
Leitungen: `{"id", "source", "source_port": "out", "target", "target_port": "in"}`. Unbekannte Schlüssel bleiben
auf jeder Ebene erhalten (auch in `config`). Normalisieren ergänzt die Standardwerte des Katalogs und ist
idempotent; ein Fehler kommt nur, wenn eine `config` kein Objekt ist (`bad_config`).

Jede Leitung führt dauerhaft **an** oder **aus**. Mehrere Leitungen an einem Eingang werden verodert
(Ausnahme: das Gatter, das jede Leitung einzeln zählt). Der Wert einer Leitung ist der Wert ihres Quellblocks.

## Blöcke

Ports: Eingang `in`, Ausgang `out`; der Speicher hat `set`, `reset`, `toggle`. Eingabeblöcke haben nur `out`,
Ausgabeblöcke nur `in`, Notizen keine Ports. Kategorien: `input`, `logic`, `memory` (Timer, Speicher), `output`,
`note`. Feldschlüssel mit Punkt sind verschachtelt (`on.hvac_mode` = `config.on.hvac_mode`).

| Typ | Felder (Standard) | Verhalten |
|---|---|---|
| `entity` | `entity_id`*, `mode` (`on_like`), `value`, `threshold`, `hysteresis` (0), `attribute`, `on_unavailable` (`keep`) | siehe unten |
| `button` | `entity_id` (optional), `duration_s` (1; 0 bis 1 Jahr) | Impuls bei jedem Zustandswechsel der Entität oder virtuellem Tastendruck |
| `time_window` | `start`, `end`, `weekdays` (alle) | an im Zeitfenster |
| `sun` | `elevation` (0), `above` (true) | an, wenn die Sonne über (bzw. unter) der Höhe steht |
| `constant` | `value` (false) | fest an oder aus |
| `gate` | `mode` (`and`) | `and`, `or`, `xor`, `nand`, `nor`, `xnor` über beliebig viele Leitungen |
| `not` | – | `!(oder aller Eingänge)` |
| `timer` | `mode` (`delay`), `duration_s` (60; 0 bis 1 Jahr) | `delay`, `on_delay`, `off_delay`, `pulse` |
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
Warnung (der Schaltplan läuft): `input_open` – Logik- oder Ausgabeblock ohne eine einzige Leitung.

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
  (beim ersten Laden aus), `off` = aus. Eine fehlende Entität meldet zusätzlich `entity_missing` (in `errors` und in
  `values`).
  - `on_like`: an bei `on`, `open`, `opening`, `home`, `playing`, `unlocked`, `heat`, `cool`, `heat_cool`, `auto`,
    `dry`, `fan_only`, `active`, `detected`, `true` (Liste `ON_LIKE` in `engine.rs`).
  - `equals`: Zustand (bzw. Attribut, als Text) gleich `value`; sind beide Zahlen, wird numerisch verglichen
    (`21.0` = „21“).
  - `above`: an bei Wert > `threshold`, aus bei Wert ≤ `threshold − hysteresis`, dazwischen bleibt der Wert.
    `below`: an bei Wert < `threshold`, aus bei Wert ≥ `threshold + hysteresis`. Genau auf der Schwelle ist weder
    darüber noch darunter. Beim ersten Laden im Band: aus.
- **`button`**: jeder Wechsel des Zustandstexts, außer von oder zu `unavailable`/`unknown` → Impuls `duration_s`;
  ein neuer Impuls während eines laufenden verlängert ihn. Reine Attributänderungen zählen nicht. Virtueller
  Druck über `press` (Dienst `automaton_trigger_button`). Laufende Impulse stehen nicht im Snapshot.
- **`time_window`**: an, wenn der letzte Start (an einem erlaubten Wochentag; Wochentag = Tag des Starts) vor
  jetzt liegt und sein Ende noch nicht erreicht ist (`on ≤ t < off`). Ende ≤ Start ⇒ über Mitternacht. Nicht
  existierende Ortszeiten (Sommerzeit) werden nach vorn verschoben, doppelte nehmen das erste Vorkommen. Fehlt
  ein Sonnenereignis an einem Tag: ohne Start kein Fenster, ohne Ende endet es um 24:00. Einzelheiten in
  `rust/time/src/lib.rs`.
- **`sun`**: Sonnenhöhe ohne Refraktion; genau auf der Schwelle gilt als „unter“.

### Logik

- **`gate`**: ohne Eingang aus (alle Modi). `xor` = ungerade Anzahl an, `xnor` = gerade Anzahl an (also auch an,
  wenn alle Eingänge aus sind), `nand`/`nor` entsprechend.
- **`not`**: ohne Eingang aus, sonst `!(oder aller Eingänge)`.
- **`timer`** (Eingang = Oder aller Leitungen):
  - `delay`: jeder Wechsel kommt `duration_s` später (Warteschlange, kurze Impulse bleiben erhalten).
  - `on_delay`: an erst nach `duration_s` ununterbrochen an; aus sofort.
  - `off_delay`: an sofort; aus erst nach `duration_s` ununterbrochen aus (Nachlauf).
  - `pulse`: steigende Flanke → `duration_s` lang an; eine erneute steigende Flanke startet die Dauer neu.
  - `duration_s: 0` schaltet im selben Durchgang. Erster Start ohne Snapshot: der Eingang gilt als lange stabil
    (`delay`, `on_delay`, `off_delay` übernehmen ihn, `pulse` ist aus).
- **`latch`**: nur steigende Flanken zählen (der Pegel nicht): `set` → an, `reset` → aus, `toggle` → umschalten.
  Gleichzeitige Flanken: `reset` vor `set` vor `toggle`. Erster Start ohne Snapshot: Wert `initial`, anliegende
  Eingänge sind keine Flanke.

### Neustart (Snapshot, Version 1)

```jsonc
{ "version": 1,
  "circuits": { "<circuit>": { "<node>": {
      "type": "timer",           // nur latch und timer
      "value": true,             // berechneter Wert
      "inputs": [true],          // letzte Eingangswerte (timer [in], latch [set, reset, toggle])
      "pending": [{"t": ms, "value": false}] } } } }   // laufender Timer, fehlt wenn leer
```

- Wiederhergestellt wird ein Knoten nur bei gleicher ID und gleichem Typ. Hat sich ein Eingang während des
  Neustarts geändert, wirkt das beim Laden wie eine Flanke zu diesem Zeitpunkt.
- `upsert` behält den Zustand gleichnamiger Speicher und Timer.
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
