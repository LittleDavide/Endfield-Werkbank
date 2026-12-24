# Projektstand und Einstieg

**Stabilisierung vor Phase B · [#90](https://github.com/LittleDavide/Endfield-Werkbank/issues/90).** Phase A ist integriert. Phase B ([#91](https://github.com/LittleDavide/Endfield-Werkbank/issues/91)) ist geplant und **nicht freigegeben**. Prüfe vor einer Zuweisung, ob bereits ein Branch, lokaler Auftrag oder PR in Bearbeitung ist.

## Was beim Wechsel des Agenten zählt

- Die [Vision](VISION.md) beschreibt das Produkt. [Architektur](ARCHITECTURE.md) und [Entscheidungen](DECISIONS.md) trennen feste Vorgaben von offenen Fragen.
- Die [Roadmap](ROADMAP.md) nennt die Abnahme je Phase. Für neue Aufgaben gelten die [Issue-Regeln](ISSUE-GUIDELINES.md). Bei Vertretung zuerst die [Übergabe](HANDOVER.md) lesen.
- Der letzte dokumentierte Abgleich erfolgte am 24.12.2026 auf [a511ee9](https://github.com/LittleDavide/Endfield-Werkbank/tree/a511ee9938a7ce0cae4c0d10aba9cfddc4396ae0). Prüfe [Issues](https://github.com/LittleDavide/Endfield-Werkbank/issues?q=is%3Aissue) und [PRs](https://github.com/LittleDavide/Endfield-Werkbank/pulls?q=is%3Apr) einschliesslich geschlossener Einträge erneut. Bei Abweichungen zählt der belegte aktuelle Stand.
- Alle Teil-PRs von A01 bis A12 gingen direkt nach `main`. Basis und Referenzcommit für Phase B sind noch nicht bestätigt.

## Integriert

Der CI-Lauf ist jeweils der Push-Lauf auf `main` nach dem Merge. Bis einschliesslich A06 lief beim Push noch ein verkürzter Umfang.

| Auftrag                                                                                         | PR                                                                | Commit auf `main` | CI auf `main`                                                                                        |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------- |
| [A01 · #73](https://github.com/LittleDavide/Endfield-Werkbank/issues/73) Importgrenzen          | [81](https://github.com/LittleDavide/Endfield-Werkbank/pull/81)   | `36cf5c8`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51345390748)                   |
| [A02 · #74](https://github.com/LittleDavide/Endfield-Werkbank/issues/74) Katalogvergleich       | [82](https://github.com/LittleDavide/Endfield-Werkbank/pull/82)   | `9a8528b`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51366558248)                   |
| [A03 · #75](https://github.com/LittleDavide/Endfield-Werkbank/issues/75) CLI-Vertrag            | [83](https://github.com/LittleDavide/Endfield-Werkbank/pull/83)   | `1f5ed6f`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51400864089)                   |
| [A04 · #76](https://github.com/LittleDavide/Endfield-Werkbank/issues/76) Altplan                | [84](https://github.com/LittleDavide/Endfield-Werkbank/pull/84)   | `4548c69`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51406885921)                   |
| [A05 · #77](https://github.com/LittleDavide/Endfield-Werkbank/issues/77) Baugrenzen-Nachweis    | [85](https://github.com/LittleDavide/Endfield-Werkbank/pull/85)   | `7b900c6`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51411228808)                   |
| [A06 · #78](https://github.com/LittleDavide/Endfield-Werkbank/issues/78) Offline-Start          | [86](https://github.com/LittleDavide/Endfield-Werkbank/pull/86)   | `3b40030`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51424304397)                   |
| [A07 · #79](https://github.com/LittleDavide/Endfield-Werkbank/issues/79) Referenzen in CI       | [88](https://github.com/LittleDavide/Endfield-Werkbank/pull/88)   | `eeaa330`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51443343439)                   |
| [A09 · #92](https://github.com/LittleDavide/Endfield-Werkbank/issues/92) Windows-Operatorfehler | [109](https://github.com/LittleDavide/Endfield-Werkbank/pull/109) | `e723630`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51546176578)                   |
| [A10 · #93](https://github.com/LittleDavide/Endfield-Werkbank/issues/93) Hosted-Testpfad        | [110](https://github.com/LittleDavide/Endfield-Werkbank/pull/110) | `5e4ebce`         | [rot](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51550202355), ein Chromium-Test |
| [A11 · #94](https://github.com/LittleDavide/Endfield-Werkbank/issues/94) Testlaufzeiten         | [111](https://github.com/LittleDavide/Endfield-Werkbank/pull/111) | `ffa1c14`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51566219531)                   |
| [A12 · #95](https://github.com/LittleDavide/Endfield-Werkbank/issues/95) Gemeinsame Baugrenzen  | [112](https://github.com/LittleDavide/Endfield-Werkbank/pull/112) | `a511ee9`         | [grün](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51602951384)                   |

[A08 · #80](https://github.com/LittleDavide/Endfield-Werkbank/issues/80) ist kein PR: Codex hat `eeaa330` geprüft, Urteil «Änderungen erforderlich» vor dem Werkzeugwechsel. #72 und #80 bleiben offen.

## Offene Aufträge

| Auftrag                                                                              | Inhalt                                                                                | Voraussetzung                          |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------- |
| [A13 · #96](https://github.com/LittleDavide/Endfield-Werkbank/issues/96)             | Dokumente an den integrierten Stand angleichen. Integration am zugehörigen PR prüfen. | A09 bis A12                            |
| [A14 · #97](https://github.com/LittleDavide/Endfield-Werkbank/issues/97)             | Gesamtprüfung durch Codex und Entscheidungsvorlage B                                  | A09 bis A13 integriert                 |
| [B · #91](https://github.com/LittleDavide/Endfield-Werkbank/issues/91), #98 bis #108 | Werkzeugwechsel                                                                       | A14 und Davides ausdrückliche Freigabe |

## Verbleibende Risiken

- **Bänder ausserhalb des AIC-Kerns.** Der Editor beanstandet sie, Simulation und Vorschlagsrechner übernehmen sie. Im Jincao-Referenzplan betrifft das 137 von 281 Entitäten ([PR 112](https://github.com/LittleDavide/Endfield-Werkbank/pull/112)). Dafür gab es am 24.12.2026 noch kein Issue.
- **Nicht im Spiel belegt.** Die Reihenfolge bei Überbelegung und die zulässigen Bauten im Anbaugebiet sind Planungsregeln ([Wuling](../WULING_PARITY.md#vom-modeler-erzwungene-baulimits)).
- **Reparatur.** Undo bringt einen entfernten ungültigen Eintrag nicht zurück.
- **Instabile Tests.** `apps/api/hosted.test.ts` brach lokal vereinzelt mit `fetch failed` oder `ECONNRESET` ab ([PR 111](https://github.com/LittleDavide/Endfield-Werkbank/pull/111), [PR 112](https://github.com/LittleDavide/Endfield-Werkbank/pull/112)). Der rote Push-Lauf auf `5e4ebce` scheiterte in `e2e/placement.spec.ts` mit «Planner test interface is unavailable». Die späteren Läufe waren grün, die Ursache ist nicht untersucht.
- **Laufzeiten und Pfade.** Sehr langsame Umgebungen überschreiten die Testzeitlimits, sehr tiefe Windows-Pfade scheitern an `workerd` ([Entwicklung](../DEVELOPMENT.md#bekannte-grenzen-der-prüfungen)).
- **Hosted-Modus.** `bun run e2e:hosted` läuft nicht in der CI. Zum A10-Stand bestand er unter Linux 2/2, beim Autor mit Node 26 und in Dots unabhängiger Prüfung mit Node 24.24.0 und per Override gewähltem Chromium 158 ([PR 110](https://github.com/LittleDavide/Endfield-Werkbank/pull/110#pullrequestreview-6493738203)).

## Pflege

Beim Wechsel von Phase, Basis oder Blocker diesen Stand mit Beleg im zugehörigen Dokumentationsdiff aktualisieren. Laufende Einzelheiten stehen im Hauptissue und den verlinkten PRs. Dot hält Änderungen dort im Rahmen seines Auftrags fest und gibt nötige Dateianpassungen an Codex weiter. Vor einer neuen Phase prüft Codex den Abgleich mit dem Repository.
