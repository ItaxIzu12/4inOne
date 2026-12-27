# Lumiknot Travel V1 – Release Notes

Entwurf, Stand 27.12.2026. Noch nicht veröffentlicht; die Freigabe hängt an
[`TRAVEL_V1_RELEASE_CHECKLIST.md`](TRAVEL_V1_RELEASE_CHECKLIST.md).

## Für Nutzerinnen und Nutzer

**Deine Reisen an einem Ort.** Plane allein oder mit anderen, von der ersten Idee bis zur Abrechnung.

- **Übersicht:** Die nächste Reise mit Countdown, Fristen, Packstand, Budget und den nächsten Flügen.
- **Meine Reisen:** Suchen, filtern, sortieren, als Entwurf merken und archivieren. Mit eigenem Titelbild.
- **Entdecken:** Ziele, Orte und Links merken, im Haushalt teilen und in eine Reise übernehmen.
- **Flüge & Bordkarten:** Abflug und Ankunft in Ortszeit, auch mit Umstieg und über die Datumsgrenze. Bordkarten aus
  PDF, Wallet-Datei, Bild oder Kamera, auch ohne Netz.
- **Dokumente & Checklisten:** Unterlagen ablegen, an Ablaufdaten erinnert werden, eigene Vorlagen nutzen.
- **In jeder Reise:** Ablauf je Tag, Buchungen, Vorbereitung, Packliste, Budget in vielen Währungen und „Wer schuldet
  wem“.
- **Verbunden:** Auf Wunsch mit Kalender, Finanzen und Haushalt. Ohne deine Bestätigung wird nichts übertragen.
- **Privat:** Bordkarten und private Notizen siehst nur du. Buchungen, Dokumente und Ideen kannst du auf „Nur ich“
  stellen.

**Gut zu wissen:** Flugdaten trägst du selbst ein, Lumiknot kennt keinen Live-Status. Weitere Punkte stehen in
[`TRAVEL_KNOWN_LIMITATIONS.md`](TRAVEL_KNOWN_LIMITATIONS.md).

## Für den Betrieb

- Migrationen bis `reisen/0034`, alle additiv. Diese Abschlussprüfung bringt keine neue Migration.
- Empfohlene Schlüssel: `BOARDING_PASS_KEYS`, `TRAVEL_DOCUMENT_KEYS`. Für Push zusätzlich VAPID-Schlüssel und der Timer
  `4inone-push`.
- Keine neuen externen Dienste. KI ist ausgeschaltet.

## Zuletzt behoben (27.12.2026)

- Das Datum auf der Bordkarte war links abgeschnitten.
- Knöpfe und Links haben auf allen Reisen-Seiten dieselbe Farbe; der Seitenkopf springt beim Wechsel nicht mehr.
- „Hinflug“ steht nicht mehr doppelt, Kürzel der Mitreisenden überdecken sich nicht mehr.
- Ausgaben und Mitreisende laden mit gleichbleibend wenigen Datenbankabfragen.
