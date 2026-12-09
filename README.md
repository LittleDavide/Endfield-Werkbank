# Endfield Werkbank

**Factory Planner** ist das erste Modul der Endfield Werkbank, eines inoffiziellen, kostenlosen Fanprojekts für **Arknights: Endfield**. Plane eine AIC-Fabrik in **Tal IV** oder **Wuling** und prüfe im Browser, ob deine Produktion mit den verfügbaren Ressourcen läuft.

## Was du damit machen kannst

- **Fabriken bauen:** Maschinen platzieren und drehen, Rezepte einstellen und Förderbänder und Rohre verlegen. Der Inspektor zeigt Anschlüsse, Kapazität und Laufzeit.
- **Produktion simulieren:** Depotzuflüsse vorgeben, Materialfluss und Durchsatz messen und Engpässe im Bericht nachschauen.
- **Fabrikrechner nutzen:** Ein Produktionsziel eingeben und einen Bauvorschlag berechnen. Einen passenden Vorschlag kannst du als separate Planvariante übernehmen.
- **Pläne sichern und teilen:** Pläne bleiben in deinem Browserprofil. Mit dem JSON-Export kannst du sie sichern oder in einem anderen Browser importieren.

## Einblick in die Werkbank

![Factory Planner mit einer gebauten Produktionslinie in Wuling](docs/screenshots/factory-planner-wuling.webp)

![Fabrikrechner mit den Ergebnissen für Jincao-Tee und Hetonit-Teile](docs/screenshots/factory-calculator-wuling.webp)

Das Beispiel in Tianwangping berechnet **2 Jincao-Tee und 3 Hetonit-Teile pro Minute** mit den vorgegebenen Depotzuflüssen.

## Lokal starten

Du brauchst **kein Konto, keinen API-Schlüssel und keine Datenbank**. Die App läuft lokal im Browser.

### Option A: Web-ZIP verwenden

1. Lade das Web-ZIP und die SHA-256-Prüfsumme aus [GitHub Releases](https://github.com/LittleDavide/Endfield-Werkbank/releases) herunter.
2. Entpacke das ZIP und öffne ein Terminal im Ordner mit der Datei `index.html`.
3. Starte mit installiertem Python 3 einen lokalen Webserver:

   ```sh
   python -m http.server 4173 --bind 127.0.0.1
   ```

4. Öffne [http://127.0.0.1:4173](http://127.0.0.1:4173).

Unter Windows kannst du mit installiertem Python-Launcher auch `py` statt `python` verwenden. Öffne die App nicht direkt über `file://`.

### Option B: Aus dem Quellcode starten

Installiere [Git](https://git-scm.com/), [Node.js 24](https://nodejs.org/) und [Bun 1.3.14](https://bun.sh/). Führe danach im Terminal aus:

```sh
git clone https://github.com/LittleDavide/Endfield-Werkbank.git
cd Endfield-Werkbank
bun install --frozen-lockfile
bun run dev
```

Öffne die im Terminal angezeigte Adresse, normalerweise `http://localhost:5173`.

### Deine ersten Schritte

Wähle eine Region und Baufläche. Gib im **Depot** ein, wie viel Material pro Minute verfügbar ist. Baue eine Linie oder berechne einen Vorschlag im **Fabrikrechner**. Starte danach die Simulation und prüfe den Durchsatz im Bericht.

Exportiere wichtige Pläne als JSON, bevor du Browser, Browserprofil, Adresse oder Port wechselst. Browser behandeln beispielsweise `localhost:5173` und `127.0.0.1:4173` als getrennte Speicherorte.

## Grenzen der Beta

- Der Rechner plant mit deinem Depotzufluss. Er plant keinen Rohstoffabbau und keinen Bau ausserhalb der AIC-Flächen.
- Nicht jede Spielregel ist abgebildet. Die direkte Kopplung von Leitungsverteilern ist noch nicht vollständig modelliert. Der Rechner kann machbare Lösungen übersehen. Prüfe Vorschläge vor dem Nachbauen im Spiel.
- Der Import unterstützt native Planner-JSONs im Schema v2. Alte v1-Pläne werden nicht unterstützt und nicht automatisch gelöscht.

## Lokale Tools und Entwicklung

Der Fabrikrechner lässt sich auch [per JSON im Terminal](docs/DEVELOPMENT.md#fabrikrechner-für-lokale-tools-und-llms) aufrufen. Web-App und CLI verwenden dieselbe Berechnung. Testbefehle, GitHub-Checks und der Release-Workflow stehen in der [Entwicklungsdokumentation](docs/DEVELOPMENT.md).

## Lizenz und Quellen

Der eigene Code steht unter der [MIT-Lizenz](LICENSE). Spielgrafiken, Logo und Marken sind davon ausgenommen. Die Herkunft steht in den [Hinweisen zu Drittmaterial](THIRD_PARTY_NOTICES.md) und der [Spieldaten-Referenz](reference/README.md). Das Projekt ist weder offiziell noch mit Gryphline oder Hypergryph verbunden.
