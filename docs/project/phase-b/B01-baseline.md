# B01 · Referenzstand und Migrationsmatrix

Vergleichsbasis für den Werkzeugwechsel ([#98](https://github.com/LittleDavide/Endfield-Werkbank/issues/98), Hauptissue [#91](https://github.com/LittleDavide/Endfield-Werkbank/issues/91)). Stand 24.12.2026. B01 ändert kein Werkzeug, keine Abhängigkeit, keine Produktdatei, keine Testfrist und keinen Workflow. Alles unter «Nachfolger» und «Entscheidungsvorlage» ist geplant und noch nicht erprobt, ausser eine Probe wird genannt.

Die 88 Referenzfälle stehen einzeln in [B01-reference-cases.md](B01-reference-cases.md).

## 1. Vergleichsbasis

| Stand                                                                                                                                                                 | Bedeutung                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`a87918e`](https://github.com/LittleDavide/Endfield-Werkbank/commit/a87918e2724188a7d048eea25ff0e52a0d9bc3d4) (volle SHA `a87918e2724188a7d048eea25ff0e52a0d9bc3d4`) | Referenzcommit aus [A14](../reviews/A14-a87918e.md), von Davide bestätigt |
| `28d02ee3cd3d0771e967aa330f0d596f6cd68c51`                                                                                                                            | Branch-Basis auf `main`. Hier liefen alle eigenen Prüfungen               |
| `a511ee9938a7ce0cae4c0d10aba9cfddc4396ae0`                                                                                                                            | Letzter Stand mit vollem CI-Lauf                                          |

Zwischen `a511ee9` und `28d02ee` liegen nur Markdown-Änderungen. Code, Tests, Daten und Konfiguration sind in allen drei Ständen gleich.

## 2. Versionen und Laufumgebungen

| Werkzeug       | Festgelegt in                                      | Windows lokal | Linux lokal (Container) | CI-Lauf auf `a511ee9` |
| -------------- | -------------------------------------------------- | ------------- | ----------------------- | --------------------- |
| Node.js        | `engines` `^22.13.0 \|\| >=24`, CI und Docker `24` | 24.19.0       | 26.15.0                 | 24.22.3               |
| Bun            | `packageManager`, CI, Dockerfile `1.3.14`          | 1.3.14        | 1.3.14                  | 1.3.14                |
| Betriebssystem | CI `ubuntu-24.04`                                  | Windows 11    | Ubuntu 24.04.5          | Ubuntu 24.04          |
| Playwright     | `1.66.0`                                           | Chromium 1259 | Chromium 1259           | 1.66.0                |

Weitere exakt festgelegte Werkzeuge aus `package.json`: Vite 8.4.2, Vitest 5.1.2, TypeScript 5.9.3, ESLint 10.17.0, Prettier 3.10.2, tsx 4.23.16, esbuild 0.28.2, Miniflare 5.20261216.0, `@types/node` 24.10.9. Lockdatei ist `bun.lock`. Die Node-Patchversion ist nirgends festgelegt: CI nimmt die 24er aus dem Runner-Cache, die Docker-Images `node:24-bookworm-slim` und `oven/bun:1.3.14-slim` sind nicht per Digest gepinnt.

## 3. Ergebnisse auf der Basis

### Eigene Läufe auf `28d02ee`

Frischer Klon mit leerem Paketcache unter Windows, frischer Klon aus einem Git-Bundle in einem Wegwerf-Container unter Linux. Dauer in Sekunden.

| Befehl                          | Umfang                                                               | Windows      | Linux                   |
| ------------------------------- | -------------------------------------------------------------------- | ------------ | ----------------------- |
| `bun install --frozen-lockfile` | 234 Pakete unter Windows                                             | Exit 0, 24 s | Exit 0, 4 s, 239 Pakete |
| `bun run check`                 | Format, Typen, Lint, 598 Vitest, 4 Wuling, 26 CLI, Referenzen, Build | Exit 0, 58 s | Exit 0, 47 s            |
| `bun run test:cli`              | 26 CLI                                                               | Exit 0, 21 s | Exit 0, 18 s            |
| `bun run e2e`                   | 127 Browserfälle                                                     | siehe unten  | Exit 0, 127, 84 s       |
| `bun run e2e:offline`           | Build, 5 Offline-Fälle, Referenzen                                   | Exit 0, 9 s  | Exit 0, 7 s             |
| `bun run e2e:hosted`            | Build, 2 Hosted-Fälle                                                | Exit 0, 12 s | Exit 0, 11 s            |

**Browserfälle unter Windows.** Im Klon mit 70 Zeichen langer Wurzel: Exit 1, 126 bestanden, `e2e/catalog.spec.ts` scheitert mit `internal error` in `apps/api/migrations.ts:22`, auch bei Wiederholung der Datei. Im Arbeitsbaum mit 48 Zeichen langer Wurzel: Exit 0, 127 bestanden, 91 s. Siehe [Abweichungen](#8-bekannte-abweichungen-und-altlasten).

### CI-Nachweise

| Lauf                                                                                      | Stand     | Ergebnis                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [51602951384](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51602951384) | `a511ee9` | Alle Pflichtjobs grün: 598 Vitest in 68 Dateien, 4 Wuling, 26 CLI, 127 Browser, 5 Offline, Compose mit Pilotupgrade, Neuerstellen und Neuinstallation. `Release archive` übersprungen |
| [51609537862](https://github.com/LittleDavide/Endfield-Werkbank/actions/runs/51609537862) | `28d02ee` | Grün, aber nur Auswahl, Build und Format. Browser- und Compose-Job übersprungen                                                                                                       |

`e2e:hosted` läuft in keinem CI-Lauf. Ein Release-Lauf wurde nicht ausgeführt.

## 4. Testumfang und Nachfolger

| Gruppe                      | Dateien | Fälle | Runner heute | Nachfolger (geplant)               | Auftrag    |
| --------------------------- | ------- | ----- | ------------ | ---------------------------------- | ---------- |
| Vitest `apps/api`           | 9       | 43    | Vitest       | Vitest, Aufruf über pnpm           | B02a, B04a |
| Vitest `apps/web`           | 28      | 240   | Vitest       | Vitest, Aufruf über pnpm           | B02a, B02b |
| Vitest `packages/engine`    | 28      | 193   | Vitest       | Vitest, Aufruf über pnpm           | B02a, B03a |
| Vitest `scripts/*.test.mjs` | 3       | 122   | Vitest       | Vitest. Erwartete Befehle anpassen | B06a       |
| Wuling-Abnahme              | 1       | 4     | `bun test`   | Vitest unter Node                  | B03b       |
| CLI-Vertrag                 | 1       | 26    | `bun test`   | Vitest unter Node                  | B03a       |
| Browser `e2e/`              | 24      | 127   | Playwright   | Playwright, Server ohne Bun        | B04b       |
| Offline `e2e-offline/`      | 1       | 5     | Playwright   | Playwright, Build über pnpm        | B04b       |
| Hosted                      | 1       | 2     | Playwright   | Playwright, bleibt optional        | B04b       |

Die 122 Fälle unter `scripts/` sind 92 zur CI-Auswahl, 21 zum Referenzwächter und 9 zur `cosmetic/`-Prüfung. Die Architekturgrenzen sind die 20 Fälle aus A01.

Browserfälle je Datei: `belts` 21, `simulation` 14, `plans` 12, `localization` 11, `placement` 11, `mobile-workbench` 10, `wuling-machines` 9, `selection` 7, `smoke` 6, `config` 5, `pack` 5, `depot-bottling` 2, `inspector-pilot` 2, `machine-illustrations` 2, je 1 in `belt-measurement-status`, `belt-rendering`, `catalog`, `equal-named-plans`, `event-recipes`, `plan-conflicts`, `plan-reload`, `power`, `short-workspace`, `toolbar-keyboard`. Darunter ist der Altplan-Reparaturfall in [plans.spec.ts](../../../e2e/plans.spec.ts) aus #112, er bleibt erhalten.

### Wuling und Hosted einzeln

| Testname                                                                            | Eingang                                                        | Fachliches Soll                                                                |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `imports the Sandleaf collector recipe from a foreign Wuling plan`                  | Fremdexport mit Sammler, Rezept `seed-picking-sandleaf`        | eine Maschine mit `r_seedcol_moss_seed_from_moss_basic`, keine Lücken          |
| `preserves the explicit input prefill through the native plan round trip`           | Plan mit explizitem Prefill                                    | Prefill bleibt über Export und Import erhalten                                 |
| `imports the PAC outputs %s and %s against their connected terminals` (zwei Zeilen) | Fremdexport mit Sub-PAC, Ausgänge 1:0 und 7:0 bzw. 0:1 und 0:7 | `sub-pac` hat die zwei erwarteten `portItems` an `W:1` und `W:7`, keine Lücken |
| `shares plans across independent browser contexts and keeps deletion visible`       | zwei Browserkontexte, Wegwerf-D1                               | gemeinsamer Planbestand, Löschung in beiden sichtbar                           |
| `persists a phone-built Wuling route and recipe through the hosted entry point`     | Mobilansicht gegen den Hosted-Server                           | Route und Rezept bleiben erhalten                                              |

### Referenzgruppen

| Gruppe | Laufweg heute, CI-Job                                                                        | Abhängigkeiten                                                                                                            | Nachfolger (geplant)                               | Altlasten                                                                                                                                   |
| ------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A01    | `bun run test apps/web/tests/architecture.test.ts`, `Code and CLI`                           | `architecture.ts`, TypeScript-API, `tsconfig.json`, `vite.config.ts`, Quellbaum                                           | Vitest, Regeln an Workspace-Pakete anpassen (B02b) | Feste Pfade `apps/…` und `packages/engine/`. Ein Import über einen Paketnamen endet als externes Paket, die Kette wird nicht weiterverfolgt |
| A02    | `bun run test apps/api/catalogParity.test.ts apps/web/tests/bundled.test.ts`, `Code and CLI` | `data/packs/`, `data/modeler-build-limits.json`, Miniflare mit lokalem D1, `import.meta.glob`, `.cache/` im Arbeitsordner | Vitest, Aufruf über pnpm (B02a, B04a)              | `import.meta.glob` braucht Vite. Windows-Pfadlänge bei D1                                                                                   |
| A03    | `bun run test:cli`, `Code and CLI`                                                           | `scripts/factory-proposal.ts`, `fixtures/factory-cli/`, beide Packs, Kindprozess `process.execPath`                       | Vitest unter Node, CLI über Node (B03a)            | Testnamen folgen der Formatierung von Bun, zwei Fälle bekämen unter Vitest denselben Titel, siehe [Proben](#7-proben). Zeitlimit 15 s       |
| A04    | `bun run test apps/web/ui/planSession.test.ts`, `Code and CLI`                               | Referenzplan `wuling-jingyu-hetonite.v2.json`, beide Packs, Speicher im Arbeitsspeicher                                   | Vitest, Aufruf über pnpm (B02a)                    | Fehlermeldungen werden auf Deutsch geprüft                                                                                                  |
| A05    | `bun run test apps/web/tests/buildLimitParity.test.ts`, `Code and CLI`                       | Editor, Simulation, `data/packs/wuling.json`, Baulimits                                                                   | Vitest, Aufruf über pnpm (B02a)                    | Die Förderbandregel am AIC-Kern ist hier nicht abgedeckt und offen                                                                          |
| A06    | `bun run e2e:offline`, `Browser (Chromium)`                                                  | vorher gebautes `dist/`, `offlinePackage.ts` als Loopback-Proxy, Chromium, JSON-Bericht                                   | Playwright, Build über pnpm (B04b)                 | Der Lauf gehört weder zu `check` noch zu `e2e`                                                                                              |

Alle Gruppen prüft [reference-cases.mjs](../../../scripts/reference-cases.mjs) nach dem Lauf gegen Ergebnisberichte: Vitest über den eigenen [Reporter](../../../scripts/reference-reporter.mjs), Bun über JUnit-XML, Playwright über JSON. Beim Wechsel von A03 auf Vitest entfällt der Bun-Leser, `runnerOf` ordnet `*.cli.test.ts` heute fest Bun zu.

## 5. Befehle, Betriebs- und Prüfwege

| Nr. | Weg heute                                                                                        | Läuft mit                                                                                          | Nachfolger (geplant)                                                                                                                                     | Auftrag                 | Gegenprobe heute                                                 |
| --- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------- |
| 1   | `bun install --frozen-lockfile`                                                                  | Bun                                                                                                | `pnpm install --frozen-lockfile`                                                                                                                         | B02a                    | veraltete Lockdatei scheitert, Probe P1                          |
| 2   | `format`, `format:check`                                                                         | Prettier                                                                                           | gleicher Aufruf über pnpm, `pnpm-lock.yaml` ignorieren                                                                                                   | B02a                    | P7                                                               |
| 3   | `typecheck`                                                                                      | `tsc --noEmit`                                                                                     | über pnpm und Turbo                                                                                                                                      | B02a, B02b              | P8                                                               |
| 4   | `lint`                                                                                           | ESLint                                                                                             | über pnpm und Turbo, Importregeln an Paketnamen                                                                                                          | B02a, B02b              | P9                                                               |
| 5   | `test`                                                                                           | Vitest                                                                                             | Vitest über pnpm und Turbo                                                                                                                               | B02a, B02b              | P2, P3                                                           |
| 6   | `bun test scripts/wuling-…test.ts` in `check`                                                    | `bun test`                                                                                         | Vitest, im selben Lauf wie Zeile 5                                                                                                                       | B03b                    | P14, F4                                                          |
| 7   | `test:cli`                                                                                       | `bun test`, JUnit-XML                                                                              | Vitest, im selben Lauf wie Zeile 5                                                                                                                       | B03a                    | P4, F4                                                           |
| 8   | `node scripts/reference-cases.mjs`                                                               | Node                                                                                               | bleibt, Runner und Berichte anpassen                                                                                                                     | B06a                    | P2 bis P6                                                        |
| 9   | `build`, `build:catalog`, `build:hosted`                                                         | Vite                                                                                               | über pnpm und Turbo                                                                                                                                      | B02a, B02b              | P10, A06-Fälle 4 und 5                                           |
| 10  | `e2e`                                                                                            | Playwright, Webserver `bun run dev`                                                                | Webserver über pnpm                                                                                                                                      | B04b                    | P11                                                              |
| 11  | `e2e:offline`                                                                                    | Vite, Playwright, Referenzwächter                                                                  | über pnpm                                                                                                                                                | B04b                    | A06-Fälle 2 bis 5, P5                                            |
| 12  | `e2e:hosted`                                                                                     | Vite, Playwright, `node --import tsx`                                                              | über pnpm, weiter optional                                                                                                                               | B04b                    | P12                                                              |
| 13  | `dev`                                                                                            | Vite                                                                                               | über pnpm                                                                                                                                                | B04b                    | durch `e2e` mitbenutzt                                           |
| 14  | `dev:full`                                                                                       | Bun für den Build, `tsx apps/api/local.ts serve`, Port 8787                                        | über pnpm                                                                                                                                                | B04a                    | P15                                                              |
| 15  | `catalog:import`                                                                                 | `tsx`                                                                                              | über pnpm                                                                                                                                                | B04a                    | nur Positivprobe (P15)                                           |
| 16  | `catalog:operator`, `catalog:approve`                                                            | `tsx`, Operator baut mit `bun build`                                                               | `esbuild` statt `bun build`                                                                                                                              | B04a                    | `operator.test.ts` 5 Fälle, Freigabe ohne Bestätigung abgewiesen |
| 17  | `catalog:acceptance`                                                                             | `tsx`, baut mit `bun build`                                                                        | `esbuild` statt `bun build`                                                                                                                              | B04a                    | `acceptance.test.ts` 2 Fälle                                     |
| 18  | `data:fetch`, `data:import`                                                                      | Bun, Import mit `--tsconfig-override`                                                              | Node mit nachgewiesener Alias-Auflösung                                                                                                                  | B04a                    | nicht ausgeführt (Datenarbeit nicht beauftragt)                  |
| 19  | `bun scripts/factory-proposal.ts`                                                                | Bun, Datei oder stdin                                                                              | Node                                                                                                                                                     | B03a                    | A03-Fälle 10 bis 15, F1                                          |
| 20  | `bun scripts/wuling-calculator-acceptance.ts`                                                    | `Bun.argv`, `import.meta.main`                                                                     | Node                                                                                                                                                     | B03b                    | P13                                                              |
| 21  | `docker compose up --build`                                                                      | Build-Stufe nutzt Bun, Laufzeit Node 24 mit `tsx`                                                  | Node und pnpm in beiden Stufen                                                                                                                           | B05                     | nur CI, lokal nicht ausgeführt                                   |
| 22  | `bun apps/api/compose-smoke.ts [upgrade]`                                                        | Bun auf dem Host                                                                                   | `node --import tsx`                                                                                                                                      | B05                     | P15, ohne Container                                              |
| 22a | `bun .cache/compose-pilot/apps/api/compose-smoke.ts` vor dem Upgrade (`ci.yml`, Pilot `ac9c020`) | Bun auf dem Host, der Pilot-Checkout hat keine `node_modules`                                      | `node --import tsx` mit dem `tsx` des aktuellen Checkouts, Skript und Pin unverändert                                                                    | B05                     | F5                                                               |
| 22b | Bau des Pilot-Images (`.cache/compose-pilot/compose.yaml`)                                       | Bun aus `oven/bun` in der Docker-Build-Stufe                                                       | bleibt unverändert, solange der Pilot gepinnt ist                                                                                                        | keiner                  | nur CI                                                           |
| 23  | `ci-plan.mjs select`, `run`, `gate`, dazu `ci-cosmetic.mjs`                                      | Node, erzeugt `bun`-Befehle                                                                        | gleiche Auswahl mit neuen Befehlen                                                                                                                       | B06a                    | `ci-plan.test.mjs` 92 Fälle, `ci-cosmetic.test.mjs` 9            |
| 24  | CI-Jobs                                                                                          | `setup-bun`, `bunx playwright install`, Artefakt `web-dist`                                        | `pnpm` statt Bun, Jobnamen und `Checks (Chromium)` bleiben. Der Compose-Job installiert heute nichts und braucht dann `setup-node` und eine Installation | B05 (Compose-Job), B06a | Gate-Fälle in `ci-plan.test.mjs`                                 |
| 25  | Release-Vorbereitung                                                                             | `release.yml` ruft `ci.yml`, Job `package`: `release-licenses.mjs`, ZIP, SHA-256, Entwurf mit `gh` | Lizenzsammlung mit pnpm-Verzeichnisstruktur prüfen                                                                                                       | B06b                    | nicht ausgeführt                                                 |
| 26  | Dependabot                                                                                       | Ökosystem `bun`                                                                                    | Ökosystem `npm`                                                                                                                                          | B06b                    | nicht prüfbar vor der Umstellung                                 |
| 27  | Dokumentation                                                                                    | README, `DEVELOPMENT.md`, `CATALOG_*.md`, `WULING_*.md`, `AGENTS.md`                               | neue Befehle                                                                                                                                             | B06b                    | Format                                                           |

## 6. Indirekte Aufrufe und versteckte Abhängigkeiten

Gesucht mit Textsuche über alle `ts`, `tsx`, `mjs`, `js`, `json` und `yml` nach `bun`, `Bun.`, Kindprozessen, `process.argv`, `import.meta`, `new URL(`, dynamischen Importen und Dateizugriffen.

| Art                               | Fundstellen                                                                                                                                                                                                                                                                                             | Folge beim Wechsel                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Kindprozess `bun` fest im Code    | `packages/engine/sim/calculator.test.ts`, `apps/api/acceptance.ts` und `.test.ts`, `apps/api/operator/build.ts` und `operator.test.ts`, `e2e/catalog.spec.ts`, `config/playwright.config.ts`, `scripts/reference-cases.test.mjs` (`bun x`), `scripts/ci-plan.mjs`, verkettete Skripte in `package.json` | jede Stelle braucht einen Nachfolger, sonst bleibt Bun Pflicht                |
| Skript aus zweitem Checkout       | `ci.yml` startet im Compose-Job das Smoke-Skript des gepinnten Piloten auf dem Host                                                                                                                                                                                                                     | ein Ersatz des heutigen Smoke-Skripts erfasst diese Stelle nicht              |
| Laufzeit des Aufrufers            | `scripts/factory-proposal.cli.test.ts` und `apps/api/import/import-data.ts` nutzen `process.execPath`                                                                                                                                                                                                   | unter Node startet derselbe Code Node ohne TypeScript-Lader                   |
| Bun-eigene Schnittstellen         | `bun:test` in zwei Testdateien, `Bun.argv` und `import.meta.main` in der Wuling-Abnahme, `bun build`                                                                                                                                                                                                    | Vitest, `process.argv`, `esbuild`                                             |
| Quell-Aliase                      | `--tsconfig-override` in `import-data.ts`, damit `@/`-Importe der fremden Quelle auflösen                                                                                                                                                                                                               | Alias-Auflösung unter Node nachweisen (B04a)                                  |
| Vite-eigene Lader                 | `import.meta.glob` in `apps/web/bundled.ts`, `apps/web/render/icons.ts` und `catalogParity.test.ts`, `new Worker(new URL(…))` in `App.tsx`, `import.meta.env`                                                                                                                                           | bleibt an Vite gebunden. Turbo-Eingaben müssen die Globs abdecken             |
| Dateien zur Laufzeit gelesen      | `runtime.ts` (transpiliert `worker.ts` mit `typescript`), `migrations.ts`, `sources.ts`, CLI (`data/packs/`), Tests mit Pfaden relativ zum Arbeitsordner                                                                                                                                                | Inputs, die ein Importgraph nicht sieht                                       |
| Laufzeit braucht Dev-Abhängigkeit | Container startet `local.ts` mit `tsx`, `miniflare` und `typescript`, alle drei unter `devDependencies`                                                                                                                                                                                                 | eine Installation nur mit Produktivabhängigkeiten würde den Container brechen |
| Lockdatei namentlich              | Dockerfile, `.dockerignore`, `.prettierignore`, `ci-plan.test.mjs`, Dependabot                                                                                                                                                                                                                          | auf `pnpm-lock.yaml` umstellen, Workspace-Manifeste in `.dockerignore`        |

## 7. Proben

Alle Proben liefen unter Windows in einem Wegwerf-Klon auf `28d02ee`. Nach jeder Probe wurde der Klon zurückgesetzt, committet ist davon nichts.

### Gegenproben im heutigen Setup

| Nr. | Absichtlicher Fehler                                                                                     | Ergebnis                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| P1  | `zod` in `package.json` geändert, Lockdatei nicht                                                        | Installation Exit 1, `lockfile had changes, but lockfile is frozen`, `bun.lock` unverändert                    |
| P2  | Referenzfall aus A05 gelöscht, dann `bun run check`                                                      | 597 von 597 Vitest, 4 Wuling und 26 CLI grün, trotzdem Exit 1: `A05: did not run and pass`                     |
| P3  | derselbe Fall mit `it.skip`                                                                              | Testlauf Exit 0 (4 bestanden, 1 übersprungen), Wächter Exit 1                                                  |
| P4  | Titel eines CLI-Fehlfalls geändert                                                                       | `test:cli` Exit 0, Wächter Exit 1 für `A03`                                                                    |
| P5  | Offline-Fall mit `test.skip`                                                                             | 4 bestanden, 1 übersprungen, `e2e:offline` Exit 1 durch den Wächter                                            |
| P6  | jeden der 88 Fälle einzeln aus den echten Berichten entfernt                                             | 88 von 88 erkannt, je genau mit seinem Namen                                                                   |
| P7  | falsch formatierte Datei in der Engine                                                                   | `format:check` Exit 1                                                                                          |
| P8  | Typfehler in der Engine                                                                                  | `typecheck` Exit 2, `TS2322`                                                                                   |
| P9  | Import von `react` in der Engine                                                                         | `lint` Exit 1, `no-restricted-imports`                                                                         |
| P10 | Import eines fehlenden Moduls                                                                            | `build` Exit 1, `UNRESOLVED_IMPORT`                                                                            |
| P11 | Wurzelelement in `index.html` umbenannt                                                                  | `e2e e2e/smoke.spec.ts` Exit 1, 6 gescheitert                                                                  |
| P12 | schreibende Hosted-Anfragen antworten mit 500                                                            | `e2e:hosted` Exit 1, 2 gescheitert                                                                             |
| P13 | Wuling-Werkzeug ohne Argumente                                                                           | Exit 1 mit Aufrufhinweis                                                                                       |
| P14 | falsche Erwartung in der Wuling-Abnahme                                                                  | `bun test` Exit 1, 3 bestanden, 1 gescheitert                                                                  |
| P15 | Serverweg ohne Container: `compose-smoke.ts` ohne Server und mit `upgrade` gegen einen frischen Speicher | je Exit 1, beim Upgrade HTTP 404 statt 200. Positiv: `catalog:import` Exit 0 und Smoke gegen `dev:full` Exit 0 |

### Vorproben für die Nachfolger

Sie zeigen, was beim Wechsel zu erwarten ist. Sie ersetzen keine Abnahme in B03 und B04.

- **F1, CLI unter Node mit `tsx`.** Acht Anfragen aus `cases.json`: gleiche Exitcodes und byte-gleiches stdout. stderr ist gleich, ausser bei ungültigem JSON: Die Meldung kommt von der JavaScript-Engine und enthält bei beiden `JSON`. Einzelaufrufe dauerten unter Node 0,29 bis 0,84 s, unter Bun 0,13 bis 0,79 s.
- **F2 und F3, die zwei Bun-Testdateien unter Vitest.** Kopien als `scripts/probe-cli.test.ts` und `scripts/probe-wuling.test.ts`, mit `vitest` statt `bun:test` und dem Kindprozess `node --import tsx`. Nötig war eine eigene Konfiguration, weil `vite.config.ts` die beiden Dateien nicht erfasst (`bun run test` mit den echten Pfaden: `No test files found`, Exit 1). `probe.config.mjs`:

  ```js
  export default { test: { include: ['scripts/probe-*.test.ts'] } };
  ```

  Aufruf: `node node_modules/vitest/vitest.mjs run --config probe.config.mjs --reporter=json --outputFile=probe-vitest.json`. CLI 26 von 26, Wuling 4 von 4.

  **Die CLI-Titel reichen dem Wächter so nicht.** 9 Namen weichen von `reference-cases.json` ab, und zwei Fälle heissen beide `honors plan undefined and request [ …(1) ] for production goals`: 26 Fälle, 25 Namen. Wird einer der beiden gelöscht, bleibt ein Wächter mit diesen Namen grün.

- **F4, Übergang B03a und B03b im Prototyp.** Die Änderungen aus Abschnitt 9, mit dem heutigen Bun-Setup:

  | Stand                                         | Ergebnis                                                                                                                       |
  | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
  | nur B03a, `bun run check`                     | Exit 0, 624 Vitest, darunter 26 CLI mit den heutigen Namen. 4 Wuling weiter über `bun test`                                    |
  | nur B03a, CI-Job `code` für eine CLI-Änderung | Exit 0, 26 A03-Fälle geprüft                                                                                                   |
  | B03a und B03b, `bun run check`                | Exit 0, 629 Vitest: 598 heutige, 26 CLI, 4 Wuling, 1 aus der CI-Auswahl für die neue Gruppe. Jeder CLI- und Wuling-Fall einmal |
  | ein A03-Fall gelöscht                         | `bun run check` und CI-Job `code` je Exit 1, der Wächter nennt den Fall                                                        |
  | CI-Job `code` für eine Wuling-Änderung        | Exit 0, 4 Fälle einmal                                                                                                         |
  | ein Wuling-Fall übersprungen                  | `bun run check` und CI-Job `code` je Exit 1, der Wächter nennt den Fall                                                        |
  | eine der zwei PAC-Zeilen gelöscht             | ebenso                                                                                                                         |
  | Wuling-Eintrag aus `test.include` entfernt    | ebenso, alle vier Fälle fehlen                                                                                                 |

  Eine erste Fassung prüfte für Wuling nur, ob Vitest die Datei findet. Mit einem übersprungenen Fall blieb der CI-Job damit grün (3 bestanden, 1 übersprungen, Exit 0). Die Gruppe im Wächter ersetzt sie.

  Langsamster CLI-Fall im vollen Lauf 5,2 s bei 15 s Grenze. Die Fälle mit der Standardgrenze von 5 s blieben unter 0,9 s. Keine Testfrist wurde geändert.

- **F5, Smoke-Skript des Piloten unter Node.** Skript aus einem Checkout von `ac9c020` ohne `node_modules`, wie im Compose-Job, gegen lokal gestartete Server ohne Container:

  | Server          | Läuft mit           | Ergebnis                                                 |
  | --------------- | ------------------- | -------------------------------------------------------- |
  | Pilot `ac9c020` | `bun`               | Exit 0, alle drei Pilot-Prüfsummen bestätigt             |
  | Pilot `ac9c020` | `node --import tsx` | Exit 0, dieselbe Meldung                                 |
  | Pilot `ac9c020` | `node` ohne `tsx`   | Exit 1, `ERR_MODULE_NOT_FOUND` (Import ohne Dateiendung) |
  | aktueller Stand | beide               | Fehler `Pilot hash mismatch: current`, Exit ungleich 0   |
  | keiner          | beide               | Exit 1                                                   |

## 8. Bekannte Abweichungen und Altlasten

- **Förderbänder ausserhalb des AIC-Kerns.** Editor und Simulation unterscheiden sich ([A14](../reviews/A14-a87918e.md), [DECISIONS](../DECISIONS.md)). Nur erfasst. Die Migration darf daraus keine Spielregel machen.
- **Pfadlänge unter Windows, neu belegt.** `e2e/catalog.spec.ts` scheitert bei einer Checkout-Wurzel von 70 Zeichen und besteht bei 48. Die D1-Datei dieses Falls ist bei 48 Zeichen 227 Zeichen lang, bei 70 also 249. [DEVELOPMENT.md](../../DEVELOPMENT.md#bekannte-grenzen-der-prüfungen) nennt 251 als letzte funktionierende Länge. SQLite-Nebendateien mit Endung `-wal` oder `-shm` lägen damit darüber. Diese Erklärung ist abgeleitet und nicht einzeln gemessen. pnpm verlängert Pfade unter `node_modules`, B02a soll das unter Windows prüfen.
- **Lücken bei Typprüfung und Lint.** `tsc` erfasst `config/playwright.hosted.config.ts` nicht (belegt mit `--listFilesOnly`). Unter `scripts/` erfasst er nur `factory-proposal.ts`, ESLint ebenso. Die Wuling-Abnahme und die CLI-Vertragstests prüft damit weder `tsc` noch ESLint.
- **Hosted ohne CI.** Nur lokale Läufe belegen die zwei Fälle.
- **Einmal roter Push.** `e2e/placement.spec.ts:435` in A10, Ursache offen ([A14](../reviews/A14-a87918e.md)). In den eigenen Läufen nicht aufgetreten.
- **Zeitlimits.** 15 s bei CLI-Fällen mit Layoutsuche, 5 s bei Tianwangping. Stark gedrosselte Rechner reissen sie. Sie werden beim Wechsel nicht erhöht.

## 9. Entscheidungsvorlage für B02

Nichts davon ist entschieden. Versionsstand vom 24.12.2026.

| Frage            | Optionen                                                                                   | Empfehlung und Auswirkung                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js          | 24 LTS (neu: 24.24.0, Wartung bis 30.04.2028) oder 26 LTS (26.15.1, aktiv seit 28.10.2026) | **24 LTS**, exakte Patchversion in Versionsdatei, CI und Docker pinnen. CI und Container nutzen 24 schon. 26 wäre ein zweiter Wechsel im selben Umbau                                                                                                |
| pnpm             | 11.29.1 oder 12.30.1 (`latest`, Neuschreibung in Rust seit 08/2026)                        | **11.29.1**. Laut [pnpm](https://pnpm.io/blog/whats-different-in-pnpm-12) behält 12 Befehle und Lockdateiformat, ein späterer Wechsel bleibt damit klein                                                                                             |
| Turborepo        | 2.11.17                                                                                    | **2.11.17**, exakt gepinnt, erst in B02b                                                                                                                                                                                                             |
| Lockdatei        | aus `bun.lock` übernehmen oder neu auflösen                                                | `pnpm import` liest laut [Dokumentation](https://pnpm.io/cli/import) nur npm- und Yarn-Lockdateien. Also **neu auflösen** und die aufgelösten Versionen gegen `bun.lock` vergleichen. Direkte Abhängigkeiten sind exakt, transitive können abweichen |
| Workspaces       | `apps/web`, `apps/api`, `packages/engine`                                                  | **Diese drei.** Die Engine liest `data/`, das bleibt an der Wurzel. `scripts/` bleibt Wurzelwerkzeug. Keine leeren Pakete                                                                                                                            |
| Testrunner       | Vitest oder `node:test` für die zwei Bun-Dateien                                           | **Vitest.** Ein Runner weniger, der Referenzwächter liest dessen Bericht schon                                                                                                                                                                       |
| TypeScript-Start | `tsx` oder vorab kompilieren                                                               | **`tsx`**, ist festgelegt und läuft im Container                                                                                                                                                                                                     |
| Cache            | lokal oder Remote                                                                          | **Nur lokal.** Cache für Build, Typen, Lint und Unit-Tests. Nie für Browser, Offline, Hosted, Compose, Release und Referenzwächter. Eingaben: `data/`, `reference/game/`, Konfigurationen und Vite-Modus                                             |

### Testläufe in B03a und B03b

Vorschlag, als Prototyp erprobt (F4). Lokal und in der CI laufen beide Dateien im **einen** Vitest-Lauf. Ein zweiter Lauf würde den Bericht `.reference-vitest.json` überschreiben. Jeder Schritt ändert Erfassung, Bericht und Wächter im selben PR.

| Datei                                    | B03a                                                                                             | B03b                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `vite.config.ts`, `test.include`         | CLI-Testdatei ergänzen                                                                           | Wuling-Testdatei ergänzen                                                                          |
| Testdatei                                | `vitest` statt `bun:test`, `node --import tsx`, **Titel ausschreiben, gleich wie heute**         | `vitest` statt `bun:test`                                                                          |
| `packages/engine/sim/calculator.test.ts` | Kindprozess `node --import tsx` statt `bun`                                                      | keine Änderung                                                                                     |
| `reference-cases.json` und `.mjs`        | A03 und `runnerOf` auf `vitest`. Die 26 Namen bleiben                                            | neue Gruppe `B03b` mit den vier Wuling-Namen, Kennungsmuster lässt sie zu                          |
| `scripts/reference-cases.test.mjs`       | keine Änderung                                                                                   | erwartete Gruppenliste um `B03b` ergänzen                                                          |
| `scripts/ci-plan.mjs`                    | CLI-Datei in die Vitest-Filter, wenn `cli` gewählt ist. `bun run test:cli` und `--cli` entfallen | Wuling-Datei bei `acceptance`. `bun test` entfällt                                                 |
| `scripts/ci-plan.test.mjs`               | erwartete Filterlisten anpassen                                                                  | Driftprüfung der Abnahme auf den Vitest-Filter. Den Fall für `B03b` erzeugt der Test aus der Liste |
| `package.json`                           | `test:cli` mit `vitest run`. `check` ohne eigenen CLI-Lauf                                       | `check` ohne `bun test`                                                                            |

Abnahme je Schritt: `check` grün. Im Vitest-Bericht stehen 26 bestandene CLI-Fälle mit 26 verschiedenen Namen und nach B03b 4 Wuling-Fälle, je einmal. Ein gelöschter A03-Fall macht `check` und den CI-Job `code` rot. Ab B03b führt der Referenzwächter auch die vier Wuling-Namen, damit 92 statt 88 Fälle. Ein übersprungener, gelöschter oder nicht erfasster Wuling-Fall macht beide rot.

Den Bun-Leser, `--cli` und `.reference-cli.xml` räumt erst B06a ab. **Scope:** [#101](https://github.com/LittleDavide/Endfield-Werkbank/issues/101) nennt weder `vite.config.ts` noch `ci-plan.mjs` und dessen Test, [#102](https://github.com/LittleDavide/Endfield-Werkbank/issues/102) weder `vite.config.ts` noch die Dateien des Referenzwächters oder den Test der CI-Auswahl. Davide müsste beide Aufträge ergänzen. [#106](https://github.com/LittleDavide/Endfield-Werkbank/issues/106) nennt noch 88 Referenzen, B06a zählt dann 92.

### Host-Befehl des gepinnten Piloten

**B05** stellt im Compose-Job alle vier Smoke-Aufrufe um, auch den des Piloten vor dem Upgrade: `node --import tsx .cache/compose-pilot/apps/api/compose-smoke.ts`. Der Pilot bleibt auf `ac9c020`, sein Skript prüft weiter vor dem Upgrade die drei Pilot-Prüfsummen. Dafür braucht der Job `setup-node` und `pnpm install --frozen-lockfile`, heute installiert er nichts. **B06a** entfernt danach `setup-bun`.

«Ohne Bun» heisst: Host, CI-Einrichtung und neues Image. Der Bau des historischen Pilot-Images zieht in Docker weiterhin `oven/bun`.

### Übergang und grüne Zwischenstände

| Nach       | Installation | Muss grün sein                                                       | Bun noch nötig für                               |
| ---------- | ------------ | -------------------------------------------------------------------- | ------------------------------------------------ |
| B02a       | pnpm         | `pnpm run check`, Build, `e2e`, `e2e:offline`, `e2e:hosted`, Compose | Tests und Werkzeuge mit Bun, Container-Build, CI |
| B02b       | pnpm         | zusätzlich Turbo zweimal und nach geänderter Eingabe                 | wie B02a                                         |
| B03a, B03b | pnpm         | 26 CLI und 4 Wuling unter Node                                       | Katalogwerkzeuge, Browserserver, Container, CI   |
| B04a, B04b | pnpm         | Katalogtests, 127 Browser, 5 Offline, 2 Hosted ohne Bun              | Container, CI                                    |
| B05        | pnpm         | Compose mit Pilotupgrade, alle Smoke-Aufrufe unter Node              | CI-Einrichtung, Build-Stufe des Pilot-Images     |
| B06a       | pnpm         | `Checks (Chromium)` mit neuen Befehlen                               | Build-Stufe des Pilot-Images in Docker           |
| B06b       | pnpm         | frischer Klon ohne Bun unter Windows und Linux                       | nur Build-Stufe des Pilot-Images in Docker       |

Offen für B02a: Ob `bun run`, `bun test` und `bun build` mit den verlinkten `node_modules` von pnpm laufen, ist ungeprüft. Scheitert das, muss B02a die Lockdatei von Bun als zweite Wahrheit behalten oder B03 und B04 vorziehen. Zudem rufen CI und Dockerfile nach B02a noch `bun install` auf. B02a muss beide Aufrufe mit umstellen oder `bun.lock` bis B05 mitpflegen.

## 10. Rückfallweg

Jeder Schritt ist ein eigener PR auf `main`. Ein Fehlschlag wird durch Zurücknehmen dieses Merge-Commits behoben, der Referenzstand bleibt über seine SHA erreichbar. `bun.lock` und die Bun-Befehle bleiben, bis ihr Nachfolger belegt ist, und fallen erst in B06b. Der Werkzeugwechsel ändert kein Planformat und keine Speicherung. Das Katalog-Volume ist durch das Pilotupgrade in Compose abgedeckt.

## 11. Nicht geprüft

- Compose lokal. Das Image `node:24-bookworm-slim` ist lokal nicht vorhanden, Nachweis nur aus dem CI-Lauf auf `a511ee9`.
- Linux lokal mit Node 24. Der Playwright-Container bringt Node 26 mit, Node 24 unter Linux belegt nur die CI.
- `data:fetch`, `data:import`, Release-Lauf und ein voller CI-Lauf direkt auf `28d02ee`.
- Den B03-Prototyp nur unter Windows mit dem Bun-Setup, nicht unter pnpm, Linux oder in der CI.
- Den Pilot-Smoke unter Node nicht in Docker, mit Volume oder gefolgt von `upgrade`.
- Alle übrigen Nachfolger, ausser den in Abschnitt 7 genannten Proben.
