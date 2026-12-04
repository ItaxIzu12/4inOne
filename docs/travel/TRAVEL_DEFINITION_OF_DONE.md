# Lumiknot Travel — Definition of Done

Stand 04.12.2026 · gilt für jede Entwicklungsphase und jede Änderung im Bereich Reisen.

Eine Phase ist **fertig**, wenn alle zutreffenden Punkte erfüllt sind und der Abschlussbericht (§ 5) die echten
Ergebnisse nennt. Ein Punkt, der nicht erfüllt werden konnte, wird im Bericht mit Grund genannt – nie stillschweigend
übersprungen. Grundlagen: `docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md`, `docs/travel/TRAVEL_QUALITY_STANDARDS.md`,
`AGENTS.md` § 1 (Feature-Protokoll) und § 2.8 (Tests).

---

## 1. Vor dem Start

- [ ] `git status` geprüft – keine fremden, ungesicherten Änderungen werden überschrieben.
- [ ] Anforderung verstanden; betroffene Doku gelesen (`docs/REISEN_V1.md`, Spezifikation, bei UI die Design- und
      Markendokumente).
- [ ] Bestehender Code und Tests der Stelle angesehen; geprüft, ob es das Verhalten schon gibt.
- [ ] Auswirkungen geprüft: Rechte, Connections (Kalender, Heute, Finanzen, Haushalt), Demo, Offline, Datenexport,
      Aufräumen, Suche, Push/E-Mail.
- [ ] Freigabepflichtiges erkannt und vorher gefragt (`TRAVEL_ARCHITECTURE_PRINCIPLES.md` § 5).

## 2. Umsetzung

**Daten und Backend**
- [ ] Migrationen nur hinzufügend; `makemigrations --check` ohne offene Änderungen.
- [ ] Bestehende Daten bleiben unverändert; Dubletten durch DB-Regeln ausgeschlossen; IDs stabil.
- [ ] Geldbeträge als `Decimal`, Originalbetrag und -währung unverändert.
- [ ] Jede neue View: angemeldet, nur sichtbare Objekte, fremd = 404, nur lesbar = 403; neue Detail-View in
      `core/test_permission_matrix.py`.
- [ ] Eingaben begrenzt (Länge, Anzahl, Größe, Rate-Limit); keine Geheimnisse im Code; neue Einstellungen in
      `.env.example`, ohne Wert sicher aus.
- [ ] Neue personenbezogene Daten im Datenexport; Ablaufendes in `cleanup_expired`; neue Befehle mit Timer
      (`core/test_deploy_schedule.py`) oder begründet in `MANUAL`.

**Oberfläche**
- [ ] Nur bestehende Bausteine und Travel-Tokens; keine Hex-Werte, kein neues Designsystem, Logo nur über `<app-brand>`.
- [ ] Alle sechs Zustände vorhanden: Loading, Empty, Error, Success, Disabled, Offline.
- [ ] Formulare: Validierung im Backend, verständliche Fehlermeldungen am Feld, Fehler erst nach dem Absenden.
- [ ] Bestätigungsdialog bei Löschen und Unumkehrbarem; keine funktionslosen Knöpfe, keine Attrappen.
- [ ] Mobile First: 320–430 px, Tablet, Desktop ohne Querscrollen; Ziele ≥ 44 px.
- [ ] Barrierefreiheit: Tastatur, sichtbarer Fokus, Beschriftungen, `role="status"`/`"alert"`, Kontraste, reduzierte
      Bewegung, verständliche Sprache.
- [ ] Demo zeigt dasselbe Verhalten (oder sagt ehrlich, was sie nicht kann); Demo-Daten bleiben einheitlich
      (Sophie, Max, Lena, Jonas).
- [ ] Bilder nur nach `TRAVEL_QUALITY_STANDARDS.md` § 2.1; fremde Bilder vorher im Bildquellen-Register.

## 3. Tests (tatsächlich ausgeführt)

| Ebene | Befehl | Wann |
|---|---|---|
| Backend | `backend/.venv/bin/python -m pytest -q` (mindestens `reisen`, `connections`, `core/test_permission_matrix.py`, `datenexport`; vor Übergabe die volle Suite) | immer bei Backend-Änderungen |
| Django | `manage.py check`, `manage.py makemigrations --check --dry-run` | immer bei Backend-Änderungen |
| Struktur | `npm run check:architecture`, `npm run check:brand`, `npm run check:docs` | immer |
| Frontend Unit | `npx ng test --watch=false` | immer bei Frontend-Änderungen |
| Build | `npx ng build` (ohne Budget-Überschreitung) | immer bei Frontend-Änderungen |
| E2E Demo | `npx playwright test e2e/reisen*.spec.ts --project=chromium` | bei UI- oder Ablaufänderungen |
| E2E Full-Stack | `npx playwright test -c playwright.fullstack.config.ts <spec>` | wenn Backend und Frontend zusammenspielen |
| Barrierefreiheit | axe hell/dunkel bei 390 px und Desktop (in den E2E-Specs) | bei UI-Änderungen |
| Sichtprüfung | Browser-Vorschau 390 px und Desktop, hell und dunkel | bei UI-Änderungen |
| Deploy | `deploy/ci/check-deploy.sh` (bzw. CI-Job `deploy`) | bei Änderungen in `deploy/` |

Neue Funktion → neue Tests: Workflow und Zugriff durch andere Personen (Backend), Regeln mit Grenzfällen (Unit),
Nutzerablauf (E2E). Tests laufen nie gegen die echte Entwicklungsdatenbank. Alles muss grün sein; was nicht laufen
konnte, steht mit Grund im Bericht.

## 4. Dokumentation

- [ ] `docs/REISEN_V1.md`: was gebaut wurde, Migrationen, Endpunkte.
- [ ] `docs/DECISIONS.md`: neue oder geänderte Entscheidungen.
- [ ] Bei UI-Änderungen: `docs/DESIGN_SYSTEM.md` und `DESIGN.md` im selben Schritt; Token-Änderungen in
      `docs/DESIGN_TOKENS.md`.
- [ ] Bei Betrieb/Deploy: `deploy/ANLEITUNG.md`, `docs/GO_LIVE.md`, `.env.example`.
- [ ] `docs/reisen/REISEN_DEVELOPMENT_STATUS.md`: Phase, Stand, Testergebnisse, offene Punkte.

## 5. Abschlussbericht

1. geänderte Dateien;
2. neues bzw. geändertes Verhalten;
3. ausgeführte Tests und Befehle mit echten Ergebnissen;
4. offene Punkte, Einschränkungen und Annahmen;
5. ob eine Migration nötig ist;
6. Auswirkungen auf Sicherheit, Leistung und Ressourcen (oder „keine“).

Committen, pushen oder ausliefern nur auf ausdrücklichen Wunsch.
