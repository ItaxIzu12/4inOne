# Lumiknot Travel — Sicherheitsmodell

Stand 04.12.2026 · verbindlich. Wer was sehen und tun darf und wo das serverseitig erzwungen wird. Dateien:
`TRAVEL_DOCUMENT_SECURITY.md` · Datenschutz: `TRAVEL_PRIVACY_CONCEPT.md` · Bedrohungen und Restrisiken:
`TRAVEL_THREAT_MODEL.md`. Projektweite Regeln: `docs/SECURITY.md`.

Kennzeichnung: ✅ umgesetzt und getestet · ⚠️ teilweise · ❌ nicht umgesetzt.

---

## 1. Grundsätze

1. **Der Server entscheidet.** Jede Rechteprüfung liegt im Backend. Das Frontend blendet nur aus, was ohnehin
   abgelehnt würde.
2. **Unsichtbar heißt 404.** Fremde Objekte antworten mit 404, nie mit 403. So verrät eine Antwort nicht, ob es eine
   ID gibt. 403 gibt es nur für Sichtbares ohne Schreibrecht.
3. **Abfrage statt Nachprüfung.** Listen und Detailansichten laufen über dieselbe sichtbarkeitsgefilterte Abfrage
   (`reisen/access.py`). Ein vergessener Filter in einer View kann so nichts Fremdes liefern.
4. **Fail closed.** Jede API-Route verlangt eine Anmeldung, außer der Auth-Allowlist
   (`core/test_permission_matrix.py::test_fail_closed…`).
5. **Verknüpfungen geben nie Zugang** (Connection Engine, D7).

## 2. Rollen und Rechte

| Objekt | lesen | ändern / löschen | erzwungen in |
|---|---|---|---|
| Reise | Ersteller und alle Teilnehmenden | Ersteller und `OWNER` | `TripAccessPermission`, `access.trips_visible_to` |
| Inhalte (Packliste, Aufgaben, Programm, Ausgaben, Budget, Ausgleich) | wer die Reise sieht | Ersteller, `OWNER`, `EDITOR` (`VIEWER` nur lesen) | `TripContentAccessPermission`, `access.trips_editable_by` |
| Buchung „Nur ich“ | nur wer sie eingetragen hat | ebenso | `booking_moments.visible_bookings`, Queryset |
| ganze Buchungsnummer | nur wer sie eingetragen hat (`bookings/<id>/reference/`) | – | View, Serializer liefert nur `reference_hint` |
| Bordkarte | nur die eigene Person | nur die eigene Person | `owner=request.user` in jeder Abfrage |
| Reisedokument | Eigentümer:in; „Für Mitreisende“ freigegebene auch Teilnehmende | nur Eigentümer:in | `TravelDocumentViewSet.get_queryset`, `_own` |
| Ausweis/Visum | **nur** Eigentümer:in (nie teilbar) | nur Eigentümer:in | Serializer-Regel `PRIVATE_CATEGORIES` |
| Idee | Eigentümer:in; im Haushalt geteilte auch Haushaltsmitglieder (nur lesen) | nur Eigentümer:in | `idea_views` |
| Entwurf | nur Eigentümer:in | nur Eigentümer:in | `draft_views` (`owner=request.user`) |
| Teilnahme | wer die Reise sieht | `OWNER` (Rollen), jede:r sich selbst (verlassen) | `TripParticipantManagePermission` |

## 3. Schutz vor IDOR und manipulierten IDs

| Maßnahme | Stand |
|---|---|
| Detailobjekte nur aus der sichtbaren Abfrage (fremde ID → 404) | ✅ `core/test_permission_matrix.py`, `reisen/test_security.py` |
| `?trip=` sicher gelesen (`access.trip_id_param`): Text, negativ, riesig, SQL-Fragmente → leere Liste | ✅ |
| IDs in Adressen nur als 1–18 Ziffern (`core/converters.py`, `<id:…>`, Router `lookup_value_regex`): eine 25-stellige ID ergab auf PostgreSQL vorher einen 500er (bigint-Überlauf) | ✅ seit 04.12.2026 |
| Fremdschlüssel im Request (`trip`, `assignee`, `paid_by`, Zuordnung von Bordkarte zu Flug) gegen die sichtbaren bzw. teilnehmenden Objekte geprüft | ✅ Serializer, `test_permission_matrix::test_nobody_can_create_inside…` |
| `owner`, `created_by`, `role`, `household` aus dem Request werden ignoriert | ✅ `test_forged_owner_household_and_role_fields_are_ignored` |
| Rolle hochstufen (VIEWER → OWNER) | ✅ abgelehnt, `test_role_escalation_is_rejected` |
| entfernte Teilnehmende verlieren den Zugriff sofort | ✅ `test_removed_member_and_participant_lose_access_immediately` |

## 4. Bereichsübergreifende Verknüpfungen

| Maßnahme | Stand |
|---|---|
| Neue Verknüpfung nur über `connections/services.py`; die Engine prüft Zugriff auf beide Enden | ✅ |
| Verknüpfung auf ein privates Ziel bleibt für andere unsichtbar | ✅ `test_connections_never_reveal_a_private_target` |
| Brücken `connections/reisen/<id>/…` prüfen die Sichtbarkeit der Reise bzw. Ausgabe (fremd → 404); E11 nur für eigene Ausgaben | ✅ `reisen/test_security.py::test_connection_engine_…` |
| Abwesenheit im Haushalt: nur Name und Zeitraum, nur auf Wunsch | ✅ D34 |

## 5. Transport und Sitzungen

| Maßnahme | Stand |
|---|---|
| HTTPS erzwungen, HSTS ein Jahr inkl. Subdomains, sichere Cookies (Produktion) | ✅ `config/settings.py` (nur wenn `DEBUG=False`) |
| CSP über `django-csp`, `X-Content-Type-Options: nosniff` an Datei-Antworten | ✅ |
| `Cache-Control: no-store` an jeder Reisen-Antwort | ✅ `PrivateResponseMixin` |
| Schreib-Limit je Person (`reisen_write`), eigene Limits für Bordkarten-Upload und Ortssuche | ✅ |
| Datei-Downloads ohne eigenes Limit | ⚠️ bewusst: nur eigene bzw. freigegebene Dateien; Missbrauch trifft nur das eigene Konto |

## 6. Prüfungen

| Bereich | Tests |
|---|---|
| jede Detail-Route, Listen-Sweep mit Markern, Fail-closed | `core/test_permission_matrix.py` |
| fremde Reisen und Bordkarten, manipulierte IDs, Dateien, Downloads, Löschen, Connections, Logs | `reisen/test_security.py` |
| verformte Dateien und Parameter, Verlassen einer Reise, Kontolöschung, Export | `reisen/test_security_audit.py` |
| Sichtbarkeit und Schlüsselringe | `reisen/test_access_crypto.py` |
| Buchungen „Nur ich“, Nummer | `reisen/test_bookings.py` |
