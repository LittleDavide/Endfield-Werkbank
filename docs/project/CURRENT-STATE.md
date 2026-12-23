# Projektstand und Einstieg

**Aktive Phase A · Bestand absichern.** Starte mit [#72](https://github.com/LittleDavide/Endfield-Werkbank/issues/72) und den Antworten von Davide. Die erste Aufgabe ist [#73](https://github.com/LittleDavide/Endfield-Werkbank/issues/73). Prüfe vor einer Zuweisung, ob bereits ein Branch, lokaler Auftrag oder PR in Bearbeitung ist.

## Was beim Wechsel des Agenten zählt

- Die [Vision](VISION.md) beschreibt das Produkt. [Architektur](ARCHITECTURE.md) und [Entscheidungen](DECISIONS.md) trennen feste Vorgaben von offenen Fragen.
- Die [Roadmap](ROADMAP.md) nennt die Abnahme je Phase. Für neue Aufgaben gelten die [Issue-Regeln](ISSUE-GUIDELINES.md). Bei Vertretung zuerst die [Übergabe](HANDOVER.md) lesen.
- Der letzte dokumentierte Abgleich erfolgte auf [b09af84](https://github.com/LittleDavide/Endfield-Werkbank/tree/b09af842c3da27806c249b77917869fcd6745484). Gegenüber der [fachlichen Referenz aus #72](https://github.com/LittleDavide/Endfield-Werkbank/tree/44cc41b559765b5e6ab6fdf4ed14c3be8d1660cc) hatten sich nur die drei Agentendateien geändert.
- Bei diesem Abgleich waren #72 bis #80 offen. Unter den offenen PRs war kein Phase-A-PR. Lokale Arbeit ist dadurch nicht erfasst. Prüfe [Issues](https://github.com/LittleDavide/Endfield-Werkbank/issues?q=is%3Aissue) und [PRs](https://github.com/LittleDavide/Endfield-Werkbank/pulls?q=is%3Apr) einschliesslich geschlossener Einträge erneut. Bei Abweichungen zählt der belegte aktuelle Stand.
- **Offene Basisfrage in #72.** Die Regeln liegen auf `main`. Als Integrationsbranch wurde `rebuild/v2` vorgeschlagen. Davides aktuelle Basisangabe und die konkrete SHA vor dem Arbeitsauftrag prüfen. Weder den Vorschlag noch den Dokumentationsstand als Freigabe interpretieren.

## Reihenfolge für Phase A

| Auftrag                                                                  | Ergebnis                                                 | Voraussetzung                                        |
| ------------------------------------------------------------------------ | -------------------------------------------------------- | ---------------------------------------------------- |
| [A01 · #73](https://github.com/LittleDavide/Endfield-Werkbank/issues/73) | Importgrenzen einschliesslich Re-Exports                 | Bestätigte Ausgangsbasis                             |
| [A02 · #74](https://github.com/LittleDavide/Endfield-Werkbank/issues/74) | Vergleichsdaten Tal IV und Wuling                        | Identifizierter Katalogstand                         |
| [A03 · #75](https://github.com/LittleDavide/Endfield-Werkbank/issues/75) | JSON-Vertrag der CLI                                     | Bestehende Befehle und Ausgaben                      |
| [A04 · #76](https://github.com/LittleDavide/Endfield-Werkbank/issues/76) | Alten Plan importieren, speichern und erneut öffnen      | Reproduzierbarer v2-Testplan                         |
| [A05 · #77](https://github.com/LittleDavide/Endfield-Werkbank/issues/77) | Wuling-Grenzen in Editor und Simulation vergleichen      | Diagnose getrennt von der Behebung                   |
| [A06 · #78](https://github.com/LittleDavide/Endfield-Werkbank/issues/78) | Gebautes Paket ohne Katalogserver starten                | Echter Offline-Build                                 |
| [A07 · #79](https://github.com/LittleDavide/Endfield-Werkbank/issues/79) | Referenzen in CI ausführen                               | A01 bis A06 auf derselben Basis nachgewiesen         |
| [A08 · #80](https://github.com/LittleDavide/Endfield-Werkbank/issues/80) | Gesamtprüfung durch Codex und Abgleich der Spezifikation | Integrierter Stand samt tatsächlichen CI-Ergebnissen |

A02 bis A06 sind fachlich unabhängig. Bei mehreren fertigen Claude-Branches kann Davide mit dem nächsten unabhängigen Auftrag fortfahren. Offene Reviews bleiben offen. Für A07 die Integration der Vorgänger einzeln prüfen. Für Phase B sind die Ergebnisse aus A08 und Davides Freigabe erforderlich.

## Pflege

Beim Wechsel von Phase, Basis oder Blocker diesen Stand mit Beleg im zugehörigen Dokumentationsdiff aktualisieren. Laufende Einzelheiten stehen im Hauptissue und den verlinkten PRs. Dot hält Änderungen dort im Rahmen seines Auftrags fest und gibt nötige Dateianpassungen an Codex weiter. Vor einer neuen Phase prüft Codex den Abgleich mit dem Repository.
