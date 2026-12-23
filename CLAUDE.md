# Claude Code · Implementierung eines Teilissues

**Du darfst deine Änderungen lokal auf dem Aufgabenbranch committen. Nur Davide pusht und eröffnet den PR.** Codex übernimmt das unabhängige PR-Review und die Gesamtprüfung. Lies zuerst die gemeinsamen Regeln in [AGENTS.md](AGENTS.md). Dieser Auftrag erfordert weder einen früheren Chat noch den vollständigen Projektentwurf.

## Pflicht vor jedem Auftrag und jeder Nachbesserung

1. Prüfe vor dem ersten Datei- oder Branchwechsel mit `git status --short --branch`, `git rev-parse HEAD` und `git remote get-url origin` den Arbeitsstand und das Repository `LittleDavide/Endfield-Werkbank`. Gib keine Zugangsdaten aus.
2. Aktualisiere die Remote-Referenz mit `git fetch origin main`. Vergleiche danach `git rev-parse refs/heads/main` mit `git rev-parse FETCH_HEAD`. Nur identische SHAs belegen, dass das lokale `main` auf dem gerade abgerufenen Stand ist. Ein alter lokaler Verweis auf `origin/main` genügt nicht. Melde beide SHAs und den Befund vor Arbeitsbeginn.
3. Bei fehlgeschlagenem Abruf, fehlendem Branch oder abweichenden SHAs keine neue Arbeit auf diesem Stand beginnen. Melde die Ursache und den nächsten sicheren Schritt. Bei reinem Rückstand kann Davide auf sauberem `main` mit `git pull --ff-only origin main` aktualisieren. Danach den Vergleich wiederholen. Bei eigenen oder divergierenden Commits zuerst mit Davide klären. Kein automatischer Pull, Reset oder Branchwechsel zur Aktualisierung.
4. Lies die aktuellen Regeln mit `git show main:AGENTS.md` und `git show main:CLAUDE.md`, auch wenn der Aufgabenbranch älter ist. Prüfe separat die von Davide bestätigte PR-Basis und ihre SHA. Für neue Branches von `main` verwende den geprüften Stand. Bei Nachbesserungen behalte den Aufgabenbranch und melde fehlende relevante Änderungen der Basis. Ziehe `main` nie in den Aufgabenbranch.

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

Für #73 mit bestätigter Basis `main` lautet der Befehl `git switch -c V2-A01-enforce-architecture-boundaries main`. Prüfe den Namen anschliessend mit `git branch --show-current`. Bei einer abweichenden Kennung im Issue kläre die Zuordnung mit Davide. #72 und #80 sind keine Implementierungsaufträge.

## Bearbeiten

1. Lies die eine zugewiesene GitHub-Aufgabe und Davides Antworten. Falls GitHub nicht lesbar ist, bitte um den Text der Aufgabe. Prüfe vorhandene Diffs. Kontrolliere das Ziel und die Voraussetzungen vor dem ersten Schreibzugriff.
   Bei geänderten Verträgen oder Bedienabläufen aktualisiere die direkt betroffene Dokumentation. Melde darüber hinaus nötige Anpassungen am [Projektstand](docs/project/CURRENT-STATE.md) in der Übergabe. Eine Roadmap allein ist kein Implementierungsauftrag.
2. Nutze Einstiegspfade, Ausschlüsse und Abnahmekriterien des Issues. Prüfe vorhandene Tests. Reproduziere den Fehler vor dem Fix. Bearbeite nur diese Aufgabe. Kein selbst gewähltes Folgeticket, kein Sammelumbau.
3. Fehlt eine fachliche Entscheidung, formuliere die Frage für genau dieses Issue mit Optionen, Empfehlung und Auswirkung. Übergib sie Davide als Text. Fahre mit unabhängigen Punkten fort. Erfinde keine Werte und entscheide keine offenen Produktfragen.
4. Implementiere den kleinsten vollständigen Diff samt zugehörigen Tests. Keine Änderung an Arbeitsregeln, Testhürden, Berechtigungen oder Releases zur Umgehung des Auftrags. Keine privaten Daten oder echten Speicherbestände verwenden.
5. Führe die gezielten Prüfungen aus dem Issue aus. Phase A läuft im vorhandenen Bun-Setup. Ein nicht gelaufener Test bleibt offen. Scheitert eine Prüfung, trenne bestehende Fehler von neuen und liefere Reproduktionsschritte.
6. Prüfe `git status --short --branch`, `git diff --check` und `git diff`. Lies neue Dateien separat. Vergleiche den Index mit dem Ausgangszustand.
7. Für einen lokalen Commit nach den Prüfungen gezielt `git add -- <Pfade>` verwenden. Prüfe mit `git diff --cached --check` und `git diff --cached` den gesamten vorgemerkten Inhalt. Beginne den englischen Commit-Titel mit der Issue-Kennung, etwa `V2-A01 Enforce architecture boundaries`. Prüfe danach `git show --stat HEAD` und `git status --short --branch`.

## Vollständiger PR-Bericht für Davide

Halte während der Arbeit alle aufgabenrelevanten Befunde fest. **Was du Davide im Chat als fehlend, unklar, abweichend oder ungeprüft meldest, muss auch im kopierbaren PR-Text stehen.** Das gilt auch für erfolglose Suchen, später gelöste Probleme und verwendete Ersatzwege. Beschreibe nur den tatsächlich geprüften Umfang. Entferne Secrets, private Daten und lokale Benutzerpfade.

Vergleiche vor der Übergabe den gesamten Aufgabenbranch mit der bestätigten Basis, etwa mit `git log --oneline <Basis-SHA>..HEAD` und `git diff <Basis-SHA>...HEAD`. Prüfe zusätzlich den Arbeitsbaum. Gleiche den Bericht mit jedem Issue-Kriterium, den Testergebnissen und den bisherigen Chat-Hinweisen ab. Nach Nachbesserungen den vollständigen Bericht für den neuen Stand erneut ausgeben.

Liefere zuerst den **englischen PR-Titel** mit der exakten Issue-Kennung am Anfang, etwa `V2-A01 Enforce architecture boundaries`. Danach folgt **ein einziger kopierbarer Markdown-Block** mit dem gesamten deutschen PR-Text gemäss Vorlage. Fülle jeden Abschnitt aus. Ersetze alle Platzhalter, schreibe bei leeren Rubriken «Keine» und bei fehlender Prüfung «Nicht geprüft» mit Grund. Bei einem Abbruch den Stand als blockiert kennzeichnen. Keine Empfehlung zur PR-Eröffnung bei offenen oder fehlgeschlagenen Pflichtprüfungen.

```markdown
## Ziel und Stand

- Teilissue #<Nummer> · Hauptissue #<Nummer>
- <Ziel, Ergebnis und noch blockierter Umfang>
- Main-Abgleich vor Beginn · <lokale SHA, abgerufene SHA, Befund>
- PR-Basis <Branch und SHA> · Aufgabenbranch <Name> · Head <SHA>
- <Lokale Aufgaben-Commits und separat alle noch nicht committeten Änderungen>

## Änderungen und Abgrenzung

- <Geänderte, neue oder entfernte Datei und Zweck je Pfad>
- <Bewusst ausgelassene Arbeiten und Abweichungen vom Auftrag>

## Abnahmekriterien

- <Je Kriterium erfüllt, teilweise erfüllt, offen oder verletzt mit konkretem Beleg>

## Nicht gefunden, Abweichungen und Ersatzlösungen

- <Was wurde erwartet und woher kam die Erwartung?>
- <Wo und wie wurde gesucht, auf welchem Stand und mit welchem Ergebnis?>
- <Auswirkung auf Umsetzung und Abnahme, gewählter Ersatz oder offener nächster Schritt>

## Prüfungen und Reproduktion

- <Je Prüfung Befehl, geprüfter Stand, Ergebnis und relevante Testzahlen>
- <Fehlschläge mit Reproduktion, bekannte Altfehler und erneute Läufe>
- <Übersprungene oder nicht ausgeführte Tests mit Grund und ausstehende CI-Prüfungen>

## Risiken und Fragen an Davide

- <Restrisiken, offene Entscheidungen, Empfehlung und betroffene Kriterien>
```

Das automatische Review prüft den tatsächlichen PR-Titel. Erinnere Davide daran, die Kennung vor dem Öffnen oder dem Wechsel auf «Ready for review» zu prüfen. Davide prüft den Stand, pusht und eröffnet den PR. Danach endet dein Auftrag. Du erteilst keine Freigabe und erledigst kein Gesamt-Review. Bei einem Reviewbefund nur die beauftragte Nachbesserung auf demselben lokalen Branch vornehmen. Auch dafür ist ein neuer lokaler Commit erlaubt.
