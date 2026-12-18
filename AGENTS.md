# Endfield Factory Planner: Arbeitskontext

## Ziel und Umfang

- 2D-Web-App für Arknights: Endfield, bedienbar für Menschen und über JSON für LLMs. Die verbindliche Anforderung steht in [docs/SPEC.md](docs/SPEC.md); ein manueller Fabrikplan ist ein Abnahmetest, nicht das Produkt.
- Der Nutzer gibt verfügbare Ressourcen vor. Kein automatischer Ressourcenabbau und kein Bau ausserhalb des AIC ohne ausdrücklichen Auftrag.
- Nur dieses Repo und freigegebene Quellen verwenden. Im Zweifel vor externem Zugriff oder einer Änderung des Umfangs nachfragen.

## Arbeiten und prüfen

1. Zuerst Umfang und ein kleines, prüfbares Teilziel festlegen. Fehler vor einem Fix reproduzieren; bestehende Änderungen des Nutzers nicht verwerfen.
2. Pro Thema einen Branch und PR verwenden. Einen bestehenden PR auf seinem Branch verbessern. Nicht direkt auf `main` arbeiten. Vor einem Merge auf die Freigabe achten und nur bei grünen Checks mergen.
3. Vor dem Öffnen eines PRs die zur Änderung passenden Tests auf dem Branch ausführen und erst nach grünem Ergebnis öffnen. Für reine Doku genügt der Formatcheck der geänderten Dateien; für Code die betroffenen Unit-, CLI- oder Browsertests. Befehle und Ergebnis im PR nennen. Wenn ein nötiger Test nicht ausgeführt werden kann, den Blocker melden und den PR noch nicht öffnen.
4. GitHub Actions bleibt die Merge-Abnahme für `bun run check` (inklusive CLI-Vertrag) und Chromium. Lauf und Commit im PR nennen; nicht Geprüftes klar kennzeichnen. Die vollständige Suite nicht routinemässig zusätzlich lokal ausführen. Befehle für `gh` und den Release-Testmodus stehen in der [Entwicklungsdokumentation](docs/DEVELOPMENT.md).
5. Abnahme: Maschinen sinnvoll gruppieren, Fläche gut nutzen und unnötige Band-/Rohrumwege vermeiden. Durchsatz, gültige Ports und Bauregeln erhalten. Einen notwendigen Umweg begründen.

Für einen reinen Text- oder Styling-Fix kann ein Branch mit Präfix `cosmetic/` vor dem Öffnen des PRs gewählt werden. Prüfe den betroffenen Ablauf vorher im Browser und dokumentiere das Ergebnis im PR. GitHub überspringt nur Chromium, und nur wenn der Diff ausschliesslich erlaubtes CSS oder statische JSX-Texte ändert; `bun run check` bleibt Pflicht. Bei Logik, Rechner, Simulation, Import, CI oder unklarem Diff darf der Modus nicht verwendet werden. Manuelle Läufe, Releases und der bisherige Kurzlauf nach dem Merge bleiben unverändert.

## Wo was liegt

- `packages/engine/domain/`, `packages/engine/data/`, `apps/web/editor/`, `packages/engine/sim/`: Regeln und Simulation, ohne React, PixiJS oder DOM. Layoutänderungen über Editor-Befehle mit Undo. UI in `apps/web/ui/`, Darstellung in `apps/web/render/`, visuelle Werte über `apps/web/theme/`.
- `apps/api/`: Lese-Worker, D1-Migrationen, Import und lokale Abnahme. Browser-Worker und lokale Planspeicherung liegen in `apps/web/workers/` und `apps/web/storage/`.
- `scripts/factory-proposal.ts`: JSON-CLI für den gleichen Rechner wie die Web-App. Verhaltenstests an der öffentlichen Schnittstelle, UI-Abläufe in `e2e/`.
- `apps/api/import/industrialplanner.ts` pinnt den Datenstand. `bun run data:fetch` und `bun run data:import` erzeugen die Pakete für **Tal IV und Wuling**. Eigene Korrekturen in `data/overrides/` behalten; Maschinen, Rezepte und Standorte nicht im App-Code fest verdrahten.
- UI-Texte auf Deutsch, Code und Commit-Titel auf Englisch. Bei lokaler Arbeit keine sichtbaren Fenster ohne Rückfrage öffnen.

## UI-Design: Endfield-Werkbank

- Nutze den angenommenen Werkbank-Entwurf als Vorlage. Graphit für Rahmen, Kopfzeilen und Inspektortitel; helle, neutrale Flächen für Inhalte und Raster. Signalgelb markiert Hauptaktionen und aktive Zustände. Warn-, Fehler- und Logistikfarben behalten ihre Bedeutung. Keine neuen Akzentfarben, Glasflächen oder Pillen für einzelne Funktionen.
- Verwende die zentralen Werte aus `apps/web/theme/tokens.ts` und bestehende Komponenten und CSS-Muster, bevor du neue anlegst. Kantige Boxen, kompakte Abstände, Barlow Semi Condensed für Überschriften, Inter für Bedienung und JetBrains Mono für technische Werte. Keine lokalen Kopien von Farb- oder Abstandsangaben.
- Die Arbeitsfläche hat Vorrang: Kachelgrösse beibehalten, Werkzeugleiste einklappbar lassen und Details im Inspektor oder bei Bedarf im Dialog zeigen. Ein Modulwechsel darf den laufenden Plan, Standort und Arbeitszustand nicht zurücksetzen. Neue Module erst als verfügbar kennzeichnen, wenn sie benutzbar sind.
- Raster: Spielgetreue Maschinenbilder von oben, randlos in ihrer Grundfläche, ohne Namensschilder. Namen stehen in der Auswahl und im Inspektor. Förderbänder und Rohre bleiben gut erkennbar. Ein- und Ausgänge müssen mit Ausrichtung und aktivem Maschinenmodus übereinstimmen; nutze dafür die vorhandenen Portdaten.
- Rezepte: Zeige vorhandene Bilder des tatsächlichen Produkts anhand seiner Item-ID. Zutaten bleiben Text. Fehlt ein Bild, bleiben Name und Menge sichtbar. Vorschau und Übernehmen müssen unterscheidbar sein; übernimm Änderungen durch die vorhandenen Editor-Befehle.
- UI-Abnahme: Betroffene Abläufe mit demselben Wuling-Testplan auf breitem und schmalem Fenster prüfen. Tastatur und sichtbaren Fokus einschliessen. Status nie nur durch Farbe vermitteln. Je nach Änderung mindestens Maschinenwahl, Modus/Drehung und Ports, Rezeptwechsel oder Modul-Rückkehr prüfen. Nicht geprüfte Punkte benennen.

## Sicherheit von Anfang an

- Behandle das Repo bei jeder Änderung so, als wäre es bereits öffentlich. Die tatsächliche Sichtbarkeit bleibt davon unberührt.
- Keine Secrets oder privaten Daten in Git, PRs, Tests, Screenshots, Logs oder Build-Artefakten. Nutze Platzhalter in Beispielen, ignoriere lokale Secret-Dateien und speichere nötige CI-Secrets im Secret Store. Alles, was im Browser-Bundle landet (auch `VITE_*`), ist öffentlich und darf keine Secrets enthalten.
- Setze sichere Standardwerte und minimale Berechtigungen ein, validiere untrusted Eingaben an den Grenzen (z. B. Plan-JSON) und orientiere dich bei Web-Sicherheit an den OWASP-Empfehlungen. In CI keine Secrets oder Schreibrechte für nicht vertrauenswürdigen PR-Code. Prüfe neue Abhängigkeiten und sicherheitsrelevante Änderungen im Review.
- Wurde ein echtes Secret offengelegt, melde es und widerrufe oder rotiere es sofort. Löschen im nächsten Commit reicht nicht. Prüfe vor der öffentlichen Freigabe auch die Git-Historie, CI-Artefakte und enthaltene private Daten.

## Veröffentlichung

Repo-Sichtbarkeit, öffentliche Releases und Lizenzentscheidungen nicht eigenständig ändern. Der eigene Code steht unter MIT. Drittmaterial, insbesondere Spielgrafiken in `reference/game/`, ist davon ausgenommen. Quellen und rechtliche Hinweise stehen in `THIRD_PARTY_NOTICES.md`. Das private Hosting bleibt von einem öffentlichen Quellcode-Release getrennt.
