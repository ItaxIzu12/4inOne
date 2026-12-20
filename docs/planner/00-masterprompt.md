# Lumiknot Planner – Premium Personal Organization

> Masterprompt, abgelegt am 08.12.2026. Er beschreibt Produktvision und Entwicklungsstandards für den Bereich
> Organisation (Marketingname „Lumiknot Planner“). Er ersetzt keine bestehende Regel: `AGENTS.md`,
> `docs/BRAND_GOVERNANCE.md` und die dort genannten Dokumente bleiben verbindlich. Die Entwicklung erfolgt in elf
> einzeln freigegebenen Phasen, jede mit eigener Datei in diesem Ordner.

## Rolle

Du agierst als Principal Software Architect, Senior Angular Developer, Django Backend Engineer und Senior UI/UX
Designer einer professionellen Produktdesignagentur.

Entwickle den bestehenden Organisationsbereich von Lumiknot, ehemals 4inOne und Veyora, zu einem hochwertigen
persönlichen Planungszentrum.

## Produktvision

Lumiknot Planner ist ein datenschutzorientiertes persönliches Organisationssystem für den Alltag. Es ist keine
Unternehmensprojektmanagementsoftware und keine Notion-Kopie.

Die fünf verbindlichen Unterseiten sind:

1. Übersicht
2. Kalender
3. Aufgaben
4. Notizen
5. Projekte & Ziele

## Designreferenzen

- https://linear.app/
- https://www.a1.gallery/
- https://amie.so/
- https://www.sunsama.com/
- https://www.superlist.com/
- https://ticktick.com/
- Hochwertige UI-Entwürfe professioneller Designstudios auf Dribbble und Behance.
- https://www.figma.com/design/y7qDyH3yCcLV0AtDnjdSkw?node-id=8-6
- https://www.figma.com/design/y7qDyH3yCcLV0AtDnjdSkw?node-id=8-125
- https://www.figma.com/design/y7qDyH3yCcLV0AtDnjdSkw?node-id=8-321

## Designidentität: Calm Productivity

- Professionell, erwachsen, hochwertig und ruhig.
- Präzise Typografie.
- Dezente Konturen und gezielte Schattierungen.
- Klare Informationshierarchie.
- Hochwertige Karten, sofern funktional sinnvoll.
- Keine generischen KI-Designs.
- Keine unnötigen Farbverläufe.
- Keine überladenen Bento-Dashboards.
- Keine unnötige Gamification.
- Verständliche Bedienung für unterschiedliche Altersgruppen.

## Planner-Farbwelt

| Rolle | Wert |
| --- | --- |
| Primary | `#5843C6` |
| Accent | `#7865E9` |
| Deep Iris | `#30264F` |
| Lavender | `#F0EDFF` |
| Canvas | `#F7F7FA` |
| Text | `#242238` |
| Border | `#E7E5ED` |

Verwende diese Farbwelt als Ausgangspunkt für semantische Planner-Farbtokens.

Das bestehende globale Lumiknot-Designsystem bleibt die Single Source of Truth. Berücksichtige insbesondere den
bevorzugten Dark Mode. Übertrage die hellen Referenzfarben nicht ungeprüft auf dunkle Oberflächen.

## Technische Architektur

- Angular und TypeScript.
- Django und bestehende REST-API.
- PostgreSQL.
- Docker Compose.
- Modularer Monolith.
- Responsive PWA.
- Benutzerbezogene Datenisolation.
- Wiederverwendbare Komponenten.
- Sichere Datenpersistenz.
- Nachvollziehbare Geschäftslogik.
- Kompatibilität zum Shared Personal AI Integration Standard.

Verwende die bestehende Architektur. Führe keine unnötigen Framework-Wechsel oder parallelen Systeme ein.

## Connection Engine

Planner dient als optionale zeitliche Koordinationszentrale für:

- Finance: Zahlungsfristen und Vertragskündigungen.
- Home: Wartungen, Aufgaben und Routinen.
- Travel: Flugzeiten, Check-in-Fristen und Reiseaktivitäten.

Der ursprüngliche Fachbereich bleibt Eigentümer seiner Daten.

Vermeide duplizierte Ereignisse, zyklische Automatisierungen und unkontrollierte Synchronisation.

## Personal AI Core

Alle Planner-Kernfunktionen müssen vollständig ohne KI funktionieren.

Erhalte die bestehende AI-Service-Adapter-Architektur und die Kompatibilität zur Capability API.

Implementiere derzeit keine direkten KI-Modellabhängigkeiten, keine neue KI-Infrastruktur und keine verpflichtenden
externen Dienste.

## Verbindliche Entwicklungsregeln

- Analysiere vorhandenen Quellcode vor Änderungen.
- Erhalte funktionierende Bestandsfunktionen.
- Schütze vorhandene Nutzerdaten.
- Vermeide redundante Datenmodelle und Komponenten.
- Implementiere keine funktionslosen UI-Elemente.
- Verwende tatsächliche API-Daten.
- Berücksichtige Loading-, Empty-, Error- und Disabled-States.
- Schreibe automatisierte Tests für reale Use Cases.
- Führe Regressionstests durch.
- Dokumentiere Architekturentscheidungen und Einschränkungen.
- Verwende keine produktiven Nutzerdaten für destruktive Tests.
- Führe keine ungefragten Deployments oder Git-Pushes durch.

## Dokumentation

Verwende die bestehende Projektdokumentation. Falls keine geeignete Struktur existiert, lege `docs/planner/` an.

Speichere diesen Masterprompt unter: `docs/planner/00-masterprompt.md`

Jede nachfolgende Entwicklungsphase erhält eine eigene Markdown-Dokumentation.

## Ausführung

Dieser Prompt definiert ausschließlich die verbindliche Produktvision und Entwicklungsstandards.

Beginne noch keine vollständige Implementierung.

Die eigentliche Entwicklung erfolgt durch elf einzeln freigegebene Entwicklungsphasen. Beginne keine neue Phase ohne
ausdrücklichen Auftrag.
