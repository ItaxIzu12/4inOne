# Lumiknot Travel V1 – Release-Checkliste

Stand 27.12.2026. `[x]` heißt: in dieser Prüfung ausgeführt oder am Code belegt. `[ ]` heißt: offen.

## 1. Software

- [x] Backend 2.754, Unit 1.127, Chromium 1.075, WebKit 74, Full Stack 39 bestanden (27./28.12.2026)
- [x] axe ohne Befund auf 36 Ansichten
- [x] Keine offenen Migrationen, `manage.py check` ohne Befund
- [x] Produktions-Build ohne Budget-Überschreitung
- [x] Rechte-Matrix, Datenexport und Sicherheits-Tests in der Backend-Suite
- [x] Bekannte Einschränkungen dokumentiert
- [ ] Änderungen dieser Prüfung committet, gepusht und in `main`
- [ ] CI für den endgültigen Stand vollständig grün

## 2. Blocker vor dem Betrieb mit echten Personen

- [ ] **B1** Impressum, Datenschutzerklärung und Nutzungsbedingungen rechtlich geprüft und eingesetzt
- [ ] **B2** Eigene `BOARDING_PASS_KEYS` und `TRAVEL_DOCUMENT_KEYS` gesetzt, getrennt vom Backup gesichert;
      `manage.py check --deploy` meldet `4inone.W004` nicht mehr
- [ ] **B3** Echtes Backup auf dem Server zurückgespielt, Bordkarte und Ausweis danach lesbar
- [ ] **B4** `BACKUP_REMOTE` eingerichtet, Datenträgerverschlüsselung bestätigt
- [ ] **B5** Backup erstellt, neue Images und nginx-Konfiguration eingespielt, `migrate` bis `reisen/0034`, kurze
      Aufbewahrung der Logs

## 3. Direkt nach der Auslieferung

- [ ] `pip-audit` und `npm audit` erneut ausgeführt
- [ ] VAPID-Schlüssel und Timer `4inone-push` aktiv, `systemctl list-timers` geprüft
- [ ] iPhone (Home-Bildschirm) und Android: Installation, Anmeldung, Push
- [ ] Bordkarte im Flugmodus geöffnet und mit einem echten Lesegerät oder zweitem Handy gescannt
- [ ] Reise geteilt, mit zweitem Konto geprüft, dass „Nur ich“ unsichtbar bleibt
- [ ] Ladezeit auf dem echten Server über Mobilfunk gemessen

## 4. Zurück, falls etwas schiefgeht

- [ ] Vorherige Images benannt und erreichbar; `reisen/0023`–`0034` sind additiv. Vor einem Rückschritt
      auf älteren Code prüfen, ob dieser die neuen Pflichtspalten verträgt, sonst Backup aus B5 zurückspielen

## 5. Entscheidung

| | |
|---|---|
| Software | **Ready with documented limitations** |
| Produktivschaltung | **gesperrt**, bis B1–B5 abgehakt sind |
| Freigabe durch / am | offen |
