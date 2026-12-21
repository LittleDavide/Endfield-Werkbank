# Spec: Endfield Factory Planner (Web)

Stand: 27.11.2026. Diese Spec ersetzt die Unity-Zielarchitektur (`TECH_STACK.md` im Git-Verlauf bis `ec1d62d`). Sie ist die verbindliche Grundlage für alle Codex-Aufgaben. Wer davon abweichen will, fragt im PR nach, statt still anders zu bauen.

## 1. Ziel

Ein inoffizielles 2D-Planungswerkzeug für die AIC-Fabriken in Arknights: Endfield. Der Nutzer legt Produktionen auf den echten, begrenzten Bauflächen an, simuliert sie und rechnet Ressourcen durch. Erst wenn alles aufgeht, baut er im Spiel einmal.

Erfolgskriterium: Ein komplettes Tal-IV-Setup (Haupt-AIC, Sub-AICs, gemeinsames Depot) lässt sich anlegen, simulieren und auswerten. Platz, Strom, Durchsatz, Lager und Gebäudelimit sind sichtbar und belastbar.

### Nicht-Ziele

- 3D, Spielgrafik-Nachbau, Animationen über einfache Item-Punkte hinaus
- Veröffentlichung, Installer, Releases, Mehrbenutzerbetrieb
- Import von spielinternen Blueprint-Codes (Format nicht öffentlich)

## 2. Domänenmodell

| Begriff               | Bedeutung                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Region**            | Hauptregion wie Tal IV oder Wuling. Hat eigene Maschinen, Rezepte, Bauflächen, ein **Depot** und ein **Stromnetz**.                                                                        |
| **Baufläche** (Site)  | Bebaubarer Bereich einer Region: Haupt-AIC, Sub-AIC, später weitere. Rechteckiges Raster mit Kern (Gebäude erlaubt) und **Randstreifen** (nur dafür zugelassene Anlagen und Rohrlogistik). |
| **Layout**            | Alle platzierten Entitäten einer Baufläche.                                                                                                                                                |
| **Gebäudetyp**        | Definition aus den Spieldaten: Größe in Feldern, Ports, Stromverbrauch, erlaubte Rezepte, Kategorie.                                                                                       |
| **Entität**           | Platziertes Gebäude: Typ, Position (linke obere Ecke), Rotation 0/90/180/270, Konfiguration (z. B. Rezept).                                                                                |
| **Port**              | Ein-/Ausgang eines Gebäudes an einer bestimmten Randzelle und Kante. Kapazität 30 Items/min.                                                                                               |
| **Band**              | Jedes Bandfeld ist eine 1×1-Entität mit Richtung. Weitere 1×1-Logistik: Splitter, Converger, Brücke.                                                                                       |
| **Depot**             | Gemeinsames Lager pro Region. PACs und Depotgeräte buchen direkt. Bauflächen sind untereinander **nur über das Depot** verbunden.                                                          |
| **Transfer**          | Rechnerischer Depottransfer, z. B. „Tal IV → Wuling, Originium, 25 pro Minute“. Das Item muss in beiden Paketen vorkommen. Dezimalraten sind möglich.                                      |
| **Rezept**            | Eingaben, Ausgaben, Dauer, Gebäudetyp.                                                                                                                                                     |
| **Ressourcengrenzen** | 1. Fläche, 2. Strom, 3. Erzvorkommen/Abbaupunkte, 4. Depotbestand, 5. Gebäudelimit/Protocol Capacity. Alle fünf sind im Modell vorhanden und werden im Bericht ausgewiesen.                |

Neue Regionen, Events und Updates sind **Datenpflege**. Der Code enthält keine fest verdrahteten Regions-, Maschinen- oder Rezeptlisten.

## 3. Stack und Architektur

Vite, React, TypeScript (strict), PixiJS v8 für Raster und Entitäten, Zustand + Immer für den Zustand, Zod für Schemas, Vitest für Unit-Tests, Playwright (nur headless) für E2E. Nur stabile Versionen, im `package.json` fest gepinnt. Fonts lokal über `@fontsource`, kein CDN.

```
apps/web/
  index.html, main.tsx   Einstieg der SPA.
  editor/                Werkzeuge, Befehle und Undo/Redo.
  render/, ui/, theme/   PixiJS, React und Design-Tokens.
  storage/, workers/     Lokale Pläne und Browser-Worker.
apps/api/
  worker.ts, migrations/ Lese-API und SQL für D1.
  import/                Quellen, Konvertierung und Paketimport.
  local.ts, acceptance.ts Lokale D1-Umgebung und Abnahme.
packages/engine/
  data/                  Datenverträge, Planformat und Paketmodelle.
  domain/                Geometrie, Ports und Bauregeln.
  sim/                   Simulation und Fabrikrechner für die App und die CLI.
```

**Regeln:** `domain`, `data`, `editor` und `sim` importieren weder React noch PixiJS. Jede Änderung am Layout läuft über einen Befehl, damit Undo/Redo lückenlos funktioniert. Ein Befehl erzeugt Immer-Patches mit inversen Patches. Die Logik wird gegen diese reinen Module getestet, nicht über die Oberfläche.

Bun 1.3.14 installiert mit `bun install` die Abhängigkeiten und führt die Projektskripte aus. Der Playwright-Testrunner läuft unter Node.js.

Mit `bun run` stehen `dev`, `build`, `typecheck`, `lint`, `test`, `e2e` und `check` zur Verfügung. `bun run check` führt `format:check`, `typecheck`, `lint`, `test` und `build` aus.

## 4. Bedienung (Handling)

Die Kernaktionen sind dem Spiel nachempfunden. Dazu kommen Editor-Komfortfunktionen.

| Aktion              | Bedienung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ansicht verschieben | Ohne Werkzeug auf freier Fläche linksziehen. Mit Gebäude-Werkzeug verschiebt Linksziehen ab 4 px Bewegung. Mittlere Maustaste ziehen oder Leertaste + Linksziehen verschiebt in allen Modi.                                                                                                                                                                                                                                                                                                                                                              |
| Zoom                | Mausrad, zentriert auf den Cursor. `F` passt die Baufläche ein.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Gebäude wählen      | Palette unten, nach Kategorien gegliedert, mit Icon. Zifferntasten wählen die Kategorie.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Platzieren          | Ein Geist folgt dem Cursor und rastet ein. `R`/`Shift+R` dreht den Geist im bzw. gegen den Uhrzeigersinn. Das gilt auch für die Verschiebevorschau einer Auswahl. Loslassen der linken Maustaste setzt, wenn der Cursor weniger als 4 px vom Druckpunkt entfernt blieb. Der Modus bleibt für weitere Platzierungen aktiv. `Esc` oder Rechtsklick bricht ab.                                                                                                                                                                                              |
| Gültigkeit          | Ein gültiger Geist wird neutral mit gelbem Rahmen gezeigt, ein ungültiger rot. Der Grund steht am Cursor, z. B. „Überlappt Raffinerie“ oder „Nur Bänder im Randstreifen“.                                                                                                                                                                                                                                                                                                                                                                                |
| Ports               | Kleine Pfeile an der Kante. Eingänge zeigen hinein, Ausgänge hinaus. Sie sind immer sichtbar, sobald man hineinzoomt, und beim Platzieren hervorgehoben.                                                                                                                                                                                                                                                                                                                                                                                                 |
| Band ziehen         | `B` oder Palette. Drücken am Startfeld, Ziehen erzeugt ein gerades Segment entlang der dominanten Achse. Ein Klick fixiert die Ecke, danach geht ein neues Segment weiter. Loslassen am Ziel, `Enter` oder Doppelklick beendet, `Esc` bricht ab. Die Richtung ergibt sich aus der Zugrichtung. Freie passende Ports verbinden automatisch. Eine senkrechte Kreuzung gerader Bänder erzeugt eine Brücke. Seitliches Abzweigen von einem geraden Band erzeugt einen Splitter, seitliches Einmünden einen Converger. Beide lassen sich auch manuell setzen. |
| Rohr ziehen         | `U` oder Rohrpalette, wie beim Band. Rohre verbinden Flüssigkeits- und Gasports, Bänder verbinden Feststoffports. Gerade Rohre, Rohrkurven und Rohrventile dürfen sich mit Bändern überlagern, wenn beide Typen die Überlagerung erlauben. Die Statusleiste zeigt Rohrfelder und das Bauflächenlimit für Verteiler, Sammler, Brücken und Ventile.                                                                                                                                                                                                        |
| Auswählen           | Klick wählt aus, `Shift`+Klick erweitert, `Shift` + Linksziehen auf freier Fläche wählt per Rechteck.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Bearbeiten          | `Entf` löscht. `Strg+C`/`Strg+V` kopiert. `R`/`Shift+R` dreht auch ausgewählte Gebäude und Gruppen um ihren Mittelpunkt. Gewählte Gruppen lassen sich per Ziehen oder `M` verschieben. `Strg+Z`/`Strg+Y` für Undo/Redo, unbegrenzt innerhalb der Sitzung.                                                                                                                                                                                                                                                                                                |
| Inspektor           | Rechts, sobald etwas gewählt ist: Typ, Position, Rotation, ab M3 Rezept, Status, Puffer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Statusleiste        | Cursor-Koordinate, belegte/bebaubare Felder, Gebäudezahl gegen Limit, Hinweis zum Verschieben, ab M3 Strom.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Hilfe               | `?` öffnet eine Tastenübersicht.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Ein gerades Band lässt sich an einem freien Ende in Laufrichtung verlängern. Der neue Zug endet von hinten auf dem ersten Bandfeld oder beginnt auf dem letzten Bandfeld und führt nach vorne weiter.

Die Fläche eines Strommasts erscheint beim Auswählen oder Platzieren eines Masts. `P` schaltet die Stromüberlagerung dauerhaft für die aktuelle Sitzung ein oder aus. Die Überlagerung hebt versorgte Gebäude mit Strombedarf hervor. Unversorgte Gebäude tragen ein Warnsymbol. Inspektor und Statusleiste zeigen die Versorgung bzw. die Anzahl unversorgter Gebäude.

Die obere Leiste enthält **Simulation** mit Start/Pause, Tempo, Zurücksetzen und simulierter Zeit. Die Leertaste dient dem Verschieben der Ansicht. Änderungen am Layout, an Rezepten, PAC-Ausgängen oder Depot-Einstellungen halten die Simulation an und setzen sie zurück. Der Depot-Dialog zeigt die regionalen Einstellungen und den aktuellen Bestand.

Linksziehen auf einer gewählten Entität verschiebt die Auswahl. Linksziehen auf einer anderen Entität wählt sie aus und verschiebt sie. Bandfelder und Knoten lassen sich wie Gebäude bearbeiten. Das vorplatzierte Haupt-PAC ist auswählbar, verschiebbar, nicht löschbar und nicht kopierbar. Pro Baufläche gibt es höchstens ein Haupt-PAC.

Leistungsziel: 60 fps bei einer 80×80-Fläche mit 2000 Entitäten.

## 5. Spieldaten

Ab M2 übersetzt ein Importskript (`apps/api/import/import-data.ts`) die Spieldaten in unser Paketformat (`data/packs/<region>.json`). Quellen sind [IndustrialPlanner](https://github.com/hsyhhssyy/IndustrialPlanner) (MIT, Branch `v3`, `src/registry/*`) und die AKEData-Tabellen, auf denen es aufbaut. Das Skript vermerkt Quelle, Commit bzw. Version und Datum im Paket. Eigene Korrekturen stehen in `data/overrides/<region>.json` und werden zuletzt angewendet. Bei Spiel-Updates genügt ein erneuter Import.

`bun run data:fetch` legt den gepinnten Commit flach unter `.cache/industrialplanner/<sha>/` ab. `bun run data:import` erzeugt daraus alle konfigurierten Pakete mit `schemaVersion: 2`. Der Import erzeugt dabei auch englische Gebäude-Anzeigenamen unter `data/names/`, nach ID getrennt von den Paketen. Nicht belegte Registry-Namen werden dort ausgelassen; Moduszusätze in der Oberfläche sind Werkbank-Texte. Das Abrufdatum gehört zum Pin, damit ein erneuter Import mit denselben Eingaben dieselben Bytes erzeugt. Palette und Inspektor übernehmen Geräte, Portpositionen, Strombedarf und Rezepte aus dem Paket der gewählten Region und beachten die Bauflächenfreigaben.

Bekannte Werte für Tal IV, laut Recherche; **[U]** heißt unsicher, im Import zu prüfen:

- Das Haupt-AIC hat 70×70 Kernfelder und jedes der drei Sub-AICs 40×40 Kernfelder. Die Quelle definiert zusätzlich fünf Randfelder je Seite. Die Gesamtgrößen betragen 80×80 und 50×50. Die PACs starten laut IndustrialPlanner bei `(0, 0)` relativ zum Kern und damit bei `(5, 5)` relativ zur Gesamtfläche.
- Band: 1 Feld breit, 2 s pro Feld, 30 Items/min
- Raffinerie und Zerkleinerer 3×3: 3 Eingänge an der Nordkante, 3 Ausgänge an der Südkante
- Zahnrad-, Verpackungs- und Füllanlage 6×4; Pylon 2×2 mit 12×12 Versorgungsfläche; PAC 9×9 mit 14 Ein- und 6 Ausgängen
- Die Bussegmente und Busanschlüsse jeder Baufläche belegen feste Felder aus dem Paket. Bei Ladern und Entladern muss die gedrehte Kante gegenüber dem Bandport bündig an einem Busanschluss oder einem damit verbundenen Segment liegen. Eine gemeinsame Randzelle reicht.

Das [Wuling-Paket im Planner](WULING_PARITY.md) hat eine 80×80-Hauptbasis, drei 50×50-Sub-Basen und den Alten Damm mit 65×65 Kernfeldern. Dazu kommen je zehn Randfelder pro Seite. Die beiden Anbaugebiete haben 44×44 bzw. 38×38 Kernfelder, je 20 Randfelder pro Seite und Zäune sowie Terminals aus dem Paket. Sie beginnen ohne PAC. In Wuling lassen sich Busanschlüsse im Kern platzieren. Bussegmente im Kern brauchen eine Kantenverbindung zu einem Anschluss.

## 6. Simulation (ab M3)

- Die Gesamtsimulation ist rein und deterministisch. Ein gemeinsamer 100-ms-Tick verarbeitet alle Regionen nach Regions-ID, darin Bauflächen nach Bauflächen-ID und Entitäten nach Entitäts-ID. Restzeiten bleiben für den nächsten Aufruf erhalten. Bänder und Port-Zähler gehören jeweils zu einer Baufläche. PACs, Sub-PACs und Depotgeräte nutzen das gemeinsame regionale Depot.
- **Band:** pro Feld höchstens 1 Item, 2 s pro Feld. Ports übergeben höchstens 30 Items/min.
- **Rohr:** eine Einheit Flüssigkeit oder Gas pro Spur, 0,5 s pro Feld, 120 Einheiten/min je Port. Rohrbrücken haben zwei unabhängige Spuren. Fehlt ein für das Rezept benötigtes Fluid, meldet die Maschine `no-fluid`.
- **Flüssigkeitsversorgung:** Pumpen gewinnen Flüssigkeiten und Gase per Rezept. Tanks speichern lokal. Untergrundrohr-Anschlüsse buchen ins regionale Depot ein oder entnehmen daraus. Startbestand, Zufluss pro Minute und Depot-Grenze gelten dort auch für Flüssigkeiten und Gase.
  Normale Leitungsein- und -auslässe auf derselben Wuling-Baufläche können alternativ paarweise direkt gekoppelt werden. Der Stoff läuft dann ohne Depotbuchung über die gekoppelte Strecke. Nicht gekoppelte Anschlüsse behalten das bisherige Depot-Verhalten.
  Die Paarung wird mit der Ziel-ID im Plan gespeichert. Gemeinsam kopierte Enden bleiben miteinander verbunden; beim Löschen des Auslasses wird die Paarung entfernt. Die Umrechnung der Spielreichweite in Rasterfelder ist noch nicht festgelegt.
- **Protokolllager:** Ein normal platziertes Lager nimmt Feststoffe bis zum Kapazitätswert des Katalogs auf und gibt vorhandene Bestände über verbundene Förderbänder aus, auch ohne Strom. Der optionale Lagermodus überträgt bei Stromversorgung in den Intervallen der Lager-Übertragungszeile des Katalogs ins regionale Depot (in Tal IV und Wuling 10 s). Nicht angenommene Mengen bleiben im Lager. Die Simulation bildet die Gesamtkapazität ab, nicht die manuelle Verwaltung einzelner Spiel-Slots. Bestände sind im Inspektor zu sehen; Übertragungen erscheinen in der Depotbilanz und zählen nicht als Produktionszyklen. Das [Spiel-Tutorial](https://endfieldtools.dev/guides/tutorials/factory/#protocol-stash) bestätigt die Funktionen und die Stromanforderung für die Übertragung.
- **Maschine:** Sie startet einen Zyklus, wenn alle Eingaben im Puffer liegen und Platz für die Ausgaben ist. Nach `duration` legt sie die Ausgaben ab. Stillstandsgründe: keine Eingabe, Ausgang blockiert, kein Strom, kein Rezept.
- **M3a:** Im Inspektor werden das Rezept und für jeden Haupt-PAC-Ausgang das gelieferte Item gewählt. Diese Einstellungen sind Teil des Plans und von Undo. Der Kern simuliert Feststoffe. Puffergrößen kommen aus dem Paket. Splitter und Converger schalten zyklisch zwischen freien Ausgängen bzw. belegten Eingängen um. Brücken haben zwei unabhängige Spuren.
- **Stromabdeckung:** Editor und Kern nutzen dieselbe Regel. Eine Zelle in der Reichweite eines Strommasts genügt. Die gepinnte Registry gibt 12×12 Felder ab Mast-Offset `(-5, -5)` vor. Geräte ohne Strombedarf gelten als versorgt. Unversorgte Anlagen pausieren mit Status `unpowered`. Die Reichweite ist die einzige Regel für die Stromversorgung.
- **Depot:** `options.depot` setzt den Startbestand der Region. `options.depotCap` setzt eine gemeinsame Grenze je Item oder überschreibt einzelne Item-Grenzen. Standard sind 100.000 Einheiten pro Item **[U]**. Bei vollem Bestand wartet ein Item vor dem PAC-Eingang auf dem Band. Der Kern zählt die Zeit im vollen Zustand je Item.
- **Zufluss:** `InflowPerMinute` und `options.inflowPerMinute` geben Einheiten **pro Minute** je Item an. Der Kern sammelt Bruchteile exakt, bucht ganze Einheiten und zählt verworfenen Zufluss am Depotlimit. **[U]** Zufluss wird zu Tickbeginn gebucht und die Zeit im vollen Zustand nach den Übergaben erfasst.
- **Transfers:** Nach den Zuflüssen und vor der Bauflächenlogik werden Transfers nach Transfer-ID gebucht **[U]**. Ein Bruchteil-Akkumulator bestimmt die je Tick fälligen ganzen Einheiten. Fehlender Quellbestand und fehlender Zielplatz werden getrennt gezählt. Einheiten, für die im Ziel der Platz fehlt, bleiben an der Quelle. Fällige Fehlmengen werden beim nächsten Tick nicht nachgeholt **[U]**.
- **Vorspulen:** Ein Web Worker simuliert ab dem aktuellen Stand 10 Minuten, 1, 4, 8 oder frei gewählte Stunden. Die Oberfläche bleibt bedienbar, zeigt den Fortschritt und erlaubt den Abbruch. Nach Abschluss zeigt die pausierte Live-Ansicht den neuen Stand.
- **Bericht:** Die zweite Hälfte des gewählten Zeitraums dient als Messfenster für den eingeschwungenen Zustand. Die Depot-Bilanz je Region zeigt Zufluss, Entnahme, Einlagerung, Transfers in beide Richtungen, Nettoraten, Endbestände und Warnungen. Die Transferliste vergleicht geplante und tatsächliche Raten je Minute und Stunde. Entnahme und Einlagerung sind zusätzlich nach Baufläche aufgeschlüsselt. Maschinen und Engpässe führen zur Region und Baufläche. Die Gesamtübersicht summiert Flächen und Gebäude über alle Regionen. Der letzte Bericht lässt sich erneut öffnen. Depot-Bilanz, Maschinenwerte und Transfers sind mit Regionsangaben als CSV exportierbar.
- Die **Live-Ansicht** zeigt farbige Items auf Bändern, bei hohem Zoom mit vorhandenem Item-Icon. Maschinenrahmen und Inspektor zeigen den aktuellen Zustand. Der Runner arbeitet im Hauptthread und veröffentlicht bis zu 30 Simulationsbilder pro Sekunde. Die Geschwindigkeiten sind 1×, 4×, 16× und 64×. Beim Ausblenden der Seite pausiert die Live-Simulation. Beim Zurückkehren zeigt die App „Simulation pausiert“, ohne die verstrichene Zeit nachzuholen.
- Die Tests prüfen Ratenketten gegen Handrechnung, z. B. „1 Raffinerie mit 30/min Erz liefert nach Anlauf 30/min“.

Vorlage: der C#-Kern unter `simulation/` im Commit `ec1d62d` mit Tests für Zeiten, Chargen, Bestände und Bänder.

## 7. Speichern

- Autosave in IndexedDB, entprellt bei jeder Änderung.
- Export und Import als JSON-Datei. Der Nutzer kann mehrere benannte Pläne bzw. Varianten anlegen.
- Format: `{ schemaVersion, dataVersion, regions: [{ id, sites: [{ id, entities: [...] }] }], transfers: [...] }`
- Unterstützt werden Pläne mit `schemaVersion: 2` und den Quell-IDs des Datenpakets. Alte v1-Pläne werden abgelehnt, ohne gespeicherte Dateien oder den aktiven Plan zu verändern.
- Unter **Plan → Rohrrand** sind pro Plan 0 bis 32 Zusatzfelder je Seite einstellbar (optionales JSON-Feld `pipeMargin`, ganzzahlig, Standard 0). Die Obergrenze ist eine technische Planungshilfe. Sie sagt nichts über Spielgrenzen oder Meter pro Feld aus. Auf auswählbaren Flächen mit Rohrlogistik dürfen nur Rohrsegmente, Rohrverteiler, Sammler, Brücken und Ventile diesen Bereich nutzen. Förderbänder und Bandgeräte bleiben auf den AIK-Kern beschränkt; der Rohrrand erweitert nur die Rohrlogistik. Die Werkbank prüft vor dem Verkleinern alle Standorte und zeigt bei belegtem Rand die Mindestbreite an. Stellt Rückgängig oder Wiederholen ein Aussenrohr wieder her, wächst der Rand bei Bedarf mit.
- Neue Pläne enthalten alle Regionen und Bauflächen der geladenen Datenpakete mit den jeweiligen Start-PACs. Beim Laden ergänzt die App fehlende Regionen und Flächen. Feste Infrastruktur kommt direkt aus dem Paket.
- Undo, Redo, Auswahl und Kamera bleiben beim Wechsel je Baufläche erhalten. Die Zwischenablage gilt für die Region, aus der die Gruppe kopiert wurde.
- Jede Region kann optional `depot` mit `initialStock`, `inflowPerMinute` und `cap` speichern. Autosave und JSON-Export übernehmen die Einstellungen. Der Simulationstakt und aktuelle Bestände gehören zur laufenden Sitzung.
- Planweite Transfers speichern `{ id, fromRegion, toRegion, itemId, perMinute }`. Der Dialog „Transfers“ bietet einen eigenen Verlauf für Rückgängig und Wiederholen. Autosave und JSON-Export übernehmen die Liste.
- Bauflächen- und Regionswechsel ändern die sichtbare Fläche. Die Gesamtsimulation läuft weiter. Änderungen am Layout, an Depot-Einstellungen oder an Transfers setzen sie zurück.
- Unbekannte, regional ausgeschlossene und ungültig platzierte Entitäten bleiben im Plan erhalten. Der Inspektor zeigt die Gründe und erlaubt die Auswahl auch außerhalb der Baufläche. Beim Wechsel der `dataVersion` erscheint beim Öffnen des Plans einmal ein Hinweis.
- Kann der zuletzt geöffnete Plan nicht gelesen werden, öffnet die App einen neuen Plan mit den vorplatzierten PACs. Der gespeicherte alte Plan bleibt erhalten.

### 7.1 Fabrikrechner

- Unter **Fabrikrechner** werden Produktions-, Reparatur-, Event-, Batterie-, Ausrüstungs-, Vorrats- und Verkaufsziele mit Priorität und optionaler Baufläche erfasst. Raten gelten pro Minute. Vorratsziele geben eine feste Stückzahl an. Beim Verkauf kann die Zielrate leer bleiben. Ein Erlös wird aus einem eingegebenen Preis berechnet.
- Ein lokaler Worker prüft zuerst Material- und Portkapazität, sucht dann auf dem echten Raster nach einer gültigen Ergänzung und simuliert den Vorschlag. Sperren gelten für bestehende Entitäten und deren Konfiguration. Die Prüfung vergleicht auch die gemessenen Depotbuchungen der geschützten Flächen.
- Die Vorschau zeigt Standorte, Maschinen, Projektionsreihen und vorgeschlagene Band- und Rohrstrecken. Bei identischen Zuläufen prüft die Suche Portkombinationen gemeinsam und bevorzugt kürzere, gerade Wege bei gleichbleibendem Durchsatz. Eine automatisch erzeugte Brücke kann direkt am Maschinenport liegen. Ihre Querspur bleibt eigenständig.
- Der Bericht trennt Bruttoausstoß, Eigenbedarf, Nettorate, Anlauf und Pufferfüllung. Bei Vorratszielen wird die verbleibende Produktion mit gefülltem Lager geprüft. Rezeptzweige mit Wahrscheinlichkeiten werden mit reproduzierbaren Zufallsfolgen geprüft. Bei fehlenden Regeln, Daten oder Platz nennt der Rechner den Engpass. Die begrenzte Suche liefert einen geprüften Vorschlag.
- Die Vorschau lässt den Ausgangsplan unverändert. Eine Übernahme legt eine eigene Planvariante an. **Übernahme rückgängig** kehrt zum Ausgangsplan zurück. Der Vorschlag lässt sich im nativen JSON-Format exportieren und wieder importieren.

- Der Fabrikrechner simuliert Transfers in allen mit der Zielregion verbundenen Regionen. Zuflüsse aus Transfers zählen als Materialnachschub, aber nicht als eigene Produktion. Der Kaltstart entfernt Startbestände auch in den liefernden Regionen. Layoutvorschläge bleiben auf die gewählte Region begrenzt.

- Lokale Tools können denselben Fabrikrechner über einen versionierten JSON-Aufruf verwenden. Eingaben sind der native Plan, die Ziele und gesperrte Bauflächen. Die Antwort enthält Messwerte und einen nativen Vorschlagsplan; der Ursprungsplan wird nicht überschrieben. Siehe [Aufruf und Format](DEVELOPMENT.md#fabrikrechner-für-lokale-tools-und-llms).

## 8. Theme (hell, Standard)

Endfield-nah: industriell weiß und grau, gelbe Akzente, technische Typografie. Die Werte sind als Tokens in `apps/web/theme/` hinterlegt; ein dunkles Theme folgt später über dieselben Tokens.

| Token                | Wert      | Token         | Wert                         |
| -------------------- | --------- | ------------- | ---------------------------- |
| bg                   | `#EEF0EC` | accent        | `#FFD000`                    |
| surface              | `#FFFFFF` | accent-ink    | `#1A1C1E`                    |
| surface-alt          | `#F6F7F4` | ok            | `#2E9E62`                    |
| grid-line            | `#DADDD6` | warn          | `#E8A317`                    |
| grid-major (alle 10) | `#C4C8C0` | danger        | `#E0464B`                    |
| border               | `#D2D5CE` | power-overlay | `#3D8BFF` bei 14 % Deckkraft |
| text                 | `#1A1C1E` | port-in       | `#2F80ED`                    |
| text-muted           | `#6A6F73` | port-out      | `#F2994A`                    |

- Schrift: „Barlow Semi Condensed“ (600) für Überschriften und Labels, „Inter“ für Fließtext, „JetBrains Mono“ für Zahlen und Koordinaten.
- Ecken 2–4 px, flache Flächen, dünne Linien, keine Verläufe. Gelb ist nur für Auswahl, aktive Werkzeuge und primäre Aktionen da, nicht als Flächenfarbe.
- Gebäude werden als Rechtecke in `surface` mit `border` gezeichnet, das Original-Icon (`reference/game/top/*.webp`) sitzt zentriert. Die Kategorie zeigt sich als dünner farbiger Streifen.
- UI-Texte sind deutsch, Code-Bezeichner englisch.

## 9. Roadmap

| Meilenstein | Inhalt                                                                                         | Abnahme    |
| ----------- | ---------------------------------------------------------------------------------------------- | ---------- |
| M0          | Aufräumen, Web-Gerüst, CI, `AGENTS.md`                                                         | Review     |
| M1          | Handling-Prototyp: Haupt-AIC Tal IV, Fixture-Maschinen, alle Aktionen aus §4, Speichern aus §7 | **Nutzer** |
| M2          | Datenimport (§5) für Tal IV, echte Ports, Palette aus Daten                                    | Review     |
| M3          | Simulationskern (§6) mit Tests                                                                 | Review     |
| M4          | Live-Ansicht und Bericht                                                                       | **Nutzer** |
| M5          | Alle Tal-IV-Bauflächen am Depot, Depot-Bus, Ressourcengrenzen                                  | **Nutzer** |
| M6          | Wuling, Transfers zwischen Regionen                                                            | Nutzer     |
| M7          | Bauen außerhalb der PAC-Flächen, begrenzt über die Protocol Capacity der Region                | Nutzer     |
| M8          | Event-Rezepte und -Gebäude, als eigene, ein- und ausschaltbare Datenpakete                     | Nutzer     |
| Bugfix      | Gesammelte Fehler und Wünsche aus dem Nutzertest (GitHub-Label `bugfix-runde`)                 | **Nutzer** |

Entscheidung vom 28.11.2026: Bis zum Stand des aktuellen Spielpatches (M8) wird weiterentwickelt. Fehler aus Nutzertests werden bis dahin nur als Issue mit Label `bugfix-runde` gesammelt und danach gebündelt behoben, außer sie blockieren die Weiterarbeit.

## 10. Erweiterung: Backend (bewusst zurückgestellt)

Entscheidung vom 27.11.2026: Es gibt vorerst **kein Backend**. Das Tool läuft lokal im Browser. Ein Backend wird eingeplant, sobald einer dieser Auslöser eintritt:

- Pläne zwischen mehreren Geräten synchronisieren oder mit anderen teilen
- Eine gemeinsame Blueprint-Sammlung
- Automatischer Datenimport bei Spiel-Updates
- Der Funktionsumfang ist so gross, dass Speichern oder Simulation im Browser nicht mehr reicht

Damit dieser Schritt später keinen Umbau erfordert, gilt schon heute:

- `domain`, `data`, `editor` und `sim` bleiben frei von React, PixiJS und DOM (§3). Sie ziehen später unverändert nach `packages/core` um.
- Speicherformat (§7) und Datenpakete (§5) sind versioniert und per Zod validiert. Dieselben Schemas dienen später als API-Vertrag.
- Kein Code geht davon aus, dass Daten nur aus IndexedDB oder lokalen Dateien kommen. Laden und Speichern laufen über eine schmale Schnittstelle (z. B. `PlanStore`), die später eine Server-Variante bekommen kann.

Zielbild, wenn es so weit ist: Bun-Workspaces mit `apps/web` (dieses Frontend), `apps/api` (Backend, Framework wird dann entschieden: NestJS oder leichter, z. B. Hono) und `packages/core` (gemeinsame Logik und Schemas).
