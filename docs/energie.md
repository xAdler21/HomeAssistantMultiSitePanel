# Energie (`msp_energy`)

Ergänzt Plan Abschnitt 7 und den Vertrag in [architektur.md](architektur.md) 2.2. Code: `rust/energy`.

## Modell

`EnergyConfig = {nodes, edges, heating_systems}` (Store `multisite_panel.energy`, Version 1), ein Graph über
alle Standorte. Kanten zeigen in Versorgungsrichtung (vom Netz weg). Knoten haben `medium`
(electricity, heat, gas, oil, wood, water), `kind` (grid, pv, battery, meter, distribution, building,
consumer, generator, boiler, heating_circuit, dhw, fuel_store, group), `measurement` (full, partial, estimated,
none, planned; Standard none), `sensors`, optional `site`, `floor`, `note`, `position`, `review` und `hidden`.
Unbekannte Schlüssel bleiben auf jeder Ebene erhalten.

Eine **Gruppe** (`kind: group`) fasst Knoten zusammen, die gemeinsam versorgt werden. Ihre Mitglieder sind die Ziele
ihrer Kanten; ein Knoten gehört zur ersten Gruppe mit einer Kante zu ihm, Gruppen gehören zu keiner Gruppe. Ohne
eigene Messung ist sie in Fluss und Bilanz durchlässig: Für den Rest des Zählers darüber zählen ihre Mitglieder
einzeln, im Bild zeigt sie deren Summe. Mit eigener Messung verhält sie sich wie ein Zähler. Hat ein Mitglied
zusätzlich eine eigene Leitung, zählt es dort und nicht über die Gruppe.

**Ausgeblendet** (`hidden: true`): eingerichtet, aber nicht zur Anzeige. Fluss, Layout und Bilanz rechnen ohne den
Knoten (`EnergyConfig::visible`): Seine Kinder hängen an seiner Versorgung und erben seinen `site`, sein Verbrauch wird
dort „nicht erfasst“. Die Einrichtung blendet mit einem Rahmen alle seine Mitglieder aus; ist nur der Rahmen selbst
`hidden`, bleiben sie und hängen an seiner Versorgung. Prüfung und Whiteboard behalten ihn, dort ist er ausgegraut.

## Prüfung (`energy_normalize`)

| code | Stufe | Regel |
|---|---|---|
| `invalid_id`, `duplicate_id` | Fehler | IDs von Knoten und Heizanlagen `[a-z0-9_]+`, eindeutig |
| `unknown_node` | Fehler | Kante oder Heizanlage verweist auf einen fehlenden Knoten |
| `self_edge` | Fehler | Kante von einem Knoten zu sich selbst |
| `cycle` | Fehler | Zyklus, Meldung nennt ihn (`a → b → a`) |
| `not_boiler` | Fehler | `heating_systems[].node` ist kein `kind: boiler` |
| `medium_mismatch` | Warnung | Medium wechselt, ohne dass eine Seite boiler, generator, fuel_store, heating_circuit oder dhw ist |
| `invalid_entity_id` | Warnung | Sensor oder Zuordnung nicht im Format `domain.object_id` |

Festlegungen: Leerer `name` wird die ID. Doppelte Kanten werden still entfernt. Bei Fehlern kommt
`ApiError` `invalid` mit allen Hinweisen (auch Warnungen), sonst die normalisierte Konfiguration.
`energy_diagnose(config)` (zusätzlich zum Vertrag) liefert nur die Hinweise. Alle anderen Funktionen
normalisieren zuerst und scheitern an Fehlern. `null` als Werte oder Summen gilt als leer.

## Filter

`{"medium": str, "site": str | null, "root": str | null}` mit genau einem Medium. Eine Liste, ein fehlendes oder unbekanntes
Medium und `null` als Filter ergeben `ApiError` `invalid_filter` (`energy_flow`, `energy_layout`,
`energy_balance`). Mit `site`: die Knoten des Standorts, ihre Nachfahren ohne eigenes `site` (Heizkreis und
Warmwasser unter dem Kessel; Nachfahren mit einem anderen `site` und was darunter hängt nicht) und alle
Vorgänger davon (damit der versorgende Zähler sichtbar bleibt). Rest, Bilanz, Vollständigkeit und die Rest-Plätze im Layout rechnen trotzdem
über das ganze Medium: Was ein Zähler an einen anderen Standort liefert und dort gemessen wird, gilt nicht
als „nicht erfasst“. Die Summe `total` der Bilanz zählt dagegen nur Knoten des Standorts (siehe Bilanz).

Mit `root` (Knoten-ID): nur dieser Knoten und seine Nachfahren im Medium, zusammen mit `site` die Schnittmenge.
Eine unbekannte ID oder eine aus einem anderen Medium ergibt ebenfalls `invalid_filter`. Einzelheiten in
architektur.md 2.2.

## Fluss (`energy_flow`)

- Ein Wert zählt nur bei `measurement` full, partial oder estimated; `power_invert` dreht das Vorzeichen.
- `status`: none und planned aus `measurement`; sonst `unavailable` ohne Wert, mit Wert ok (full),
  partial oder estimated.
- Kantenleistung = Leistung des Zielknotens, wenn er genau einen Eltern-Knoten hat; sonst unbekannt
  (die Aufteilung ist dann nicht bekannt). `direction` 1/−1 nach Vorzeichen, 0 bei 0 oder unbekannt.
- Rest „nicht erfasst“ eines Knotens mit Wert und Kindern = Leistung − Summe der bekannten
  Kantenleistungen. Er erscheint, wenn mindestens ein Kind unbekannt ist oder |Rest| > max(1 % der
  Elternleistung, 5 W) (`REST_THRESHOLD`, `REST_MIN_W`; kleinere Abweichungen sind Messrauschen, auch um
  0 W). Er kann negativ sein.

## Layout (`energy_layout`)

Links nach rechts, Ebene = längster Pfad von den Wurzeln. Reihenfolge in der Ebene: 4 Baryzentrum-Durchläufe
(abwechselnd nach Eltern und Kindern), behalten wird die Reihenfolge mit den wenigsten Kreuzungen. Jede Ebene
ist senkrecht zur höchsten zentriert. `x`/`y` ist die linke obere Ecke.

| Konstante | Wert |
|---|---|
| Knoten | 160 × 64 |
| Abstand zwischen Ebenen | 80 |
| Abstand in einer Ebene | 24 |

Eine Gruppe ist im Layout ein Block: Der Rahmen (`width`/`height` am Knoten) umschließt seine Mitglieder mit 20
Abstand und einer Kopfzeile von 40.

Manuelle `position` überschreibt `x`/`y`; am Ende wird das ganze Bild so verschoben, dass es bei 0/0 beginnt.
Die Ebene bleibt, andere Knoten weichen nicht aus. Mit `site` oder `root` gelten Plätze von Hand nicht; der Ausschnitt
ordnet sich selbst. Jeder
Knoten mit Messung (full, partial, estimated) und Kindern im Medium (auch an anderen Standorten) bekommt
einen Platz `rest:<parent>` in der nächsten Ebene, auch wenn gerade kein Rest erscheint (das Bild springt
dann nicht). Nach dem Sortieren steht er direkt hinter dem letzten Geschwister in dieser Ebene; gibt es Plätze
von Hand, rückt er unter das unterste Geschwister, bis er frei steht.

`groups` ist dieselbe Topologie als Liste: je Knoten mit Kindern eine Gruppe, der Rest zuletzt. Ein Knoten mit
mehreren Eltern steht nur beim ersten, ein ungemessener Startknoten mit einem einzigen verteilenden Kind (Netz →
Zähler) fällt weg, Knoten ohne Verbindungen stehen in der Gruppe `parent: null`. Karten unter 420 px (Handy)
zeigen diese Gruppen als Kacheln statt des Bilds; Knoten ohne Messwert stehen darunter in einer Textzeile.

## Whiteboard (`energy_board`, `energy_move`, `energy_connect`, `energy_group`)

Regeln für die Zeichenfläche in der Einrichtung, nur im WASM. Sie nehmen auch Entwürfe mit Fehlern an und
speichern nichts. `media` ist die Liste der Medien des Reiters.

- `energy_board`: Plätze und Größen wie im Layout, aber ohne Rest-Plätze und ohne Verschieben. `drag` sind gerade
  gezogene Knoten mit ihrem Platz; Rahmen, die nicht selbst gezogen werden, bleiben dabei stehen.
- `energy_move` (losgelassen): setzt Plätze und schreibt alle übrigen fest, damit sich nichts neu ordnet. Eine Gruppe
  nimmt ihre Mitglieder mit. Ein Knoten in einem Rahmen gehört danach zu dieser Gruppe: Ist sie versorgt, entfallen
  seine Leitungen von außen im selben Medium; war er unversorgt, übernimmt er ihr Medium. Läge er auf einem Mitglied,
  kommt er unter das unterste. Wer hinausgezogen wird, hängt danach an der Versorgung der Gruppe,
  außer er hat eine eigene Leitung.
- `energy_connect`: neue Kante, `ApiError` `cycle`, `group_output` (von einer Gruppe geht nichts aus) oder
  `unknown_node`. Das Ziel und was daran hängt übernehmen das Medium der Quelle, außer wer umwandelt (Kessel) oder noch
  von einem anderen Medium versorgt wird. An einer Gruppe entfallen Leitungen derselben Quelle zu ihren Mitgliedern,
  außer ein Mitglied hat noch eine zweite (dann bleibt seine Aufteilung unbekannt).
- `energy_group`: neue Gruppe um die Knoten; haben alle dieselbe Versorgung, hängt danach nur noch die Gruppe daran.
  Läge ein fremder Knoten im Rahmen, rücken die Mitglieder an einer freien Stelle zusammen.

## Bilanz (`energy_balance`)

- Wie im Fluss zählen Summen nur bei `measurement` full, partial oder estimated; bei none und planned
  werden `sums` und `previous` ignoriert (`in`, `out`, `previous_in` sind dann null).
- Netto eines Knotens = `in − out` (fehlende Seite 0), sobald eine Seite bekannt ist. So zählt die
  Einspeisung eines Kindes (PV) gegen den Bezug des Eltern-Knotens.
- `untracked` = Netto Eltern − Summe Netto der Kinder, nur wenn alle Kinder einen Wert haben und
  |Rest| > max(1 % des Netto der Eltern, 0,05 kWh) (`REST_MIN_KWH`), sonst null (bei `complete: true`
  heißt null also „kein nennenswerter Rest“). Kinder mit mehreren Eltern gelten als ohne Wert.
- Bei Kessel und Erzeuger ist der Ausgangswert für `untracked` das Erzeugte (`out`): Das geben sie an ihre Kinder weiter.
- `complete` = alle Kinder haben einen Wert (ohne Kinder: true).
- `change_pct` = Änderung von `in` gegenüber `previous_in` in %, nur wenn der Vorzeitraum ≠ 0 ist.
- `total` = Summe von `in`/`out` der obersten Knoten mit Wert im sichtbaren Teilgraph (darunterliegende
  Knoten zählen nicht doppelt). Mit `site` zählen nur Knoten des Standorts; ein Knoten ohne eigenes `site`
  gehört dazu, wenn ein Eltern-Knoten dazugehört (Heizkreis unter dem Kessel). Versorgende Vorgänger
  (Netz, Zähler eines anderen Standorts) zählen nicht und decken nichts ab, sonst stünde der ganze Zähler
  in der Summe des Standorts.

## Heizung (`heating_templates`, `ems_suggest`)

Vorlagen: `{"name": {de, en}, "values": [..], "circuit_values": [..], "free_values": bool}`, jeder Wert
`{"key", "label": {de, en}, "domains", "unit"}`. `ems_esp` hat alle Werte, `generic` die Kessel-Grundwerte
und frei benannte Werte. Anlagenwerte: `boiler.burner`, `boiler.modulation`, `boiler.flow_temp`,
`boiler.flow_temp_set`, `boiler.return_temp`, `boiler.pump`, `dhw.temp`, `dhw.temp_set`,
`dhw.charge_pump`, `outdoor.temp`. Heizkreis (`circuits[].mapping`): `flow_temp`, `flow_temp_set`, `pump`,
`mode`, `room_temp`. Nur `ems_esp`: `boiler.pump_mod`, `boiler.pressure`, `boiler.exhaust_temp`, `boiler.status`,
`boiler.enabled`, `dhw.circulation`, `dhw.once`, `dhw.enabled`, am Heizkreis `valve` und `room_temp_set`, dazu der zweite
Wärmeerzeuger `source.flow_temp`, `source.return_temp`, `source.pump`, `source.pump_mod`, `source.buffer_top`,
`source.buffer_center`, `source.buffer_bottom`, `source.flue_temp`, `source.enabled` (Name in `source_name`).

EMS-ESP benennt Entitäten `<präfix>_<gerät>[_<tag>]_<wert>` (Quelle: emsesp/EMS-ESP32
`src/core/mqtt.cpp`, `docs/dump_entities.csv`):

- Präfix leer (eine Instanz) oder der MQTT-Basisname, Standard `ems-esp` (in HA `ems_esp`).
- Gerät `boiler`, `thermostat`, `mixer`; Tag `hc1`… für Heizkreise, `dhw` für Warmwasser.
- Eigenes Warmwassermodul: Gerät `water` mit Tag `dhw` (bis 3.6 `mixer_wwc1_…`); es gewinnt gegen die Werte des Kessels.
- AWE-Modul (AM200, zum Beispiel wassergeführter Kachelofen): Gerät `heatsource`, Tag `ahs1`. Es misst Temperaturen,
  Pumpe und Puffer, aber keine Wärmemenge; in der Bilanz taucht der Ofen darum nur mit einem eigenen Wärmezähler auf.
- Wert als Kurzname (`curflowtemp`, Standard) oder langer Name (`current_flow_temperature`, Format „v3.4“).
- Warmwasser: Format „3.6“ `ww…` ohne Tag (`boiler_wwcurtemp`), sonst `boiler_dhw_…`.

Festlegungen für `ems_suggest`: Ausgewertet wird nur die Entitäts-ID (`name`, `device_name` nicht). Je
Präfix entsteht eine Anlage, je `hcN` ein Heizkreis `HKN`. Ein Kandidat muss die Domain und, falls beide
bekannt sind, die Einheit erfüllen (`°C` = `C`). Bei mehreren gewinnt das frühere Muster der Liste, dann die
kleinere Entitäts-ID. `score` = gefundene / erwartete Werte (Anlagenwerte + Heizkreiswerte × gefundene
Heizkreise), fehlende `source.*` zählen nicht; Anlagen absteigend nach `score`. Von HA angehängte Zähler (`_2`) werden nicht erkannt.

**Karte** (`multisite-heating-card`): Kessel und zweiter Wärmeerzeuger oben, darunter an den Rohren die Heizkreise und
das Warmwasser. „Alle Werte“ listet jede Entität der Geräte am Gateway, von dem die meisten zugeordneten Werte kommen.
Schalten geht nur entsperrt (Schloss im Kopf, nach 5 Minuten oder beim Verlassen wieder zu); gesperrt öffnen nur reine
Messwerte „Weitere Infos“. Das ist eine Sperre der Oberfläche, kein Rechtesystem.
