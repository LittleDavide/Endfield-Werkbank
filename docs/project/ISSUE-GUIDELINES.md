# Aufgaben für Claude und Reviews vorbereiten

Ein Teilissue muss ohne Chatverlauf verständlich sein. Als Beispiel dient [#73](https://github.com/LittleDavide/Endfield-Werkbank/issues/73). Ein Hauptissue wie [#72](https://github.com/LittleDavide/Endfield-Werkbank/issues/72) führt Ziel, Referenz, Integrationsbasis, Reihenfolge, verlinkte Teilaufgaben, offene Entscheidungen und Abnahme der ganzen Phase.

## Vor dem Anlegen

1. Prüfe Auftrag, freigegebene Phase, [Entscheidungen](DECISIONS.md) und den aktuellen Integrationsstand. Bei Dot gelten die [Grenzen der Vertretung](HANDOVER.md).
2. Suche offene und geschlossene Issues sowie PRs nach Kennung, Verhalten und betroffenen Pfaden. Eine frühere Schliessung belegt keine Behebung. Wenn der Auftrag bereits abgedeckt ist, verlinke den Stand und vermeide ein Duplikat.
3. Trenne Referenztest, Fehlerbehebung, Werkzeugwechsel und Datenmigration. Wähle den kleinsten Umfang mit eigenem überprüfbarem Ergebnis. Ordne jeder Regel ihre zuständige Implementierung zu.
4. Vergib eine freie Kennung nach dem Muster `V2-A01`. Nummern bleiben stabil. Davide erstellt den Branch direkt im Teilissue. Übernimm den verknüpften Branch gemäss [CLAUDE.md](../../CLAUDE.md) und gib keinen Namen vor. Prüfe bei folgenden Phasen vorab, welche Titel die Review-Automation erfasst.

## Kopiervorlage für ein Teilissue

```markdown
# V2-<Phase><Nummer> · <prüfbares Ergebnis>

Hauptissue #<Nummer> · Rolle <Claude oder Codex> · Voraussetzung <Vorgänger und Nachweis>
Basis <Branch und Referenzcommit oder offene Basisfrage>
Aufgabenbranch <von Davide im Issue verknüpft oder noch offen> · PR-Titel <Kennung English title>

## Auftrag

<Beobachtetes Verhalten mit Beleg. Gewünschtes Ergebnis. Reproduzierbarer Fall.>

## Einstieg und Grenzen

<Reale Dateien, öffentliche Funktionen, Datenvertrag und passende Tests.>
<Was ausdrücklich unverändert bleibt.>

## Vorgehen

1. <Ausgangszustand und Vergleich festhalten.>
2. <Eine begrenzte Änderung am zuständigen Ort.>
3. <Ergebnis mit dem vorhandenen Testweg nachweisen.>

## Abnahme

- [ ] <Gültige Eingabe, Aktion und erwartetes Ergebnis.>
- [ ] <Grenzfall oder Verstoss und beobachtbares Fehlersignal.>
- [ ] <Welche Regression ausgeschlossen und wie sie geprüft wird.>

## Prüfungen

<Tatsächliche Befehle mit Pfad, Voraussetzung, erwarteter Ausgabe und offenen CI-Nachweisen.>

## Fragen an Davide

<Frage, Optionen, Empfehlung und blockierter Schritt oder keine offene Entscheidung.>

## Übergabe

<Ergebnis je Kriterium, geänderte Dateien, Commit-IDs, ausgeführte Prüfungen und Restpunkte.>
```

## Veröffentlichen und pflegen

- Platzhalter auflösen. Befehle aus der aktuellen Projektkonfiguration prüfen. Fehlende Voraussetzungen ausdrücklich markieren. Bei einer noch offenen Fachfrage nur den unabhängigen Umfang als startbar ausweisen.
- Für Claude den [aktuellen GitHub-Ablauf auf main](https://github.com/LittleDavide/Endfield-Werkbank/blob/main/CLAUDE.md) verlinken. Claude betreut den PR und antwortet auf Reviewbefunde auf Englisch. Nur Davide mergt. PR-Titel mit der Kennung beginnen. Bei PRs auf den Standardbranch nur das Teilissue mit `Closes` verknüpfen. Das Hauptissue immer mit `Refs` referenzieren.
- Nach dem Anlegen das Teilissue mit seiner echten Nummer im Hauptissue verlinken und den Rückverweis prüfen. Nach einem unklaren Schreibresultat zuerst erneut suchen. Eine fehlende Rückverlinkung am vorhandenen Eintrag korrigieren.
- Bei Updates vor dem Schreiben neu laden. Antworten, fremde Inhalte und manuelle Häkchen erhalten. Umfang nicht still erweitern. Neue Fragen direkt im zugehörigen Teilissue bündeln. Beim integrierten Ergebnis PR, Zielbranch und Commit belegen. Offene Reviews oder unvollständige CI sichtbar lassen.
- Gesamtprüfung als eigenes Codex-Issue führen. Dafür die Vorlage auf Befunde und Nachweise zuschneiden. Ein Gesamt-Review braucht keinen Implementierungsbranch.
