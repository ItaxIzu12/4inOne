# Lumiknot Travel — Domänenarchitektur

Stand 04.12.2026 · verbindlich für Reisen. Grundlagen: `AGENTS.md`, `docs/ARCHITECTURE.md`,
`docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md`, `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`. Die Grenzen, erlaubten
Importe und internen Schnittstellen der Module stehen in `docs/travel/TRAVEL_MODULE_BOUNDARIES.md`.

Dieses Dokument beschreibt, **welche fachlichen Verantwortlichkeiten** Reisen hat, **wo sie heute im Code liegen**
und **welche Entscheidungen** dafür gelten. Es beschreibt den gebauten Stand – keine Zielarchitektur auf Vorrat.

---

## 1. Einordnung

Reisen ist einer von vier Bereichen im modularen Monolithen (Django-App `reisen`, Angular-Feature
`features/travel`). Es gibt keine Microservices, keine eigene Datenbank und kein eigenes Designsystem.

```
            ┌───────────────────────── connections ─────────────────────────┐
            │ Kalender · Heute · Suche · Erinnerungen · Reise↔Finanzen ·    │
            │ Vorschläge · Abwesenheit · Verknüpfungen (Engine)             │
            └──────────────┬───────────────────────────────┬────────────────┘
                           │ liest Modelle + access        │ liest finanzen.public
                    ┌──────▼──────┐                 ┌──────▼──────┐
                    │   reisen    │                 │  finanzen   │   (haushalt, organisation)
                    └──────┬──────┘                 └─────────────┘
                           │ nutzt Infrastruktur, meldet Hooks an (core/registry.py)
                    ┌──────▼──────────────────────────────────────────┐
                    │ core: Konten, Haushalt, Einladungen, Dateien, FX, │
                    │ Web Push, Limits, Registry                       │
                    └──────────────────────────────────────────────────┘
```

Abhängigkeitsrichtung: `connections → reisen → core`. `core` kennt Reisen nur über Hooks, die Reisen in
`reisen/core_hooks.py` anmeldet. Kein anderer Bereich (Finanzen, Haushalt, Organisation) importiert Reisen.
Geprüft durch `core/test_architecture.py` (Backend) und `npm run check:architecture` (Frontend).

## 2. Verantwortlichkeiten und ihr Ort

Jede Verantwortlichkeit hat **ein** Modell als Quelle und **eine** Stelle für ihre Regeln. „Fachlogik“ heißt: Regeln,
Berechnungen, Ableitungen ohne HTTP. „API“ heißt: View, Serializer (Validierung), Rechte, Limits.

| # | Verantwortlichkeit | Daten (Quelle) | Fachlogik Backend | API | Frontend |
|---|---|---|---|---|---|
| 1 | **Trip Management** | `Trip`, `TripParticipant` | `access.py` (wer sieht/bearbeitet), `permissions.py` (eine Reise) | `views.TripViewSet`, `TripParticipantViewSet` | `list/`, `shared/participants-editor.ts`, `data/trip-store.ts` (Reise-Zustand), `travel.ts` (Reise-Detail) |
| 2 | **Travel Lifecycle** | `Trip.status` (DRAFT/PLANNED/…/CANCELLED), `Trip.with_drafts` | `models.DatedTripManager`, `draft_views.plan` (Entwurf → Reise) | `draft_views.TripDraftViewSet` | `list/trip-drafts.ts`, `shared/travel-logic.ts` (Phase, Countdown) |
| 3 | **Travel Planning** | `TripTask`, `TripEvent`, `PackingItem`, `ChecklistTemplate` | `serializers` (Validierung), `shared/smart-setup.ts` + `trip-suggestions.ts` (Vorschläge) | `views.TripTaskViewSet`, `TripEventViewSet`, `PackingItemViewSet` | `planning/`, `itinerary/`, `packing/` |
| 4 | **Flight Management** | `TripBooking(kind=FLIGHT)` | `airports.py`, `timezones.py`, `booking_moments.py` | `views.FlightListView`, `AirportView` | `flights/`, `shared/flight-card/` |
| 5 | **Boarding Pass Management** | `BoardingPass` (Code verschlüsselt) | `boarding.py` (BCBP, .pkpass, Bild/PDF lesen), `boarding_match.py` (Flug zuordnen) | `boarding_views.py` | `shared/boarding/`, `shared/boarding-logic.ts`, `shared/boarding-offline.ts` |
| 6 | **Accommodation Management** | `TripBooking(kind=STAY)`; Kurzangabe `Trip.accommodation` | wie Buchungen | `views.TripBookingViewSet` | `bookings/`, `shared/booking-editor/` |
| 7 | **Transport Management** | `Trip.transport_type`; `TripBooking(kind=TRAIN/CAR_RENTAL/TRANSFER)` | wie Buchungen | wie Buchungen | `bookings/`, `shared/trip-options.ts` |
| 8 | **Booking Management** | `TripBooking` (Nummer verschlüsselt, Sichtbarkeit TRIP/PRIVATE) | `serializers.TripBookingSerializer` (Ortszeit → UTC), `booking_moments.py` (abgeleitete Momente), `crypto.BOARDING` | `views.TripBookingViewSet` (+ `reference`) | `bookings/`, `shared/booking-logic.ts` |
| 9 | **Travel Discovery** | `TripIdea` (privat oder im Haushalt geteilt) | `idea_views.py` (Sichtbarkeit, Kopieren) | `idea_views.TripIdeaViewSet` | `discover/`, `shared/idea-logic.ts` |
| 10 | **Document Management** | `TravelDocument` (Ausweis/Visum verschlüsselt) | `documents.py` (Kontingent, Lesen), `crypto.DOCUMENTS`, `core/files.py` (Dateiregeln) | `document_views.TravelDocumentViewSet` | `library/`, `documents/`, `shared/document-*` |
| 11 | **Checklist Management** | `PackingItem`, `TripTask`, `ChecklistTemplate` | `document_views.ChecklistTemplateViewSet` (Vorlage anwenden/speichern) | dort | `packing/`, `planning/`, `shared/template-menu.ts` |
| 12 | **Travel Budget Integration** | `TripExpense`, `TripBudgetCategory`, `TripSettlement`, `Trip.budget_amount` | `expense_fx.py` (Kurs-Schnappschuss), `split.py` (Ausgleich); Brücke zu Finanzen: `connections/trip_finance.py` | `views.TripExpenseViewSet`, … ; `connections/views` | `budget/` |
| 13 | **Reminder Management** | `PushSubscription`, `PushDelivery` (core); Quellen: Buchungen, Reise | `push_reminders.py` (Check-in, Abflug, Reisebeginn); E-Mail: `connections/reminders.py` | `core/push_views.py` | `features/profile/push-settings.ts` |
| 14 | **Connection Engine Integration** | `connections.Connection`, `TripExpenseBooking` | in `connections/` (`registry.py`, `auto_links.py`, `today.py`, `trip_overview.py`, `trip_finance.py`, `suggestions.py`) | `connections/views.py` | `shared/features/connections/` (global) |

Querschnitt innerhalb von Reisen: `access.py` (Sichtbarkeit), `crypto.py` (Schlüsselringe), `view_mixins.py`
(Limits, `no-store`), `throttling.py`, `core_hooks.py` (Einladungen, Kontakte, Orte, Startleitfaden, Aufräumen).

## 3. Schichten

| Schicht | Backend | Frontend |
|---|---|---|
| UI | – | Komponenten je Unterbereich (`home/`, `list/`, `discover/`, `flights/`, `library/`) und je Reiter (`overview/` … `documents/`); globale Bausteine aus `shared/ui` |
| Fachlogik | `access.py`, `booking_moments.py`, `boarding.py`, `boarding_match.py`, `documents.py`, `expense_fx.py`, `split.py`, `push_reminders.py`, `airports.py`, `timezones.py` | reine Funktionen in `shared/*-logic.ts`, `trip-time.ts`, `trip-options.ts`; Assistenten-Zustand in `smart-setup.ts` |
| Validierung | Serializer (`serializers.py`, `*_views.py`-Serializer), DB-Constraints in `models.py` | Formularprüfung nur als Hilfe; maßgeblich ist das Backend |
| Datenzugriff | Modelle, Manager (`DatedTripManager`), `access.py` | `data/travel-api.service.ts` (echt) und `data/demo-travel-api.ts` (Demo, gleiche Schnittstelle) |
| Externe Integrationen | keine eigenen; genutzt über core: `core/fx.py` (EZB-Kurse), `core/webpush.py` (Push-Dienste), `core/places.py` (Photon); lokal: `airportsdata` | Service Worker (`SwPush`), BarcodeDetector im Browser |

Regel: Views orchestrieren (Rechte, Serializer, Antwort); Regeln, die mehr als eine View braucht oder die außerhalb
von HTTP gelten (Befehle, Connections, Hooks), liegen in einem Fachmodul ohne DRF-Import.

## 4. Entscheidungen

**A1 — Ein Bereich, keine Unter-Apps.** Die 14 Verantwortlichkeiten bleiben in der App `reisen`. Unter-Apps
(`reisen_flights` …) brächten Migrationsketten, zyklische FK-Gefahr und keinen Nutzen bei einem Team und einem
Deployment. Gliederung über Module nach Verantwortung (siehe § 2).

**A2 — Buchungen sind das eine Modell für Flug, Unterkunft und Transport.** `TripBooking.kind` statt eigener Modelle
`Flight`, `Stay`, `Transfer`. Flüge, Kalender-Momente, „Heute“ und Push-Erinnerungen leiten sich aus Buchungen ab
(`booking_moments.py`); nichts wird kopiert. `Trip.accommodation`/`transport_type` bleiben als Kurzangaben (Planung,
Vorschläge) und sind keine zweite Buchung.

**A3 — Sichtbarkeit an einer Stelle (04.12.2026).** `reisen/access.py` hält `trips_visible_to`, `trips_editable_by`,
`member_q`, `trip_id_param`. Vorher stand dieselbe Regel siebenmal einzeln (Views, core-Hooks, Connections). Für
eine einzelne Reise gelten weiter die Objekt-Berechtigungen in `permissions.py`; beide nutzen `WRITABLE_ROLES`.
`reisen.views.trips_visible_to` bleibt als Import erhalten (Kompatibilität).

**A4 — Ein Schlüsselring-Muster für Vertrauliches (04.12.2026).** `reisen/crypto.py` (`BOARDING`, `DOCUMENTS`)
ersetzt zwei gleich gebaute Kopien in `boarding.py` und `documents.py`. Ableitungs-Kontexte und Einstellungsnamen
sind unverändert, gespeicherte Werte bleiben lesbar (Test `test_keyrings_read_values_stored_before_the_refactoring`).
Buchungsnummern nutzen `crypto.BOARDING` jetzt ausdrücklich statt über den Bordkarten-Parser.

**A5 — Reiseübergreifendes gehört nach `connections`.** Kalender, Heute, Suche, E-Mail-Erinnerung, Reise↔Finanzen
(E11), Abwesenheit im Haushalt und Verknüpfungen lesen mehrere Bereiche und liegen deshalb in `connections`
(`docs/ARCHITECTURE.md` § 3.1). Reisen importiert weder Finanzen noch `connections`.

**A6 — Push-Zustellung als core-Service (04.12.2026).** `core/push_delivery.deliver` statt einer Funktion im
View-Modul `core/push_views.py`. Reisen (`push_reminders.py`) entscheidet *wann und was*, core *wie zugestellt wird*.

**A7 — Kein `reisen/public.py` auf Vorrat.** Nur `connections` liest Reisen, und `connections` darf alle Bereiche
direkt lesen. Eine öffentliche Schnittstelle entsteht, sobald ein zweiter Bereich Reisen braucht (dann nach dem
Muster `finanzen/public.py`, geprüft durch `core/test_architecture.py`).

**A8 — Frontend: eine Datenquelle, zwei Implementierungen.** Komponenten sprechen nur `ReisenApi` (`data/travel-api.service.ts`); die Demo
ersetzt ihn über `DEMO_PROVIDERS` durch `DemoReisenApi` mit gleicher Schnittstelle. Fachlogik liegt in reinen
`*-logic.ts`-Funktionen mit Unit-Tests, nicht in Komponenten.

## 5. Bekannte Schwächen (bewusst noch nicht geändert)

| Punkt | Warum noch nicht | Weg |
|---|---|---|
| `features/travel/travel.ts` (≈ 810 Zeilen, Stand 08.12.2026; vorher ≈ 1 900) hält Reiter, Adresse und Aktionen der Reise-Detailseite; den Reise-Zustand (Liste, geöffnete Reise, ihre Listen, Laden, veraltete Antworten verwerfen) hält seit 08.12.2026 `data/trip-store.ts` (`TripStore`, von der Seite bereitgestellt). Ausgelagert (Verhalten unverändert): 07.12.2026 Ausgabe, Reisebudget, Kategorie planen (`budget/`), Packstück (`packing/`), Aufgabe (`planning/`), Programmpunkt (`itinerary/`); 08.12.2026 Reise anlegen/bearbeiten (`shared/trip-editor/`), Duplizieren und Löschen (`list/trip-duplicate-editor`, `list/trip-delete-dialog`) – je nach dem Muster von `shared/booking-editor/` | großer Umbau mit UI-Risiko; freigabepflichtig (`TRAVEL_ARCHITECTURE_PRINCIPLES.md` § 5) | O3 abgeschlossen (Teile 1–3). Weitere Schritte nur bei Bedarf: Aktionen der Reiter (Packliste, Aufgaben, Budget) näher an ihre Reiter oder in den Store |
| `reisen/serializers.py` (≈ 830 Zeilen, Stand 07.12.2026) bündelt alle Serializer | funktioniert, gut getestet; Aufteilen ist reine Kosmetik | bei der nächsten fachlichen Änderung je Verantwortung teilen (`serializers/booking.py` …) |
| `datenexport/export.py` baut die Sichtbarkeitsregel selbst nach (mit Entwürfen, `_base_manager`) | anderer Bereich; Export braucht bewusst auch Entwürfe | bei Bedarf `access.trips_visible_to(user, drafts=True)` ergänzen |
| Push-Termine rechnen in der Serverzeitzone | ausreichend für eine Person/einen Haushalt in einer Zeitzone | Zeitzone je Person, wenn gebraucht |

Offene Punkte und ihre Reihenfolge führt `docs/reisen/REISEN_DEVELOPMENT_STATUS.md` § 9.
