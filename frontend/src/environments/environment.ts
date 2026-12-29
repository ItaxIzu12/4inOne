// Entwicklung (ng serve, Tests): Django läuft getrennt auf Port 8000.
export const environment = {
  apiOrigin: 'http://localhost:8000',
  /** Nur die Demo (GitHub Pages, environment.pages.ts): keine Anmeldung, kein Backend. */
  demoOnly: false,
  /** Neue Navigation Heute · Plan · Alles · + (D42, docs/LUMIKNOT_V3_PLAN.md); aus = bisherige Bereichsnavigation. */
  navigationV3: false,
};
