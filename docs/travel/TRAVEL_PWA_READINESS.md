# Lumiknot Travel – PWA- und Offline-Bereitschaft

Stand 18.12.2026. Prüft, was Reisen ohne Netz und bei schwacher Verbindung kann, wie der Service Worker eingestellt ist
und dass private Dokumente nicht ungeschützt im Zwischenspeicher landen. Datenschutzregeln für Offline-Kopien:
[`TRAVEL_PRIVACY_CONCEPT.md`](TRAVEL_PRIVACY_CONCEPT.md) § 7. Mobile Bedienung: [`TRAVEL_MOBILE_UX.md`](TRAVEL_MOBILE_UX.md).

**Kurz:** Reisen ist eine installierbare Web-App. Offline gibt es nur, was jemand ausdrücklich offline genommen hat:
Reisen, Bordkarten und bestätigte Dokumente. Wir versprechen keinen allgemeinen Offline-Betrieb.

## 1. Service Worker und Manifest

| Punkt | Stand (geprüft im Produktions-Build `dist/frontend/browser/ngsw.json`) |
|---|---|
| Registrierung | `app.config.ts`: `provideServiceWorker('ngsw-worker.js')` nur im Produktions-Build, **nicht in der Demo**, nur mit Anmelde-Cookie `4io_signed_in=1`; `registerWhenStable:30000` (stört den ersten Seitenaufbau nicht) |
| App-Dateien | Gruppe `app`, `prefetch`: 132 Dateien (davon 127 JavaScript, roh etwa 6,3 MB, mit gzip etwa 1,7 MB) werden einmalig bei der Installation geladen. Danach öffnen sich App und `/offline` auch ohne Netz. Bleibt so (Entscheidung 18.12.2026). |
| Statische Dateien | Gruppe `assets`, `lazy`: Schriften und Bilder (23 Dateien) erst beim ersten Gebrauch |
| API-Antworten | **keine** `dataGroups`: der Service Worker speichert keine Antwort von `/api/` |
| Navigation | alle Pfade außer `/api/**`, `/admin/**` und Dateien mit Endung bekommen `index.html` |
| Manifest | `public/manifest.webmanifest`: `display: standalone`, `start_url`/`scope` `/`, Sprache `de`, Symbole 180/192/512 px |

## 2. Keine privaten Dokumente im Zwischenspeicher

| Ebene | Schutz |
|---|---|
| Server, alle API-Antworten | `core/middleware.py` setzt `Cache-Control: no-store` für jeden Pfad unter `/api/`, der keinen eigenen Header setzt |
| Dateien | Dokumente (`reisen/document_views.py`, über `view_mixins.py`), Bordkarten (`boarding_views.py`), Ideen-Fotos und Titelbilder (`views.py`: `private, no-store`) setzen `no-store` selbst; Dokumente zusätzlich mit CSP `sandbox` |
| Service Worker | speichert keine API-Antworten (§ 1), Dateien laufen über `/api/` |
| Gerät | Offline-Kopien nur auf ausdrücklichen Wunsch (§ 3), Ausweis und Visum nur nach „Trotzdem offline speichern“ mit Hinweis „unverschlüsselt“ |

## 3. Was offline geht (getestet)

| Inhalt | Speicher | Wann | Wie lange |
|---|---|---|---|
| Reise (Ablauf, Unterkunft, Adressen; **ohne Buchungsnummern**) | IndexedDB (`OFFLINE_TRAVEL_DB`) | Knopf „Offline verfügbar machen“ in der Reise | bis 1 Tag nach Reiseende, Ablauf wird beim Lesen entfernt |
| Dokumente der Reise | IndexedDB | je Dokument umschalten; Ausweis/Visum nur nach Bestätigung | wie die Reise |
| Bordkarten-Codes | `localStorage` | automatisch beim Ansehen | bis 1 Tag nach dem Flug |
| Alles | – | Abmelden (`clearOfflineData()` in `auth.service.ts`) | wird gelöscht |

Angezeigt wird das auf `/offline`, auch ohne Server. Getestet in `e2e/reisen-offline.spec.ts`: Reise und Ausweis
offline nehmen, mit abgeschnittenem Server lesen (keine Buchungsnummer), wieder entfernen. Dazu: in der Demo bleibt
die Offline-Kopie aus, axe auf `/offline` bei 390/1280 px hell und dunkel, und seit 18.12.2026 der Hinweis ohne Netz
(§ 4).

**Nicht offline:** alles andere, also Listen ohne Kopie, Bearbeiten, Hochladen, Suche, Entdecken, Budget. Dort zeigt
die App ihre normalen Fehlermeldungen mit „Erneut versuchen“.

## 4. Hinweise bei schwacher oder fehlender Verbindung

- **Neu (18.12.2026):** Scheitert das Laden von Reisen ohne Verbindung (`status === 0` oder `navigator.onLine` aus),
  steht dort „Keine Verbindung. Deine Reisen lassen sich gerade nicht laden.“. Darunter steht, dass offline genommene
  Reisen, Dokumente und Bordkarten auf dem Gerät liegen, mit Link „Offline-Kopien öffnen“ (`/offline`) und
  „Erneut versuchen“ (`TripStore.noConnection`, `travel.html`). Ein Versprechen, dass dort etwas liegt, gibt es nicht.
- Bordkarten-Import meldet „Keine Verbindung. Versuch es gleich noch einmal.“ (`boarding-passes.ts`).
- Ladezustände sind Text mit `role="status"`, kein endloser Spinner.

## 5. Ladezeit und Datenmenge

Gemessen mit `npx ng build` am 18.12.2026:

| Teil | roh | übertragen (geschätzt) |
|---|---|---|
| Start (alle Seiten) | 430,7 kB | 118,9 kB |
| Bereich Reisen (lazy) | 546,2 kB | 79,2 kB |
| Barcode-Bibliothek `bwip-js` | 950,3 kB | 179,5 kB, **nur** beim Öffnen einer Bordkarte |

- Reisen wird erst geladen, wenn jemand den Bereich öffnet.
- Bilder: `app-travel-media` mit `loading="lazy"`, `decoding="async"`. Die Landing-Bilder sind WebP, neue
  Titelbilder ebenfalls (höchstens 1600 px, § 6).

## 6. Einschränkungen und Vorschläge (nicht umgesetzt, brauchen Freigabe)

1. ~~Titelbilder werden nicht verkleinert~~ **erledigt 18.12.2026:** Der Upload entfernt wie bisher die Metadaten
   und verkleinert neue Titelbilder jetzt auf höchstens 1600 px an der langen Seite, gespeichert als WebP (Qualität 82,
   Transparenz bleibt). Dafür sorgen `core/files.py` `shrink_to_webp` und `reisen/views.py` `COVER_MAX_SIDE`.
   Vorhandene Titelbilder bleiben unverändert (Entscheidung des Nutzers). Sie werden erst beim nächsten Ersetzen klein.
2. **Prefetch aller App-Dateien:** etwa 1,7 MB übertragen, einmalig nach dem Anmelden. Bleibt bewusst so
   (Entscheidung 18.12.2026), weil sonst `/offline` ohne Netz nicht sicher geht.
3. **Offline-Kopien sind auf dem Gerät nicht verschlüsselt.** Die App sagt das vor dem Speichern von Ausweis und
   Visum (Entscheidung im Datenschutzkonzept § 7).
4. **Kein Hintergrund-Abgleich:** Änderungen ohne Netz werden in Reisen nicht zwischengespeichert. Nur die
   Einkaufsliste hat das (`/offline`).
5. Mit echtem Service Worker getestet wurde nur die Konfiguration (Build-Ausgabe). Die E2E-Tests laufen gegen
   `ng serve` ohne Service Worker und prüfen die Offline-Kopien im Gerätespeicher. Installation, Update und
   Start ohne Netz aus dem Home-Bildschirm sind nicht automatisiert getestet.
