# Lumiknot Home – Zukünftige Erweiterungen

Stand 14.12.2026. **Nichts davon ist umgesetzt oder beauftragt.** Jede Erweiterung braucht einen eigenen Auftrag; alles mit
KI, Bilderkennung oder dem Personal AI Core zusätzlich die ausdrückliche Freigabe nach `AGENTS.md` § 2.5 (Memory:
Smart Scan erst nach eigenem Test durch den Nutzer).

| Erweiterung | Stand heute | Voraussetzung / Anknüpfungspunkt | Größenordnung |
| --- | --- | --- | --- |
| Gemeinsame Haushalte | **teilweise vorhanden**: ein Haushalt je Konto, Mitglieder per Einladung (Erwachsene, Kind-Konten); Stammdaten, Aufgaben, Listen, Vorräte, Inventar gehören dem Haushalt | mehrere Haushalte je Person (Wechsel), z. B. Ferienwohnung | groß – Haushaltskontext in jeder Abfrage |
| Einladungen und Rollen | **vorhanden** (Admin, Mitglied, Kind-Konto) | feinere Rollen (nur Einkauf, Gast mit Ablauf) | mittel |
| Barcode-Scanner | nicht vorhanden | Kamera-Zugriff im Browser, offene Produktdatenbank (z. B. Open Food Facts) – Datenschutz prüfen | mittel |
| Kassenbon-Erkennung | nicht vorhanden (Idee notiert) | OCR/KI → Freigabe nötig; Anknüpfung: Einkaufsabschluss mit Zeilen und Betrag | groß |
| Rezeptverwaltung | nicht vorhanden | Zutaten ↔ Vorratsprodukte über Einheiten-Umrechnung (`units.py`) | groß |
| Essensplanung | nicht vorhanden | Rezepte + Planner-Termine + Einkaufsliste aus Fehlmengen | groß |
| KI-gestützte Bilderkennung | nicht vorhanden | Personal AI Core (lokal), Freigabe nötig; Anknüpfung: Gegenstandsfotos, Typenschilder | groß |
| Verbrauchsprognosen | nicht vorhanden | Bewegungsverlauf (`StockOperation`) ist vollständig gespeichert – Auswertung ohne KI möglich | mittel |
| Personal AI Core Integration | vorbereitet (`docs/AI_INTEGRATION.md`, eigenes Netz in `compose.yml`) | Shared Personal AI Integration Standard; nie gemeinsame Datenbank | groß |
| Smart-Home-Integration | nicht vorhanden | z. B. Home Assistant: Gerätestatus → Wartung, Waschmaschine fertig → Aufgabe | mittel–groß |
| Erweiterte Offline-Synchronisierung | **teilweise**: Einkaufsliste offline bearbeitbar mit Warteschlange und `client_id` (Phase 05); andere Bereiche nur online | Offline für Aufgaben/Vorräte mit Konfliktauflösung über `version` | groß |

Empfohlene Reihenfolge nach Nutzen und Aufwand: Verbrauchsprognosen (ohne KI) → Barcode-Scanner → feinere Rollen →
Offline für Aufgaben → Rezepte/Essensplanung → alles mit KI nach Freigabe.
