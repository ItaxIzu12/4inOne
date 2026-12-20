# Lumiknot Travel — Entdecken (System)

Stand 05.12.2026 · verbindlich. Entdecken ist der **persönliche, redaktionelle Inspirationsbereich** von Reisen: was
man sich selbst merkt, bevor daraus eine Reise wird. Kein weltweiter Reisekatalog, kein Buchungsportal, keine Preise,
Bewertungen oder Angebote. Oberfläche: `TRAVEL_DISCOVERY_UX.md`. Produkt: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`
§ 4.5. API: `TRAVEL_API_REFERENCE.md` § 3. Datenmodell: `TRAVEL_DATA_MODEL.md`.

---

## 1. Was gespeichert wird (`TripIdea`)

| Angabe | Feld | Regeln |
|---|---|---|
| Art | `kind` | Reiseziel, Sehenswürdigkeit, Unterkunft, Webseite, Notiz |
| Name | `title` | Pflicht, bis 120 Zeichen |
| Ort, Land | `place`, `country` | Freitext, kein Kartenanbieter |
| Kategorie | `category` | Natur, Städte, Kultur, Erholung, **Kulinarik**, **Abenteuer** (seit 05.12.2026), Sonstiges |
| Eigene Kategorie | `custom_category` | bis 40 Zeichen; ersetzt die Kategorie in der Anzeige und wird ein eigener Filter |
| Tags | `tags` | Liste, höchstens 8 zu je 30 Zeichen; „#“ vorn wird entfernt, Dubletten (Groß/klein egal) fallen weg |
| Favorit | `favorite` | persönlich; nie geteilt |
| Link | `url` | nicht vertrauenswürdig, § 4 |
| Notiz | `note` | bis 2000 Zeichen, nur Text |
| Wann passt es? | `season` | Freitext („April bis Juni“) |
| Eigenes Foto | `image` | privat, `core/files.py` (Inhaltsprüfung, EXIF entfernt), zählt zum Kontingent; nie Stock- oder KI-Bilder |
| Zuletzt übernommen in | `trip` | Reise oder Entwurf (`SET_NULL`) |
| Im Haushalt teilen | `shared_household`, `share_image` | E9: nur lesen; Reise, Favorit und Herkunft bleiben privat |

Höchstens 1000 Ideen je Person. Datenexport: alle Felder, Foto als Datei (`ideen` in `reisen.json`).

## 2. Suche und Filter

- API `GET ideas/`: `?category=`, `?kind=`, `?from=me|household`, `?favorite=true`, `?tag=` (genau, Groß/klein egal),
  `?search=` (Name, Ort, Land, Notiz, eigene Kategorie, Tags; höchstens 80 Zeichen). Unbekannte Werte werden ignoriert.
- Oberfläche filtert die geladene Liste sofort (`shared/idea-logic.ts › filterIdeas`): Suche ohne Rücksicht auf
  Groß/klein und Akzente („belem“ findet „Belém“), Ansicht (Alle · Favoriten · In Reisen), Kategorie oder eigene
  Kategorie, Art, Tag, Herkunft (nur wenn jemand im Haushalt teilt). Favoriten stehen oben.

## 3. Übernahme in Reisen

`POST ideas/<id>/adopt/` – **immer erst nach Bestätigung** im Dialog, nur für eigene Ideen (geteilte erst „Zu meinen
Ideen“), in einer Transaktion:

| `target` | legt an | Regeln |
|---|---|---|
| `event` | Programmpunkt (`TripEvent`) | Reise mit Schreibrecht, nicht abgesagt; Tag Pflicht, Uhrzeit optional (ohne = „ohne feste Uhrzeit“, `TRAVEL_PLANNING_SYSTEM.md`); Kategorie Kulinarik → Art „Essen“ |
| `stay` | geplante Unterkunft (`TripBooking` `STAY`, Status „Geplant“) | über den Reisezeitraum; nie „gebucht“ |
| `draft` | Entwurf ohne Zeitraum (E5) | höchstens 100 Entwürfe |

„Reise daraus planen“ (Reiseziel) öffnet weiterhin den Reise-Dialog vorbelegt; gespeichert wird erst dort.

**Übernommen werden:** Name, Ort (Adresse bei Unterkunft), Notiz und Link (Notiz gekürzt, Link ganz, zusammen höchstens
500 Zeichen). **Nicht:** Foto, Tags, Favorit, Teilen.

**Keine externen Buchungen**, keine Anfragen an Anbieter, keine Preise.

## 4. Herkunft und Dubletten

- **Herkunft:** `TripEvent.source_idea` und `TripBooking.source_idea` (`SET_NULL`). Die Idee zeigt unter
  `adoptions`, wohin sie übernommen wurde (nur Reisen, die die Person noch sieht). Mitreisende sehen am Eintrag nur
  `from_idea` („aus Entdecken“), nie die Idee, ihre Notiz oder ihr Foto. Wird die Idee gelöscht, bleiben die Einträge;
  nur die Herkunft entfällt.
- **Dubletten:** Steht in der gewählten Reise schon ein Eintrag **aus dieser Idee** oder **mit gleichem Namen**
  (Programmpunkt bzw. nicht stornierte Unterkunft, die die Person sieht), antwortet die API `409` mit `existing`
  (`type`, `id`, `trip`, `trip_title`, `title`, `from_idea`). Der Dialog erklärt das; erst „Trotzdem übernehmen“
  (`force: true`) legt an. Ein Entwurf entsteht nur, solange die Idee noch keine Reise und keinen Entwurf hat.

## 5. Sicherheit

- **Links sind nicht vertrauenswürdig** (`idea_views.clean_url`, Frontend `safeHref`/`urlError`): nur `http`/`https`
  mit Rechnername; abgelehnt werden `javascript:`, `data:`, `file:`, `ftp:` usw., Zugangsdaten in der Adresse
  (`https://nutzer:pw@…`), Leer- und Steuerzeichen, protokollrelative Adressen. Angezeigt nur als Host
  („example.org“), Link mit `target="_blank" rel="noopener noreferrer nofollow"` und `referrerpolicy="no-referrer"`.
- **Kein HTML:** Notizen, Tags und Namen sind Text; Angular bindet sie als Text, nirgends `innerHTML`.
- **Kein Abruf:** Der Server ruft gespeicherte Links nie ab – keine Vorschaubilder, keine Titel, keine SSRF-Fläche,
  kein Tracking (Test: `test_discovery.py › test_safe_link_is_stored_trimmed_and_never_fetched`).
- **Rechte:** Ideen sieht nur die Besitzerin, geteilte der Haushalt nur lesend. Übernehmen nur in Reisen mit
  Schreibrecht (`trips_editable_by`); eine VIEWER-Mitgliedschaft reicht nicht.

### 5.1 Falls später Link-Vorschauen kommen

Nicht gebaut und nur nach Freigabe (`AGENTS.md` § 1, neue Außenverbindung). Dann verbindlich:

1. Abruf nur in einem eigenen Hintergrunddienst, nie im Request der Person; ohne Cookies und Anmeldedaten.
2. Nur `http`/`https`, Ports 80/443; Rechnername **einmal** auflösen und gegen gesperrte Netze prüfen (Loopback,
   privat RFC 1918, Link-Local inkl. `169.254.169.254`, CGNAT, Multicast, IPv6 ULA/Link-Local, IPv4-mapped); an die
   **geprüfte IP** verbinden (kein zweites DNS – DNS-Rebinding).
3. Weiterleitungen höchstens 3, jede wie ein neuer Abruf prüfen.
4. Zeitlimit (z. B. 5 s), Größenlimit (z. B. 512 KB), nur `text/html`; nur Titel und Beschreibung als Text speichern,
   Bilder nie übernehmen (Bildrechte, Tracking).
5. Mengenbegrenzung je Person, Protokoll ohne Inhalte, abschaltbar je Person.

## 6. Tests

Backend `reisen/test_discovery.py` (CRUD, Kategorien, Tags, Favorit privat, Suche/Filter, unsichere Links, kein
Abruf, Übernahme als Programmpunkt/Unterkunft/Entwurf, Dubletten, Rechte, Herkunft beim Löschen, Datenexport) und
`test_ideas.py`, `test_idea_sharing.py`; Unit `shared/idea-logic.spec.ts`; E2E `e2e/reisen-entdecken.spec.ts`;
Full-Stack `e2e-fullstack/entdecken.spec.ts`.
