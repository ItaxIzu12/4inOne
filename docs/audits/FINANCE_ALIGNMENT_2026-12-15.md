# Lumiknot Finance: Abgleich von Dokumentation und Tests

Stand: 15.12.2026. Grundlage: `c60f7016`, Branch `reisen/verbindungen-analyse`.
Auftrag: auf dem aktuellen Stand weiterarbeiten, veraltete Dokumentation angleichen und betroffene Tests prüfen.

## Ergebnis und Umfang

Die zuvor offenen Implementierungskorrekturen waren bereits enthalten:

- `52fc41b7`: bereichsspezifische Schriftfarbe auf Startleitfaden-Aktionen; explizite helle Darstellung im
  Monatsauswahl-Test; angepasste Erwartungen im Finance-Lebenszyklus.
- `ea00f4de`: Erwartungen für Budgetkopfkarte, Navigation, Übersicht und Zeiträume aktualisiert; Sparbuch
  nur einmal als benannter Bereich; ausgeblendete Diagramme bleiben auch gegen spezifischere CSS-Regeln verborgen.
- Der iPhone-Test fixiert die Monatsmitte, damit der beabsichtigte Monatsrückblick an Tagen 1–7 nicht als
  Layoutregression fehlinterpretiert wird.

Der aktuelle Abgleich ändert **nur Dokumentation**. Keine Anpassung oder Abschwächung von Tests, keine Änderung
am Anwendungscode, keine neuen Abhängigkeiten, keine Migrationen und keine Änderung von Finanzregeln oder APIs.
Die fünf Demo-Reiter wurden zuvor im lokalen Browser geöffnet; Übersicht und Sparziele visuell angesehen.

## Geänderte Dokumentation

| Datei | Korrektur |
|---|---|
| `docs/FRONTEND_CURRENT_STATE.md` | Aktueller Aufbau und tatsächliche Theme-Implementierung; alte Gerätemessungen ausdrücklich historisch |
| `docs/FRONTEND_DESIGN_AUDIT.md` | Ursprüngliche Befunde nicht mehr als aktuelle Fehlerliste ausgegeben |
| `docs/FRONTEND_REFINEMENT_PLAN.md` | Freigaben, umgesetzte Teile und verbleibende Ziele getrennt |
| `docs/IMPLEMENTATION_PROGRESS.md` | Falsche Angaben „wartet auf Freigabe“/„nicht begonnen“ entfernt; historische Testzahlen gekennzeichnet |
| `docs/DESIGN_SYSTEM.md` | Ursprüngliche Token-Tabelle von tatsächlicher CSS-Implementierung getrennt; vorhandene Korrekturen nachgetragen |
| `DESIGN.md` | Kurzfassung des aktuellen Abgleichs |
| `docs/FINANZEN_V1.md` | Verweis auf aktuellen Stand und Testnachweis |
| dieser Bericht | Ausgeführte Prüfungen und Grenzen |

## Ausgeführte Prüfungen

Arbeitsverzeichnis für die folgenden Befehle: `frontend/`.

```sh
npx playwright test e2e/finance-navigation.spec.ts e2e/finance-overview-v1.spec.ts e2e/finance-periods.spec.ts e2e/finance-ux-audit.spec.ts e2e/budget-year.spec.ts e2e/private-finance.spec.ts e2e/mobile-domain-controls.spec.ts --project=chromium --workers=4 --reporter=list
```

**89 bestanden, keine fehlgeschlagen (2,3 Minuten).** Enthalten sind Navigation, Lifecycle mit simuliertem Backend,
CSV-nahe Oberflächenabläufe soweit in diesen Specs enthalten, Budget-/Jahresdarstellung, Betragsausblendung,
Tastatur und Fokus, Dialoge, Fehlerzustand mit erneutem Laden sowie mobile Bereichskontrollen. Die Suite prüft
unter anderem 320/375/390/393 px, iPad hoch 820 px und Desktop 1440 px. Axe prüft die in den Specs definierten
Ansichten/Dialoge hell und dunkel; daraus folgt keine vollständige WCAG-Zertifizierung.

Der erste Start des lokalen Testservers scheiterte an der Ausführungsbeschränkung für Port 4210 (`EPERM`).
Der anschließende Lauf mit erlaubtem lokalen Serverstart ist das oben genannte Ergebnis; keine Datenbank benutzt.

```sh
npm test -- --watch=false
```

**1.055 bestanden, 1 fehlgeschlagen (142 Testdateien).** Einziger Fehler: Zeitlimit von 5 Sekunden in
`src/app/features/travel/travel.spec.ts`, Test „Meine Reisen: the next trip is a boarding pass …“.
Keine Finance-Unit-Tests fehlgeschlagen. Der Gesamtlauf wird deshalb nicht als vollständig grün angegeben.
Gezielte Nachprüfung und Build-Ergebnis werden nach Abschluss unten ergänzt.

```sh
npm run check:architecture
npm run check:brand
npm run check:docs
```

Alle drei Prüfungen vor den Dokumentationsänderungen bestanden. Die abschließende Dokumentprüfung folgt nach
Fertigstellung dieses Berichts. `check:brand` prüft seine definierten Regeln, nicht sämtliche visuellen Markenregeln.

## Offene Einschränkungen und Entscheidungen

- Kein erneuter Backend-, Datenbank-, Docker-, Full-Stack- oder vollständiger browserübergreifender Lauf in diesem
  Dokumentationsabgleich. Frühere Backend- und Full-Stack-Ergebnisse sind keine aktuellen Testergebnisse.
- Keine neue komplette Screenshot-Matrix über sieben Breiten, kein echter iPhone-/iPad- oder Screenreader-Test.
- Das ursprüngliche Ziel einer Hauptzahl-Oberkante ≤ 280 px ist nicht als erfüllt dokumentiert; der bestehende
  iPhone-Test prüft ≤ 400 px bei Monatsmitte.
- Der aktuelle Code enthält Verlauf und 20-/24-px-Radien. Das widerspricht den flachen Vorgaben aus `AGENTS.md`
  und dem ursprünglichen Richtungsblatt. Die Dokumentation macht den Unterschied sichtbar und erteilt keine
  nachträgliche Markenfreigabe. Die aktuelle Gestaltung wurde in diesem Abgleich nicht überschrieben.
- Die E2E-Ausgabe enthält Angular-Warnungen zu Formular-Disabled-Bindungen und Collection-Tracking (NG0956).
  Die genannten Tests bestanden trotzdem; diese Warnungen sind nicht als behoben anzusehen.
- Keine neue Architekturentscheidung, keine nächste Designphase, kein Commit/Push und keine Bereitstellung.
