# Wofür die Werkbank gebaut wird

Die Werkbank unterstützt Spieler von Arknights Endfield lokal bei Planung, Berechnung und Nachschlagen. Ein neuer Spielpatch soll sich in allen betroffenen Ansichten nachvollziehbar auswirken. Die Ziele stammen aus dem Gesamtentwurf v0.2. Der [Projektstand](CURRENT-STATE.md) zeigt, welche Arbeiten bereits beauftragt sind.

## Was Spieler erreichen sollen

| Bereich         | Nutzbarer Ablauf                                                                                                                     | Woran wir ihn prüfen                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Factory Planner | Eine Fabrik von Hand aufbauen, bestehende Pläne prüfen und reparieren.                                                               | Platzierung, Rotation, Ports, Flächen, Kontingente und Undo bleiben konsistent.                                                                                |
| Generator       | Produkt und Zielmenge mit begrenzten Ressourcen, Strom und Fläche vorgeben.                                                          | Ein algorithmisch erzeugter Vorschlag besteht die gemeinsame Bauprüfung und Simulation. Er nennt Engpässe und lässt sich vor Übernahme ansehen oder verwerfen. |
| Wissen          | Von einem Item zu Zutaten, Verwendungen, Maschinen, Orten und Mengen navigieren. Ausrüstung mit Werten und Bedingungen nachschlagen. | Varianten, Nebenprodukte, Eventrezepte und Kreisläufe bleiben verständlich. Ein Produktionsziel kann als Entwurf an die Factory gehen.                         |
| Builds          | Stufen, Ausrüstung, Waffen und Skills kombinieren und Schadenswerte vergleichen.                                                     | Ein Ergebnis lässt sich unter identischen Gegnerbedingungen bis auf aktive Effekte und Annahmen zurückverfolgen.                                               |
| Teams           | Mehrere Builds mit einer Abfolge von Aktionen prüfen.                                                                                | Die Ansicht erklärt, wann ein Effekt auf wen wirkt, ausbleibt oder ausläuft.                                                                                   |
| News            | Später freigegebene Meldungen nach Patch und Quelle lesen.                                                                           | Das übrige Werkzeug bleibt offline nutzbar.                                                                                                                    |

## Erster durchgängiger Erfolg

Davide erhält für ein Rezept einen belegten Änderungsvorschlag. Das lokale Tool zeigt Unterschiede und Auswirkungen. Er bestätigt die geprüfte Auswahl und veröffentlicht den geprüften Export über Git. Ein zweiter, frischer Clone kann mit diesem Stand lokal starten. Ein bestehender Nutzer kann seinen alten Plan weiter öffnen. Ein abgelehnter Vorschlag taucht in keiner Spielerausgabe auf.

## Grenzen

Kein Pflichtkonto, kein zentraler Dienst und keine Pflege-Datenbank beim Spieler. Einfache Einrichtung aus dem Repository und ein fertiges Paket sind die Zielwege. Compose bleibt optional. Native Apps für Android und iOS, Gerätesynchronisation und Hosting sind zurückgestellt. Die [Roadmap](ROADMAP.md) ordnet die Ausbauschritte ein.
