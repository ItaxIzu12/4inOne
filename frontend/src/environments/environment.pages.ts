// Testversion auf GitHub Pages (npm run build:pages): nur die Demo unter /demo, ohne Backend. Keine Anmeldung, keine
// Registrierung, keine Besucherzählung — Links dorthin sind ausgeblendet, direkte Aufrufe führen zur Demo.
// Nur zum Testen mit Freunden; vor dem Livegang wieder entfernen (docs/GITHUB_PAGES_DEMO.md).
export const environment = {
  apiOrigin: '',
  demoOnly: true,
  /** Neue Navigation Heute · Plan · Alles · + (D42, docs/LUMIKNOT_V3_PLAN.md); aus = bisherige Bereichsnavigation. */
  navigationV3: false,
};
