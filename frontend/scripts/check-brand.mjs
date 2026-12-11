#!/usr/bin/env node
// Markenprüfung (Rebranding Phase 1, 28.11.2026; docs/BRAND_GUIDELINES.md, docs/REBRANDING_MIGRATION.md): Der alte Produktname
// „4inOne“ darf im Frontend (src, public, Tests) nicht mehr sichtbar auftauchen. Ausnahmen sind technische Namen, die
// bewusst bleiben (Repository-URL, GitHub-Pages-Pfad, Domain in Testdaten) – sie stehen unten mit Grund.
// Aufruf: `npm run check:brand` (läuft auch in CI). Exit-Code 1 bei Treffern.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIRS = ['src', 'public', 'e2e', 'e2e-fullstack'];
const TEXT = /\.(ts|html|scss|css|json|webmanifest|txt|mjs|svg)$/;
const OLD = /4[ _-]?in[ _-]?one|veyora/i; // 4inOne bis 27.11.2026, Veyora als Zwischenname am 28.11.2026

/** Bewusst beibehaltene technische Namen (Datei → erlaubtes Muster). */
const ALLOWED = [
  ['src/app/layout/legal-page/demo-contact.ts', /github\.com\/[^/]+\/4inOne/], // Repository heißt noch so
  ['src/app/core/navigation/chunk-load-recovery.spec.ts', /\/4inOne\//], // GitHub-Pages-Pfad = Repository-Name
  ['src/app/core/navigation/chunk-load-recovery.spec.ts', /'\/4inOne'/],
  ['src/app/core/monitoring/monitoring.spec.ts', /4inone\.de/], // bestehende Domain als Testdatum
  ['src/app/shared/styles/_editorial.scss', /design-system\/4inone\//], // Pfad im Repository
  ['e2e/admin.spec.ts', /\/4inone\//], // GlitchTip-Organisation in Testdaten
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return TEXT.test(name) ? [path] : [];
  });
}

const problems = [];
for (const dir of DIRS) {
  for (const file of files(join(ROOT, dir))) {
    const rel = relative(ROOT, file);
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (!OLD.test(line)) return;
        if (ALLOWED.some(([path, pattern]) => path === rel && pattern.test(line))) return;
        problems.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
  }
}

// Eine Quelle, abgeleitete Stellen geprüft (docs/BRAND_CONFIGURATION.md): brand.config.ts ist verbindlich; styles.css,
// Manifest, index.html und das Backend (config/brand.py) dürfen nicht davon abweichen.
const { BRAND, BRAND_DEFAULT_TITLE, BRAND_SECTIONS } = await import('../src/app/core/brand/brand.config.ts');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const same = (label, expected, actual) => {
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  if (norm(expected) !== norm(actual)) problems.push(`${label}: erwartet „${expected}“ (brand.config.ts), gefunden „${actual}“`);
};

// Bereichs-Registry: Schlüssel = ID, eindeutige Routen, Tokens für jedes Theme vorhanden.
const styles = read('src/styles.css');
const tokens = read('src/app/shared/styles/tokens.css');
for (const [key, area] of Object.entries(BRAND.areas)) {
  same(`Registry ${key}: id`, key, area.id);
  if (key !== 'global') {
    same(`Logo-Farbe ${key} (tokens.css --lk-${key}-brand)`, area.logoColor, new RegExp(`--lk-${area.theme}-brand: (#[0-9a-fA-F]{6})`).exec(tokens)?.[1]);
    if (!styles.includes(`--logo-${area.theme}: var(--lk-${area.theme}-brand)`)) problems.push(`styles.css: --logo-${area.theme} muss auf --lk-${area.theme}-brand zeigen`);
    if (!styles.includes(`--${area.theme}-accent:`)) problems.push(`Registry ${key}: Token --${area.theme}-accent fehlt in styles.css`);
  }
}
// Neutrale Markenfarben: brand.config.ts (Logo-Dateien, Teilen-Bild) = Primitive in tokens.css (Oberfläche).
for (const [name, value] of Object.entries(BRAND.neutrals)) {
  same(`Neutralfarbe ${name} (tokens.css --lk-${name})`, value, new RegExp(`--lk-${name}: (#[0-9a-fA-F]{6})`).exec(tokens)?.[1]);
}
const routes = BRAND_SECTIONS.map((a) => a.route);
if (new Set(routes).size !== routes.length || routes.includes('')) problems.push(`Registry: Routen leer oder doppelt (${routes.join(', ')})`);

// PWA-Manifest
const manifest = JSON.parse(read('public/manifest.webmanifest'));
same('Manifest name', BRAND.name, manifest.name);
same('Manifest short_name', BRAND.name, manifest.short_name);
same('Manifest description', BRAND.tagline, manifest.description);
same('Manifest background_color', BRAND.seo.backgroundColor, manifest.background_color);
same('Manifest theme_color', BRAND.pwa.themeColor, manifest.theme_color);

// index.html (Crawler und Teilen-Vorschauen lesen sie ohne JavaScript, deshalb fest geschrieben)
const html = read('src/index.html');
const meta = (attr, name) => new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]*)"`).exec(html.replace(/\n\s*/g, ' '))?.[1];
same('index.html <title>', BRAND_DEFAULT_TITLE, /<title>([^<]*)<\/title>/.exec(html)?.[1]);
same('index.html og:title', BRAND_DEFAULT_TITLE, meta('property', 'og:title'));
same('index.html og:site_name', BRAND.name, meta('property', 'og:site_name'));
same('index.html description', BRAND.description, meta('name', 'description'));
same('index.html theme-color', BRAND.seo.themeColor, meta('name', 'theme-color'));

// Backend (Django): gespiegelte Werte
const backend = readFileSync(join(ROOT, '../backend/config/brand.py'), 'utf8');
same('backend/config/brand.py PRODUCT_NAME', BRAND.name, /^PRODUCT_NAME = '([^']*)'/m.exec(backend)?.[1]);
same('backend/config/brand.py PRODUCT_SLUG', BRAND.slug, /^PRODUCT_SLUG = '([^']*)'/m.exec(backend)?.[1]);

// Travel Editorial (docs/travel/TRAVEL_DESIGN_SYSTEM.md § 3): Kontraste der semantischen Reise-Tokens aus den echten
// Primitiven in tokens.css nachrechnen (WCAG 2.x). Text ≥ 4,5:1, Grafik, Feldränder und Fokus ≥ 3:1.
const hex = (name) => new RegExp(`--lk-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(tokens)?.[1];
const luminance = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const TRAVEL_PAIRS = [
  // [Vordergrund, Hintergrund, Minimum, Rolle]
  ['travel-text', 'travel-cloud', 4.5, 'Text auf Cloud'],
  ['slate-600', 'travel-cloud', 4.5, 'Sekundärtext auf Cloud'],
  ['slate-600', 'travel-tint', 4.5, 'Sekundärtext auf Soft Sky'],
  ['travel-ink', 'white', 4.5, 'Primary (Link, Text) auf Weiß'],
  ['travel-ink', 'travel-cloud', 4.5, 'Primary auf Cloud'],
  ['travel-ink', 'travel-tint', 4.5, 'Primary auf Soft Sky (ausgewählt, Status geplant)'],
  ['white', 'travel-ink', 4.5, 'Weiß auf Primärknopf'],
  ['white', 'travel-deep', 4.5, 'Weiß auf Deep Ocean'],
  ['travel-tint', 'travel-deep', 4.5, 'Soft Sky auf Deep Ocean'],
  ['travel-accent', 'white', 3, 'Accent als Grafik auf Weiß'],
  ['paper-600', 'travel-cloud', 3, 'Feldrand auf Cloud'],
  ['green-700', 'green-50', 4.5, 'Status unterwegs'],
  ['red-700', 'red-50', 4.5, 'Status abgesagt'],
  ['amber-700', 'amber-50', 4.5, 'Status Achtung'],
  ['ocean-text', 'ocean-850', 4.5, 'Text dunkel'],
  ['ocean-text-2', 'ocean-850', 4.5, 'Sekundärtext dunkel'],
  ['ocean-text-2', 'ocean-950', 4.5, 'Status abgeschlossen dunkel'],
  ['travel-ink-dark', 'ocean-850', 4.5, 'Link dunkel'],
  ['travel-ink-dark', 'ocean-800', 4.5, 'Ausgewählt/geplant dunkel'],
  ['night-400', 'ocean-850', 3, 'Feldrand dunkel'],
  ['travel-accent', 'ocean-850', 3, 'Accent als Grafik dunkel'],
];
for (const [fg, bg, min, role] of TRAVEL_PAIRS) {
  const a = hex(fg);
  const b = hex(bg);
  if (!a || !b) problems.push(`Travel-Kontrast ${role}: --lk-${!a ? fg : bg} fehlt in tokens.css`);
  else if (contrast(a, b) < min) problems.push(`Travel-Kontrast ${role}: ${contrast(a, b).toFixed(2)}:1 < ${min}:1 (--lk-${fg} auf --lk-${bg})`);
}
// Organisation / Planner-Farbwelt (docs/planner/02-farbtokens.md, freigegeben 08.12.2026): dieselbe Rechnung.
const ORGANIZATION_PAIRS = [
  ['organization-ink', 'white', 4.5, 'Primary (Link, Text) auf Weiß'],
  ['organization-ink', 'ivory', 4.5, 'Primary auf Ivory'],
  ['organization-ink', 'organization-tint', 4.5, 'Primary auf Lavender (ausgewählt)'],
  ['white', 'organization-ink', 4.5, 'Weiß auf Primärknopf/Füllfläche'],
  ['slate-600', 'organization-tint', 4.5, 'Sekundärtext auf Lavender'],
  ['white', 'organization-deep', 4.5, 'Weiß auf Deep Iris'],
  ['organization-tint', 'organization-deep', 4.5, 'Lavender auf Deep Iris'],
  ['organization-accent', 'white', 3, 'Accent als Grafik auf Weiß'],
  ['organization-ink-dark', 'night-900', 4.5, 'Akzentschrift dunkel auf Karte'],
  ['organization-ink-dark', 'night-850', 4.5, 'Akzentschrift dunkel auf gehobener Fläche'],
  ['organization-ink-dark', 'organization-tint-dark', 4.5, 'Akzentschrift auf Tint dunkel'],
  ['night-50', 'organization-tint-dark', 4.5, 'Text auf Tint dunkel'],
  ['white', 'organization-fill-dark', 4.5, 'Weiß auf Füllfläche dunkel'],
  ['night-200', 'organization-deep', 4.5, 'Sekundärtext dunkel auf Deep Iris'],
  ['organization-accent', 'night-900', 3, 'Accent als Grafik dunkel'],
];
for (const [fg, bg, min, role] of ORGANIZATION_PAIRS) {
  const a = hex(fg);
  const b = hex(bg);
  if (!a || !b) problems.push(`Organisation-Kontrast ${role}: --lk-${!a ? fg : bg} fehlt in tokens.css`);
  else if (contrast(a, b) < min) problems.push(`Organisation-Kontrast ${role}: ${contrast(a, b).toFixed(2)}:1 < ${min}:1 (--lk-${fg} auf --lk-${bg})`);
}
// Haushalt / Home-Farbwelt (docs/home/HOME_DESIGN_SYSTEM.md, freigegeben 11.12.2026): dieselbe Rechnung.
const HOUSEHOLD_PAIRS = [
  ['household-ink', 'white', 4.5, 'Primary (Link, Text) auf Weiß'],
  ['household-ink', 'household-canvas', 4.5, 'Primary auf Warm Canvas'],
  ['household-ink', 'household-tint', 4.5, 'Primary auf Soft Peach (ausgewählt)'],
  ['white', 'household-ink', 4.5, 'Weiß auf Primärknopf/Füllfläche'],
  ['household-text', 'household-canvas', 4.5, 'Text auf Warm Canvas'],
  ['household-text', 'household-tint', 4.5, 'Text auf Soft Peach'],
  ['slate-600', 'household-tint', 4.5, 'Sekundärtext auf Soft Peach'],
  ['white', 'household-deep', 4.5, 'Weiß auf Walnut'],
  ['household-tint', 'household-deep', 4.5, 'Peach auf Walnut'],
  ['household-brand', 'household-deep', 3, 'Amber als Grafik auf Walnut'],
  ['household-ink-dark', 'night-900', 4.5, 'Akzentschrift dunkel auf Karte'],
  ['household-ink-dark', 'night-850', 4.5, 'Akzentschrift dunkel auf gehobener Fläche'],
  ['household-ink-dark', 'household-tint-dark', 4.5, 'Akzentschrift auf Tint dunkel'],
  ['night-50', 'household-tint-dark', 4.5, 'Text auf Tint dunkel'],
  ['white', 'household-fill-dark', 4.5, 'Weiß auf Füllfläche dunkel'],
];
for (const [fg, bg, min, role] of HOUSEHOLD_PAIRS) {
  const a = hex(fg);
  const b = hex(bg);
  if (!a || !b) problems.push(`Haushalt-Kontrast ${role}: --lk-${!a ? fg : bg} fehlt in tokens.css`);
  else if (contrast(a, b) < min) problems.push(`Haushalt-Kontrast ${role}: ${contrast(a, b).toFixed(2)}:1 < ${min}:1 (--lk-${fg} auf --lk-${bg})`);
}
// Accent nie als Textfarbe: im Reise-Code nur über --travel-graphic, und das nie als `color:`.
for (const path of files(join(ROOT, 'src/app/features/travel'))) {
  readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
    if (/(^|[\s;{])color:\s*var\(--(travel-graphic|lk-travel-accent)\)/.test(line)) {
      problems.push(`${relative(ROOT, path)}:${i + 1}: Accent als Textfarbe (nur Flächen, Balken, Grafik)`);
    }
  });
}

if (problems.length) {
  console.error('Markenprüfung fehlgeschlagen (docs/BRAND_CONFIGURATION.md):\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log('Marke: kein alter Produktname; Registry, styles.css, Manifest, index.html und Backend stimmen mit brand.config.ts überein; Travel-, Organisation- und Haushalt-Kontraste ≥ AA.');
