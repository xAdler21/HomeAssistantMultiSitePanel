# Einrichtung

Kurze Anleitung vom ersten Start bis zum fertigen Dashboard. Installation: siehe [README](../README.md#installation).
Wer von Version 0.4 kommt, liest zuerst [umstieg.md](umstieg.md).

Nach der Einrichtung der Integration stehen in der Seitenleiste zwei neue Einträge, beide nur für Administratoren:
**Multi-Site** (Einrichtung) und **Automaton** (Schaltpläne). Alles, was du dort änderst, bleibt ein Entwurf, bis
du auf **Speichern** tippst. Ausnahme: **Räume zuordnen** schreibt sofort in Home Assistant.

## 1. Etagen und Räume

Das Dashboard baut sich aus den Etagen und Räumen (Bereichen) von Home Assistant auf. Bei mehreren Standorten
steht eine Etage meist für ein Gebäude oder ein Stockwerk, zum Beispiel „Lindenstraße 4 – Erdgeschoss“.

Fehlende Etagen und Räume legst du direkt beim Standort an (Schritt 2) oder in Home Assistant unter
**Einstellungen → Bereiche**.

## 2. Standorte

**Multi-Site → Standorte**: Namen eingeben, **Anlegen**, dann

- **Aufbau** wählen: „Etagen (Gebäude)“ für Standorte mit mehreren Gebäuden oder Stockwerken, „Bereiche direkt“ für
  kleine Standorte wie ein Gartenhaus,
- die Etagen bzw. Bereiche anhaken,
- bei **Benutzer** anhaken, wer den Standort sieht. Ist niemand angehakt, sehen ihn alle.

Die Benutzer-Auswahl blendet Standorte nur im Dashboard aus. Sie ist kein Zugriffsschutz: Home Assistant kennt
keine Rechte pro Gerät.

Mit **Entwurf** bleibt ein Standort aus dem Dashboard heraus, bis er fertig ist.

Beim **Symbol** tippst du ein Stichwort auf Englisch ein (z. B. `house`, `garage`) und wählst aus der Liste.

Am PC zeigt rechts ein Handy das echte Dashboard mit deinen Änderungen, noch bevor du speicherst. Ist das Fenster dafür zu schmal, öffnest du es oben mit „Handy-Vorschau“.
Dafür muss das Dashboard aus Schritt 4 schon angelegt sein. In der Companion-App am Mac und iPad gibt es die
Vorschau nicht, nur im Browser. Schalter im Handy schalten wirklich.

## 3. Lichter und andere Geräte hinzufügen

Geräte trägst du nirgends einzeln ins Dashboard ein. **Ein Gerät erscheint, sobald es einen Raum hat.**

**Multi-Site → Räume zuordnen** zeigt alles, was noch keinen Raum hat. Raum auswählen, fertig. Weißt du nicht,
welche Lampe gemeint ist, schaltet der Knopf „Kurz umschalten zum Finden“ sie kurz um.

Fehlt ein Gerät trotzdem im Dashboard:

- Ist der Raum bzw. seine Etage einem Standort zugeordnet? (**Standorte**)
- Ist die Geräteart eingeschaltet? (**Allgemein → Domains**)
- Trägt es das Label zum Ausblenden? (**Allgemein → Labels**)

Mit Labels steuerst du auch, was oben steht: Das Label unter **Favoriten** bringt ein Gerät auf die Startseite, das
**Wichtige Label** eines Standorts in dessen Abschnitt „Wichtig“. Die Labels selbst vergibst du an der Entität in
Home Assistant.

## 4. Dashboard anlegen

**Einstellungen → Dashboards → Dashboard hinzufügen → Neues Dashboard von Grund auf**. Das Dashboard öffnen,
**Bearbeiten → Raw-Konfigurationseditor** und den Inhalt ersetzen durch:

```yaml
strategy:
  type: custom:multisite
```

Es passt sich danach von selbst an, wenn du Standorte, Räume oder Geräte änderst. In der Companion-App wählst du es
unter **Einstellungen → Companion App → Standard-Dashboard** als Startseite.

Tippst du auf **Kontrolle übernehmen**, wird das Dashboard fest gespeichert und ändert sich nicht mehr von selbst.

Ist die Karte **navbar-card** aus dem Marketplace installiert, bekommt das Dashboard unten eine Leiste. Am Handy
verschwindet dafür die Kopfleiste von Home Assistant; die Seitenleiste öffnest du über **Menü**. Magst du lieber die
Tabs oben, ergänze unter `strategy:` die Zeile `navbar: false`. Den Stift zum Bearbeiten findest du am PC, oder wenn
du das iPhone quer hältst.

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

Was ein Zähler misst, aber kein Verbraucher darunter erklärt, erscheint als „nicht erfasst“.

## 6. Heizanlagen

Zuerst im Bereich **Energie** einen Knoten der Art „Kessel“ anlegen, dann unter **Multi-Site → Heizanlagen** die Anlage
dazu. Bei EMS-ESP (Buderus, Bosch, Junkers …) füllt **Vorschläge holen** die Werte aus. Für alle anderen gibt es die
Vorlage „Allgemein“ mit frei benannten Werten.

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
- **Multi-Site → Import/Export** speichert Standorte, Energie, Lagepläne und Schaltpläne in einer Datei. Die Bilder der
  Lagepläne sind nicht dabei, sie liegen in Home Assistant unter `/config/multisite_panel/` und damit im normalen Backup.
