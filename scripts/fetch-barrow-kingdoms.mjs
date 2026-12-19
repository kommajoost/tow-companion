// Barrow Kingdoms (Army of Infamy, Arcane Journal: The River of Bones): de regelteksten LETTERLIJK
// van tow.whfb.app, voor public/renegade/tk-barrow-kingdoms.json.
//
// WAAROM EEN SCRIPT EN GEEN OVERGETYPTE TEKST (19-12-2026). Joost: regels exact overnemen, nooit eigen
// interpretatie. Overtypen of overplakken is precies waar een woord wegvalt of een komma verschuift.
// Dit script haalt de Contentful rich-text `body` van elke pagina (zelfde bron en dezelfde slanke
// link-vorm als scripts/scrape.mjs), en schrijft:
//   1. scripts/tests/fixtures/barrow-kingdoms-whfb.json — de bodies zoals opgehaald (de test
//      `npm run test:barrow-kingdoms` vergelijkt de overlay daartegen; met BK_LIVE=1 ook live);
//   2. het `rules`-blok van public/renegade/tk-barrow-kingdoms.json (ALLEEN dat blok; de
//      compositie, opties en de rest van dat bestand blijven zoals ze zijn).
//
// public/rules.json en public/owb/ worden niet aangeraakt: rules.json is de bevroren scrape, en
// een volledige `npm run scrape` is een andere beslissing dan deze ene compositie toevoegen.
//
//   node scripts/fetch-barrow-kingdoms.mjs            ophalen + beide bestanden schrijven
//   node scripts/fetch-barrow-kingdoms.mjs --check    alleen vergelijken; exit 1 bij verschil

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = join(ROOT, 'scripts/tests/fixtures/barrow-kingdoms-whfb.json');
const OVERLAY = join(ROOT, 'public/renegade/tk-barrow-kingdoms.json');
const SITE = 'https://tow.whfb.app';
const UA = 'tow-companion-scraper/1.0 (personal study app)';

// De compositiepagina zelf, plus de vijf regels die zij als "Related" noemt, plus Honour Thy King:
// die geeft Vassals of the Great Land aan elke Royal Herald, en public/rules.json heeft hem niet.
export const PAGES = [
  { path: 'warhammer-armies/barrow-kingdoms', parentSlug: 'warhammer-armies' },
  { path: 'special-rules/vassals-of-the-great-land', parentSlug: 'special-rules' },
  { path: 'special-rules/battle-wizards', parentSlug: 'special-rules' },
  { path: 'special-rules/finest-charioteers', parentSlug: 'special-rules' },
  { path: 'special-rules/noble-cavalry', parentSlug: 'special-rules' },
  { path: 'special-rules/shades-of-death', parentSlug: 'special-rules' },
  { path: 'special-rules/honour-thy-king', parentSlug: 'special-rules' },
];

const contentTypeId = (t) => t?.sys?.contentType?.sys?.id ?? null;

/** Zelfde slanke link-vorm als scrape.mjs: een link houdt alleen slug, naam en soort over. */
function slim(node) {
  if (!node || typeof node !== 'object') return;
  const t = node.data && node.data.target;
  if (t && t.fields && t.fields.slug) {
    node.data.target = {
      sys: { id: t.sys && t.sys.id, type: 'Link', linkType: 'Entry' },
      fields: { slug: t.fields.slug, name: t.fields.name },
      kind: contentTypeId(t),
    };
  }
  if (Array.isArray(node.content)) node.content.forEach(slim);
}

const tekst = (n) => (!n || typeof n !== 'object' ? '' : n.nodeType === 'text' ? n.value ?? '' : (n.content ?? []).map(tekst).join(''));

/** Rich text → de `body` van een OverlayRule: alinea's als string, koppen als {kop}, opsommingen
 *  als {lijst}. Alleen de VORM verandert; de woorden zijn die van de pagina. Lege alinea's (de wiki
 *  zet er soms een achteraan) tellen niet mee. */
export function bodyVan(doc) {
  const uit = [];
  for (const n of doc?.content ?? []) {
    if (n.nodeType === 'paragraph') { const s = tekst(n); if (s.trim()) uit.push(s); }
    else if (/^heading-\d$/.test(n.nodeType)) uit.push({ kop: tekst(n) });
    else if (n.nodeType === 'unordered-list' || n.nodeType === 'ordered-list') {
      uit.push({ lijst: (n.content ?? []).filter((li) => li.nodeType === 'list-item').map(tekst) });
    } else {
      throw new Error(`Onbekend bloktype ${n.nodeType}: liever stoppen dan iets weglaten.`);
    }
  }
  return uit;
}

async function haal(path) {
  const res = await fetch(`${SITE}/${path}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`${path}: geen __NEXT_DATA__`);
  const entry = JSON.parse(m[1])?.props?.pageProps?.entry;
  const f = entry?.fields;
  if (!f?.slug || !f.body) throw new Error(`${path}: geen entry met body`);
  const body = structuredClone(f.body);
  slim(body);
  return {
    slug: f.slug,
    name: f.name,
    url: `${SITE}/${path}`,
    pageReference: typeof f.pageReference === 'number' ? f.pageReference : null,
    association: (f.association ?? []).map((a) => a?.fields?.name).filter(Boolean),
    updatedAt: entry?.sys?.updatedAt ?? null,
    bodyIndex: f.bodyIndex ?? '',
    body,
  };
}

/** De overlay-regels uit de opgehaalde pagina's. Geen van deze slugs staat in public/rules.json,
 *  dus `overrides: null` (nieuw voor de app); `richBody` houdt de links en cursief van de wiki. */
export function regelsUit(fixture) {
  const out = {};
  for (const p of PAGES) {
    const slug = p.path.split('/').pop();
    const r = fixture.pages[slug];
    out[slug] = {
      name_en: r.name,
      body: bodyVan(r.body),
      richBody: r.body,
      overrides: null,
      url: r.url,
      parentSlug: p.parentSlug,
      pageReference: r.pageReference,
      association: r.association,
      updatedAt: r.updatedAt,
    };
  }
  return out;
}

async function main() {
  const check = process.argv.includes('--check');
  const pages = {};
  for (const p of PAGES) {
    const r = await haal(p.path);
    pages[r.slug] = r;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  const fixture = { source: SITE, fetchedAt: new Date().toISOString(), pages };
  if (check) {
    const oud = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    const verschil = Object.keys(pages).filter((s) => JSON.stringify(pages[s].body) !== JSON.stringify(oud.pages?.[s]?.body));
    if (verschil.length) { console.error(`Gewijzigd op tow.whfb.app: ${verschil.join(', ')}`); process.exit(1); }
    console.log('Barrow Kingdoms: alle teksten gelijk aan de fixture.');
    return;
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`fixture: ${Object.keys(pages).length} pagina's -> ${FIXTURE}`);
  if (existsSync(OVERLAY)) {
    const ov = JSON.parse(readFileSync(OVERLAY, 'utf8'));
    ov.rules = regelsUit(fixture);
    writeFileSync(OVERLAY, `${JSON.stringify(ov, null, 2)}\n`);
    console.log(`overlay-regels bijgewerkt: ${Object.keys(ov.rules).join(', ')}`);
  }
}

// Alleen als script draaien, niet bij een import (de test gebruikt bodyVan/regelsUit).
const isMain = !!process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
