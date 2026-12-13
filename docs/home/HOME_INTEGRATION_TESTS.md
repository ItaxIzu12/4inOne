# Lumiknot Home – Integrationstests der Verbindungen (Home Phase 08)

> Stand 13.12.2026. Gehört zu [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md). Alle Tests laufen über die
> echte API mit persistierten Daten (pytest-django auf der Testdatenbank, nie auf der Entwicklungsdatenbank).

## 1. Wo

| Ebene | Datei | Umfang |
|---|---|---|
| Backend, bereichsübergreifend | `backend/connections/tests/test_home_integration.py` | 41 Tests, alle sechs Verbindungen + Querschnitt |
| Backend, angrenzend | `connections/tests/test_connections.py` (neues Paar Gerät ↔ Termin), `datenexport/tests.py` (neue Modelle im Export) | angepasst |
| Frontend, Komponenten | `home-finance-link.spec.ts` (7), `purchase-pantry.spec.ts` (3), `low-stock-card.spec.ts` (3), `maintenance-planner.spec.ts` (3), `trip-home-prep.spec.ts` (3), `demo-connections-api.spec.ts` (Paare) | Vitest |
| E2E Demo | `frontend/e2e/home-verbindungen-phase08.spec.ts` | Chromium gegen die Demo |
| E2E Full-Stack | `frontend/e2e-fullstack/home-verbindungen-phase08.spec.ts` | echtes Backend |

## 2. Testmatrix (Backend)

| Anforderung | Tests |
|---|---|
| **1 Einkauf → Finanzen** | `test_shopping_without_amount_can_be_booked_later_once`, `test_trip_booked_at_completion_is_never_booked_again`, `test_link_existing_expense_and_a_transaction_belongs_to_one_shopping_only`, `test_unbook_soft_deletes_only_what_was_created_here_and_deleted_booking_can_be_redone`, `test_foreign_category_is_not_usable` |
| **2 Einkauf → Vorräte** | `test_take_over_purchase_into_pantry_once_with_location_and_expiry`, `test_undo_take_over_allows_a_new_one_without_double_counting`, `test_child_takes_over_into_existing_products_only` |
| **3 Niedriger Vorrat → Liste** | `test_low_stock_suggestions_add_once_and_never_raise_quantities`, `test_suggestions_skip_products_with_enough_stock_and_foreign_lists`, `test_auto_list_adds_on_the_drop_below_minimum_only_once` |
| **4 Anschaffung → Finanzen** | `test_asset_booked_as_new_expense_with_connection_and_once`, `test_asset_confirmed_new_payment_and_unbook_keeps_linked_booking`, `test_one_purchase_can_cover_two_items_and_unbooking_one_keeps_it` |
| **5 Wartung → Planner** | `test_maintenance_event_is_created_once_and_follows_moves_completion_and_undo`, `test_hand_moved_event_is_respected_and_can_be_aligned`, `test_once_done_archived_restored_and_deleted_event`, `test_unlink_keeps_event_unless_explicitly_deleted`, `test_each_adult_has_an_own_event_and_strangers_none` |
| **6 Reise → Vorbereitung** | `test_trip_preparation_creates_household_tasks_once`, `test_moved_trip_moves_untouched_open_tasks_only` |
| Wiederholte Ereignisse | zweites Buchen/Übernehmen/Anlegen in fast jedem Test oben; `test_moved_trip_…` speichert die Reise mehrfach |
| Gleichzeitige Anfragen | `test_simultaneous_shopping_bookings_create_exactly_one_transaction`, `test_simultaneous_take_over_adds_stock_once`, `test_simultaneous_preparation_requests_create_each_task_once` (Threads, `transaction=True`) |
| Fehlgeschlagene Zieloperation | `test_failed_finance_booking_leaves_nothing_behind`, `test_failing_automation_never_undoes_the_consumption`, `test_failed_sync_is_marked_and_retry_aligns_without_second_event` |
| Teilweise fehlgeschlagene Übernahme | `test_partial_take_over_reports_each_line` |
| Änderungen verknüpfter Datensätze | `test_hand_moved_event_is_respected_and_can_be_aligned`, `test_moved_trip_moves_untouched_open_tasks_only`, `test_maintenance_event_is_created_once_and_follows_moves_completion_and_undo` |
| Stornierung und Löschung | `test_cancelled_trip_keeps_tasks_until_removed_explicitly`, `test_deleted_trip_or_task_never_deletes_the_other`, `test_deleted_item_or_transaction_removes_only_the_assignment`, `test_unbook_soft_deletes_…` |
| Unberechtigter Zugriff | `test_only_the_buyer_books_and_other_members_learn_nothing`, `test_take_over_of_a_foreign_purchase_is_not_found`, `test_asset_cost_stays_private_and_foreign_access_is_404`, `test_trip_rights_household_and_child`, `test_each_adult_has_…` |
| Keine doppelte Finanzbuchung | `test_asset_already_paid_in_a_shopping_trip_is_not_booked_twice` + alle `…once`-Tests |
| Abgeschaltete Automatik | `test_disabled_or_archived_auto_list_adds_nothing` |
| Zyklen | `test_no_cycle_between_shopping_and_pantry`, `test_no_cycle_event_change_never_changes_the_maintenance` |
| Interne Verbindung ohne Ereignis-Infrastruktur | `test_consumption_updates_stock_directly_through_the_domain_service` |
| Verlauf ohne Inhalte | `test_history_has_no_contents` |

## 3. Ausführen

```bash
cd backend && .venv/bin/python -m pytest -q connections/tests/test_home_integration.py
```

```bash
cd frontend && npx ng test --watch=false
```

## 4. Ergebnisse (13.12.2026)

| Lauf | Ergebnis |
|---|---|
| `test_home_integration.py` | 41 passed |
| Backend gesamt | siehe Abschlussbericht der Phase (Abschnitt „Stand Phase 08“ in [00-auftrag.md](00-auftrag.md)) |
| Frontend Vitest (neue Specs) | 19 passed |
