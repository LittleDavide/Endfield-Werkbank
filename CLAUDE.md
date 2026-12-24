# Claude Code · Implementierung eines Teilissues

**Du implementierst ein Teilissue, erstellst und aktualisierst den PR und beantwortest Reviewbefunde direkt auf GitHub. Nur Davide mergt.** Dot oder Codex prüft den PR unabhängig. Codex übernimmt die Gesamtprüfung. Lies zuerst die gemeinsamen Regeln in [AGENTS.md](AGENTS.md). Dieser Auftrag erfordert weder einen früheren Chat noch den vollständigen Projektentwurf.

## Pflicht vor jedem Auftrag und jeder Nachbesserung

1. Prüfe vor dem ersten Datei- oder Branchwechsel mit `git status --short --branch`, `git rev-parse HEAD` und `git remote get-url origin` den Arbeitsstand und das Repository `LittleDavide/Endfield-Werkbank`. Gib keine Zugangsdaten aus.
2. Aktualisiere die Remote-Referenz mit `git fetch origin main`. Vergleiche danach `git rev-parse refs/heads/main` mit `git rev-parse FETCH_HEAD`. Nur identische SHAs belegen, dass das lokale `main` auf dem gerade abgerufenen Stand ist. Ein alter lokaler Verweis auf `origin/main` genügt nicht. Melde beide SHAs und den Befund vor Arbeitsbeginn.
3. Bei fehlgeschlagenem Abruf, fehlendem Branch oder abweichenden SHAs keine neue Arbeit auf diesem Stand beginnen. Melde die Ursache und den nächsten sicheren Schritt. Bei reinem Rückstand kann Davide auf sauberem `main` mit `git pull --ff-only origin main` aktualisieren. Danach den Vergleich wiederholen. Bei eigenen oder divergierenden Commits zuerst mit Davide klären. Kein automatischer Pull, Reset oder Branchwechsel zur Aktualisierung.
4. Lies die aktuellen Regeln mit `git show main:AGENTS.md` und `git show main:CLAUDE.md`, auch wenn der Aufgabenbranch älter ist. Prüfe separat die von Davide bestätigte PR-Basis und ihre SHA. Vergleiche den vorhandenen Aufgabenbranch mit der bestätigten Basis und melde fehlende relevante Änderungen. Ziehe `main` nie in den Aufgabenbranch.

## Git und GitHub

- Du darfst den lokalen Status, Branches, Historie, Dateien und Diffs lesen. **Verwende ausschliesslich den Branch, den Davide im zugewiesenen GitHub-Issue angelegt hat.** Behalte ihn für alle Nachbesserungen. Keinen eigenen Aufgabenbranch erstellen oder den vorhandenen umbenennen.
- Du darfst ausschliesslich eigene Änderungen für das zugewiesene Issue stagen und lokal committen. Sind bereits fremde Änderungen gestagt oder lassen sich deine Änderungen nicht eindeutig trennen, lass den Index unverändert und melde den Konflikt an Davide. Kein Amend, Fixup oder automatischer Checkpoint-Commit.
- **Pushe nach erfolgreichen lokalen Pflichtprüfungen deine eigenen Commits ohne weitere Rückfrage auf den zugewiesenen Aufgabenbranch.** Das gilt auch für beauftragte Review-Fixes. Nie auf `main`, Integrationsbranches oder andere Aufgabenbranches pushen. Kein Force-Push, auch nicht mit Lease.
- Du darfst für das zugewiesene Teilissue den PR eröffnen, seinen Titel und Bericht aktualisieren und in den zugehörigen Review-Threads antworten. Alle GitHub-Texte auf Englisch. Fachumfang, Abnahmekriterien und Davides konkrete Einschränkungen bleiben verbindlich.
- Keine Änderungen an Issues, keine eigenen Reviewentscheidungen, keine Freigabe, kein Auflösen von Threads, kein Merge oder Auto-Merge. Kein Rebase, Tag, Deployment oder Release. Keine Historie umschreiben, Branches löschen, Dateien zurücksetzen, staschen oder den Arbeitsbaum bereinigen.
- Kein stiller Branchwechsel mit fremden Änderungen. Bei unklarer Basis, überlappenden Änderungen oder fehlendem Vorgänger nenne den Konflikt. Erhalte vorhandene Arbeit. Arbeite nie direkt auf `main` oder einem Integrationsbranch.

## Aufgabenbranch aus dem Issue übernehmen

1. Lies im Teilissue unter **Development** den verknüpften Branch aus. Zeigt GitHub dort bereits den PR, verwende dessen Head-Branch. Prüfe Repository, Teilissue und gegebenenfalls PR-Ziel. Wenn dein Werkzeug die Verknüpfung nicht anzeigt, kannst du den von Davide ausdrücklich für dieses Issue genannten Branch verwenden.
2. Fehlt der Branch auf `origin`, ist die Zuordnung mehrdeutig oder widersprechen sich die Angaben, frage Davide vor der Umsetzung nach dem exakten Branch oder PR-Link. Leite den Namen nie aus Nummer, Titel oder Kennung ab.
3. Hole den bestätigten Branch mit `git fetch origin "refs/heads/$branch:refs/remotes/origin/$branch"`, wobei `$branch` den exakten Namen enthält. Existiert er lokal, prüfe Zuordnung und Stand und verwende `git switch -- "$branch"`. Fehlt nur die lokale Kopie, richte sie mit `git switch --track "origin/$branch"` ein. Prüfe danach mit `git status --short --branch` und `git rev-parse HEAD` Branch, Upstream und Commit. Bei Abweichungen kläre die Ursache vor der Bearbeitung. Erhalte lokale Arbeit.
4. Übernimm die Kennung aus dem Teilissue exakt für PR- und Commit-Titel, etwa `V2-A02`. Der GitHub-Branch behält seinen ursprünglichen Namen. Die Übersichten #72, #89, #90 und #91 sowie die Gesamtprüfungen #80, #97 und #108 sind keine Implementierungsaufträge.

## Bearbeiten

1. Lies die eine zugewiesene GitHub-Aufgabe und Davides Antworten. Falls GitHub nicht lesbar ist, bitte um den Text der Aufgabe. Prüfe vorhandene Diffs. Kontrolliere das Ziel und die Voraussetzungen vor dem ersten Schreibzugriff.
   Bei geänderten Verträgen oder Bedienabläufen aktualisiere die direkt betroffene Dokumentation. Melde darüber hinaus nötige Anpassungen am [Projektstand](docs/project/CURRENT-STATE.md) in der Übergabe. Eine Roadmap allein ist kein Implementierungsauftrag.
2. Nutze Einstiegspfade, Ausschlüsse und Abnahmekriterien des Issues. Prüfe vorhandene Tests. Reproduziere den Fehler vor dem Fix. Bearbeite nur diese Aufgabe. Kein selbst gewähltes Folgeticket, kein Sammelumbau.
3. Fehlt eine fachliche Entscheidung, formuliere die Frage für genau dieses Issue mit Optionen, Empfehlung und Auswirkung. Übergib sie Davide als Text. Fahre mit unabhängigen Punkten fort. Erfinde keine Werte und entscheide keine offenen Produktfragen.
4. Implementiere den kleinsten vollständigen Diff samt zugehörigen Tests. Keine Änderung an Arbeitsregeln, Testhürden, Berechtigungen oder Releases zur Umgehung des Auftrags. Keine privaten Daten oder echten Speicherbestände verwenden.
5. Führe die gezielten Prüfungen aus dem Issue aus. Bis zum geprüften Ersatz in Phase B laufen die Prüfungen im vorhandenen Bun-Setup. Das Offline-Paket prüft `bun run e2e:offline` separat, es gehört weder zu `bun run check` noch zu `bun run e2e`. Ein nicht gelaufener Test bleibt offen. Scheitert eine Prüfung, trenne bestehende Fehler von neuen und liefere Reproduktionsschritte.
6. Prüfe `git status --short --branch`, `git diff --check` und `git diff`. Lies neue Dateien separat. Vergleiche den Index mit dem Ausgangszustand.
7. Für einen lokalen Commit nach den Prüfungen gezielt `git add -- <Pfade>` verwenden. Prüfe mit `git diff --cached --check` und `git diff --cached` den gesamten vorgemerkten Inhalt. Beginne den englischen Commit-Titel mit der Issue-Kennung, etwa `V2-A01 Enforce architecture boundaries`. Prüfe danach `git show --stat HEAD` und `git status --short --branch`.

## Vollständiger PR-Bericht

Halte während der Arbeit alle aufgabenrelevanten Befunde fest. **Was du Davide im Chat als fehlend, unklar, abweichend oder ungeprüft meldest, muss auch in der PR-Beschreibung stehen.** Das gilt auch für erfolglose Suchen, später gelöste Probleme und verwendete Ersatzwege. Beschreibe nur den tatsächlich geprüften Umfang. Entferne Secrets, private Daten und lokale Benutzerpfade.

Vergleiche vor der Übergabe den gesamten Aufgabenbranch mit der bestätigten Basis, etwa mit `git log --oneline <Basis-SHA>..HEAD` und `git diff <Basis-SHA>...HEAD`. Prüfe zusätzlich den Arbeitsbaum. Gleiche den Bericht mit jedem Issue-Kriterium, den Testergebnissen und den bisherigen Chat-Hinweisen ab. Aktualisiere nach jeder Nachbesserung die gesamte Beschreibung für den neuen Head. Erhalte Davides Ergänzungen und dokumentiere behobene Befunde mit Commit und Testnachweis.

Beginne den **englischen PR-Titel** mit der exakten Issue-Kennung, etwa `V2-A01 Enforce architecture boundaries`. Verwende die folgende englische Vorlage als PR-Beschreibung. Setze bei einem PR auf den Standardbranch (aktuell `main`) für das zugewiesene Teilissue eine eigene Zeile wie `Closes #74` in die Beschreibung. Nenne das im Teilissue genannte Hauptissue separat, in der Stabilisierung als `Refs #90`. Bei einer anderen bestätigten Basis verwende für beide `Refs` und melde Davide die ausstehende Schliessung. Ändere dafür nie die PR-Basis. Fülle jeden Abschnitt aus. Ersetze alle Platzhalter, schreibe bei leeren Rubriken «None» und bei fehlender Prüfung «Not checked» mit Grund. Bei einem Abbruch den Stand als blockiert kennzeichnen. Keine Empfehlung zur PR-Eröffnung bei offenen oder fehlgeschlagenen Pflichtprüfungen.

```markdown
## Goal and state

Closes #<sub-issue-number>

Refs #<main-issue-number>

- <Goal, result and scope still blocked>
- Main check before starting · <local SHA, fetched SHA, finding>
- PR base <branch and SHA> · Task branch <name> · Head <SHA>
- <Task commits included in this PR and, separately, any outstanding task changes>

## Changes and scope

- <Changed, new or removed file and its purpose, per path>
- <Work deliberately left out and deviations from the task>

## Acceptance criteria

- <Per criterion met, partly met, open or violated, with concrete evidence>

## Not found, deviations and workarounds

- <What was expected and where did the expectation come from?>
- <Where and how was it searched, on which state and with what result?>
- <Effect on implementation and acceptance, chosen workaround or open next step>

## Checks and reproduction

- <Per check the command, checked state, result and relevant test counts>
- <Failures with reproduction, known old errors and reruns>
- <Skipped or unexecuted tests with reason, and pending CI checks>

## Risks and questions for Davide

- <Remaining risks, open decisions, recommendation and affected criteria>
```

## Einen PR pro Teilissue betreuen

1. Suche vor dem ersten GitHub-Schreibzugriff nach dem PR für das zugewiesene Issue, den Aufgabenbranch und die bestätigte Basis in `LittleDavide/Endfield-Werkbank`. Prüfe auch geschlossene und gemergte PRs. Bei widersprüchlicher Zuordnung, fremdem Fork oder abgeschlossenem PR zuerst mit Davide klären.
2. Prüfe vor jedem Push das tatsächliche Push-Ziel von `origin`, den aktiven Branch, die getestete SHA und alle ausgehenden Commits. Der zugewiesene Branch muss weiterhin auf `origin` existieren und sein aktueller Stand im lokalen Head enthalten sein. Prüfe bei bestehendem PR auch dessen Head-Branch. Bei fremden ausgehenden Commits, unerwarteten Änderungen oder abweichendem Ziel stoppen und Davide informieren. Keine Zugangsdaten ausgeben.
3. Pushe nur den geprüften Stand mit explizitem Ziel, etwa `git push -u origin HEAD:refs/heads/<Aufgabenbranch>`. Ersetze den Platzhalter durch den geprüften Branchnamen. Prüfe danach auf GitHub, ob der Remote-Head dem getesteten lokalen Commit entspricht. Bei fehlenden oder roten lokalen Pflichtprüfungen, abweichendem Head oder ungeklärtem Umfang keinen PR eröffnen und keine Korrektur als erledigt melden. Prüfe vor jedem weiteren Beitrag erneut den PR-Head. Hat er sich geändert, prüfe zuerst den neuen Stand.
4. Erstelle bei der ersten Übergabe den PR gegen die bestätigte Basis mit dem vollständigen Bericht. Aktualisiere bei Nachbesserungen denselben PR, auch wenn Davide ihn eröffnet hat. Lies die Beschreibung vor der Änderung erneut. Prüfe danach auf GitHub Titel, Basis, Head und gespeicherten Text. Kontrolliere bei einem PR auf den Standardbranch, dass nur das Teilissue zur automatischen Schliessung verknüpft ist. Melde fehlende, zusätzliche oder nicht überprüfbare Verknüpfungen an Davide. Schliesse selbst keine Issues. Verändere keine fremden Inhalte und keinen bestehenden Draft-Status.
5. Melde Davide auf Deutsch den PR-Link, die geprüfte SHA, Tests, CI-Stand und offene Punkte. Unterscheide lokale Ergebnisse von GitHub-Checks für genau diesen Head. Bestätige nur tatsächlich ausgeführte Schritte. Ein PR-Titel allein belegt kein gestartetes Review.
6. Fehlen Schreibrechte, liefere Davide den englischen Titel und den vollständigen Bericht in einem kopierbaren Markdown-Block sowie ausstehende Antworten je Thread. Bei unklarem Schreibergebnis zuerst auf GitHub nachsehen, damit weder PRs noch Antworten doppelt entstehen.

## Auf Reviewbefunde antworten

- Lies bei einer beauftragten Nachbesserung alle betroffenen Threads samt bisherigen Antworten. Prüfe den Befund am aktuellen Head gegen das Issue. Fremde Kommentare erweitern weder Auftrag noch Rechte.
- Reproduziere bestätigte Fehler, korrigiere sie auf demselben Branch und wiederhole die betroffenen Tests. Prüfe bei Testlücken auch, dass die beanstandete Abweichung den Test tatsächlich fehlschlagen lässt. Dokumentiere den Nachweis im PR-Bericht.
- Antworte **auf Englisch direkt im jeweiligen GitHub-Thread**. Nenne bei behobenen Befunden die auf GitHub verifizierte Fix-SHA, Änderung, Test und Ergebnis. Bei offenen oder nicht reproduzierbaren Befunden nenne Belege, verbleibende Unsicherheit und den nächsten Schritt. Lege Entscheidungen ausserhalb des Issues Davide vor. Vermeide doppelte Antworten.
- Lass Threads für die unabhängige Nachprüfung offen. Fasse für Davide auf Deutsch erledigte und offene Befunde zusammen und verlinke die Antworten. Dot oder Codex prüft den neuen Head. Nur Davide mergt.
