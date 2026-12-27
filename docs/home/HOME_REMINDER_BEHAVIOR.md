# Lumiknot Home – Erinnerungen an Aufgaben (Home Phase 04)

> Verbindlich seit 12.12.2026. Code: `backend/haushalt/reminders.py`, eingebunden über `haushalt/public.py` in den
> bestehenden Lauf `manage.py send_push_notifications` (alle 5 Minuten: systemd `4inone-push.timer` bzw. Docker-Task
> `push`). Kein neuer Dienst, keine neue Infrastruktur.

## 1. Kanäle

| Kanal | Stand |
|---|---|
| **Web Push** (`core/webpush.py`, `core/push_delivery.py`) | ✅ echte Zustellung an eingeschaltete Geräte, wenn der Server VAPID-Schlüssel hat |
| Tägliche E-Mail-Übersicht (`connections/reminders.py`) | ✅ unverändert: enthält heute fällige Haushaltsaufgaben (archivierte und pausierte nicht) |
| In-App | Fälligkeit in „Heute“, Übersicht und Aufgabenliste (keine eigene Benachrichtigungsliste) |

Ohne VAPID-Schlüssel oder ohne laufenden Timer wird nichts verschickt. Die App zeigt das in Profil › Mitteilungen, wie bei den anderen Themen. Nichts wird nur vorgetäuscht.

## 2. Wann

- Pro Aufgabe ein Vorlauf `reminder_offset_minutes`: 0, 15, 60, 180, 1440, 2880 oder 10080 Minuten (zur Fälligkeit … eine Woche vorher). `null` = keine Erinnerung. Eine Erinnerung braucht ein Fälligkeitsdatum.
- Zeitpunkt = Fälligkeitsdatum + Uhrzeit (ohne Uhrzeit **09:00**) in `settings.TIME_ZONE`, minus Vorlauf.
- Verschickt wird, was im Fenster der letzten 30 Minuten fällig wurde. Ein ausgefallener Lauf holt so bis zu 30 Minuten nach, ältere Erinnerungen entfallen.
- Sommerzeit über `zoneinfo`: In der Lücke gilt der Versatz davor, in der doppelten Stunde das erste Vorkommen.
- Routinen: Jedes Vorkommen erinnert neu, weil der Zeitpunkt mit dem Termin wandert (Weiterrücken, Überspringen, Verschieben). Rückgängig stellt den alten Termin wieder her. War dessen Erinnerung schon verschickt, kommt sie nicht noch einmal.

## 3. An wen

1. Die **zuständige Person**. Sie folgt der Rotation: nach dem Erledigen erinnert die Aufgabe die nächste Person.
2. Ohne Zuständige die Person, die die Erinnerung **gesetzt** hat (`reminder_set_by`, beim Speichern gesetzt).

Verschickt wird nur, wenn die Person noch Mitglied des Haushalts ist, mindestens ein Gerät eingeschaltet hat und das Thema **„Haushalt“** (`UserPreference.push_household`, Profil › Mitteilungen) nicht ausgeschaltet ist. Das Thema ist getrennt von Planner › „Aufgaben“ (`push_tasks`). Kein Versand für erledigte, pausierte oder archivierte Aufgaben.

## 4. Genau einmal

Schlüssel `hh:<Aufgabe>:<Zeitpunkt>` in `core.PushDelivery` (eindeutig je Person). Ein doppelter oder gleichzeitiger Lauf verschickt nichts zweimal (`IntegrityError` → „schon verschickt“).

## 5. Inhalt

Titel der Aufgabe und „Fällig heute/morgen/am TT.MM.“, gegebenenfalls „um HH:MM Uhr“. Kein Raum, keine Beschreibung, keine Namen. Ein Tipp öffnet `/haushalt?tab=aufgaben`. Tag `hh:<Aufgabe>`: eine neuere Erinnerung derselben Aufgabe ersetzt die ältere auf dem Gerät.
