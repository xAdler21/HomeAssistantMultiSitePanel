# Einrichtung

Kurze Anleitung vom ersten Start bis zum fertigen Dashboard. Installation: siehe [README](../README.md#installation).
Wer von Version 0.4 kommt, liest zuerst [umstieg.md](umstieg.md).

Nach der Einrichtung der Integration stehen in der Seitenleiste zwei neue Einträge, beide nur für Administratoren:
**Multi-Site** (Einrichtung) und **Automaton** (Schaltpläne). Alles, was du dort änderst, bleibt ein Entwurf, bis
du auf **Speichern** tippst. Ausnahme: **Räume zuordnen** schreibt sofort in Home Assistant.

## 1. Etagen, Räume und Gebäude

Home Assistant kennt nur Etagen und Räume (dort „Bereiche“). Multi-Site setzt die Standorte darüber:

| Ebene | wo angelegt | Beispiel |
|---|---|---|
| Standort | Multi-Site | Lindenstraße 4 |
| Gebäude | als **Etage** in Home Assistant | Werkstatt |
| Raum | als **Bereich** in Home Assistant, liegt auf einer Etage | Lager |
| Gerät | bekommt einen Raum | Deckenlampe |

- Ein eigenes Feld für Gebäude hat Home Assistant nicht. Leg deshalb jedes Gebäude als Etage an.
- Soll ein Gebäude mehrere Stockwerke haben, bekommt jedes seine eigene Etage mit dem Gebäude im Namen: „Wohnhaus EG“,
  „Wohnhaus OG“.
- Was draußen liegt (Hof, Garten), bleibt ohne Etage und kommt beim Standort unter „Zusätzliche Bereiche“.

Etagen legst du direkt beim Standort an (Schritt 2), Räume auf der Seite **Räume zuordnen** (Schritt 3) oder in Home
Assistant unter **Einstellungen → Bereiche**. Dieselbe Anleitung steht oben auf der Seite **Standorte**.

## 2. Standorte

**Multi-Site → Standorte**: Oben wählst du einen Standort aus, in der Karte darunter bearbeitest du ihn. Für einen neuen
Namen eingeben, **Anlegen**, dann

- **Aufbau** wählen: „Etagen (Gebäude)“ für Standorte mit mehreren Gebäuden oder Stockwerken, „Bereiche direkt“ für
  kleine Standorte wie ein Gartenhaus,
- die Etagen bzw. Bereiche anhaken,
- bei **Benutzer** anhaken, wer den Standort sieht. Ist niemand angehakt, sehen ihn alle.

Die Benutzer-Auswahl blendet Standorte nur im Dashboard aus. Sie ist kein Zugriffsschutz: Home Assistant kennt
keine Rechte pro Gerät.

Mit **Entwurf** bleibt ein Standort aus dem Dashboard heraus, bis er fertig ist.

Beim **Symbol** tippst du ein Stichwort auf Englisch ein (z. B. `house`, `garage`) und wählst aus der Liste.

Am PC zeigt rechts ein Handy das echte Dashboard mit deinen Änderungen, noch bevor du speicherst. Ist dafür wenig Platz,
öffnest du es oben mit „Handy-Vorschau“. Dafür muss das Dashboard aus Schritt 4 schon angelegt sein. In der Companion-App am Mac und iPad gibt es die
Vorschau nicht, nur im Browser. Schalter im Handy schalten wirklich.

## 3. Lichter und andere Geräte hinzufügen

Geräte trägst du nirgends einzeln ins Dashboard ein. **Ein Gerät erscheint, sobald es einen Raum hat.**

**Multi-Site → Räume zuordnen**: Oben den Raum antippen, darunter seine Geräte hinzufügen. Fehlt der Raum, legst du ihn
dort mit seiner Etage an.

- **Vorschläge** kommen aus den Namen: „Küche Decke“ passt zum Raum Küche. Die Zahl am Raum sagt, wie viele es sind.
- **Weitere hinzufügen** findet alles andere, auch Sensoren. Unter „Art“ siehst du zum Beispiel nur Temperaturen, ohne den
  Haken „Nur ohne Raum“ auch Geräte aus anderen Räumen.
- Ein Gerät kommt mit allem, was es misst und schaltet. Mit dem Pfeil klappst du es auf und nimmst nur einen Teil davon.
- Weißt du nicht, welche Lampe gemeint ist, schaltet der Knopf „Kurz umschalten zum Finden“ sie kurz um.

Temperatur und Luftfeuchte stehen im Dashboard neben dem Namen des Raums, wenn es dort je einen Sensor gibt oder du ihn
in Home Assistant beim Bereich ausgewählt hast. Andere Messwerte erscheinen als Kachel, wenn unter **Allgemein → Domains**
auch Sensoren angehakt sind.

Fehlt ein Gerät trotzdem im Dashboard:

- Ist der Raum bzw. seine Etage einem Standort zugeordnet? (**Standorte**)
- Ist die Geräteart eingeschaltet? (**Allgemein → Domains**)
- Trägt es das Label zum Ausblenden? (**Allgemein → Labels**)

Mit Labels steuerst du auch, was oben steht: Das Label unter **Favoriten** bringt ein Gerät auf die Startseite, das
**Wichtige Label** eines Standorts in dessen Abschnitt „Wichtig“. Die Labels selbst vergibst du an der Entität in
Home Assistant.

## 4. Dashboards

**Multi-Site → Dashboards** legt beliebig viele Dashboards an: Namen eingeben, **Anlegen**, **Speichern**. Jedes steht
danach in der Seitenleiste von Home Assistant. Das erste, „Zuhause“, gibt es schon; fehlt es noch in der Seitenleiste,
tippst du dort auf **In Home Assistant anlegen**.

Jedes Dashboard hat eine **Handy-** und eine **PC-Version**. Für beide stellst du getrennt ein:

- **Seiten**: was in der Leiste unten steht und in welcher Reihenfolge. Die erste Seite öffnet sich beim Start. Zur
  Auswahl stehen Startseite, Orte, Licht, Zugang, Strom, Wärme und jeder Standort.
- **Leiste unten**, auf Wunsch mit Namen unter den Symbolen. Sie braucht die Karte **navbar-card** aus dem
  Marketplace. Am Handy verschwindet dafür die Kopfleiste von Home Assistant; die Seitenleiste öffnest du über die drei
  Punkte.
- **Standorte**: nur bestimmte zeigen, zum Beispiel ein eigenes Dashboard für ein Grundstück.
- **Startseite**: welche Abschnitte dort stehen, zum Beispiel auch die **Außentemperatur**, der **Panik-Knopf** und
  **Alles aus**.

Was die beiden Knöpfe schalten, legst du unter **Allgemein → Knöpfe der Startseite** fest: Lichter, Sirenen, Rollläden,
Schlösser, Schalter, Ventilatoren, Musik und eigene Skripte. Den Panik-Knopf hält man gut eine Sekunde gedrückt, „Alles
aus“ löst beim Antippen aus. Geschaltet werden die Geräte der Standorte des Dashboards. Nie dabei sind Geräte mit dem
Label zum Ausblenden, Tore und die Schalter der Heizanlage. Kühlschrank und Router gehören unter das Label, wenn du
„Schalter und Steckdosen aus“ anhakst.

Am Handy hat jede Seite, die nicht in der Leiste steht, oben links einen Pfeil zurück.

Bleibt in der Seitenleiste ein Eintrag ohne Dashboard stehen, zum Beispiel weil beim Speichern die Verbindung abriss,
bietet die Seite **Eintrag entfernen** an.

Das Gerät nimmt von selbst die passende Version. Wer ein Dashboard sehen darf und ob es in der Seitenleiste steht,
regelst du in Home Assistant unter **Einstellungen → Dashboards**.

Ein Dashboard aus einer älteren Version läuft weiter und zeigt das erste der Liste. In der Companion-App wählst du dein
Dashboard unter **Einstellungen → Companion App → Standard-Dashboard** als Startseite.

Tippst du im Dashboard auf **Kontrolle übernehmen**, wird es fest gespeichert und ändert sich nicht mehr von selbst.

Optionen und Karten beschreibt [dashboard.md](dashboard.md).

## 5. Energie

**Multi-Site → Energie** ist ein Whiteboard, auf dem du zeichnest, wer wen versorgt. Oben wählst du **Strom**,
**Heizung** oder **Wasser**.

1. Bausteine antippen: Netz, Zähler, PV … Unter **+ Gebäude** stehen deine Standorte und ihre Etagen.
2. Verbinden: vom rechten Punkt eines Knotens zum nächsten ziehen, vom Netz zu den Verbrauchern. Zum Trennen die
   Linie antippen und dann das ×.
3. Knoten antippen und daneben Name, Messung und Sensoren eintragen.

**Gruppen:** Werden mehrere Gebäude gemeinsam versorgt, wähle unter **+ Gebäude** beim Standort „Alle … als Gruppe“.
Sie bekommen einen Rahmen, und eine einzige Verbindung zum Rahmen genügt. Knoten lassen sich auch später in den
Rahmen hinein- und wieder hinausziehen. **Anordnen** räumt die Zeichenfläche auf.

- **Messung** ehrlich angeben: „Ohne Messung“ und „Geplant“ sind erlaubt und erscheinen gestrichelt.
- **Leistung** (W, kW) speist das Flussbild, **Energie** (Zählerstand mit Langzeitstatistik) die Bilanz.
- Zeigt eine PV-Anlage das falsche Vorzeichen: **Vorzeichen der Leistung umdrehen**.
- Wer einen Sensor einträgt, bekommt die Messung „Vollständig“ von selbst.
- Ein Kessel braucht keinen Zähler und keine Messung. Ein Gaszähler davor zeigt den Verbrauch, die Wärmemenge am Kessel
  das Erzeugte. Beides ist freiwillig.
- **In den Dashboards anzeigen** abgewählt: Der Knoten bleibt eingerichtet, ist hier ausgegraut und fehlt in den
  Dashboards. Beim Rahmen gilt das für alles darin. Was am Knoten hängt, rückt an dessen Versorgung.

Was ein Zähler misst, aber kein Verbraucher darunter erklärt, erscheint als „nicht erfasst“.

## 6. Heizanlagen

Zuerst im Bereich **Energie** einen Knoten der Art „Kessel“ anlegen, dann unter **Multi-Site → Heizanlagen** die Anlage
dazu. Bei EMS-ESP (Buderus, Bosch, Junkers …) füllt **Vorschläge holen** die Werte aus, auch die vom Warmwassermodul und
vom AWE-Modul (zweiter Wärmeerzeuger, zum Beispiel ein wassergeführter Kachelofen). Für alle anderen gibt es die Vorlage
„Allgemein“ mit frei benannten Werten.

Die Karte im Dashboard zeigt die wichtigen Werte als Schema und unter **Alle Werte** den Rest, den EMS-ESP meldet. Sie
ist gesperrt: Antippen ändert nichts. Der Knopf **Gesperrt** oben gibt das Bedienen frei (Pumpen, Zirkulation,
Sollwerte), nach fünf Minuten sperrt sie sich wieder. Das schützt vor Versehen, nicht vor Absicht: In Home Assistant
selbst bleiben die Schalter bedienbar, auch als Kachel, wenn du dem Kessel einen Raum gibst. Willst du sie dort nicht,
bekommen sie das Label zum Ausblenden. Die Seite **Wärme** zeigt dazu Verläufe der Temperaturen und der Laufzeiten.

## 7. Lagepläne

**Multi-Site → Lagepläne**: Plan anlegen, Standort wählen und ein Luftbild oder einen Grundriss hochladen (JPG, PNG oder
WebP; sehr große Bilder werden automatisch verkleinert). Danach auf das Bild tippen und die Entität für diese Stelle aussuchen. Punkte lassen sich ziehen oder
mit den Pfeiltasten verschieben.

Der Plan erscheint am Ende der Ansicht seines Standorts, mit einer Etage in deren Ansicht. Antippen schaltet Lichter,
Schalter und Rollläden direkt. Schlösser, Tore und Alarmanlagen öffnen aus Sicherheit nur „Weitere Infos“.

## 8. Automaton

**Automaton → Neu**: mit einer Vorlage beginnen, zum Beispiel „Außenlicht Abend“, oder leer. Links stehen die Blöcke,
Leitungen ziehst du vom Ausgang eines Blocks zum Eingang des nächsten. Der **Probelauf** zeigt vor dem Speichern,
wann was geschaltet würde. Bearbeiten geht nur auf einem größeren Bildschirm; auf dem Handy kannst du Schaltpläne
ansehen sowie ein- und ausschalten.

Alle Blöcke und die genauen Regeln: [automaton.md](automaton.md).

## 9. Prüfen und sichern

- **Multi-Site → Diagnose** zeigt fehlende Entitäten, leere Standorte und Fehler in Schaltplänen.
- **Multi-Site → Import/Export** speichert Standorte, Dashboards, Energie, Lagepläne und Schaltpläne in einer Datei. Beim
  Import richtet sich auch die Seitenleiste nach den Dashboards der Datei. Die Bilder der
  Lagepläne sind nicht dabei, sie liegen in Home Assistant unter `/config/multisite_panel/` und damit im normalen Backup.
