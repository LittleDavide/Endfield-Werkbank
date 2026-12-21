# Wuling · Bauflächen und Maschinenmodi

Teilprüfung für [#17](https://github.com/LittleDavide/Endfield-Werkbank/issues/17) vom 17.12.2026. Bezugspunkt ist das [Spielupdate vom 25.11.2026](https://endfield.gryphline.com/de-de/news/0740) (1.7). Geprüft wurde der [Planner bei `4e68f57`](https://github.com/LittleDavide/Endfield-Werkbank/tree/4e68f57daf2ec4c231e367b75f1cf79a8faf0e30) mit dem [Wuling-Paket](../data/packs/wuling.json). Die sieben Standort-IDs und sechs Modus-IDs unten stammen aus diesem Paket. PAK und AIK entsprechen PAC und AIC in den englischen Quellen.

**Ergebnis.** Fünf Kernflächen stimmen mit den öffentlich dokumentierten Grössen der Ausbaustufe II überein. Beide Anbaugebiete bleiben in der Spielprüfung eine eigene Kategorie. Die sechs Maschinenmodi erfüllen die in den Spieltexten beschriebenen Umwandlungen laut Paket. Die genauen Portzellen, Randzonen und der Verbrauch bei höherem Aktivierungszufluss sind im Spiel noch nicht verifiziert. Aus dem Abgleich ergibt sich keine gesicherte Korrektur der Bau- oder Simulationsregeln.

**Belegstatus.** „Bestanden“ gilt für die jeweils genannte Planner-Prüfung. Die datierten Gryphline-Mitteilungen belegen die Einführung von Inhalten. Endfield Tools spiegelt Spieltexte und Daten, das Talos-Wiki ist eine Community-Quelle. Deren Stand wurde am Prüftag abgelesen. Ein übereinstimmender Datenwert ist ein Sekundärbeleg. Die Tests prüfen die Werkbank. Eine eigene Messung im Spiel liegt nicht vor.

## Bauflächen

Die Tabelle [AIC Steward](https://endfield.wiki.gg/wiki/AIC_Steward#Wuling_City) (Talos-Wiki, Revision 82102) führt fünf Wuling-Kernflächen. Für jede gibt es ein Gegenstück im Paket. Umgekehrt haben nur fünf der sieben Paketzeilen einen PAK. Die [Standortauswahl](../apps/web/ui/planSession.ts) und der [Rechner](../packages/engine/sim/calculator.ts) berücksichtigen sechs Zeilen. `kind: sub` allein belegt keinen Sub-PAK.

Alle Zahlen sind Seitenlängen quadratischer Flächen in Feldern. „Spiel“ gibt die im Wiki genannten Stufen Start → I → II an. Im Planner ergibt sich die Gesamtbreite aus Kernbreite plus zweimal dem Rand. Die fünf PAKs beginnen im Planner bei (10, 10), Drehung 0°, vom linken oberen Rasterfeld (0, 0) aus. Für sie enthält das Paket keine weiteren festen Infrastruktureinträge.

| Paket-ID                           | Spiel, Rolle und Quelle                                                                                                                                                                                                       | Planner                                                        | Auswählbar                     | Abgleich                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| `wuling_protocol_core`             | [Wuling City](https://endfield.wiki.gg/wiki/AIC_Steward#Wuling_City) 40 → 60 → 80. [Haupt-PAK beim Eintritt in Wuling](https://endfield.gryphline.com/en-us/news/5200)                                                        | 80 + 2×10 = 100, PAK                                           | Ja                             | PAK belegt, Stufe II sekundär bestätigt                                                 |
| `wuling_tianwangping_aid`          | [Sky King Flats](https://endfield.wiki.gg/wiki/AIC_Steward#Sky_King_Flats) 30 → 40 → 50. [Dialog zum aufgestellten Sub-PAK](https://endfieldtools.dev/story/od-project-sky-king-flats-i/)                                     | 50 + 2×10 = 70, Sub-PAK                                        | Ja                             | Sub-PAK im Spieltext, Stufe II sekundär bestätigt                                       |
| `wuling_heart_repair_station`      | [Cardiac Remediation Station](https://endfield.wiki.gg/wiki/AIC_Steward#Cardiac_Remediation_Station) 30 → 40 → 50. [Aussenposten vom 17.04.](https://endfield.gryphline.com/en-us/news/0751)                                  | 50 + 2×10 = 70, Sub-PAK                                        | Ja                             | Aussenposten belegt, Stufe II sekundär bestätigt, genaue Zuordnung offen                |
| `stm_hongs_3`                      | [Xiranflow Cloudseeder STN](https://endfield.wiki.gg/wiki/AIC_Steward#Xiranflow_Cloudseeder_STN) 30 → 40 → 50. [Sub-PAK-Einsatz im Auftrag](https://endfieldtools.dev/story/outpost-cloudseeder-stn/)                         | 50 + 2×10 = 70, Sub-PAK                                        | Ja                             | Standort im Spieltext vorgesehen, Stufe II sekundär bestätigt                           |
| `wuling_old_dam_construction_site` | [Old Dam](https://endfield.wiki.gg/wiki/AIC_Steward#Old_Dam) 45 → 55 → 65. [Sub-PAK seit 25.11.](https://endfield.gryphline.com/de-de/news/0740), [Rebuilding a Home I](https://endfieldtools.dev/story/rebuilding-a-home-i/) | 65 + 2×10 = 85, Sub-PAK                                        | Ja                             | Sub-PAK belegt, Stufe II sekundär bestätigt                                             |
| `wuling_agricultural_land`         | [Anbaugebiet Wuling City](https://endfield.gryphline.com/en-us/news/9560)                                                                                                                                                     | 44 + 2×20 = 84, kein PAK, 38 Zaunteile, Terminal (25, 67) 90°  | Nein, `factoryPlanning: false` | Landwirtschaft belegt, Fabrikbaurecht und Masse nicht verifiziert                       |
| `wuling_yuanyuan_zhuang`           | [Anbau in Si’s Painting](https://endfield.gryphline.com/en-us/news/9560), [Garten des Anwesens](https://endfieldtools.dev/story/a-painting-open-for-business/)                                                                | 38 + 2×20 = 78, kein PAK, 36 Zaunteile, Terminal (58, 39) 180° | Ja                             | Landwirtschaft belegt, Zuordnung der Rastergrenzen und Fabrikbaurecht nicht verifiziert |

### Wann wird der PAK gesetzt?

Die folgenden Missionsziele aus dem Warfarin-Wiki (Spieldaten 1.7 vom 25.11.2026) ergänzen die Flächenprüfung. Die Nummern beziehen sich auf die Zielliste, da das Wiki vor einer unzuverlässigen Dialogreihenfolge warnt. Ein Platzierungsauftrag belegt weder die vollständige Freischaltkette noch die Position im Raster.

| Gebiet        | Mission und Ziel                                             | Was sich daraus ableiten lässt                                                                                                                          |
| ------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Haupt-AIK     | [e6m2, Ziel 6](https://warfarin.wiki/de/missions/e6m2)       | Der PAK wird am markierten Ort gesetzt. Die Einsicht in den Wuling-AIK-Plan folgt als Ziel 7.                                                           |
| Jingyu-Tal    | [e6m5, Ziel 4](https://warfarin.wiki/de/missions/e6m5)       | Sub-PAK nach dem Weg zur Qingbo-Palisade. Die Verbindung zum Aussenposten stützt der oben verlinkte Sky-King-Flats-Dialog.                              |
| Feranmut-Herz | [e8m5, Ziel 4](https://warfarin.wiki/de/missions/e8m5)       | Sub-PAK in dem von Xi Mo genannten Bereich. Die Zielliste allein ordnet ihn keiner konkreten Planner-ID zu.                                             |
| Yinglung-Pass | [f1m29d1, Ziel 3](https://warfarin.wiki/de/missions/f1m29d1) | Der Sub-PAK wird vor der Erforschung der Gasextraktion gesetzt.                                                                                         |
| Alter Damm    | [f1m31d1, Ziel 4](https://warfarin.wiki/de/missions/f1m31d1) | Der Sub-PAK kommt vor der Erforschung der Schmiedezündung und dem Bau der Schmiede. Deren Platzierung im Auftrag belegt keine feste Startinfrastruktur. |

[Das Spielhandbuch](https://endfieldtools.dev/guides/tutorials/factory/#expansion-management-system) beschreibt den Ausbau beim Verwalter. Die Werkbank plant mit festen Kernmassen. Damit lässt sich aus einem gültigen Plan keine Aussage über die aktuelle Ausbaustufe eines Spielstands ableiten. Die [Mitteilung vom 15.10.](https://endfield.gryphline.com/en-us/news/9560) beschreibt den fortschrittsabhängigen Auto-Farmer für die beiden Anbaugebiete. Sie belegt dort keine zusätzliche AIK-Fabrik. Ob alle sechs Modi im Spiel in Yuanyuan gebaut werden dürfen, bleibt offen.

## Maschinen und Freischaltungen

[Gryphline vom 17.04.](https://endfield.gryphline.com/en-us/news/0751) führt die Kläreinheit mit Wuling AIK III ein. [Gryphline vom 16.07.](https://endfield.gryphline.com/en-us/news/5200) nennt Gasreinigung und beide Transmutationen. Im [gespiegelten Wuling-Forschungsbaum](https://endfieldtools.dev/aic-tech-tree/) ergeben sich aus den direkten Vorgängern (`pre`) zwei Ketten.

- Liquid Refining → Purification (`tech_jinlong_3_liquid_purifier_1`) → Gas Purification (`tech_jinlong_4_liquid_purifier_mode_1`). Der Gasmodus hat einen eigenen Forschungsschritt.
- Reactor Expansion → Fluid-Gas Transmutation (`tech_jinlong_4_transmuter_1`) → Solid-Gas Transmutation (`tech_jinlong_4_transmuter_2`). Jeder Transmuter hat zwei Umwandlungsrichtungen.

Die [Kläreinheit](https://endfieldtools.dev/aic-tech-tree/purification-unit/), der [Flüssigkeit-Gas-Transmuter](https://endfieldtools.dev/aic-tech-tree/fluid-gas-transmuting-unit/) und der [Feststoff-Gas-Transmuter](https://endfieldtools.dev/aic-tech-tree/solid-gas-transmuting-unit/) sind jeweils mit 5×5 und Strombedarf 50 beschrieben. Beides stimmt auf Familienebene mit allen sechs Paketzeilen überein. Die Werkbank bietet sie ohne Abfrage des Forschungsstands an. Die Forschungsdaten belegen keine individuellen Missionsvoraussetzungen und keine Bauberechtigung pro Standort.

### Portvergleich

Die Tabelle nennt die **Planner-Ports bei 0°**. W1,3 bezeichnet die zwei Westanschlüsse mit Index 1 und 3. Für 90°, 180° und 270° ersetzt man jede Seite durch die um ein, zwei oder drei Schritte im Uhrzeigersinn folgende Seite (N → E → S → W → N). Der Index bleibt gleich. Im [Portmodell](../packages/engine/domain/ports.ts) zählt er ab 0 im Uhrzeigersinn. Die inneren Randzellen für Index `i` sind N (i, 0), E (4, i), S (4−i, 4), W (0, 4−i). Der Inspektor zeigt den Index plus eins.

| Modus-ID                   | Spielregel mit Beleg                                                                                               | Eingänge ohne Aktivierung | Ausgänge         | Aktivierung          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------- | ---------------- | -------------------- |
| `liquid_purifier_1`        | [Lösungen reinigen](https://endfieldtools.dev/guides/tutorials/factory/#purification-unit)                         | W1,3 Rohr                 | E1,3 Rohr        | entfällt             |
| `liquid_purifier_1_gas`    | [Gas mit Separatorkernen reinigen](https://endfieldtools.dev/guides/tutorials/factory/#purification-unit-gas-mode) | W2 Gas, N0–4 Band         | E1,3 Gas         | entfällt             |
| `transmuter_1_gastrans`    | [Flüssigkeit → Gas](https://endfieldtools.dev/guides/tutorials/factory/#fluid-gas-transmuting-unit)                | W1,3 Flüssigkeit          | E1,3 Gas         | N2 flüssiges Xiranit |
| `transmuter_1_liquidtrans` | [Gas → Flüssigkeit](https://endfieldtools.dev/guides/tutorials/factory/#fluid-gas-transmuting-unit)                | W1,3 Gas                  | E1,3 Flüssigkeit | N2 flüssiges Xiranit |
| `transmuter_2_gastrans`    | [Feststoff → Gas](https://endfieldtools.dev/guides/tutorials/factory/#solid-gas-transmuting-unit)                  | N1,3 Band                 | E1,3 Gas         | N2 Xiragen           |
| `transmuter_2_solidtrans`  | [Gas → Feststoff](https://endfieldtools.dev/guides/tutorials/factory/#solid-gas-transmuting-unit)                  | W1,3 Gas                  | S1,3 Band        | N2 Xiragen           |

**Status für alle sechs Zeilen.** Umwandlungsrichtung und gegebenenfalls Aktivierungsstoff stimmen mit den Spieltexten überein. Die Planner-Tests bestanden für alle 24 Kombinationen aus Modus und Drehung. Die Tests vergleichen mit dem Paket. Im Spiel sind Anzahl, Position, Richtung und zulässige Medien der einzelnen Ports noch nicht verifiziert. „Rohr“ bedeutet bei der flüssigen Kläreinheit, dass im Paket kein `fluidDomain` gesetzt ist. Daraus folgt keine Freigabe für Gasrezepte.

Die [Portzuordnung](../data/overrides/wuling.json) setzt für alle vier Transmuter-Modi `N:2`. Damit liegt die Aktivierungszelle im Planner nacheinander bei (2, 0), (4, 2), (2, 4) und (0, 2). Der [Import](../apps/api/import/pack-import.ts) errechnet aus einem internen Verbrauchskanal je Modus 1 Einheit pro 10 s, also 6/min. Die [Simulation](../apps/api/import/transmuter-activation.test.ts) prüft diesen Verbrauch getrennt vom Rezept sowie fehlende und falsche Versorgung. Das Talos-Wiki nennt für [flüssiges Xiranit, Revision 81938](https://endfield.wiki.gg/wiki/Fluid-Gas_Transmuting_Unit#Usage) und [Xiragen, Revision 83436](https://endfield.wiki.gg/wiki/Solid-Gas_Transmuting_Unit#Usage) jeweils **6/min als Mindestzufluss**. Die Spieltexte fordern einen stetigen Zufluss. Ob ein höheres Angebot zu Mehrverbrauch führt, bleibt offen.

## Wiederholbare Abnahme

- [Paket und Drehungen](../apps/web/tests/wuling-pack.test.ts), [Platzierung](../packages/engine/domain/placement.test.ts), [Gasumgebung](../packages/engine/sim/gas-environment.test.ts) und [Rechner](../packages/engine/sim/calculator.test.ts) prüfen unter anderem Standortfilter, Rand, Portgeometrie, Aktivierungsversorgung und Negativfälle. Der [Rezeptabgleich](WULING_RECIPES.md) bleibt separat.
- [Browser](../e2e/placement.spec.ts) prüft sechs Standortoptionen und die Rechnerauswahl. [Maschinentests](../e2e/wuling-machines.spec.ts) und [Bildtests](../e2e/machine-illustrations.spec.ts) prüfen Palette, Drehungen und Inspektor. Die [Bildherkunft](../reference/README.md) ersetzt keine Ingame-Draufsicht.
- Zusätzliche Stichprobe über `createEditor(model).getState().preview` auf den sechs auswählbaren Startlayouts, jeweils alle sechs Modi in vier Drehungen. Auf jeder Seite die orthogonale Cursor-Koordinate auf 35 setzen. Beim 5×5-Werkzeug die äusserste Zelle bündig an die Kerngrenze legen (`valid`), ein Feld in den Rand schieben (`border`) und ein Feld über die Gesamtgrenze schieben (`outside`). Alle 1 728 Vorschauen entsprachen diesen Ergebnissen. Auch in Yuanyuan akzeptiert der Planner die sechs Modi im Kern.

```sh
bun run test apps/web/tests/wuling-pack.test.ts packages/engine/domain/placement.test.ts apps/api/import/transmuter-activation.test.ts packages/engine/sim/gas-environment.test.ts packages/engine/sim/calculator.test.ts
bun run e2e e2e/wuling-machines.spec.ts e2e/machine-illustrations.spec.ts e2e/placement.spec.ts --grep 'Wuling|purifier|all four rotations|allows logistics' --workers=2
```

## Kleinste noch nötige Spielnachweise

Je Aufnahme Spielversion, Gebiet, Ausbau- bzw. Forschungsstand und zugehörige ID festhalten. Ein kurzer zusammenhängender Clip kann mehrere Prüfungen abdecken.

1. **Fünf PAK-Flächen.** Je Standort Ausbauanzeige und vollständige Draufsicht mit sichtbarem Raster, PAK-Anker und fester Infrastruktur zeigen. An allen vier Kanten mit derselben Maschine die letzte zulässige und erste gesperrte Position markieren. Den Logistikrand separat mit einem Band prüfen. Für die Freischaltung genügt die sichtbare Bedingung im Spiel. Bei Cardiac Remediation und Cloudseeder insbesondere den gesetzten Sub-PAK zeigen.
2. **Zwei Anbaugebiete.** Je Gebiet die Karte mit Gebietskennung, Terminal und Zaunverlauf zeigen. Im freien Innenfeld ein Anbauwerkzeug und eine normale Produktionsmaschine mit Platzierungsstatus vergleichen. Bei Ablehnung den Grund einblenden. So lassen sich fehlende Forschung und Gebietssperre unterscheiden.
3. **Sechs Modi.** Pro Familie die Forschungsansicht mit Voraussetzungen und beide Modi im selben Raster aufnehmen. Je Modus durch vier Drehungen schalten, Anschlüsse mit Pfeilen und Medium zeigen. Bei unklarer Anzeige passenden und unpassenden Anschluss versuchen. Die Belegbilder mit den Randzellen oben vergleichen.
4. **Aktivierung.** Je Transmuter einen separaten, messbaren Aktivierungszulauf nutzen. Für beide Richtungen nach dem Anlaufen über 60 s bei 6/min und darüber Eingangszähler und abgeschlossene Zyklen erfassen. Wenn möglich knapp unter 6/min testen, sonst die kleinste verfügbare Stufe darunter protokollieren. Rezeptzufluss und Puffer getrennt erfassen. Ein eingeblendeter Sollwert belegt die Anforderung, für den tatsächlichen Verbrauch braucht es die Zählerdifferenz.

## Vom Modeler erzwungene Baulimits

Die Werkbank plant wie bei den Flächenmassen mit maximalem Ausbau, nicht mit dem individuellen Spielstand. Die Grenzwerte stehen getrennt vom Rezeptkatalog in [modeler-build-limits.json](../data/modeler-build-limits.json), damit sie auch im Offline-Editor und mit dem bestehenden D1-Katalog gleich gelten.

- Der [AIK-Verwalter](https://endfield.wiki.gg/wiki/AIC_Steward#Wuling_City) listet getrennte Höchstzahlen für Depotbus-Anschlüsse und -Segmente: 2/25 im Haupt-AIC, 2/12 in den drei 50×50-Sub-PAK-Flächen und 3/35 am Alten Damm.
- Wulings [Depotbus-Spielanleitung](https://endfieldtools.dev/guides/tutorials/factory/#wuling-depot-bus) verlangt eine Verbindung der Segmente zu einem Anschluss innerhalb des AIK-Kerns. Der Modeler sperrt deshalb auch einen Busumbau, der noch verbaute Segmente oder Ein-/Auslader abhängt. Die beiden Anbauflächen ohne PAK haben kein Depotbus-Baubudget.
- Das [Wuling-AIK-Forschungsmenü](https://endfieldtools.dev/aic-tech-tree/?plan=wuling#frequently-asked-questions) beschreibt bis zu 16 Himmelsschmieden über die ganze Region, nicht 16 pro Baufläche.
- Bereits gespeicherte oder importierte Entwürfe werden nicht stillschweigend verändert. Der Modeler zeigt die Verstösse direkt am Bauteil und die verwendeten Limits in der Statusleiste. Ein simulierbarer Entwurf ist damit kein Nachweis, dass er im Spiel nachgebaut werden kann.

- Die [Spielanleitung für Förderbänder](https://endfieldtools.dev/guides/tutorials/factory/#transport-belt) beschränkt sie auf den AIK-Kern. Der Modeler prüft das für Bänder und Bandgeräte beim Platzieren, Ziehen, Verschieben und Einfügen. Der separat konfigurierbare Rohrrand gilt weiterhin nur für Rohrlogistik.

Weitere exakte Ingame-Grenzen, einzelne Anschlusspositionen und die Freischaltstufen eines konkreten Spielstands bleiben ausserhalb dieser Prüfung. Unbelegte Limits werden nicht ergänzt.
