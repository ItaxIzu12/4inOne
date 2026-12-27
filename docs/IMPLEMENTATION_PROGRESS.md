# Lumiknot: Umsetzungsstand

Stand 15.12.2026 (Finance-Abgleich; andere Bereiche haben eigene Phasenberichte). Kurzer Fortschrittsbericht je Phase. Details stehen in den verlinkten Berichten; hier nur, was
erledigt ist, was offen ist und welche Freigabe aussteht.

## Finanzen V1 (funktional abgeschlossen)

| Phase | Stand | Bericht |
|---|---|---|
| Bestandsaufnahme, Zielarchitektur (D21–D28) | ✅ | `docs/audits/FINANZEN_V1_IST_SOLL_2026-11-28.md`, `docs/FINANZEN_V1.md` |
| Rechenstelle, fünf Unterseiten, Übersicht | ✅ | `docs/FINANZEN_V1.md` § 12, Schritte 1–2d |
| Connection Engine (Reisen, Haushalt, Organisation) | ✅ | `docs/CONNECTION_ENGINE.md` § „Finance V1“ |
| UX- und Accessibility-Audit | ✅ 11 Korrekturen | `docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md` |
| Abschlussprüfung und Review | ✅ | `docs/audits/FINANZEN_V1_ABSCHLUSS_2026-11-29.md` |

Historischer Teststand (Review 29.11.2026, hier nicht erneut ausgeführt): Backend 1470, Frontend-Unit 606, E2E Finanzen/Connections 140, Full-Stack 15,
alle bestanden. Hinweis Betrieb: vor dem Server-Update eine Sicherung ziehen (Migration `0027` ist nicht atomar).

## Finanzen: Premium Frontend Refinement

| Schritt | Stand |
|---|---|
| Plan und Entscheidungen E1–E5 | Vom Nutzer freigegeben; keine ausstehende Erstfreigabe |
| Stufe 1: Handy, Tablet, Erfassen | Implementiert; ursprüngliches 280-px-Ziel nur teilweise erreicht, Details im Refinement-Plan |
| Stufe 2: Finance Evergreen | Implementiert; heutige Aktionsfarbe und Kopfkarte unterscheiden sich vom ursprünglichen Richtungsblatt |
| Unterseiten | Listenpriorität, Budgetkopfkarte und gezielter Sparbuch-Sprung implementiert; nicht alle ursprünglichen Stufe-3-Vorschläge pauschal abgeschlossen |
| Bewegung / weitere Neugestaltung | Kein neuer Schritt im aktuellen Auftrag begonnen |
| Angleichung 11.–12.12.2026 | Kontraste, expliziter Hellmodus in Tests, Sparbuch-Benennung und Diagramm-Privatsphäre bereits korrigiert (`52fc41b7`, `ea00f4de`) |
| Abgleich 15.12.2026 | Dokumentation aktualisiert; tatsächliche Testergebnisse in `docs/audits/FINANCE_ALIGNMENT_2026-12-15.md` |

Aktueller Aufbau: `docs/FRONTEND_CURRENT_STATE.md`. Der ursprüngliche Audit bleibt als historische Grundlage
in `docs/FRONTEND_DESIGN_AUDIT.md` erhalten. Aktueller Code und ursprüngliche Designempfehlung sind nicht identisch;
insbesondere Verlauf und Radien sind als offener Regelwiderspruch dokumentiert, nicht nachträglich freigegeben.

## Weiteres Vorgehen

Dieser Auftrag gleicht den bestehenden Finance-Stand ab. Er beginnt keine weitere Designphase und enthält
keinen Commit, Push oder Deployment. Weitere Bereichsarbeit folgt den jeweiligen aktuellen Aufträgen.
