# Spec: Endfield Factory Planner (Web)

Stand: 27.11.2026. Diese Spec ersetzt die Unity-Zielarchitektur (`TECH_STACK.md` im Git-Verlauf bis `ec1d62d`). Sie ist die verbindliche Grundlage für alle Aufgaben. Wer davon abweichen will, fragt im PR nach, statt still anders zu bauen.

Am 24.12.2026 wurden die §§ 1, 2, 3, 7, 8, 9 und 10 mit dem Code abgeglichen ([#96](https://github.com/LittleDavide/Endfield-Werkbank/issues/96)). Die übrigen Abschnitte wurden dabei nicht erneut geprüft.

## 1. Ziel

Ein inoffizielles 2D-Planungswerkzeug für die AIC-Fabriken in Arknights: Endfield. Der Nutzer legt Produktionen auf den echten, begrenzten Bauflächen an, simuliert sie und rechnet Ressourcen durch. Erst wenn alles aufgeht, baut er im Spiel einmal.

Erfolgskriterium: Ein komplettes Tal-IV-Setup (Haupt-AIC, Sub-AICs, gemeinsames Depot) lässt sich anlegen, simulieren und auswerten. Platz, Strom, Durchsatz, Lager und Gebäudelimit sind sichtbar und belastbar.

### Nicht-Ziele

- 3D, Spielgrafik-Nachbau, Animationen über einfache Item-Punkte hinaus
- Veröffentlichung, Installer, Releases, Mehrbenutzerbetrieb
- Import von spielinternen Blueprint-Codes (Format nicht öffentlich)

Die Liste stammt vom 27.11.2026. Inzwischen gibt es einen Release-Workflow, der einen Entwurf erstellt, zwei veröffentlichte Beta-Vorabversionen und einen optionalen, zugriffsgeschützten Modus mit gemeinsamer Planliste (§10). Ob die Nicht-Ziele angepasst werden, ist [offen](project/DECISIONS.md#vorschläge-und-offene-entscheidungen).

## 2. Domänenmodell

| Begriff               | Bedeutung                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Region**            | Hauptregion wie Tal IV oder Wuling. Hat eigene Maschinen, Rezepte, Bauflächen und ein **Depot**.                                                                                                                                                                                                                                                                   |
| **Baufläche** (Site)  | Bebaubarer Bereich einer Region: Haupt-AIC, Sub-AIC, später weitere. Rechteckiges Raster mit Kern (Gebäude erlaubt) und **Randstreifen** (nur dafür zugelassene Anlagen und Rohrlogistik).                                                                                                                                                                         |
| **Layout**            | Alle platzierten Entitäten einer Baufläche.                                                                                                                                                                                                                                                                                                                        |
| **Gebäudetyp**        | Definition aus den Spieldaten: Größe in Feldern, Ports, Stromverbrauch, erlaubte Rezepte, Kategorie.                                                                                                                                                                                                                                                               |
| **Entität**           | Platziertes Gebäude: Typ, Position (linke obere Ecke), Rotation 0/90/180/270, Konfiguration (z. B. Rezept).                                                                                                                                                                                                                                                        |
| **Port**              | Ein-/Ausgang eines Gebäudes an einer bestimmten Randzelle und Kante. Bandports übergeben höchstens 30 Items/min, Rohrports 120 Einheiten/min (§6).                                                                                                                                                                                                                 |
| **Band**              | Jedes Bandfeld ist eine 1×1-Entität mit Richtung. Weitere 1×1-Logistik: Splitter, Converger, Brücke.                                                                                                                                                                                                                                                               |
| **Depot**             | Gemeinsames Lager pro Region. PACs und Depotgeräte buchen direkt. Bauflächen sind untereinander **nur über das Depot** verbunden.                                                                                                                                                                                                                                  |
| **Transfer**          | Rechnerischer Depottransfer, z. B. „Tal IV → Wuling, Originium, 25 pro Minute“. Das Item muss in beiden Paketen vorkommen. Dezimalraten sind möglich.                                                                                                                                                                                                              |
| **Rezept**            | Eingaben, Ausgaben, Dauer, Gebäudetyp.                                                                                                                                                                                                                                                                                                                             |
| **Ressourcengrenzen** | Fläche, Stromabdeckung durch Masten ohne Leistungsbilanz (§6), Depot mit Zufluss und Obergrenze sowie Baulimits je Baufläche und Region. Der Simulationsbericht weist Depot, Flächenbelegung, Anzahlen und unversorgte Anlagen aus, die Baulimits zeigt der Editor getrennt davon. Erzvorkommen und Abbaupunkte sind nicht modelliert, Erz kommt als Depotzufluss. |

Neue Regionen, Events und Updates sind **Datenpflege**. Der Code soll keine fest verdrahteten Regions-, Maschinen- oder Rezeptlisten enthalten. Heute nennen die Ladewege, etwa `apps/web/main.tsx`, beide Regionen noch fest. Eine dritte Region ohne Sonderfall ist ein Nachweis für [Phase C](project/ROADMAP.md).

## 3. Stack und Architektur

Vite, React, TypeScript (strict), PixiJS v8 für Raster und Entitäten, Zustand + Immer für den Zustand, Zod für Schemas, Tailwind CSS (bisher im Inspektor), Vitest für Unit-Tests, Playwright (nur headless) für E2E. Nur stabile Versionen, im `package.json` fest gepinnt. Fonts lokal über `@fontsource`, kein CDN.

```
apps/web/
  index.html, main.tsx   Einstieg der SPA.
  editor/                Werkzeuge, Befehle und Undo/Redo.
  render/, ui/, theme/   PixiJS, React und Design-Tokens.
  storage/, workers/     Plan-Speicher und Browser-Worker.
apps/api/
  worker.ts, migrations/ Lese-API und SQL für D1.
  hosted.ts, planApi.ts  Optionaler Modus mit gemeinsamer Planliste.
  import/, operator/     Paketimport und freigegebener Katalogimport.
  local.ts, acceptance.ts Lokale D1-Umgebung und Abnahme.
packages/engine/
  data/                  Datenverträge, Planformat und Paketmodelle.
  domain/                Geometrie, Ports und Bauregeln.
  sim/                   Simulation, Auswertung und Vorschlagsrechner.
data/                    Pakete, Planungsdaten, Korrekturen und Baulimits.
scripts/                 JSON-CLI und CI-Helfer.
```

**Regeln:** `domain`, `data`, `editor` und `sim` importieren weder React noch PixiJS. Jede Änderung am Layout läuft über einen Befehl, damit sie rückgängig gemacht und wiederholt werden kann. Platzierungs- und Limitregeln gelten auch dabei: Ein Rückgängig oder Wiederholen, das einen neuen Verstoss herstellen würde, wird abgewiesen. Ein entfernter ungültig importierter Eintrag kommt so nicht zurück. Ein Befehl erzeugt Immer-Patches mit inversen Patches. Die Logik wird gegen diese reinen Module getestet, nicht über die Oberfläche.

Aktuell gelten Node.js 24 (CI und Container; `package.json` erlaubt `^22.13.0 || >=24`) und Bun 1.3.14. `pnpm install --frozen-lockfile` installiert die Abhängigkeiten in den Workspaces `apps/web`, `apps/api` und `packages/engine`. Bun führt die Projektskripte und die Wuling-Abnahme aus. Die JSON-CLI läuft unter Node.js mit `tsx`, ihre Vertragstests mit Vitest. Der Playwright-Testrunner läuft unter Node.js. Der übrige Wechsel auf Node.js und Turborepo ist ein [Ziel](#10-betriebswege-und-backend), noch keine Startanleitung.

Mit `bun run` stehen `dev`, `build`, `typecheck`, `lint`, `test`, `e2e` und `check` zur Verfügung. `bun run check` führt `format:check`, `typecheck`, `lint`, `test`, die Wuling-Abnahme, die Prüfung der Referenzfälle und `build` aus. Die CLI-Vertragstests gehören zu `test`. Das Offline-Paket wird separat mit `bun run e2e:offline` geprüft, der Modus mit gemeinsamer Planliste mit `bun run e2e:hosted`. Beide gehören weder zu `check` noch zu `e2e`.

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

- Autosave in IndexedDB, entprellt bei jeder Änderung. Nur der optionale Build mit gemeinsamer Planliste speichert stattdessen in D1 (§10).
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
- Kann der zuletzt geöffnete Plan nicht gelesen werden, bleibt er gespeichert. Mit lokalem Speicher (IndexedDB) öffnet die App einen neuen Plan mit den vorplatzierten PACs. Mit gemeinsamer Planliste zeigt sie den Fehler und legt von sich aus weder einen Plan an noch überschreibt sie einen.
- Editor, Import, Simulation, Auswertung und Vorschlagsrechner wenden die Baulimits auf dieselbe Weise an. Ungültige Bauten produzieren nichts. Welche Bauten bei Überbelegung gelten, steht unter [Vom Modeler erzwungene Baulimits](WULING_PARITY.md#vom-modeler-erzwungene-baulimits).
- **Bekannte Abweichung.** Der Editor beanstandet Bänder und Bandgeräte ausserhalb des AIC-Kerns. Simulation und Vorschlagsrechner übernehmen sie weiterhin. Die [Entscheidung](project/DECISIONS.md#vorschläge-und-offene-entscheidungen) ist offen.

### 7.1 Fabrikrechner

Auswertung und Vorschlag sind heute zwei getrennte Wege. Beide nutzen dieselbe Simulation und dieselben Baulimits.

**Web-App: vorhandene Fabrik auswerten**

- Unter **Fabrikrechner** startet **Fabrik auswerten** einen Browser-Worker. Er simuliert eine Kopie des aktuellen Plans über eine Stunde ab dem Plan-Startbestand. Die zweite Hälfte zählt für die Messung. Plan und laufende Simulation bleiben unverändert.
- Die Auswertung zeigt je Region und Item die produzierte, verbrauchte und Netto-Menge pro Minute. Für Maschinen zeigt sie Ist- und Höchstzyklen, Auslastung und Status. Sie lässt sich nach Item filtern und abbrechen. Nach einer Planänderung gilt sie als veraltet.
- Die Web-App erfasst keine Ziele, erzeugt keinen Vorschlag und übernimmt keine Variante.

**JSON-CLI: Vorschlagsplan berechnen**

- `scripts/factory-proposal.ts` nimmt den nativen Plan, die Ziele und gesperrte Bauflächen entgegen. Zielarten sind Produktion, Reparatur, Event, Batterie, Ausrüstung, Vorrat und Verkauf, jeweils mit Priorität und optionaler Baufläche. Raten gelten pro Minute. Vorratsziele geben eine feste Stückzahl an. Beim Verkauf ist eine Zielrate von 0 erlaubt. Ein Erlös wird aus einem eingegebenen Preis berechnet.
- Die Suche prüft Material- und Portkapazität, sucht auf dem echten Raster nach einer gültigen Ergänzung und simuliert sie. Sperren gelten für bestehende Entitäten und deren Konfiguration. Die Prüfung vergleicht auch die gemessenen Depotbuchungen der geschützten Flächen. Bei identischen Zuläufen prüft die Suche Portkombinationen gemeinsam und bevorzugt kürzere, gerade Wege bei gleichbleibendem Durchsatz. Eine automatisch erzeugte Brücke kann direkt am Maschinenport liegen. Ihre Querspur bleibt eigenständig.
- Die Antwort enthält pro Ziel Messwerte mit und ohne Startbestand und bei vollem Vorrat, den Status `met` oder `limited` mit Begründung sowie einen nativen Vorschlagsplan. Gemessen wird über 10 Minuten nach 10 Minuten Anlauf. Rezeptzweige mit Wahrscheinlichkeiten werden mit reproduzierbaren Zufallsfolgen geprüft. Die Suche ist begrenzt. Ein nicht erreichtes Ziel beweist keine Unmöglichkeit. Der Ursprungsplan wird nicht überschrieben.
- Transfers werden in allen mit der Zielregion verbundenen Regionen simuliert. Zuflüsse aus Transfers zählen als Materialnachschub, aber nicht als eigene Produktion. Der Kaltstart entfernt Startbestände auch in den liefernden Regionen. Layoutvorschläge bleiben auf die gewählte Region begrenzt.
- Aufruf und Format stehen in der [Entwicklungsanleitung](DEVELOPMENT.md#fabrikrechner-für-lokale-tools-und-llms).

**Später (Ziel, nicht umgesetzt):** interaktive Vorschau in der Web-App mit Vergleich, bestätigter Übernahme und Undo ([Roadmap](project/ROADMAP.md), Phase G).

## 8. Theme (hell, Standard)

Endfield-nah: industriell weiß und grau, gelbe Akzente, technische Typografie. Massgebend für Farben, Abstände und Radien sind die Tokens in [`apps/web/theme/tokens.ts`](../apps/web/theme/tokens.ts). Die Gestaltungsregeln stehen in [AGENTS.md](../AGENTS.md#oberfläche). Ein dunkles Theme folgt später über dieselben Tokens.

- Schrift: „Barlow Semi Condensed“ (600) für Überschriften und Labels, „Inter“ für Fließtext, „JetBrains Mono“ für Zahlen und Koordinaten.
- Kantige Ecken (Radius 0), flache Flächen, dünne Linien, keine Verläufe. Gelb ist nur für Auswahl, aktive Werkzeuge und primäre Aktionen da, nicht als Flächenfarbe.
- Maschinen mit eigener Grafik werden randlos von oben in ihrer Grundfläche gezeichnet. Ein Rahmen erscheint bei Vorschau und Markierung. Bauten ohne solche Grafik erhalten eine Fläche mit Rand und Kategorie-Streifen.
- UI-Texte sind deutsch und haben eine englische Übersetzung, Code-Bezeichner sind englisch.

## 9. Roadmap

Dies ist der Meilensteinplan der ersten Web-Version. Die laufende Planung steht in der [Roadmap](project/ROADMAP.md) und im [Projektstand](project/CURRENT-STATE.md).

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

## 10. Betriebswege und Backend

Die Entscheidung vom 27.11.2026, vorerst kein Backend zu bauen, ist durch den heutigen Stand überholt. Offline-Paket und lokaler Start brauchen keinen gehosteten Dienst.

| Weg                                          | Start                                                                 | Spieldaten                                   | Pläne                  |
| -------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------- | ---------------------- |
| Statischer Spielerbetrieb (Offline-Paket)    | `bun run build` oder Web-ZIP, ausgeliefert über lokales HTTP          | eingebettete Pakete                          | IndexedDB im Browser   |
| Lokaler D1-Leser (optional)                  | `docker compose up` oder `bun run dev:full`                           | schreibgeschützte Katalog-API auf lokalem D1 | IndexedDB im Browser   |
| Gemeinsame Planliste (optional und getrennt) | Build mit `bun run build:hosted`, danach Bereitstellung (siehe unten) | Katalog aus D1                               | gemeinsame Liste in D1 |

`bun run build:hosted` baut nur und startet keinen Dienst. Die gemeinsame Planliste braucht zusätzlich den Hosted-Worker, eine D1-Bindung `DB` mit Katalog und Migration `0003_shared_plans.sql` sowie einen Zugriffsschutz für Seite und `/api/plans` ([README](../README.md#shared-plans-on-private-hosting)).

Die Bedienung steht in der [README](../README.md). Pläne werden zwischen diesen Wegen nicht automatisch abgeglichen.

Weiterhin gilt:

- `domain`, `data`, `editor` und `sim` bleiben frei von React, PixiJS und DOM (§3).
- Speicherformat (§7) und Datenpakete (§5) sind versioniert und per Zod validiert.
- Laden und Speichern von Plänen laufen über die Schnittstelle `PlanStore`.

**Ziel, noch nicht umgesetzt.** Die lokale Werkbank V2 braucht kein Hosting. [Phase B](project/ROADMAP.md) stellt auf Node.js, pnpm Workspaces und Turborepo um und beginnt erst nach Davides Freigabe. PostgreSQL, Drizzle und eine NestJS-API mit Fastify gehören zur späteren lokalen Redaktion (Phase D). Siehe [Architektur](project/ARCHITECTURE.md).
