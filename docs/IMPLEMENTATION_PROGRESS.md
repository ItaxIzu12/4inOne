# Lumiknot: Umsetzungsstand

Stand 29.11.2026. Kurzer Fortschrittsbericht je Phase. Details stehen in den verlinkten Berichten; hier nur, was
erledigt ist, was offen ist und welche Freigabe aussteht.

## Finanzen V1 (funktional abgeschlossen)

| Phase | Stand | Bericht |
|---|---|---|
| Bestandsaufnahme, Zielarchitektur (D21–D28) | ✅ | `docs/audits/FINANZEN_V1_IST_SOLL_2026-11-28.md`, `docs/FINANZEN_V1.md` |
| Rechenstelle, fünf Unterseiten, Übersicht | ✅ | `docs/FINANZEN_V1.md` § 12, Schritte 1–2d |
| Connection Engine (Reisen, Haushalt, Organisation) | ✅ | `docs/CONNECTION_ENGINE.md` § „Finance V1“ |
| UX- und Accessibility-Audit | ✅ 11 Korrekturen | `docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md` |
| Abschlussprüfung und Review | ✅ | `docs/audits/FINANZEN_V1_ABSCHLUSS_2026-11-29.md` |

Letzter Teststand (Review 29.11.2026): Backend 1470, Frontend-Unit 606, E2E Finanzen/Connections 140, Full-Stack 15,
alle bestanden. Hinweis Betrieb: vor dem Server-Update eine Sicherung ziehen (Migration `0027` ist nicht atomar).

## Finanzen: Premium Frontend Refinement

| Schritt | Stand |
|---|---|
| Analyse Ist-Stand (Handy, iPad, Desktop, hell/dunkel) | ✅ `docs/FRONTEND_CURRENT_STATE.md` |
| Design-Audit und Bewertung der Referenz (Farben gemessen) | ✅ `docs/FRONTEND_DESIGN_AUDIT.md` |
| Plan mit Akzeptanzkriterien | ✅ Entwurf `docs/FRONTEND_REFINEMENT_PLAN.md` |
| Token-Vorschlag „Finance Evergreen“ | ✅ Vorschlag `docs/DESIGN_SYSTEM.md` › Finanzen |
| Richtungsblatt (Stageshow, iPhone) | ✅ `docs/audits/finanzen-frontend-2026-11-29/` |
| **Freigabe Plan und Entscheidungen E1–E5** | ⏳ wartet auf den Nutzer |
| Stufe 1 (Handy, iPad), Stufe 2 (Identität), Stufe 3 (Unterseiten), Stufe 4 (Bewegung) | ⏸ nicht begonnen |

In dieser Phase wurde am App-Code nichts geändert. Geändert hat sich nur der visuelle Audit
`e2e/finance-visual-audit.spec.ts`: Er nimmt jetzt Gerätegrößen über `FINANCE_AUDIT_SIZES` an.

## Danach

Dashboard (Prompt des Nutzers), dann die Landingpage.
