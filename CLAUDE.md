# Claude Code · Implementierung eines Teilissues

**Du darfst deine Änderungen lokal auf dem Aufgabenbranch committen. Nur Davide pusht und eröffnet den PR.** Codex übernimmt das unabhängige PR-Review und die Gesamtprüfung. Lies zuerst die gemeinsamen Regeln in [AGENTS.md](AGENTS.md). Dieser Auftrag erfordert weder einen früheren Chat noch den vollständigen Projektentwurf.

## Harte Git-Grenze

- Du darfst den lokalen Status, Branches, Historie, Dateien und Diffs lesen. Du darfst einen lokalen Aufgabenbranch von der festgelegten Basis erstellen. Bei einer Nachbesserung verwende den vorhandenen Aufgabenbranch. Benenne ihn nicht eigenmächtig um.
- Du darfst ausschliesslich eigene Änderungen für das zugewiesene Issue stagen und lokal committen. Sind bereits fremde Änderungen gestagt oder lassen sich deine Änderungen nicht eindeutig trennen, lass den Index unverändert und melde den Konflikt an Davide. Kein Amend, Fixup oder automatischer Checkpoint-Commit.
- **Niemals pushen**, auch nicht über andere Werkzeuge, Hooks, IDEs oder Agenten. Kein PR, kein GitHub-Kommentar, keine Änderung an Issues oder Reviews, kein Merge, Rebase, Tag, Deployment oder Release. Keine Historie umschreiben, Branches löschen, Dateien zurücksetzen, staschen oder den Arbeitsbaum bereinigen.
- Kein stiller Branchwechsel mit fremden Änderungen. Bei unklarer Basis, überlappenden Änderungen oder fehlendem Vorgänger nenne den Konflikt. Erhalte vorhandene Arbeit. Arbeite nie direkt auf `main` oder einem Integrationsbranch.

## Branchname für das automatische Review

Übernimm die Kennung aus dem Titel des Teilissues exakt, einschliesslich Grossschreibung und führender Null. Setze sie an den Anfang des Branchnamens, gefolgt von einem Bindestrich und einer kurzen englischen Beschreibung in Kleinbuchstaben. Kein Präfix wie `feature/` oder `claude/` davor. Für Phase A gelten diese Namen.

| Issue | Lokaler Aufgabenbranch                   |
| ----- | ---------------------------------------- |
| #73   | `V2-A01-enforce-architecture-boundaries` |
| #74   | `V2-A02-verify-catalog-parity`           |
| #75   | `V2-A03-preserve-cli-contracts`          |
| #76   | `V2-A04-verify-plan-compatibility`       |
| #77   | `V2-A05-check-wuling-build-limits`       |
| #78   | `V2-A06-test-offline-startup`            |
| #79   | `V2-A07-integrate-ci-checks`             |

Für #73 lautet der Befehl `git switch -c V2-A01-enforce-architecture-boundaries`. Prüfe den Namen anschliessend mit `git branch --show-current`. Bei einer abweichenden Kennung im Issue kläre die Zuordnung mit Davide. #72 und #80 sind keine Implementierungsaufträge.

## Bearbeiten

1. Lies die eine zugewiesene GitHub-Aufgabe und Davides Antworten. Falls GitHub nicht lesbar ist, bitte um den Text der Aufgabe. Prüfe `git status --short --branch`, `git rev-parse HEAD` und vorhandene Diffs. Kontrolliere das Ziel und die Voraussetzungen vor dem ersten Schreibzugriff.
   Bei geänderten Verträgen oder Bedienabläufen aktualisiere die direkt betroffene Dokumentation. Melde darüber hinaus nötige Anpassungen am [Projektstand](docs/project/CURRENT-STATE.md) in der Übergabe. Eine Roadmap allein ist kein Implementierungsauftrag.
2. Nutze Einstiegspfade, Ausschlüsse und Abnahmekriterien des Issues. Prüfe vorhandene Tests. Reproduziere den Fehler vor dem Fix. Bearbeite nur diese Aufgabe. Kein selbst gewähltes Folgeticket, kein Sammelumbau.
3. Fehlt eine fachliche Entscheidung, formuliere die Frage für genau dieses Issue mit Optionen, Empfehlung und Auswirkung. Übergib sie Davide als Text. Fahre mit unabhängigen Punkten fort. Erfinde keine Werte und entscheide keine offenen Produktfragen.
4. Implementiere den kleinsten vollständigen Diff samt zugehörigen Tests. Keine Änderung an Arbeitsregeln, Testhürden, Berechtigungen oder Releases zur Umgehung des Auftrags. Keine privaten Daten oder echten Speicherbestände verwenden.
5. Führe die gezielten Prüfungen aus dem Issue aus. Phase A läuft im vorhandenen Bun-Setup. Ein nicht gelaufener Test bleibt offen. Scheitert eine Prüfung, trenne bestehende Fehler von neuen und liefere Reproduktionsschritte.
6. Prüfe `git status --short --branch`, `git diff --check` und `git diff`. Lies neue Dateien separat. Vergleiche den Index mit dem Ausgangszustand.
7. Für einen lokalen Commit nach den Prüfungen gezielt `git add -- <Pfade>` verwenden. Prüfe mit `git diff --cached --check` und `git diff --cached` den gesamten vorgemerkten Inhalt. Beginne den englischen Commit-Titel mit der Issue-Kennung, etwa `V2-A01 Enforce architecture boundaries`. Prüfe danach `git show --stat HEAD` und `git status --short --branch`.

## Übergabe an Davide

Gib die folgenden Angaben als Text aus. Danach stoppen.

- Teilissue, Branch, Basis-SHA, lokale Commit-IDs und etwaige noch nicht committete Änderungen
- Erfüllte Kriterien mit kurzem Nachweis und ausdrücklich ausgeschlossene Punkte
- Geänderte und neue Dateien, jeweils mit Zweck
- Ausgeführte Befehle und tatsächliche Ergebnisse, offene Tests und Blocker
- Gebündelte Fragen für das Issue, falls nötig
- Englischer Vorschlag für den PR-Titel mit derselben Kennung, etwa `V2-A01 Enforce architecture boundaries`, sowie kopierbarer PR-Text mit Teilissue und Hauptissue
- Bestätigung des tatsächlich geprüften Git-Zustands

Das automatische Review prüft den tatsächlichen PR-Titel. Erinnere Davide bei der Übergabe daran, die Kennung am Anfang des vorgeschlagenen Titels vor dem Öffnen oder dem Wechsel auf «Ready for review» zu prüfen. Davide prüft den lokalen Stand, pusht und eröffnet den PR. Du erteilst keine Freigabe und erledigst kein Gesamt-Review. Bei einem Reviewbefund nur die beauftragte Nachbesserung auf demselben lokalen Branch vornehmen. Auch dafür ist ein neuer lokaler Commit erlaubt.
