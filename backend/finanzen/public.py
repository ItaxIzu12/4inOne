"""Öffentliche Schnittstelle von Finanzen für andere Bereiche (docs/ARCHITECTURE.md § 3.1 Regel 3, 24.11.2026).

Andere Bereiche importieren aus `finanzen` NUR dieses Modul. Alles andere (Modelle, Services, Views) ist intern und
darf sich ändern, ohne dass Haushalt, Organisation oder Reisen brechen. Der Architekturtest
(`core/test_architecture.py`) prüft das.

Heutige Nutzer: Haushalt › Einkauf abschließen (Ausgabe buchen, Kategorie wählen), Haushalt › Lastanzeige (Monat),
Connections › Reiseausgabe oder -erstattung in Finanzen übernehmen (E11, TC1), Home Phase 08 › Einkauf und Anschaffung nachträglich buchen.
"""

from finanzen.models import Category, Transaction
from finanzen.services import (
    ASSET_EXPENSE_CATEGORY, PRIVATE_SHOPPING_CATEGORY, TRIP_EXPENSE_CATEGORY, BookingRejected, book_household_expense,
    book_shopping_expense, book_trip_expense, book_trip_refund, month_bounds, own_expense_categories,
)

__all__ = ['ASSET_EXPENSE_CATEGORY', 'BookingRejected', 'Category', 'PRIVATE_SHOPPING_CATEGORY', 'TRIP_EXPENSE_CATEGORY',
           'Transaction', 'book_household_expense', 'book_shopping_expense', 'book_trip_expense', 'book_trip_refund',
           'month_bounds', 'own_expense_categories']
