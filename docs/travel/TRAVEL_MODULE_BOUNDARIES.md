# Lumiknot Travel — Modulgrenzen

Stand 04.12.2026 · verbindlich. Was ein Modul verantwortet, wen es importieren darf und welche internen
Schnittstellen andere nutzen. Fachliche Einordnung und Entscheidungen: `docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md`.

Grundregel: **Abhängigkeiten zeigen nur nach unten** (UI/API → Fachlogik → Daten → core). Kein Fachmodul
importiert eine View; keine View importiert eine andere View-Datei. Zyklen sind verboten.

---

## 1. Backend (`backend/reisen/`)

### 1.1 Ebenen

```
Ebene 4  API        urls.py · views.py · draft_views.py · idea_views.py · document_views.py · boarding_views.py
                    serializers.py (Validierung) · permissions.py (eine Reise) · view_mixins.py · throttling.py
Ebene 3  Fachlogik  access.py · lifecycle.py · booking_moments.py · boarding.py · boarding_match.py · documents.py
                    expense_fx.py · split.py · push_reminders.py · airports.py · timezones.py
Ebene 2  Sicherheit crypto.py
Ebene 1  Daten      models.py (Modelle, Manager, Constraints) · migrations/
Ebene 0  core       core.fx · core.files · core.currencies · core.households · core.push_delivery · core.webpush
                    core.throttling · core.registry · core.invitations · core.idempotency
Andocken            core_hooks.py (meldet Reisen bei core an) · management/commands/
```

Ein Modul darf nur Module **derselben oder einer tieferen Ebene** importieren. Ausnahme: `permissions.py` liegt in
Ebene 4, hält aber die Konstante `WRITABLE_ROLES`, die `access.py` mitnutzt (reine Konstante aus `models`, kein DRF-
Verhalten) – so gibt es die Rollenregel nur einmal.

### 1.2 Module und Verantwortung

| Modul | verantwortet | darf importieren | wird genutzt von |
|---|---|---|---|
| `models.py` | Schema, Manager `DatedTripManager` (Entwürfe aus), DB-Regeln | `core.currencies` | allen |
| `crypto.py` | Schlüsselringe `BOARDING`, `DOCUMENTS` | – (Django-Settings) | `boarding`, `documents`, Buchungen (`views`, `serializers`) |
| `access.py` | Sichtbarkeit und Bearbeitbarkeit als Abfragen | `models`, `permissions.WRITABLE_ROLES` | allen Views, `core_hooks`, `connections` |
| `lifecycle.py` | Lebenszyklus: Zustand ableiten, Statusübergänge, Erinnerungs-Abfrage (einzige Stelle für Statusregeln) | `models` | `serializers`, `views`, `push_reminders`, `connections.today/suggestions/auto_links` |
| `booking_moments.py` | Momente aus Buchungen (Kalender, Heute, Push) | `models` | `push_reminders`, `connections.auto_links`, `connections.today` |
| `boarding.py` | Bordkarten lesen (BCBP, .pkpass, Bild/PDF), Code verschlüsseln | `crypto` | `boarding_views`, `serializers` (`masked_pnr`) |
| `boarding_match.py` | Bordkarte ↔ Flugbuchung zuordnen | – | `boarding_views` |
| `documents.py` | Dokument-Verschlüsselung, Kontingent, Klartext lesen | `crypto` | `document_views`, `idea_views` (Bilder) |
| `expense_fx.py` | Kurs-Schnappschuss für Ausgaben | `core.fx` | `serializers`, `views` |
| `split.py` | Kostenausgleich zwischen Mitreisenden | `models` | `views` |
| `push_reminders.py` | wann welche Push-Erinnerung fällig ist | `models`, `booking_moments`, `core.push_delivery`, `core.webpush` | Befehl `send_push_notifications` |
| `airports.py`, `timezones.py` | Flughafen → Zeitzone, Ortszeit → UTC | – | `serializers` |
| `serializers.py` | Eingaben prüfen, Ausgaben formen | Ebene 1–3, `core.fx`, `core.models` | Views |
| `permissions.py` | Rechte an *einer* Reise (Objekt-Ebene) | `models` | Views, `access` (Konstante) |
| `view_mixins.py` | Schreib-Limit, `Cache-Control: no-store`, IDs nur als Ziffern | `throttling`, `core/converters` | allen Views |
| `file_cleanup.py` | Datei löschen, wenn Dokument oder Idee gelöscht wird (nach dem Commit, auch bei Kontolöschung) | `models` | `apps.ready` |
| `*_views.py`, `views.py` | HTTP: Rechte, Serializer, Limits, Antwort | Ebene 1–3, `view_mixins`, `serializers`, `permissions` | `urls` |
| `core_hooks.py` | Einladungen, Kontakte, Ortsvorschläge, Startleitfaden, Aufräumen für core | `access`, `models`, `core.registry` | `apps.ready` |

### 1.3 Interne Schnittstellen (stabil halten)

Diese Funktionen nutzen andere Module oder Bereiche; Signatur und Bedeutung ändern sich nur mit Anpassung aller
Nutzer und Tests im selben Schritt.

| Schnittstelle | Bedeutung |
|---|---|
| `access.trips_visible_to(user) -> QuerySet[Trip]` | datierte Reisen, die die Person sieht (ohne Dubletten) |
| `access.trips_editable_by(user) -> QuerySet[Trip]` | datierte Reisen, deren Inhalt sie ändern darf |
| `access.member_q(user, prefix='') -> Q` | dieselbe Bedingung für Inhalte (`prefix='trip__'`); Abfrage braucht `.distinct()` |
| `access.trip_id_param(raw) -> int \| None` | `?trip=` sicher lesen |
| `booking_moments.visible_bookings(user, trip_ids)`, `moments(...)` | Buchungen und ihre Momente, Sichtbarkeit TRIP/PRIVATE beachtet |
| `crypto.BOARDING`, `crypto.DOCUMENTS` | `encrypt_text/decrypt_text`, `encrypt_bytes/decrypt_bytes`; `None` bei fremdem oder kaputtem Wert |
| `boarding.encrypt/decrypt`, `documents.encrypt/decrypt` | bleiben als Kurzformen der Schlüsselringe |
| `Trip.objects` / `Trip.with_drafts` | ohne bzw. mit Entwürfen – immer bewusst wählen |

### 1.4 Grenzen nach außen

| Richtung | erlaubt | nicht erlaubt |
|---|---|---|
| Reisen → core | Infrastruktur (FX, Dateien, Push, Limits, Haushalt, Registry) | core-Views als Bibliothek (seit 04.12.2026 behoben: `deliver` → `core/push_delivery.py`) |
| core → Reisen | nur über Hooks aus `core_hooks.py` (`core/registry.py`) | direkte Importe |
| Reisen → Finanzen/Haushalt/Organisation | nichts | jeder Import (`core/test_architecture.py`) |
| connections → Reisen | Modelle, `access`, `lifecycle`, `booking_moments`, `permissions.WRITABLE_ROLES` | Views, Serializer, private Hilfsfunktionen (`_…`) |
| Finanzen ↔ Reisen | nur über `connections/trip_finance.py` (E11) mit `finanzen.public` | direkte Kopplung |
| neue Verknüpfung | nur über `connections/services.py` (Engine) | `Connection.objects.create` anderswo (`core/test_permission_matrix.py`) |

## 2. Frontend (`frontend/src/app/features/travel/`)

### 2.1 Ebenen

```
Seiten      home/ · list/ · discover/ · flights/ · library/          (fünf Unterbereiche, Routen in TRAVEL_SUBPAGES)
Reise       travel.ts (Reise-Detail: Reiter, Adresse; Zustand in data/trip-store.ts; Dialoge in shared/trip-editor/, list/, je Reiter) → overview/ itinerary/ bookings/ planning/ packing/
            budget/ documents/
Bausteine   shared/<baustein>/ (booking-editor, boarding, document-editor, document-list, flight-card, offline)
Logik       shared/*-logic.ts, trip-lifecycle.ts, trip-time.ts, trip-options.ts (reine Funktionen und Typen, z. B. TripTab, ohne Angular)
            smart-setup.ts (Zustand des Einrichtungs-Assistenten mit Signals, ohne Template)
Daten       data/travel-api.service.ts (HTTP) · data/demo-travel-api.ts (Demo, gleiche Schnittstelle)
Global      shared/ui (Formulare, Icons, Modal) · core/ (FX, Offline, Einladungen) · shared/features/connections
```

### 2.2 Regeln

- Komponenten sprechen nur `ReisenApi` (`data/travel-api.service.ts`) (in der Demo per `DEMO_PROVIDERS` ersetzt); nie `HttpClient` direkt.
- Logik-Dateien importieren keine Komponenten und keinen Service (nur Typen aus `data/`); sie sind mit Unit-Tests
  abgedeckt. Typen, die Logik und Komponenten teilen, liegen in der Logik (seit 04.12.2026 `TripTab` in
  `travel-logic.ts`; vorher importierte die Logik ihn aus einer Komponente).
- `features/travel` importiert keinen anderen Bereich unter `features/` (`npm run check:architecture`);
  Gemeinsames liegt in `shared/` oder `core/`. Verknüpfungen nur über `shared/features/connections`.
- Reiter-Komponenten erhalten die Reise als Eingabe und melden Änderungen nach oben; sie laden die Reise nicht selbst.
- Gestaltung nur mit globalen Bausteinen und Travel-Tokens (`docs/DESIGN_TOKENS.md`), kein eigenes Designsystem.

## 3. Prüfungen

| Regel | geprüft durch |
|---|---|
| Bereiche importieren sich nur über `public.py`; core importiert keinen Bereich | `core/test_architecture.py` |
| Verknüpfungen nur über die Engine; jede Detail-Route in der Rechte-Matrix | `core/test_permission_matrix.py` |
| Sichtbarkeit und Schlüsselringe | `reisen/test_access_crypto.py` |
| Frontend-Bereichsgrenzen | `npm run check:architecture` |
| keine Zyklen in Python | Import beim Start (`manage.py check`) und die volle Test-Suite |
