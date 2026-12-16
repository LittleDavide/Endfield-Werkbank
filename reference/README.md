# Herkunft der Spieldaten und Icons

## Spieldaten

Das aktuelle [Tal-IV-Datenpaket](../data/packs/tal-iv.json) wird aus der gepinnten IndustrialPlanner-Registry erzeugt. Commit, Abrufdatum und MIT-Hinweis stehen im Paket. Die folgenden Quellen dokumentieren den Abgleich für das Vorgängerpaket am 28. und 29. Oktober 2026.

- Mengen und Zykluszeiten stammen aus den [Rezepttabellen des Talos-Wikis](https://endfield.wiki.gg/wiki/Template%3ARecipeTable).
- Die Maschinenleistung stammt aus der [Fabrikreferenz](https://wiki.nuts.fan/endfield/factory). Die Bandkapazität stammt aus [Flow Rate](https://endfield.wiki.gg/wiki/Flow_rate).
- Die regionale Geometrie stammt aus IndustrialPlanner, Revision `141c65906e8053597244534d08545a7960964a64`, mit [Bauflächendefinitionen](https://github.com/hsyhhssyy/IndustrialPlanner/blob/141c65906e8053597244534d08545a7960964a64/src/registry/base-definition.ts) und [Gebäudedefinitionen](https://github.com/hsyhhssyy/IndustrialPlanner/blob/141c65906e8053597244534d08545a7960964a64/src/registry/entity-definition.ts).
- Weitere Vergleichsquellen sind der [Verthalis Factory Simulator](https://endfield-simulator.up.railway.app/), das [IndustrialPlanner-Register](https://github.com/hsyhhssyy/IndustrialPlanner/tree/v3/src/registry) und [EndfieldData](https://github.com/rmxlinux/EndfieldData).

## Spiel-Icons

Die Grafiken unter [`game/`](game/) gehören ihren jeweiligen Rechteinhabern und fallen nicht unter die MIT-Lizenz des Codes. Siehe [Hinweise zu Drittmaterial](../THIRD_PARTY_NOTICES.md).

- Material- und Anlagenbilder stammen aus [IndustrialPlanner/item-icons](https://github.com/hsyhhssyy/IndustrialPlanner/tree/v3/public/item-icons) und [IndustrialPlanner/device-icons](https://github.com/hsyhhssyy/IndustrialPlanner/tree/v3/public/device-icons).
- Draufsichten und Busbilder stammen aus [IndustrialPlanner/3d-top-view](https://github.com/hsyhhssyy/IndustrialPlanner/tree/v3/public/3d-top-view) mit Ursprung im [Endfield Building Top-View Assets](https://github.com/hsyhhssyy/Endfield-Building-TopView-Assets). Die beiden Busbilder zeigen nach bisheriger Zuordnung Wuling.
- Das Logo stammt aus dem Header der [offiziellen Spielwebsite](https://endfield.gryphline.com/en-us).

Die IndustrialPlanner-Quellrevision lautet `cf39343723f8c2bacefc505bb98949b170acda64`. Das [Manifest](game/manifest.json) führt Quell-URL, Grösse und SHA-256 je Datei auf.

### Ergänzung für Tal IV (16. Dezember 2026)

Die Rezeptauswahl nutzt 49 zusätzliche Produktbilder anhand der exakten
Spiel-IDs. 42 kommen aus der oben genannten Revision; sieben neuere Icons
kommen aus [IndustrialPlanner, Revision 46b0491](https://github.com/hsyhhssyy/IndustrialPlanner/tree/46b0491749740b232f9bc352a1990c6135a6c1b1/public/item-icons).
Die Herkunft und Prüfsumme jedes Bildes stehen im Manifest. Das Protokolllager
verwendet in beiden Regionen dieselbe vorhandene, quadratische Draufsicht;
die Anschlüsse bleiben durch das jeweilige Datenpaket definiert.
