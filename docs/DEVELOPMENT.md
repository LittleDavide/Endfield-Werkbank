# Entwicklung und Releases

`bun run check` prüft Formatierung, Typen, Lint, Tests und Build. Für Browsertests zuerst `bunx playwright install chromium`, danach `bun run e2e`. Die Browser-Konfiguration liegt in `config/playwright.config.ts`. Die Prettier-Regeln stehen in `package.json`. Architektur und Anforderungen stehen in der [Spec](SPEC.md).

`bun run e2e:offline` baut das statische Paket und prüft `dist/` in Chromium ohne Dev-Server, API und Internet. Konfiguration in `config/playwright.offline.config.ts`, Tests in `e2e-offline/`. Der Lauf gehört weder zu `bun run e2e` noch zu den GitHub-Checks.

## GitHub-Checks

Entwurfs-PRs starten keine Testjobs. «Ready for review» löst die vorgesehenen Checks automatisch aus, auch ohne neuen Commit. Wird ein PR wieder zum Entwurf, endet ein noch laufender PR-Check. Lokale Vorabtests bleiben Pflicht.

Jeder PR ausserhalb des Entwurfsmodus baut zusätzlich das Docker-Image und prüft die SPA und die Katalog-API über den veröffentlichten lokalen Port. Nach dem erneuten Erstellen des Containers müssen die SQLite-Dateien im selben Volume und die drei API-Prüfsummen erhalten sein. Der Job entfernt danach sein isoliertes Test-Volume.

Code-PRs in Review und Release-Läufe führen die volle Chromium-Suite aus. Nach dem Merge auf `main` laufen Code-, CLI- und Build-Checks und ein Browser-Kurztest. Reine Markdown-PRs verwenden den Formatcheck. Zusätzliche Bilddateien können den vollständigen Lauf auslösen. Neue Commits brechen ältere Läufe desselben PRs ab.
`Checks (Chromium)` ist der gemeinsame Abschlusscheck und wird nur grün,
wenn die für diesen Lauf vorgesehenen Jobs bestanden sind. Bei Browsertest-Fehlern liegen die verfügbaren
Testdetails für sieben Tage als Artefakt beim Lauf.

Mit einer angemeldeten [GitHub CLI](https://cli.github.com/) aus dem Repo:

```sh
gh workflow run ci.yml --ref main
gh run list --workflow ci.yml --branch main --limit 5
gh run watch RUN_ID --exit-status
gh run view RUN_ID --log-failed
```

`RUN_ID` ist die Nummer des gewünschten Laufs aus der Liste.
`bun run test:cli` testet den echten JSON-Aufruf über Datei und stdin sowie
Fehler auf stderr, ohne Browser oder Server. GitHub führt ihn in `bun run check`
automatisch aus.

Die Vertragsfälle liegen unabhängig vom Test-Runner unter
`packages/engine/data/fixtures/factory-cli/`: vollständige Anfragedateien und in
`cases.json` die handgeprüften Erwartungen (Zielstatus und Rate oder ein Teil der
Fehlermeldung). Der Test misst die Rate zusätzlich am zurückgelieferten Plan nach.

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

Die Web-App und der lokale JSON-Aufruf verwenden denselben Fabrikrechner. Der Aufruf benötigt Bun und die vorhandenen Projektabhängigkeiten, aber keinen laufenden Webserver und keinen API-Schlüssel.

1. Im Planmenü den bestehenden Plan als JSON exportieren.
2. In `request.json` unter `plan` das gesamte exportierte JSON-Objekt einfügen. `request` enthält die Regions-ID, die IDs der gesperrten Standorte und die gewünschten Ziele. IDs kommen aus dem Plan und den Datenpaketen, nicht aus den sichtbaren Anzeigenamen.
3. Aus dem Projektordner ausführen: `bun scripts/factory-proposal.ts request.json > result.json`. Programme können dasselbe JSON über stdin senden.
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
