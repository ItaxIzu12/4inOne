# Lumiknot Travel V1 – Bekannte Einschränkungen

Stand 27.12.2026. Belege: [`TRAVEL_FINAL_PRODUCT_AUDIT.md`](TRAVEL_FINAL_PRODUCT_AUDIT.md). Sicherheitsbefunde mit Nummer:
[`TRAVEL_SECURITY_FINDINGS.md`](TRAVEL_SECURITY_FINDINGS.md) § 2.

## 1. Bewusst nicht enthalten

- Live-Flugstatus, Gate-Änderungen, Flugpreise und Buchen. Alle Flugdaten sind selbst eingetragen.
- Karten, Routen und Wetter.
- Abruf von Buchungen aus dem Postfach und automatisches Auslesen von Bestätigungen.
- KI-Funktionen. Travel funktioniert vollständig ohne.
- Urlaubskonto: Lumiknot zählt Werktage, verwaltet aber keinen Urlaubsanspruch.

## 2. Funktionen mit Lücke

| Lücke | Was heute geht |
|---|---|
| Kein Feld für Passagiere eines Flugs | Notiz am Flug; jede Person hat ihre eigene Bordkarte |
| Keine eigenen Felder für Zugnummer, Wagen/Platz und Fahrzeugklasse | Anbieter oder Notiz |
| Kein Link „In Karten öffnen“ | „Adresse kopieren“ |
| Check-in-Fristen werden nie berechnet | Frist selbst eintragen, mit Angabe der Herkunft |
| Kurse sind EZB-Richtkurse, nicht der Kurs der Bank | eigenen Kurs an der Ausgabe eintragen |

## 3. Bedienung

- „Entdecken“ zeigt viele Filter vor der ersten Idee.
- Die Übersicht einer Reise ist am Handy lang (rund 4000 px mit Beispieldaten).
- Die sechs Reiter einer Reise passen am Handy nicht nebeneinander; die Leiste lässt sich wischen.
- Einzelne Zusatzangaben sind 12 px groß, vor allem auf Flüge und Entdecken.
- Häkchen in der Packliste erscheinen sofort und werden im Hintergrund gespeichert. Wer die App im selben Augenblick
  schließt, kann das letzte Häkchen verlieren.

## 4. Offline

- Ohne Netz sind nur Reisen, Dokumente und Bordkarten verfügbar, die vorher offline genommen wurden.
- Das Original einer Bordkarte (PDF, Wallet) öffnet sich nur mit Netz; der Code ist offline da.
- Offline-Daten liegen unverschlüsselt auf dem Gerät (F-18) und werden beim Abmelden gelöscht.

## 5. Sicherheit und Betrieb

- Kein Virenscanner für Uploads (F-15).
- Dokumente außer Ausweisen und Visa, Fotos und Datenbank sind nur durch den Datenträger geschützt (F-16).
- Das Zurückspielen eines Backups wurde auf dem Server nie erprobt (F-14).
- Rechtstexte sind Platzhalter.

## 6. Nicht geprüft

- echte iPhones und Android-Geräte, einschließlich Installation, Push und Kamera-Scan
- Screenreader mit echten Personen
- Verhalten unter Last und Ladezeit auf dem echten Server; der erste Aufruf über ein langsames Mobilfunknetz dauerte
  in der Simulation 4 bis 6 Sekunden
