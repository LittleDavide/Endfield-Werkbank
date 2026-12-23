# Entscheidungen und offene Fragen

Diese Übersicht verdichtet den Gesamtentwurf v0.2 und die anschliessenden Arbeitsregeln. Vor einem neuen Issue den Status gegen Davides dokumentierte Antworten prüfen. Vorschläge bleiben offen, bis er sie bestätigt.

## Festgelegt

| Thema            | Entscheidung                                                                                                                              | Grund und Folge                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Betrieb          | Vollständig lokal, einfacher Einstieg auch für andere Nutzer, Compose optional                                                            | Spieler brauchen keinen eigenen Dienst und keinen redaktionellen Zugriff.                                   |
| Struktur         | Modularer TypeScript-Monolith mit dem [Ziel-Stack](ARCHITECTURE.md)                                                                       | Fachlogik über benannte Schnittstellen teilen. Bestehendes Verhalten vor dem Werkzeugwechsel sichern.       |
| Spieldaten       | Versionierte Daten und stabile IDs. PostgreSQL für die lokale Redaktion.                                                                  | Neue Patches ändern Werte und Beziehungen. Neue Mechaniken brauchen separat geprüfte Logik.                 |
| Datenpflege      | Agent bereitet vor, Davide prüft und bestätigt im Tool. Git-Veröffentlichung bleibt separat.                                              | Ungeprüfte Quellen oder unvollständige Vorschläge dürfen keinen aktiven Stand ersetzen.                     |
| Umsetzung        | Claude committet je Issue lokal. Davide pusht. [Claude](../../CLAUDE.md) erstellt und pflegt den PR und beantwortet Befunde.              | Ein begrenzter Diff bleibt einem Auftrag zugeordnet.                                                        |
| Vertretung       | Dot kann auf Auftrag die Planung einer freigegebenen Phase, Issue-Pflege und PR-Prüfung übernehmen. Codex verantwortet die Gesamtprüfung. | Ein Wechsel soll ohne vollständigen Chatverlauf funktionieren. Es gibt je Aufgabe einen aktiven Bearbeiter. |
| Veröffentlichung | Davide entscheidet über Architekturänderungen, Phasenwechsel, Merge und Release.                                                          | Kein Review oder CI-Erfolg erteilt diese Freigaben.                                                         |

## Vorschläge und offene Entscheidungen

| Spätestens vor        | Zu klären                                                                                                            | Vorläufige Empfehlung                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Erstem Aufgabenbranch | Integrationsbasis und SHA gemäss #72                                                                                 | Davides bestätigten sauberen Ausgangsstand verwenden.                                                                                                |
| B                     | Exakte Werkzeugversionen, Übergang der CLI-Befehle, verbindliche Prüfungen und Ausnahmen                             | Referenzen und heutigen CI-Stand zuerst erfassen.                                                                                                    |
| C bis E               | Freigegebene Quellen, Eventhistorie, Sprachen, Start der Patchpflege, Sammelauswahl und Exportziel                   | Bestehende Factory-Quelle zuerst prüfen. Pflege manuell anstossen, Konflikte einzeln entscheiden und zunächst in einen separaten Ordner exportieren. |
| F                     | Erstes Betriebssystem, Startprogramm, Datenupdates und Aufbewahrung früherer Stände                                  | ZIP und Clone erhalten. Manueller Import mit Vorschau, letztem funktionierendem und allen referenzierten Katalogen.                                  |
| G                     | Erste Wissensansicht, erlaubte Umbauten, Transfers, Fortschritt, Prioritäten und Dauerleistung gegenüber Vorratsziel | Rezeptansicht und bestehende Anlagen schützen. Ziele und Begrenzungen ausdrücklich abfragen.                                                         |
| H                     | Referenzcharaktere, Gegnerannahmen, Kennzahlen, Teamrotation und Teilabdeckung                                       | Mit einem belegten Skill und einem Partner beginnen. Fehlende Mechaniken ausweisen.                                                                  |
| I                     | Quellen, Sprachen, Umfang der Meldungen                                                                              | Zunächst kurze Meldung und Originalverweis.                                                                                                          |

Hosting, zentrale Konten, Synchronisation und native Apps sind zurückgestellt. Eine spätere Mobiloption begründet noch keine Abhängigkeit im heutigen Build.

## Änderungen nachvollziehbar machen

Im betroffenen Issue die offene Frage, Optionen, Empfehlung und blockierten Teil festhalten. Nach Davides Antwort hier den Beschluss mit Datum, Beleglink, Grund und Folgen ergänzen. Ersetzte Entscheidungen als überholt kennzeichnen. Bei Konflikten nur den betroffenen Schritt aussetzen und Fragen gebündelt vorlegen.
