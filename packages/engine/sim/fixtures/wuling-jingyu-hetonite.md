# Hetonit-Teile aus Rohstoffen im Jingyu-Tal

Für den nativen JSON-Import in der Werkbank dient
[`wuling-jingyu-hetonite.v2.json`](./wuling-jingyu-hetonite.v2.json).
Die Referenz verwendet die vorhandene Wuling-Baufläche
`wuling_tianwangping_aid` (im Planner «Baustelle auf den Himmelskönigebenen»). Die übrigen
Bauflächen enthalten nur ihre feste Infrastruktur.

Für **0,6 Hetonit-Teile/min** benötigt die Montage 3 Hetonit/min. Die
Rezeptkette aus [dem Wuling-Paket](../../../../data/packs/wuling.json) bilanziert
sich im Dauerbetrieb wie folgt. Alle Mengen gelten pro Minute.

| Stufe                          | Verbrauch                           | Ausgabe                           |
| ------------------------------ | ----------------------------------- | --------------------------------- |
| Cuprium raffinieren und mahlen | 24 Cuprium-Erz, 24 sauberes Wasser  | 24 Cuprium-Pulver, 24 Abwasser    |
| Cuprium lösen                  | 24 Cuprium-Pulver, 24 Sedimentsäure | 24 Cuprium-Lösung                 |
| Cuprium-Lösung reinigen        | 24 Cuprium-Lösung                   | 6 Hetonit-Lösung, 6 Sedimentsäure |
| Ferrium raffinieren und mahlen | 3 Ferrium-Erz                       | 3 Ferrium-Pulver                  |
| Hetonit mischen                | 6 Hetonit-Lösung, 3 Ferrium-Pulver  | 3 Hetonit, 3 Abwasser             |
| Hetonit-Teile montieren        | 3 Hetonit                           | 0,6 Hetonit-Teile                 |

Der Depotzufluss beträgt 24 Cuprium-Erz, 24 sauberes Wasser, 18 Sedimentsäure
und 3 Ferrium-Erz pro Minute. Die Kläreinheit gibt 6 Säure/min über das Depot
an den Löser zurück. Der Plan beginnt mit leerem Depot und ohne vorgefüllte
Maschineneingänge.

Acht Produktionsmaschinen sind durch 18 Band- und 23 Rohrfelder verbunden.
Zwei kleine Busanschlüsse halten den Ferrium-Zulauf und die fertige Ausgabe
lokal; die Zwischenprodukte laufen direkt zwischen Maschinen. Nach zehn
Minuten Anlauf gehen je zehn Minuten 6 Hetonit-Teile, 270 Abwasser und 60
zurückgewonnene Säure ins Depot. Der Löser bezieht im selben Fenster 240 Säure.

## Vergleich mit dem Rechner

Der Vergleich beginnt mit der leeren Baufläche und demselben Depot. Das
folgende Kommando entfernt den Aufbau aus der Referenz, behält den festen
Sub-PAC und sperrt alle übrigen Wuling-Bauflächen.

```sh
jq '
  "wuling_tianwangping_aid" as $site
  | {
      version: 1,
      plan: (. | (.regions[0].sites[] | select(.id == $site).entities) |=
        map(select(.id == "hub-pac") | del(.config))),
      request: {
        regionId: "wuling",
        lockedSiteIds: [.regions[0].sites[].id | select(. != $site)],
        goals: [{
          id: "hetonite", kind: "production", siteId: $site,
          itemId: "item_copper_enr_cmpt", amount: 0.6, priority: 1
        }]
      }
    }
' packages/engine/sim/fixtures/wuling-jingyu-hetonite.v2.json |
  bun scripts/factory-proposal.ts -
```

Auf `dfa344e` meldet der Rechner **0/min** und die Suchgrenze. Der
Import- und Simulationsbeleg oben läuft unabhängig von dieser Suche.
