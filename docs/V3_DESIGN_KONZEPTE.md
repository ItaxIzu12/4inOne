# Lumiknot V3: Designkonzepte für „Heute“

Stand 29.12.2026. **Konzept B am 29.12.2026 freigegeben**, mit Glas nur an der Handyleiste und waagerechter Navigation am
Desktop. Hülle und „Heute“ sind hinter `navigationV3` gebaut. Verbindlich sind `DESIGN.md`, `docs/DESIGN_TOKENS.md` und
`docs/DESIGN_SYSTEM.md`; dieses Dokument hält den Weg dorthin fest.

Entwürfe: `docs/prototypes/v3-heute/index.html` (Vergleich) und `docs/prototypes/v3-heute/app.html` (`#a`, `#b`, `#c`,
mit `-light` oder `-dark` feste Ansicht). Der frühere Entwurf „Zifferblatt“ ist abgelehnt.

## Konzepte

| | A Liste | B Karten (Empfehlung) | C Zentrale |
|---|---|---|---|
| Beantwortet zuerst | Was muss ich tun? | Wie steht es um meinen Tag und die Bereiche? | Wo finde ich die Funktion? |
| Aufbau | Liste mit Haarlinien, keine Karten | Tageskarte, daneben je Bereich eine passende Form | Suche und acht Favoriten, dann Zeilen mit Aktion |
| Schwäche | Bereiche wirken wie Beiwerk | mehr Fläche, braucht Regeln für sichtbare Karten | überschneidet sich mit „Alles“ |

## Bestand

Grob gezählt in `frontend/src/app` und `styles.css`, ohne Landingpage, Anmeldung, Registrierung und Onboarding:

| | Angaben | davon ohne Token | vorgesehen |
|---|---|---|---|
| Schriftgröße | 1.390 (89 Werte) | 359 | 11 Stufen |
| Radius | 846 (54 Werte) | 160, davon 90-mal `50%` | 4 Stufen und Pille |
| Schatten | 115 (74 Werte) | 44, davon 13-mal `none` | 3 Stufen |
| Umbruchpunkte | 253 (31 Werte) | technisch immer | 4 |
| Feste Farbwerte in Komponenten-Stilen | 509 (231 Werte) | 509 | 0 |

## Entscheidungen, mit der Freigabe gefallen

1. **Glas nur an der unteren Handyleiste.** Widerspricht `AGENTS.md` § 6, `DESIGN.md` und `docs/BRAND_GOVERNANCE.md`
   (Glas verboten). Nötig: eine benannte Ausnahme und ein Eintrag in `docs/BRAND_IDENTITY.md` § 12. Bei „weniger
   Transparenz“ ist die Leiste deckend.
2. **Waagerechte Navigation am Desktop.** Ersetzt die Seitenleiste vom 18.12.2026 samt Favoriten. Die Unterseiten der
   Bereiche brauchen eine Reiterzeile unter dem Kopf.

## Nach der Freigabe

1. Hülle: Kopf, Handyleiste, Dialog und Blatt für neue Einträge, mit vorhandenen Bausteinen und hinter `navigationV3`.
2. „Heute“ im gewählten Konzept. Beträge ausblenden über die vorhandene Einstellung aus Finanzen.
3. Werte ohne Token in Hülle und „Heute“ ersetzen, danach je Bereich.
4. Verbindliche Dokumente und Komponentenübersicht (`/design-catalog`) im selben Schritt nachtragen.

Unverändert bleiben Logo, Name, Schrift, Bereichsfarben, Geschäftslogik, Schnittstellen, Landingpage, Anmeldung,
Registrierung und Onboarding.

## Geprüft

Alle drei Konzepte bei 320, 390, 768, 1024 und 1440 px, hell und dunkel, in Chromium: axe (WCAG 2.2 A/AA), kein
Querscrollen, Bedienflächen mindestens 44 px, Eintrag per Tastatur absenden, Beträge ausblenden. Nicht geprüft: Safari,
echte Geräte, Screenreader.
