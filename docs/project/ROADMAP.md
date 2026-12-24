# Roadmap für die lokale Werkbank

Die Reihenfolge folgt v0.2. **Phase A ist integriert, die Stabilisierung läuft, Phase B ist nicht freigegeben.** Spätere Phasen sind Planungsgrundlagen. Eine Phase im Voraus ausarbeiten, dabei offene Entscheidungen und Abhängigkeiten kennzeichnen. Neue Phasen beginnen nach Davides Entscheidung. Den tatsächlichen Fortschritt im [Projektstand](CURRENT-STATE.md) und im jeweiligen Hauptissue prüfen.

| Phase                  | Lieferumfang                                                                       | Nachweis für den Abschluss                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Bestand            | [#72](https://github.com/LittleDavide/Endfield-Werkbank/issues/72) mit #73 bis #80 | Referenzen für Architektur, Katalog, CLI, Altplan, Baugrenzen und Offline-Start laufen in CI. Codex dokumentiert die Abweichungen zur Spezifikation. |
| Stabilisierung         | [#90](https://github.com/LittleDavide/Endfield-Werkbank/issues/90) mit #92 bis #97 | Befunde aus A08 behoben, Dokumente angeglichen, Gesamtprüfung durch Codex mit neuer Referenz.                                                        |
| B · Werkzeuge          | Node.js, pnpm, Turborepo, Vitest, Container und CI                                 | Frischer Clone startet ohne Bun auf dem neuen Standardweg. Alle benötigten bisherigen Tests haben einen überprüften Nachfolger.                      |
| C · Katalog            | Gemeinsame versionierte Verträge und Ladewege                                      | Dritte synthetische Region in CLI, Offline-Web und lokaler API ohne neuen Regions-Sonderfall.                                                        |
| D · Redaktion          | Lokales PostgreSQL, Drizzle, NestJS und Pflegeansicht für ein Rezept               | Bestand in leerer Datenbank aufbauen, exportieren und mit gleichen fachlichen Ergebnissen erneut importieren.                                        |
| E · Patchablauf        | Entwurf, Quellen, Konflikte, Auswahl, Bestätigung und Export                       | Eine Änderung bis zum zweiten Clone verfolgen. Veraltete Bestätigung abweisen und fehlgeschlagenen Export wiederholen.                               |
| F · Auslieferung       | Paket, Start, Sicherung, Update und Rückkehr                                       | Neuinstallation und Update offline ohne Pflegezugang. Vorhandenen Plan und letzten funktionierenden Katalog wieder öffnen.                           |
| G · Factory und Wissen | Einheitliche Grenzen, Sitzungen, Rezeptbaum und Generatorvorschau                  | Dasselbe ungültige Layout überall erkennen. Ein Ziel aus dem Wissen übernehmen, simulieren, bestätigen und rückgängig machen.                        |
| H · Builds und Teams   | Ausrüstung, bedingter Skill, zeitabhängige Teamwirkung                             | Einzel- und Teamfall unter gleichen Bedingungen vergleichen. Unbekannte Mechaniken sichtbar lassen.                                                  |
| I · News               | Optionale Quellen und lokaler Lesestand                                            | Ausfall des Feeds beeinträchtigt keine andere Funktion.                                                                                              |

## Phase B im Voraus geplant

**Die GitHub-Aufträge sind angelegt, aber nicht zur Umsetzung freigegeben** ([#91](https://github.com/LittleDavide/Endfield-Werkbank/issues/91) mit #98 bis #108). Beginn erst nach A14 und Davides ausdrücklicher Freigabe. Vor Umsetzung Versionen, Übergang der CLI-Aufrufe und Zielbranch im Hauptissue klären. Der Umbau verändert weder Spielwerte noch Planformat, Generatorlogik oder Katalogspeicher.

### B01 · Vergleich vor dem Wechsel (#98)

- Nach A14 den Referenzcommit, Umgebungen und alle notwendigen Befehle aus [package.json](../../package.json), [CI](../../.github/workflows/ci.yml), [Release](../../.github/workflows/release.yml) und den Phase-A-Tests erfassen.
- Für jeden Test Eingang, beobachtbares Ergebnis, Runner und geplanten Nachfolger angeben. Auch transitive Aufrufe, Negativfälle, Browser und Compose erfassen. Bekannte Abweichungen separat verlinken.
- Abnahme durch Gegenprobe im bisherigen Setup. Ein fehlender Test bleibt sichtbar, auch wenn ein Sammelbefehl grün ist.
- Ergebnis: [Referenzstand und Migrationsmatrix](phase-b/B01-baseline.md) mit den [Referenzfällen einzeln](phase-b/B01-reference-cases.md).

### B02 · Node- und Workspace-Grundlage (B02a #99, B02b #100)

- Nach B01 die gewählten Versionen fixieren. Für reale Pakete die Workspace-Grenzen und Turbo-Aufgaben für Tests, Typprüfung und Builds definieren. Ein eindeutig dokumentierter Installationsweg je Zwischenstand.
- Kalte Installation mit eingefrorener Lockdatei prüfen, danach erneuten Lauf und Änderungen an Datenpaketen testen. Eine veraltete Lockdatei muss scheitern. Kein Cache darf reale Integrationsprüfungen oder Publikationsschritte überspringen.
- Bisherigen Standardweg bis zum belegten Ersatz erhalten. Keine leeren Pakete oder fachlichen Verschiebungen.

### B03 · CLI und Wuling-Prüfungen (B03a #101, B03b #102)

- Nach B02 die Aufrufe in `scripts/factory-proposal*`, `scripts/wuling-calculator-acceptance*` und `packages/engine/sim/calculator.test.ts` untersuchen. Die Nachweise aus A03 wiederverwenden. Bun-spezifische Argumente und Testimporte gezielt ablösen.
- Datei und Standardeingabe, ungültiges JSON, Exitcode, stdout und stderr mit der Referenz vergleichen. Gültige Ausgabe muss maschinenlesbar bleiben. Beide Testsuiten im tatsächlichen Runner nachweisen.

### B04 · Katalogbetrieb und Browserstart (B04a #103, B04b #104)

- Nach B02 unabhängig von B03 die Kindprozesse unter `apps/api/acceptance*`, `apps/api/operator/`, Hinweise unter `apps/api/import/`, `config/playwright.config.ts` und `e2e/catalog.spec.ts` prüfen. Pro eigenständig prüfbarer Änderung bei Bedarf ein Teilissue bilden.
- Testkatalog isoliert einlesen, ungültige Freigabe abweisen, Katalog-Build starten und den Offline-Fall ohne API wiederholen. Keine Originalquellen überschreiben oder echte Freigabe auslösen.

### B05 · Container (#105)

- Nach B03 und B04 die Bau- und Laufzeitstufen im [Dockerfile](../../Dockerfile) sowie die Pfade unter [Compose](../../compose.yaml) prüfen. Aufgelöste Workspace-Abhängigkeiten müssen im Laufzeitabbild verfügbar bleiben.
- Leeren Start, Neustart und Upgrade in isolierten Testvolumes prüfen. Kataloginhalt und persistente Daten vergleichen. Kein Zugriff auf persönliche Volumes.

### B06 · Standardweg und CI umstellen (B06a #106, B06b #107)

- Nach B05 die B01-Matrix mit CI und Release-Aufrufen abgleichen. Lockdatei, Paketmanager, Dependabot, README und Entwicklungsanleitung konsistent umstellen. Den alten Weg nur entfernen, wenn jede notwendige Prüfung ersetzt ist.
- Auf einem frischen Clone ohne Bun Installation, Typprüfung, Lint, Formatierung, Unit-, CLI- und Browserprüfungen sowie Paketbau nachweisen. Dokumentations-, Draft-, kosmetische und reguläre PRs sowie Compose, manuellen Lauf und Release-Entwurf getrennt überprüfen. Keinen Release veröffentlichen.

### B07 · Gesamtprüfung (#108)

Codex vergleicht den integrierten Commit mit B01 und den Referenzen aus A. Abweichungen mit Schwere, Reproduktion und offenem Entscheid erfassen. Davide entscheidet über C. Die in A05 belegte Wuling-Abweichung ist durch #95 behoben. Die Abweichung bei Bändern ausserhalb des AIC-Kerns ist [offen](DECISIONS.md#vorschläge-und-offene-entscheidungen) und muss vor verbindlichen Generatorergebnissen geklärt sein.
