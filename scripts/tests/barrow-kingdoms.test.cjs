// 19-12-2026: Barrow Kingdoms, de Army of Infamy voor Tomb Kings of Khemri uit Arcane Journal: The River
// of Bones. Komt als overlay binnen (public/renegade/tk-barrow-kingdoms.json) omdat onze bevroren
// OWB-snapshot (public/owb/) hem nog niet kent en een volledige sync-owb verboden is.
//
// Getoetst met dezelfde TS-modules als de app, tegen de echte catalogus:
//   1. registratie en weergave: een gewone, officiele compositie, geen "Renegade";
//   2. welke units in welke categorie mogen, en welke niet;
//   3. de beperkingen: 1+, 0-1 Tomb King of High Priest, 0-1 Tomb Guard als Core, 0-X per 1.000
//      punten, een enkele Royal Herald als BSB;
//   4. de regelteksten LETTERLIJK gelijk aan tow.whfb.app (fixture; met BK_LIVE=1 ook live);
//   5. laden in het spel en herkennen bij een import;
//   6. niets anders verschoven: Grand Army Tomb Kings, Renegade V2, public/owb onaangeroerd.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const B = require(path.join(root, 'src/lib/owbBuilder.ts'));
const O = require(path.join(root, 'src/lib/overlays.ts'));
const A = require(path.join(root, 'src/lib/armies.ts'));
const BT = require(path.join(root, 'src/lib/builderToArmy.ts'));
const NR = require(path.join(root, 'src/lib/newRecruitParser.ts'));

const json = (p) => JSON.parse(fs.readFileSync(path.join(root, 'public', p), 'utf8'));
const TK = 'tomb-kings-of-khemri';
const BK = 'barrow-kingdoms';
const RAW = json(`owb/${TK}.json`);
const ITEMS = json('owb/magic-items.json');
const RULES = json('owb/composition-rules.json');
const META = json('owb/the-old-world.json');
const OV = json(`renegade/${O.OVERLAY_FILES[BK]}`);
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/barrow-kingdoms-whfb.json'), 'utf8'));

function ctx(comp, overlay) {
  const cat = O.catalogueFor(RAW, comp, overlay);
  const items = O.itemsFor(ITEMS, comp, overlay);
  const rules = O.compRulesFor(RULES, overlay);
  const unit = (id, c) => B.CATEGORIES.flatMap((k) => (c && k !== c ? [] : cat[k] ?? [])).find((u) => u.id === id && B.unitAllowedIn(u, comp));
  const getUnit = (c, id) => B.findUnit(cat, c, id);
  return { comp, cat, items, rules, unit, getUnit };
}
const bk = ctx(BK, OV);
const ga = ctx(TK, null);

let n = 0;
const keyOf = (unit, group, name) => {
  const i = B.groupItems(unit, group).findIndex((o) => o.name_en === name && !o.hidden);
  assert.ok(i >= 0, `${unit.id}: geen zichtbare ${group} "${name}"`);
  return `${group}/${i}`;
};
const entry = (c, id, cat, extra = {}) => {
  const u = c.unit(id, cat);
  assert.ok(u, `${id} is beschikbaar in ${c.comp}`);
  return { uid: `e${++n}`, cat, unitId: id, count: Math.max(1, u.minimum ?? 1), opts: [], ...extra };
};
const general = (c, id) => entry(c, id, 'characters', { opts: [keyOf(c.unit(id), 'command', 'General')] });
const run = (c, entries, points = 1000, rule = 'open-war') =>
  B.validate({ composition: c.comp, rule, points, entries }, c.getUnit, c.items, undefined, c.rules);
const heeft = (v, re) => v.warnings.some((w) => re.test(w)) || v.entryWarnings.some((w) => re.test(w.message));

/** Kleinste legale BK-lijst bij 1000 punten: Tomb Prince (General), Mortuary Priest, en genoeg Core. */
const basis = () => [
  general(bk, 'tomb-prince'),
  entry(bk, 'mortuary-priest', 'characters'),
  entry(bk, 'skeleton-warriors', 'core', { count: 25 }),
  entry(bk, 'skeleton-archers', 'core', { count: 20 }),
  entry(bk, 'skeleton-chariots', 'core', { count: 3 }),
];

// ── 1. Registratie en weergave ─────────────────────────────────────────────────────────────────
test('registratie: Barrow Kingdoms wordt aangeboden bij Tomb Kings, als gewone compositie', () => {
  assert.equal(O.OVERLAY_BASE_ARMY[BK], TK);
  assert.ok(O.isOverlay(OV));
  assert.equal(OV.id, BK);
  assert.equal(OV.baseArmy, TK);
  assert.equal(OV.status, 'stable');
  assert.equal(OV.source.official, true);
  assert.deepEqual(O.overlayCompsFor(TK), [BK]);
  const tkMeta = META.armies.find((a) => a.id === TK);
  const comps = [...tkMeta.armyComposition, ...O.overlayCompsFor(TK).filter((c) => !tkMeta.armyComposition.includes(c))];
  assert.deepEqual(comps, [TK, 'nehekharan-royal-hosts', 'mortuary-cults', BK]);
  assert.equal(A.compName(BK, TK), 'Barrow Kingdoms');
  assert.equal(O.isRenegadePack(BK), false);
  // Andere legers krijgen hem niet.
  assert.ok(!O.overlayCompsFor('dark-elves').includes(BK));
  assert.ok(!O.overlayCompsFor('vampire-counts').includes(BK));
});

test('Renegade V2 blijft Renegade V2 (Dark Elves)', () => {
  assert.equal(A.compName('de-renegade-v2', 'dark-elves'), 'Renegade V2');
  assert.ok(O.isRenegadePack('de-renegade-v2'));
  assert.equal(O.inferOverlayId('Renegade V2', 'Dark Elves'), 'de-renegade-v2');
  const de = json('renegade/de-renegade-v2.json');
  const r = O.applyOverlayRules({}, de);
  assert.ok(Object.keys(r).some((s) => s.endsWith('-renegade-v2')), 'nieuwe pack-regels houden hun -renegade-v2-slug');
  for (const [key, regel] of Object.entries(de.rules)) {
    const slug = O.overlayRuleSlug(de, key, regel);
    assert.equal(slug, regel.overrides ?? `${key}-renegade-v2`);
    assert.match(JSON.stringify(r[slug].body), /Renegade V2, Renegade Legacy Pack \(Square Based\)/);
    assert.equal(r[slug].pageReference, null, 'pack-regels citeren geen boekpagina');
  }
});

// ── 2. Units per categorie ──────────────────────────────────────────────────────────────────────
const VERWACHT = {
  characters: ['high-priest', 'mortuary-priest', 'necrotect', 'royal-herald', 'tomb-king', 'tomb-prince'],
  core: ['skeleton-archers', 'skeleton-chariots', 'skeleton-horse-archers', 'skeleton-horsemen', 'skeleton-skirmishers', 'skeleton-warriors', 'tomb-guard-core'],
  special: ['khemrian-warsphinx', 'necropolis-knights', 'necroserpents-special', 'sepulchral-stalkers', 'tomb-guard', 'tomb-scorpion'],
  rare: ['necrolith-colossus', 'necrosphinx', 'screaming-skull-catapult', 'winged-warsphinx'],
};
test('precies de units van de compositielijst, in hun categorie', () => {
  const gevonden = { characters: [], core: [], special: [], rare: [] };
  for (const c of B.CATEGORIES) {
    for (const u of bk.cat[c] ?? []) {
      if (!B.unitAllowedIn(u, BK)) continue;
      const eff = B.unitCategoryFor(u, BK, c);
      assert.ok(eff in gevonden, `${u.id} in categorie ${eff}`);
      gevonden[eff].push(u.id);
    }
  }
  for (const k of Object.keys(gevonden)) gevonden[k].sort();
  assert.deepEqual(gevonden, VERWACHT);
});

test('verboden: Tomb Swarms, Ushabti, Carrion, Casket, Arch Necrotect, named characters, cohorts', () => {
  for (const id of ['tomb-swarms', 'tomb-swarms-special', 'ushabti', 'ushabti-special', 'venerable-ushabti', 'carrion',
    'casket-of-souls', 'arch-necrotect', 'settra-the-imperishable-the-great-king-of-nehekhara', 'nekaph-emissary-of-settra',
    'prince-apophas-the-cursed-scarab-lord', 'skeleton-infantry-cohorts', 'skeleton-cavalry-cohort', 'tomb-guard-chariots',
    'tomb-guard-chariots-core', 'sepulchral-stalkers-core', 'necroserpents']) {
    assert.equal(bk.unit(id), undefined, `${id} hoort niet in Barrow Kingdoms`);
  }
  // Necrosphinx en Necrolith Colossus alleen als Rare; de Special-variant (Mortuary Cults) niet.
  assert.equal(bk.unit('necrosphinx', 'special'), undefined);
  assert.equal(bk.unit('necrolith-colossus', 'special'), undefined);
  assert.ok(bk.unit('necrosphinx', 'rare'));
  assert.equal(B.unitCategoryFor(bk.unit('winged-warsphinx'), BK, 'special'), 'rare');
});

test('een verboden unit in de lijst wordt gemeld', () => {
  const swarm = { uid: 'swarm', cat: 'core', unitId: 'tomb-swarms', count: 3, opts: [] };
  assert.ok(heeft(run(bk, [...basis(), swarm]), /Tomb Swarms: not allowed in this army composition/));
  const sphinxSpecial = { uid: 'sph', cat: 'special', unitId: 'necrosphinx', count: 1, opts: [] };
  assert.ok(heeft(run(bk, [...basis(), sphinxSpecial], 2000), /Necrosphinx: not allowed in this army composition/));
  const settra = { uid: 'settra', cat: 'characters', unitId: 'settra-the-imperishable-the-great-king-of-nehekhara', count: 1, opts: [] };
  assert.ok(heeft(run(bk, [...basis(), settra], 2000), /Settra.*not allowed in this army composition/));
});

// ── Opties, lores, regels per unit ────────────────────────────────────────────────────────────
test('opties: General overal, BSB alleen op de Royal Herald, varianten van andere composities verborgen', () => {
  for (const id of VERWACHT.characters) keyOf(bk.unit(id), 'command', 'General');
  keyOf(bk.unit('royal-herald'), 'command', 'Battle Standard Bearer');
  for (const id of VERWACHT.characters.filter((x) => x !== 'royal-herald')) {
    assert.ok(!B.groupItems(bk.unit(id), 'command').some((o) => o.name_en === 'Battle Standard Bearer' && !o.hidden), `${id}: geen BSB`);
  }
  // Tomb King: The Hierophant is van de Royal Hosts; zijn tweede Magic Items-sectie ook.
  assert.ok(B.groupItems(bk.unit('tomb-king'), 'command').find((o) => o.name_en === 'The Hierophant').hidden);
  assert.deepEqual(bk.unit('tomb-king').items.map((s) => !!s.hidden), [false, true]);
  // Skeleton Skirmishers: de Royal Hosts-Ambushers verborgen, de gewone zichtbaar.
  assert.deepEqual(B.groupItems(bk.unit('skeleton-skirmishers'), 'options').filter((o) => o.name_en === 'Ambushers').map((o) => !!o.hidden), [false, true]);
});

test('Vassals of the Great Land, Battle Wizards en de upgrades (Old World Builder, barrow-kingdoms-tags)', () => {
  assert.match(bk.unit('royal-herald').specialRules.name_en, /, Honour Thy King$/);
  for (const id of ['tomb-prince', 'royal-herald', 'mortuary-priest', 'necrotect']) {
    const dragon = B.groupItems(bk.unit(id), 'mounts').find((o) => o.name_en === 'Necrolith Bone Dragon');
    assert.ok(dragon && !dragon.hidden, `${id}: Necrolith Bone Dragon`);
    assert.equal(dragon.points, 195);
  }
  for (const id of ['high-priest', 'mortuary-priest']) {
    assert.deepEqual(bk.unit(id).lores, ['battle-magic', 'dark-magic', 'elementalism', 'illusion', 'necromancy']);
  }
  const upgrade = (id, naam, pt) => {
    const o = B.groupItems(bk.unit(id), 'options').find((x) => x.name_en === naam);
    assert.ok(o && !o.hidden, `${id}: ${naam}`);
    assert.equal(o.points, pt);
    assert.equal(o.perModel, true);
  };
  upgrade('skeleton-chariots', 'Finest Charioteers', 6);
  upgrade('skeleton-horsemen', 'Noble Cavalry', 3);
  upgrade('skeleton-skirmishers', 'Shades of Death', 3);
  // Alleen in deze compositie: de Grand Army heeft ze niet.
  assert.ok(!B.groupItems(ga.unit('skeleton-chariots'), 'options').some((o) => o.name_en === 'Finest Charioteers'));
  assert.ok(!B.groupItems(ga.unit('royal-herald'), 'mounts').some((o) => o.name_en === 'Necrolith Bone Dragon'));
  assert.ok(!/Honour Thy King/.test(ga.unit('royal-herald').specialRules.name_en));
  assert.deepEqual(ga.unit('high-priest').lores, ['elementalism', 'illusion', 'necromancy']);
});

test('magic items: Common en Tomb Kings, niet de items van de Royal Hosts of Mortuary Cults', () => {
  const tk = bk.items[TK];
  for (const naam of ['Royal Mantle', 'Blade of Antarhak', 'Staff of Aeons']) {
    const it = tk.find((x) => x.name_en === naam);
    assert.ok(it && it.foreign, `${naam} hoort bij een andere compositie`);
  }
  assert.ok(tk.some((x) => !x.foreign), 'de gewone Tomb Kings-items blijven');
  assert.ok(META.armies.find((a) => a.id === TK).items.includes('general'), 'Common = de general-lijst');
});

// ── 3. Beperkingen ────────────────────────────────────────────────────────────────────────────
test('een legale minimale lijst valideert schoon', () => {
  const v = run(bk, basis());
  assert.deepEqual(v.warnings, []);
  assert.deepEqual(v.entryWarnings, []);
  assert.deepEqual(v.advisories, []);
});

test('1+-eisen: ontbreken wordt gemeld met de tekst van de compositielijst', () => {
  const [tp, mp, sw, sa, ch] = basis();
  assert.ok(heeft(run(bk, [mp, sw, sa, ch]), /Tomb Prince, Royal Herald: 0 taken, at least 1 required \(1\+ Tomb Prince or Royal Herald\)/));
  assert.ok(heeft(run(bk, [tp, sw, sa, ch]), /High Priest, Mortuary Priest: 0 taken, at least 1 required/));
  assert.ok(heeft(run(bk, [tp, mp, ch, entry(bk, 'skeleton-horsemen', 'core', { count: 10 })]), /Skeleton Warriors, Skeleton Archers: 0 taken, at least 1 required/));
  // Een Royal Herald telt net zo goed als een Tomb Prince; een High Priest net zo goed als een Mortuary Priest.
  assert.ok(!heeft(run(bk, [entry(bk, 'royal-herald', 'characters'), entry(bk, 'high-priest', 'characters'), sw, sa, ch]), /at least 1 required/));
});

test('alleen een Tomb King: drie 1+-eisen open (een Tomb King is geen Tomb Prince)', () => {
  const v = run(bk, [general(bk, 'tomb-king')]);
  assert.ok(heeft(v, /1\+ Tomb Prince or Royal Herald/));
  assert.ok(heeft(v, /1\+ High Priest or Mortuary Priest/));
  assert.ok(heeft(v, /1\+ unit of Skeleton Warriors and\/or Skeleton Archers/));
});

test('0-1 Tomb King or High Priest: samen gemeld, ook bij 3000 punten (geen per-1000)', () => {
  const lijst = [...basis(), entry(bk, 'tomb-king', 'characters'), entry(bk, 'high-priest', 'characters')];
  assert.ok(heeft(run(bk, lijst, 3000), /Tomb King, High Priest: 2 taken, 1 allowed/));
  assert.ok(heeft(run(bk, [...basis(), entry(bk, 'tomb-king', 'characters'), entry(bk, 'tomb-king', 'characters')], 3000), /Tomb King: 2 taken, 1 allowed/));
  assert.ok(!heeft(run(bk, [...basis(), entry(bk, 'tomb-king', 'characters')], 2000), /allowed/));
});

test('0-1 Tomb Guard als Core', () => {
  const tg = () => entry(bk, 'tomb-guard-core', 'core', { count: 10 });
  assert.ok(heeft(run(bk, [...basis(), tg(), tg()], 2000), /Tomb Guard: 2 taken, 1 allowed/));
  assert.ok(!heeft(run(bk, [...basis(), tg()], 2000), /Tomb Guard/));
  // Als Special geldt die grens niet.
  const tgs = () => entry(bk, 'tomb-guard', 'special', { count: 10 });
  assert.ok(!heeft(run(bk, [...basis(), tg(), tgs(), tgs()], 2000), /Tomb Guard/));
});

test('0-2 Khemrian Warsphinx or Tomb Scorpion per 1.000 punten (gedeeld)', () => {
  const sc = () => entry(bk, 'tomb-scorpion', 'special');
  const ws = () => entry(bk, 'khemrian-warsphinx', 'special');
  assert.ok(!heeft(run(bk, [...basis(), sc(), ws()], 1000), /allowed/));
  assert.ok(heeft(run(bk, [...basis(), sc(), sc(), ws()], 1000), /3 taken, 2 allowed \(0-2 per 1000 pts\)/));
  assert.ok(!heeft(run(bk, [...basis(), sc(), sc(), ws(), ws()], 2000), /allowed/));
  assert.ok(heeft(run(bk, [...basis(), sc(), sc(), sc(), ws(), ws()], 2000), /5 taken, 4 allowed/));
});

test('0-1 Necrolith Colossus, Necrosphinx or Winged Warsphinx per 1.000 punten; 0-2 Screaming Skull Catapults', () => {
  const col = () => entry(bk, 'necrolith-colossus', 'rare');
  const sph = () => entry(bk, 'necrosphinx', 'rare');
  // De Winged Warsphinx staat in de Special-array van de catalogus maar telt hier als Rare.
  const wws = () => entry(bk, 'winged-warsphinx', 'special');
  assert.ok(!heeft(run(bk, [...basis(), col(), sph()], 2000), /allowed/), '2000 punten: twee mogen');
  assert.ok(heeft(run(bk, [...basis(), col(), wws()], 1000), /2 taken, 1 allowed \(0-1 per 1000 pts\)/));
  assert.ok(heeft(run(bk, [...basis(), col(), sph(), wws()], 2000), /3 taken, 2 allowed/));
  const cat = () => entry(bk, 'screaming-skull-catapult', 'rare');
  assert.ok(!heeft(run(bk, [...basis(), cat(), cat()], 1000), /allowed/));
  assert.ok(heeft(run(bk, [...basis(), cat(), cat(), cat()], 1000), /Screaming Skull Catapult: 3 taken, 2 allowed/));
});

test('Battle Standard Bearer: een enkele Royal Herald, +25 punten', () => {
  const rh = bk.unit('royal-herald');
  const bsb = keyOf(rh, 'command', 'Battle Standard Bearer');
  assert.equal(B.groupItems(rh, 'command')[Number(bsb.split('/')[1])].points, 25);
  const een = entry(bk, 'royal-herald', 'characters', { opts: [bsb] });
  const v1 = run(bk, [...basis(), een], 1000);
  assert.deepEqual(v1.warnings, []);
  assert.deepEqual(v1.entryWarnings, []);
  assert.equal(v1.total - run(bk, [...basis(), entry(bk, 'royal-herald', 'characters')], 1000).total, 25);
  const twee = [een, entry(bk, 'royal-herald', 'characters', { opts: [bsb] })];
  const v2 = run(bk, [...basis(), ...twee], 2000);
  for (const e of twee) assert.ok(v2.entryWarnings.some((w) => w.uid === e.uid && /1 allowed/.test(w.message)), JSON.stringify(v2.entryWarnings));
  // De Mortuary Priest-BSB is van de Mortuary Cults: hier niet te kiezen.
  assert.ok(B.groupItems(bk.unit('mortuary-priest'), 'command').find((o) => o.name_en === 'Battle Standard Bearer').hidden);
});

test('elke unit met elke optie: validate gooit niet (Open War en Battle March)', () => {
  const entries = B.CATEGORIES.flatMap((cat) => (bk.cat[cat] ?? []).filter((u) => B.unitAllowedIn(u, BK)).map((u) => {
    const opts = [];
    for (const { key: g } of B.OPTION_GROUPS) B.groupItems(u, g).forEach((o, i) => { if (!o.hidden) opts.push(`${g}/${i}`); });
    return { uid: `all-${u.id}-${cat}`, cat, unitId: u.id, count: Math.max(1, u.minimum ?? 1), opts };
  }));
  assert.doesNotThrow(() => run(bk, entries, 2000));
  assert.doesNotThrow(() => run(bk, entries, 750, 'battle-march'));
  assert.doesNotThrow(() => run(bk, [], 2000));
});

// ── 4. Regelteksten ───────────────────────────────────────────────────────────────────────────
const plat = (body) => body.map((d) => (typeof d === 'string' ? d : d.kop ?? d.lijst.join('\n'))).join('\n');

test('regelteksten letterlijk gelijk aan tow.whfb.app (fixture)', async () => {
  const { bodyVan, PAGES } = await import(pathToFileURL(path.join(root, 'scripts/fetch-barrow-kingdoms.mjs')).href);
  const slugs = PAGES.map((p) => p.path.split('/').pop());
  assert.deepEqual(Object.keys(OV.rules).sort(), [...slugs].sort());
  for (const slug of slugs) {
    const bron = FIXTURE.pages[slug];
    const r = OV.rules[slug];
    assert.ok(bron, `fixture heeft ${slug}`);
    assert.equal(r.name_en, bron.name);
    assert.deepEqual(r.richBody, bron.body, `${slug}: rich text ongewijzigd`);
    assert.deepEqual(r.body, bodyVan(bron.body), `${slug}: platte tekst = de pagina`);
    assert.equal(r.overrides, null, `${slug} bestaat niet in rules.json: nieuw, geen override`);
    // De zoekindex van de wiki zelf (bodyIndex) bevat elke alinea letterlijk.
    for (const deel of r.body) for (const zin of typeof deel === 'string' ? [deel] : deel.kop ? [deel.kop] : deel.lijst) {
      assert.ok(O.richPlainText(bron.body).includes(zin), `${slug}: "${zin.slice(0, 40)}…"`);
    }
  }
  // De compositielijst zelf staat ook in sourceRules, regel voor regel zoals op de pagina.
  const pagina = plat(OV.rules[BK].body);
  for (const regels of Object.values(OV.composition.sourceRules)) for (const r of regels) assert.ok(pagina.includes(r), r);
  // De rules.json-slugs worden niet verdrongen.
  const base = json('rules.json').rules;
  for (const slug of slugs) assert.ok(!(slug in base), `${slug} stond al in rules.json: dan hoort hij via overrides`);
});

test('regelteksten live gelijk aan tow.whfb.app (alleen met BK_LIVE=1)', { skip: process.env.BK_LIVE !== '1' }, async () => {
  const { PAGES } = await import(pathToFileURL(path.join(root, 'scripts/fetch-barrow-kingdoms.mjs')).href);
  for (const p of PAGES) {
    const res = await fetch(`https://tow.whfb.app/${p.path}`, { headers: { 'User-Agent': 'tow-companion-scraper/1.0 (personal study app)' } });
    const html = await res.text();
    const d = JSON.parse(html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)[1]);
    const slug = p.path.split('/').pop();
    assert.equal(O.richPlainText(d.props.pageProps.entry.fields.body), O.richPlainText(OV.rules[slug].richBody), slug);
  }
});

test('regels in de app: wiki-slugs, links bewaard, herkomst AJ, Honour Thy King vindbaar op naam', () => {
  const base = { 'special-rules': { slug: 'special-rules', name: 'Special Rules' } };
  const r = O.applyOverlayRules(base, OV);
  for (const slug of Object.keys(OV.rules)) {
    assert.ok(r[slug], `slug ${slug} zonder -renegade-v2`);
    assert.ok(!r[`${slug}-renegade-v2`]);
  }
  const v = r['vassals-of-the-great-land'];
  assert.equal(v.name, 'Vassals of the Great Land');
  assert.equal(v.pageReference, 37);
  assert.deepEqual(v.association, ['Arcane Journal: The River of Bones', 'Tomb Kings of Khemri']);
  assert.ok(v.refSlugs.includes('honour-thy-king'));
  const laatste = v.body.content.at(-1);
  assert.match(O.richPlainText(laatste), /^— Arcane Journal: The River of Bones \(Games Workshop\), verbatim from tow\.whfb\.app\./);
  assert.ok(!/Renegade|Community/.test(JSON.stringify(v.body)));
  assert.equal(r['barrow-kingdoms'].parentSlug, 'warhammer-armies');
  assert.equal(r['barrow-kingdoms'].pageReference, 36);
  // "Honour Thy King" op de Royal Herald moet een regel vinden.
  const R = require(path.join(root, 'src/lib/armyRules.ts'));
  assert.equal(R.resolveRuleSlug('Honour Thy King', R.getRuleIndex(r)), 'honour-thy-king');
});

// ── 5. Laden in het spel en import ────────────────────────────────────────────────────────────
test('een opgeslagen Barrow Kingdoms-lijst wordt een leger met overlayId en label', () => {
  const list = { name: 'BK', composition: BK, rule: 'open-war', points: 1000, entries: basis() };
  const army = BT.builderListToArmy(list, bk.cat, () => [], {
    faction: 'Tomb Kings of Khemri', composition: A.compName(BK, TK), overlayId: OV.id, itemsData: bk.items, armyItemLists: META.armies.find((a) => a.id === TK).items,
  });
  assert.equal(army.overlayId, BK);
  assert.equal(army.composition, 'Barrow Kingdoms');
  assert.equal(army.units.length, 5);
  // Een leger zonder overlayId (oud of geplakt) vindt hem terug via label + factie.
  assert.equal(O.inferOverlayId(army.composition, army.faction), BK);
  assert.equal(O.inferOverlayId('Barrow Kingdom', 'Tomb Kings of Khemri'), BK, 'New Recruit schrijft enkelvoud');
  assert.equal(O.inferOverlayId(BK, undefined), BK);
  assert.equal(O.inferOverlayId('Barrow Kingdoms', 'Dark Elves'), undefined);
  assert.equal(O.inferOverlayId('Mortuary Cults', 'Tomb Kings of Khemri'), undefined);
  assert.equal(O.inferOverlayId('Grand Army', 'Tomb Kings of Khemri'), undefined);
});

test('New Recruit-kop "Tomb Kings of Khemri - Barrow Kingdom" -> barrow-kingdoms', () => {
  const armies = json('owb/index.json').armies;
  const compsByArmy = Object.fromEntries(META.armies.map((a) => [a.id, [...a.armyComposition, ...O.overlayCompsFor(a.id).filter((c) => !a.armyComposition.includes(c))]]));
  const kop = NR.parseNewRecruitHeader('Tomb Kings of Khemri - Barrow Kingdom - Unnamed list - [1000 pts]');
  assert.deepEqual(NR.resolveNewRecruitHeader(kop, armies, compsByArmy), { army: TK, composition: BK, rule: undefined });
  const h = (faction, composition) => NR.resolveNewRecruitHeader({ faction, composition, name: 'x', points: 1000, ruleText: '' }, armies, compsByArmy);
  assert.equal(h('Tomb Kings of Khemri', 'Barrow Kingdoms').composition, BK);
  assert.equal(h('Tomb Kings of Khemri', 'Grand Army').composition, TK);
  assert.equal(h('Tomb Kings of Khemri', 'Mortuary Cults').composition, 'mortuary-cults');
});

test('New Recruit-import tegen de Barrow Kingdoms-catalogus: units, Bone Dragon, BSB en upgrade gevonden', () => {
  const IMP = require(path.join(root, 'src/lib/owbImport.ts'));
  // Zelf samengestelde lijst in het New Recruit-tekstformaat (geen tekst van New Recruit overgenomen).
  const tekst = `Tomb Kings of Khemri - Barrow Kingdom - Test - [1000 pts]

# ++ Combined Arms + Grand Melee ++ [1000 pts]
## Characters [370 pts]
Royal Herald [315 pts]: Hand Weapon, Light Armour, General, Battle Standard Bearer [25 pts], Necrolith Bone Dragon [195 pts]
Mortuary Priest [55 pts]: Hand Weapon

## Core [377 pts]
Skeleton Warriors [100 pts]:
• 25x Skeleton Warrior [4 pts]: Hand Weapon, Light Armour
Skeleton Chariots [141 pts]:
• 3x Skeleton Chariot [41 pts]: Hand Weapon, Finest Charioteers [6 pts]

Created with newrecruit.eu v37.6
`;
  const r = IMP.importOwbText(tekst, bk.cat, bk.items, META.armies.find((a) => a.id === TK).items, { loreKeys: Object.keys(json('rules.json').lores) });
  assert.equal(r.source, 'newrecruit');
  assert.deepEqual(r.unmatched, []);
  assert.deepEqual(r.entries.map((e) => [e.cat, e.unitId, e.count]), [
    ['characters', 'royal-herald', 1], ['characters', 'mortuary-priest', 1], ['core', 'skeleton-warriors', 25], ['core', 'skeleton-chariots', 3]]);
  const rh = r.entries[0];
  const labels = B.loadoutLabels(bk.getUnit('characters', 'royal-herald'), rh, bk.items);
  assert.ok(labels.some((l) => /Necrolith Bone Dragon/.test(l)), labels.join(' | '));
  assert.ok(labels.some((l) => /Battle Standard Bearer/.test(l)), labels.join(' | '));
  assert.ok(B.loadoutLabels(bk.getUnit('core', 'skeleton-chariots'), r.entries[3], bk.items).some((l) => /Finest Charioteers/.test(l)));
  assert.equal(r.header.composition, 'Barrow Kingdom');
});

// ── 6. Niets anders verschoven ────────────────────────────────────────────────────────────────
test('Grand Army Tomb Kings ongewijzigd', () => {
  assert.equal(O.compRulesFor(RULES, null), RULES, 'zonder overlay dezelfde tabel');
  assert.equal(O.compRulesFor(RULES, json('renegade/de-renegade-v2.json')), RULES, 'Renegade-pack zonder compositionRules: dezelfde tabel');
  assert.ok(!(BK in RULES), 'composition-rules.json is niet aangevuld');
  for (const id of ['tomb-swarms', 'carrion', 'casket-of-souls', 'settra-the-imperishable-the-great-king-of-nehekhara', 'sepulchral-stalkers-core']) {
    assert.ok(ga.unit(id), `${id} blijft in de Grand Army`);
  }
  // Een Grand Army-lijst: zelfde uitkomst met en zonder de nieuwe code-paden.
  const lijst = [general(ga, 'tomb-king'), entry(ga, 'high-priest', 'characters'), entry(ga, 'skeleton-warriors', 'core', { count: 30 }),
    entry(ga, 'tomb-swarms', 'core', { count: 3 }), entry(ga, 'tomb-scorpion', 'special'), entry(ga, 'tomb-scorpion', 'special'), entry(ga, 'tomb-scorpion', 'special')];
  const v = B.validate({ composition: TK, rule: 'open-war', points: 1000, entries: lijst }, ga.getUnit, ga.items, undefined, RULES);
  // Dezelfde uitkomst met de tabel zoals de builder hem nu doorgeeft (compRulesFor zonder overlay).
  assert.deepEqual(B.validate({ composition: TK, rule: 'open-war', points: 1000, entries: lijst }, ga.getUnit, ga.items, undefined, ga.rules), v);
  // De Grand Army-regels, niet die van Barrow Kingdoms: Tomb Swarms mogen, 0-3 Tomb Scorpions per
  // 1000, en "0-1 Tomb King or High Priest PER 1000 points".
  assert.ok(!heeft(v, /not allowed/), v.warnings.join(' | '));
  assert.ok(!heeft(v, /Tomb Scorpion: 3 taken/), v.warnings.join(' | '));
  assert.ok(heeft(v, /Tomb King, High Priest: 2 taken, 1 allowed \(0-1 per 1000 pts\)/), v.warnings.join(' | '));
  assert.ok(!heeft(B.validate({ composition: TK, rule: 'open-war', points: 2000, entries: lijst }, ga.getUnit, ga.items, undefined, RULES), /Tomb King, High Priest/));
  // De BSB van een Grand Army Royal Herald kent geen nieuwe grens.
  const bsb = keyOf(ga.unit('royal-herald'), 'command', 'Battle Standard Bearer');
  assert.equal(B.groupItems(ga.unit('royal-herald'), 'command')[Number(bsb.split('/')[1])].unitLimit, undefined);
});

test('public/owb, public/rules.json en de bestaande Renegade-packs zijn niet gewijzigd', () => {
  const uit = execSync('git status --porcelain -- public/owb public/rules.json public/renegade', { cwd: root, encoding: 'utf8' });
  const regels = uit.split('\n').filter(Boolean);
  assert.deepEqual(regels.filter((r) => !/public\/renegade\/tk-barrow-kingdoms\.json$/.test(r)), []);
});
