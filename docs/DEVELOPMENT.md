# Entwicklung und Releases

Voraussetzung sind Node.js 24, Bun 1.3.14 und `corepack pnpm install --frozen-lockfile`. pnpm installiert, Bun führt vorerst noch die Skripte und Tests aus. Corepack lädt die in `package.json` festgelegte pnpm-Version, CI und Container nutzen die Node-Version aus `.node-version`. Workspaces sind `apps/web`, `apps/api` und `packages/engine`, die Versionen mehrfach genutzter Pakete stehen im Katalog in `pnpm-workspace.yaml`. Module importieren sich über relative Pfade. Die Engine bietet `data/`, `domain/` und `sim/` auch als `@endfield/engine/…` an, der Architekturprüfer verfolgt Importe über Paketnamen wie relative. `bun run check` prüft lokal Formatierung, Typen, Lint, Vitest, die Wuling-Abnahme, die CLI-Vertragstests, die Referenzfälle und den Build. Für Browsertests zuerst `bunx playwright install chromium`, danach `bun run e2e`. Die Browser-Konfiguration liegt in `config/playwright.config.ts`. Die Prettier-Regeln stehen in `package.json`. Architektur und Anforderungen stehen in der [Spec](SPEC.md).

`bun run e2e:offline` baut das statische Paket und prüft `dist/` in Chromium ohne Dev-Server, API und Internet. Konfiguration in `config/playwright.offline.config.ts`, Tests in `e2e-offline/`. Der Lauf gehört nicht zu `bun run e2e` oder `bun run check`. In GitHub läuft er im Job `Browser (Chromium)` mit dem Paket aus dem Build-Job.

`bun run e2e:hosted` baut den Stand mit gemeinsamer Planliste und prüft ihn mit zwei Browserkontexten gegen ein Wegwerf-D1. Der Lauf gehört weder zu `bun run e2e` noch zu `bun run check`, und die CI führt ihn nicht aus.

## Turborepo

Turborepo führt Build, Typprüfung, Lint und Vitest je Workspace aus und wiederholt nur, was sich geändert hat. Die bisherigen Befehle, `bun run check`, die CI und das Release nutzen es noch nicht.

```sh
node scripts/turbo.mjs run build typecheck lint test typecheck:root lint:root test:root
```

`scripts/turbo.mjs` legt einen Corepack-Shim unter `.turbo/pnpm` an und stellt ihn für diesen Lauf vorne in den PATH. Turborepo und die Workspace-Skripte rufen `pnpm` über den PATH auf. So gilt die Version aus `package.json` auch ohne globales pnpm oder mit einem älteren, und auf dem Rechner ändert sich nichts. `pnpm exec turbo …` geht nur, wenn `pnpm --version` im Repo die festgelegte Version meldet.

| Aufgabe                                    | Umfang                                                       | Cache |
| ------------------------------------------ | ------------------------------------------------------------ | ----- |
| `build`                                    | `apps/web`, Ausgabe `dist/`                                  | ja    |
| `typecheck`, `lint`                        | jeder Workspace                                              | ja    |
| `test`                                     | `apps/web`, `packages/engine`                                | ja    |
| `test`                                     | `apps/api`, prüft den ausgelieferten Katalog                 | nie   |
| `typecheck:root`, `lint:root`, `test:root` | `e2e/`, `e2e-offline/`, `config/`, `scripts/`, Wurzeldateien | ja    |

Browser-, Offline-, Hosted-, Compose- und Release-Prüfungen, die CLI-Vertragstests, die Wuling-Abnahme und der Referenzwächter sind keine Turbo-Aufgaben und laufen immer wirklich.

`turbo.json` nennt je Aufgabe die Eingaben ausserhalb des Workspaces, etwa `data/`, `reference/game/` und `vite.config.ts`. Ein neuer Import in einen anderen Ordner braucht dort einen Eintrag. `scripts/turbo-tasks.test.mjs` prüft das, ebenso die erlaubten Aufgaben, die ungecachten API-Tests und die Abdeckung durch die Workspace-Aufgaben.

- Der Cache liegt nur lokal in `.turbo/`, ein Remote-Cache ist abgeschaltet. `--force` führt alles neu aus, `--dry=json` zeigt den Graphen samt Eingaben, etwa `node scripts/turbo.mjs run build --dry=json`.
- Ein Treffer bei `build` stellt die gebauten Dateien wieder her und lässt andere Dateien in `dist/` liegen, etwa von `build:catalog`. Ein Paket zum Weitergeben mit `bun run build` erzeugen.
- Die installierten Versionen von Node und Bun gehen nicht in den Hash ein, nur `.node-version`. Nach einem Wechsel `--force` verwenden.
- Turborepo sendet anonyme Nutzungsdaten an Vercel. `node scripts/turbo.mjs telemetry disable` schaltet das auf dem Rechner ab.

## GitHub-Checks

Jeder ausgelöste Lauf baut den geprüften Stand mit `bun run build`, auch bei Entwürfen und reiner Dokumentation. Der Build-Job wartet auf keinen anderen Job. Danach laufen nur die Prüfungen, die zum gesamten Diff passen. `scripts/ci-plan.mjs` wählt sie aus und schreibt die Gründe ins Protokoll des Jobs `Select checks`. Lokale Vorabtests bleiben Pflicht.

| Geänderte Pfade                                                                                     | Prüfungen zusätzlich zum Build                                                   |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `README.md`, `docs/**/*.md`, `AGENTS.md`, `CLAUDE.md`, `DOT.md`                                     | Format                                                                           |
| CLI-Vertragstest und seine Fälle                                                                    | Format, Typen, Lint, CLI                                                         |
| `scripts/factory-proposal.ts`                                                                       | zusätzlich `calculator.test.ts`, das die CLI startet                             |
| `scripts/wuling-calculator-acceptance*`                                                             | Format, Typen, Lint, Wuling-Abnahme                                              |
| `apps/api/operator/`, `apps/api/selection.json`                                                     | API-Tests                                                                        |
| `data/overrides/`                                                                                   | API- und Web-Tests                                                               |
| `apps/web/`, `data/names/`, `reference/game/`                                                       | Web-Tests, volle Chromium-Suite, Offline-Paket, Compose                          |
| `apps/api/`                                                                                         | API-Tests, `e2e/catalog.spec.ts`, Compose. Bei `apps/api/import/` auch Web-Tests |
| `packages/`, `data/packs/`, `data/planning/`, `data/modeler-build-limits.json`                      | alles                                                                            |
| `Dockerfile`, `compose.yaml`, `.dockerignore`                                                       | Compose                                                                          |
| CI, Projektkonfiguration, Paketmanifeste der Apps, unbekannte Pfade, leerer Diff oder unklare Basis | alles                                                                            |

Die Tabelle ist die Übersicht. Massgebend sind die Regeln im Skript, etwa für einzelne Testdateien, die nur ihre Gruppe starten. Mehrere Änderungen ergeben die Summe ihrer Prüfungen. Umbenennungen zählen mit altem und neuem Pfad. `scripts/ci-plan.test.mjs` vergleicht die Regeln mit den tatsächlichen Importen. Er läuft wie `scripts/turbo-tasks.test.mjs` bei jeder Codeänderung.

Je nach Auslöser gilt zusätzlich:

- **Entwurfs-PR.** Nur Build. «Ready for review» löst die Prüfungen aus, auch ohne neuen Commit. Wird ein PR wieder zum Entwurf, endet ein noch laufender PR-Check.
- **Pull Request.** Auswahl nach Tabelle. Neue Commits brechen ältere Läufe desselben PRs ab.
- **Push auf `main`.** Auswahl über den ganzen Push, mit denselben Prüfungen wie im Pull Request. Nichts belegt, dass ein gepushter Stand vorher in einem PR geprüft wurde. Jeder Push hat seinen eigenen Lauf, damit kein wartender Lauf von einem neueren ersetzt wird.
- **Manueller Lauf und Release.** Alles, auch Compose. Ein Release packt das Archiv erst, wenn Build und alle Prüfungen bestanden sind.
- **`cosmetic/`-Branch mit reiner Darstellungsänderung.** Voller Codecheck ohne Chromium.

`Checks (Chromium)` ist der gemeinsame Abschlusscheck. Er verlangt den Build und jeden ausgewählten Job. Ein fehlender, abgebrochener oder übersprungener Pflichtjob macht ihn rot. Bei Entwürfen wird er übersprungen. Bei Browsertest-Fehlern liegen die verfügbaren Testdetails für sieben Tage als Artefakt beim Lauf.

Der Compose-Job baut das Docker-Image und prüft die SPA und die Katalog-API über den veröffentlichten lokalen Port, beim Upgrade vom Pilotstand und bei einer Neuinstallation. Nach dem erneuten Erstellen des Containers müssen die SQLite-Dateien im selben Volume und die drei API-Prüfsummen erhalten sein. Der Job entfernt danach seine isolierten Test-Volumes.

Die Auswahl für einen Branch lässt sich lokal ansehen. Gezeigt wird die Auswahl für einen Push. Sie entspricht der eines Pull Requests ohne die `cosmetic/`-Ausnahme:

```sh
EVENT=push PUSH_BEFORE=$(git merge-base main HEAD) node scripts/ci-plan.mjs select
```

### Referenzfälle aus Phase A

| Fall | Lokaler Befehl                                                               | CI-Job               |
| ---- | ---------------------------------------------------------------------------- | -------------------- |
| A01  | `bun run test apps/web/tests/architecture.test.ts`                           | `Code and CLI`       |
| A02  | `bun run test apps/api/catalogParity.test.ts apps/web/tests/bundled.test.ts` | `Code and CLI`       |
| A03  | `pnpm run test:cli`                                                          | `Code and CLI`       |
| A04  | `bun run test apps/web/ui/planSession.test.ts`                               | `Code and CLI`       |
| A05  | `bun run test apps/web/tests/buildLimitParity.test.ts`                       | `Code and CLI`       |
| A06  | `bun run e2e:offline`                                                        | `Browser (Chromium)` |

`scripts/reference-cases.json` nennt jeden Referenzfall mit Testdatei, Runner und Namen. Nach dem Testlauf liest `scripts/reference-cases.mjs` dessen Ergebnisbericht. Fehlt ein ausgewählter Referenzfall, wird er übersprungen, auch erst zur Laufzeit, oder besteht er nicht, ist der Lauf rot. Als erwarteter Fehler (`it.fails`) zählt ein Fall nur, wenn die Liste ihn unter `expectedFailures` führt, und dann nur so. `test.failing` von Bun ist in Referenzdateien nicht erlaubt. Auch eine fehlerhafte Liste, etwa mit unbekanntem Runner, macht den Lauf rot. Diese Kontrolle gehört zu `bun run check`, `bun run e2e:offline` und den beiden CI-Jobs. Die übrigen Befehle der Tabelle führen nur die Tests aus. Wer einen Referenzfall umbenennt, verschiebt oder ersetzt, passt die Liste in derselben Änderung an.

Mit einer angemeldeten [GitHub CLI](https://cli.github.com/) aus dem Repo:

```sh
gh workflow run ci.yml --ref main
gh run list --workflow ci.yml --branch main --limit 5
gh run watch RUN_ID --exit-status
gh run view RUN_ID --log-failed
```

`RUN_ID` ist die Nummer des gewünschten Laufs aus der Liste.
`pnpm run test:cli` testet den echten JSON-Aufruf über Datei und stdin sowie
Fehler auf stderr, ohne Browser oder Server. Vitest startet die CLI dabei als
eigenen Node-Prozess mit `tsx`, Bun ist dafür nicht nötig. `pnpm run test`
enthält dieselben Fälle. GitHub ruft dafür nicht `bun run check` auf:
`scripts/ci-plan.mjs` entscheidet anhand der geänderten Pfade, ob der Job
`Code and CLI` die Testdatei in seinen Vitest-Lauf aufnimmt.

Die Vertragsfälle liegen unabhängig vom Test-Runner unter
`packages/engine/data/fixtures/factory-cli/`: vollständige Anfragedateien und in
`cases.json` die handgeprüften Erwartungen (Zielstatus und Rate oder ein Teil der
Fehlermeldung). Der Test misst die Rate zusätzlich am zurückgelieferten Plan nach.

### Bekannte Grenzen der Prüfungen

- **Langsame Umgebungen.** Die CLI-Fälle mit Layoutsuche haben ein Zeitlimit von 15 s, die Tianwangping-Tests eines von 5 s. Stark gedrosselte Rechner überschreiten diese Grenzen ([#94](https://github.com/LittleDavide/Endfield-Werkbank/issues/94), Messungen in [PR 111](https://github.com/LittleDavide/Endfield-Werkbank/pull/111)). Die Grenzen wurden bewusst nicht erhöht.
- **Lange Pfade unter Windows.** `workerd` kann eine D1-Datei nicht öffnen, wenn ihr vollständiger Pfad zu lang ist. Gemessen wurde: 251 Zeichen gehen, 252 nicht ([PR 109](https://github.com/LittleDavide/Endfield-Werkbank/pull/109)). Der Operator-Test hat seither Reserve bis zu einer Checkout-Wurzel von rechnerisch 115 Zeichen. Andere Aufrufer wie `bun run dev:full` sind aus sehr tiefen Verzeichnissen nicht geprüft.

## Release-Entwurf vorbereiten

Der Release-Workflow verwendet dieselben Checks und packt den geprüften
Web-Build als ZIP mit SHA-256-Prüfsumme. Ein Testlauf erstellt nur ein Artefakt:

```sh
gh workflow run release.yml --ref main -f version=v0.1.0-beta.1 -f dry_run=true
```

Mit `dry_run=false` und einer **noch unbenutzten Version** erstellt er nach
grünen Tests einen **Entwurf** unter GitHub Releases. Dort lassen sich Notizen
und Dateien prüfen. Beta-Versionen werden als Vorabversion markiert. Der Workflow veröffentlicht nichts und ändert keine Repo-Sichtbarkeit.

Das Web-ZIP enthält den statischen Build, die Lizenz und die Hinweise zu Drittmaterial. Die CLI bleibt als Quellcode im Repo.

## Fabrikrechner für lokale Tools und LLMs

Der JSON-Aufruf berechnet mit `calculateFactory` einen Vorschlagsplan. Die Web-App tut das nicht: Ihr **Fabrikrechner** wertet nur den vorhandenen Plan aus ([Spec §7.1](SPEC.md#71-fabrikrechner)). Beide nutzen dieselbe Simulation und dieselben Baulimits. Der Aufruf benötigt Node.js und die vorhandenen Projektabhängigkeiten, aber keinen laufenden Webserver und keinen API-Schlüssel.

1. Im Planmenü den bestehenden Plan als JSON exportieren.
2. In `request.json` unter `plan` das gesamte exportierte JSON-Objekt einfügen. `request` enthält die Regions-ID, die IDs der gesperrten Standorte und die gewünschten Ziele. IDs kommen aus dem Plan und den Datenpaketen, nicht aus den sichtbaren Anzeigenamen.
3. Aus dem Projektordner ausführen: `node --import tsx scripts/factory-proposal.ts request.json > result.json`. Programme können dasselbe JSON über stdin senden. Der bisherige Aufruf `bun scripts/factory-proposal.ts` funktioniert während der Umstellung weiter.
4. Die Antwort enthält `version: 1` und `proposal`: `goals` enthält Zielstatus und gemessene Werte, `sites` die Standort- und Routendetails, und `plan` einen nativen Plan. Nur das Objekt `proposal.plan` als eigene JSON-Datei im Planmenü importieren. Der Aufruf übernimmt keine Variante und schreibt nicht in die Eingabedatei.

Beispiel für das Feld `request` innerhalb von `{ "version": 1, "plan": …, "request": … }` (setzt Ferrium-Erz-Zufluss im Ausgangsplan voraus):

```json
{
  "regionId": "wuling",
  "lockedSiteIds": ["stm_hongs_3"],
  "goals": [
    {
      "id": "ferrium",
      "kind": "production",
      "itemId": "item_iron_nugget",
      "siteId": "wuling_protocol_core",
      "amount": 30,
      "priority": 1
    }
  ]
}
```

Zieltypen: `production`, `repair`, `event`, `battery`, `equipment`, `stock`, `sale`. Optional pro Ziel: `siteId`, `recipeId`, `reservePerMinute`, `price`; optional pro Anfrage: `eventTags`. `amount` ist eine Rate pro Minute, ausser bei `stock` (ganze Stückzahl). Ein gültiger Vorschlag mit nicht erreichten Zielen liefert weiterhin JSON (`status: "limited"`). Ungültige Eingaben liefern eine Fehlermeldung auf stderr und Exitcode 1.

Für gemeinsame Datenmodelle unterstützen `fromPack` und `fromPackSites` eine
optionale Auswahl `{ eventTags: [...] }`. Ohne Auswahl bleiben alle bisher
verfügbaren Rezepte im Modell. Eine leere Liste schaltet Event-Rezepte aus.
Die Gruppen heissen in den Paketen `activity:activity-limited-formula-1` und
`activity:activity-limited-formula-2`. Die Auswahl betrifft Rezepte. Gebäude,
Items, Standorte und gespeicherte Rezept-IDs bleiben erhalten. Eine Maschine
mit deaktiviertem Rezept führt es erst nach dem erneuten Aktivieren aus.

Native v2-Pläne speichern mit `eventTags` optional eine explizite Auswahl pro
Plan. Das Planmenü schaltet die Gruppen unabhängig voneinander. Editor,
Simulation und Fabrikrechner übernehmen dieselbe Auswahl. Die leere Liste
deaktiviert alle Event-Rezepte. Auch ein explizites `event`-Ziel kann keine
deaktivierte Gruppe verwenden. Die Planauswahl hat Vorrang vor
`request.eventTags`.

Ohne `plan.eventTags` gilt die bisherige Regel. Editor und Simulation laden
das vollständige Modell. Der CLI-Parameter `request.eventTags` begrenzt die
Rezeptwahl für reguläre Ziele. Ein explizites `event`-Ziel sucht im vollständigen
Event-Katalog.
