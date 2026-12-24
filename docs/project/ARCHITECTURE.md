# Architektur und Datenfluss

## Heute lauffähig

Der Factory Planner ist die Referenz. [package.json](../../package.json) definiert Bun 1.3.14, Vitest, Playwright und Vite. Die [CI](../../.github/workflows/ci.yml) verwendet auch Node 24. Die vorhandenen [Entwicklungswege](../DEVELOPMENT.md) und die [Spezifikation](../SPEC.md) mit dem tatsächlichen Code abgleichen.

- Die Web-App nutzt `apps/web/editor/`, `ui/`, `render/`, `workers/` und `storage/`. Die Engine liegt in `packages/engine/`. Die regionalen Baulimits wählt die Engine in `packages/engine/domain/buildLimits.ts` gemeinsam für Editor, Simulation und Vorschlagsrechner (#95). Die Kerngrenze für Bänder und Bandgeräte setzt nur der Editor durch, die [Entscheidung](DECISIONS.md#vorschläge-und-offene-entscheidungen) ist offen.
- Die [JSON-CLI](../../scripts/factory-proposal.ts) erstellt Vorschläge. Webanalyse und CLI haben unterschiedliche Einstiegspunkte. Die öffentliche JSON-Hülle und das Planformat jeweils separat absichern.
- Lokale Datenpakete, der D1-Katalog in `apps/api/`, das Offline-Paket und der Compose-Start sind bestehende Wege. Bis zum geprüften Ersatz funktionsfähig halten. Keine automatische Migration beim Lesen dieser Anleitung.

## Ziel nach v0.2

Modularer TypeScript-Monolith mit Node.js, pnpm Workspaces und Turborepo. Die Tabelle beschreibt Verantwortlichkeiten. Neue Pakete entstehen erst mit dem ersten realen Anwendungsfall.

| Bereich   | Erlaubte Zusammenarbeit                                                                                               | Grenze                                                                              |
| --------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Katalog   | Zod-Verträge, validierte Daten, Indizes, versionierte Abfragen                                                        | Keine UI, SQL-Verbindung oder Spielsimulation in reinen Abfragen                    |
| Factory   | Katalog, Bauprüfung, Planoperationen, Simulation und Analyse                                                          | Kein DOM, React, PixiJS oder Zugriff auf Apps                                       |
| Generator | Öffentliche Factory-Funktionen und Katalogabfragen                                                                    | Keine zweite Baulogik, keine direkte Mutation des Editors                           |
| Kampf     | Katalogdaten, Ereignisse, Effekte und Schadensrechnung für Builds und Teams                                           | Keine UI-Formeln oder Factory-Importe                                               |
| Sitzungen | Öffentliche Fachfunktionen und Speicherverträge                                                                       | Keine Bindung an konkrete Browserablagen, Worker oder Renderer                      |
| Web       | React, Vite, Tailwind CSS, Design Tokens, PixiJS, Zustand und Immer                                                   | Navigation und Adapter vermitteln zwischen Modulen. Kein Zugriff auf fremde Interna |
| Redaktion | Lokale NestJS-API mit Fastify, REST und OpenAPI, Drizzle und PostgreSQL. TanStack Query für versionierte API-Abfragen | Kein redaktioneller Schreibzugang im Spielerpaket                                   |

Keine zyklischen Importe. Für jede Fachregel gibt es eine verantwortliche Implementierung. Wissen übergibt etwa Item-ID, Menge und Katalogstand an eine Factory-Sitzung. Diese prüft Kompatibilität und öffnet eine Vorschau. Ein Abbruch erhält Plan, Kamera, Auswahl und Historie.

**Generator.** Ziel und begrenzte Zuflüsse normalisieren, Rezeptketten und Alternativen ermitteln, Maschinen dimensionieren, Layout und Leitungen suchen, Bauprüfung und Simulation ausführen. Varianten anhand der erfüllten Ziele vergleichen. Vorratsverbrauch und stationären Durchsatz getrennt ausweisen. Ein Suchabbruch beweist keine Unmöglichkeit.

**Kampf.** Ein gemeinsamer Zeitablauf verarbeitet Auslöser, Bedingungen, Reihenfolge, Ziel, Stärke, Dauer, Stapel und Abklingzeiten. Einzel- und Teamrechnung verwenden dieselben Effekte. Unbelegte Mechaniken kennzeichnen und davon abhängige exakte Schadensangaben zurückhalten.

## Wo Daten liegen sollen

- **Redaktion.** Relationen, Quellenrevisionen, Vorschläge, Konflikte und Freigaben gehören in die lokale PostgreSQL-Datenbank. So kann Davide zusammenhängende Änderungen atomar prüfen und speichern.
- **Spielbetrieb.** Ein reproduzierbares, unveränderliches Paket enthält den bestätigten Katalog und zulässige Medien. Das ermöglicht einen einfachen Offline-Start. Stabile IDs, Einheiten und Beziehungen modellieren Regionen, Standorte, Maschinen, Ports, Rezepte, Events, Charaktere und Effekte. Keine patchabhängigen Sonderfälle im Code.
- **Private Dokumente.** Pläne, Builds, Teams und Einstellungen bleiben lokal, zunächst vorzugsweise hinter dem bestehenden IndexedDB-Vertrag. Eine neue Installation darf sie nicht ersetzen. Vor Profil-, Port- oder Formatwechsel gesondert exportieren und als Kopie wieder öffnen. Persönliche Sicherungen bleiben ausserhalb des Repos.

Spielpatch, Katalogrevision, Datenformat, Rechenstand und Dokumentrevision unabhängig festhalten. Korrekturen im selben Spielpatch erzeugen eine neue Katalogrevision. Ein altes Dokument behält seine Referenzen. Unterschiede vor einem Wechsel zeigen.

## Geplanter Patch- und Updateweg

1. Freigegebene Quelle und Revision gegen den letzten bestätigten Stand vergleichen. Pro Vorschlag ID, Fundstelle, vorherigen und neuen Wert, Einheit und abhängige Einträge beilegen. Fehlende Einträge nie automatisch löschen. Manuelle Korrekturen erhalten.
2. Im Review-Tool abhängige Änderungen, Konflikte und unbekannte Mechaniken zeigen. Nur Davide bestätigt eine geprüfte Auswahl. Bei veränderter Basis, Auswahl oder Quelle die Vorschau erneuern.
3. Basis erneut vergleichen. Revision, Freigabe, aktiven Verweis und Exportauftrag in einer Transaktion schreiben. Eine wiederholte Bestätigung derselben Freigabe erzeugt keine zweite Revision.
4. Bestätigten Stand stabil sortiert exportieren und in leerer Umgebung zurücklesen. Daten, Beziehungen, Prüfsummen und Referenzergebnisse vergleichen. Bei Exportfehler denselben Stand erneut exportieren. Keine privaten Notizen, Datenbankdumps oder Zugangsdaten ausliefern.
5. Davide kontrolliert den Git-Diff und die Veröffentlichung. Frischen Clone und Update mit vorhandenem Plan testen. Bei Fehlern den letzten kompatiblen Stand erhalten. Historische Daten und veröffentlichte Versionen nicht überschreiben.

Der erste Umstieg nutzt die vorhandenen freigegebenen Pakete. Abweichende lokale D1-Daten separat sichern und vergleichen. Änderungen an Formaten, Speicherung und Fachverhalten getrennt abnehmen.
