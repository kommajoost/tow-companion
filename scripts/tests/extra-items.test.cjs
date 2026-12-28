// 24-11-2026: New Recruit-items die OWB niet heeft (public/extra-items.json + extra-item-text.json,
// gemaakt door scripts/sync-new-recruit-items.mjs). Dezelfde TS-modules als de app; geen nabouw.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const B = require(path.join(root, 'src/lib/owbBuilder.ts'));
const O = require(path.join(root, 'src/lib/overlays.ts'));
const BT = require(path.join(root, 'src/lib/builderToArmy.ts'));

const json = (p) => JSON.parse(fs.readFileSync(path.join(root, 'public', p), 'utf8'));
const ITEMS = json('owb/magic-items.json');
const TEXT = json('owb/magic-item-text.json');
const EXTRA = json('extra-items.json');
const EXTRA_TEXT = json('extra-item-text.json');
const META = json('owb/the-old-world.json');
const lists = (army) => META.armies.find((a) => a.id === army).items;
const entry = (unit, cat, extra = {}) => ({ uid: `${cat}:${unit.id}`, cat, unitId: unit.id, count: 10, opts: [], ...extra });

test('extra items: same shape as magic-items.json, provenance on every item, nothing already in OWB', () => {
  const owbIds = new Set(Object.values(ITEMS).flat().map(B.magicItemId));
  for (const [listId, arr] of Object.entries(EXTRA)) {
    assert.ok(listId in ITEMS, `${listId} is an existing OWB item list`);
    for (const it of arr) {
      assert.equal(typeof it.name_en, 'string');
      assert.equal(typeof it.points, 'number');
      assert.equal(typeof it.type, 'string');
      assert.equal(it.bron, 'New Recruit');
      assert.ok('publicatie' in it);
      assert.equal(it.toegevoegd, '2026-11-24');
      assert.ok(!owbIds.has(B.magicItemId(it)), `${it.name_en} is not in OWB`);
    }
  }
  for (const v of Object.values(EXTRA_TEXT)) assert.equal(v.bron, 'New Recruit');
});

test('mergeExtraItems is additive and tolerant', () => {
  const merged = O.mergeExtraItems(ITEMS, EXTRA);
  for (const [k, arr] of Object.entries(ITEMS)) assert.deepEqual(merged[k].slice(0, arr.length), arr);
  assert.equal(O.mergeExtraItems(ITEMS, null), ITEMS);
  assert.equal(O.mergeExtraItems(ITEMS, {}), ITEMS);
  // An item OWB already has is never added a second time (a later OWB sync wins).
  const dubbel = { general: [{ ...ITEMS.general[0], points: 999 }] };
  assert.deepEqual(O.mergeExtraItems(ITEMS, dubbel).general, ITEMS.general);
  const text = O.mergeExtraMagicText(TEXT, EXTRA_TEXT);
  for (const k of Object.keys(TEXT)) assert.equal(text[k], TEXT[k]);
  assert.equal(O.mergeExtraMagicText(TEXT, null), TEXT);
});

test('a Renegade overlay still wins over an extra item with the same name', () => {
  const [listId, arr] = Object.entries(EXTRA)[0];
  const it = arr[0];
  const overlay = { magicItems: { [listId]: [{ ...it, points: it.points + 5 }] } };
  const out = O.itemsFor(O.mergeExtraItems(ITEMS, EXTRA), 'x', overlay);
  const found = out[listId].filter((x) => x.name === it.name);
  assert.equal(found.length, 1);
  assert.equal(found[0].points, it.points + 5);
});

test('The Briar-bow: on a Glade Guard champion (Lord\'s Bowmen), 25 points, with its profile and book reference', () => {
  const briar = Object.values(EXTRA).flat().find((it) => it.name_en === 'The Briar-bow');
  assert.ok(briar, 'The Briar-bow is in extra-items.json');
  assert.equal(briar.points, 25);
  assert.equal(briar.type, 'weapon');
  const cat = O.catalogueFor(json('owb/wood-elf-realms.json'), 'wood-elf-realms', null);
  const gg = cat.core.find((u) => u.id === 'glade-guard');
  const champ = gg.command.findIndex((o) => /Lord's Bowmen/.test(o.name_en));
  const items = O.itemsFor(O.mergeExtraItems(ITEMS, EXTRA), 'wood-elf-realms', null);
  const e = entry(gg, 'core', { opts: [`command/${champ}`] });
  const cats = B.magicCategories(gg, lists('wood-elf-realms'), items, e);
  const wapens = cats.find((c) => c.types.includes('weapon'));
  assert.ok(wapens.items.some((it) => it.name_en === 'The Briar-bow'), 'offered in the champion\'s weapons');
  const met = { ...e, opts: [...e.opts, `magic/${wapens.id}/${B.magicItemId(briar)}`] };
  assert.equal(B.magicItemsPoints(gg, met, items), 25);
  assert.equal(B.entryPoints(gg, met, items) - B.entryPoints(gg, e, items), 25);
  const tx = O.mergeExtraMagicText(TEXT, EXTRA_TEXT)[B.magicItemIdFromName(briar.name_en)];
  assert.ok(tx, 'text found under the slug the game uses');
  assert.equal(tx.profiel[0].range, '30"');
  assert.equal(tx.profiel[0].strength, '3');
  assert.equal(tx.profiel[0].ap, '-1');
  assert.deepEqual(BT.magicItemRules(tx.body).length, 1);
});

// 29-11-2026 (Joost bij Barrow-dirt: "Deze opmaak lukt niet"): de regeltekst van de New Recruit-items
// is een opsomming met inspringing. Die moet als lijst leesbaar zijn, en de tekst blijft letterlijk.
const NL = require(path.join(root, 'src/lib/notitieLijst.ts'));

// 28-12-2026 (Joost bij The Briar-bow: "in plaats van de officiële tekst staat er restriction, condition,
// result"): de eigen samenvatting van New Recruit staat nergens meer. Wel boek, pagina en de link.
const OUDE_NOTITIE = 'Notes: - Restriction: Barrow-dirt\n- Limits: 0-1 per model; single use\n- Result: breath weapon\n'
  + '  - Special Rules: Breath Weapon, Magical Attacks, Multiple Wounds (2)\n  - Profile: R: N/A, S: 3, AP: -3\n'
  + '  - once the breath weapon is resolved: the bearer takes an Initiative test';

test('no New Recruit summary anywhere: every item has the official wording', () => {
  assert.equal(Object.keys(EXTRA_TEXT).length, 13);
  for (const [id, tx] of Object.entries(EXTRA_TEXT)) {
    assert.equal(tx.officieel, true, id);
    assert.match(tx.publicatie, /^Arcane Journal: The River of Bones, p\. 4[678]$/, id);
    assert.ok(tx.description, `${id}: flavour`);
    assert.match(tx.body, /\.(\n\*Extremely Common)?$/, id);
    assert.doesNotMatch(JSON.stringify(tx), /https:\/\/tow\.whfb\.app|\]\(|\)[a-z]/, `${id}: no paste leftovers`);
    assert.doesNotMatch(JSON.stringify(tx), /(Restriction|Condition|Result|Select|Timing|Duration|Drawback):/, id);
    assert.equal(NL.parseNotitieLijst(tx.body), null, id);
    assert.deepEqual(BT.magicItemRules(tx.body), [tx.body], `${id}: stays one piece`);
  }
  assert.equal(EXTRA_TEXT['barrow-dirt'].profiel[0].ap, '-3');
  assert.match(EXTRA_TEXT['the-briar-bow'].body, /equal to the roll of an Artillery dice/);
});

test('list parser: prose stays prose, and a flattened list from a running game still reads as a list', () => {
  assert.equal(NL.parseNotitieLijst('Notes: During the Combat phase, the wielder has a +1 modifier to their rolls To Hit.'), null);
  assert.equal(NL.parseNotitieLijst('Armour Bane (1), Magical Attacks'), null);
  assert.equal(NL.parseNotitieLijst('R S AP Special Rules\n\nWhip of Agony Combat S+1 -1 Magical Attacks\n\nNotes: High Beastmasters only.'), null);
  for (const tx of Object.values(TEXT)) assert.equal(NL.parseNotitieLijst(tx.body), null, 'no OWB text is turned into a list');
  // Een lopend spel kan de oude tekst nog in zich dragen; die blijft leesbaar.
  const plat = OUDE_NOTITIE.replace(/\s+/g, ' ');
  const lijst = NL.parseNotitieLijst(plat);
  assert.equal(lijst.length, 6);
  assert.ok(lijst.every((r) => r.niveau === 0));
  assert.equal(lijst[4].tekst, 'R: N/A, S: 3, AP: -3');
});

// 29-11-2026 (Joost bij Hydra's Tooth: "Hier gaat ook iets mis met de uitleg"): een itemtekst van één
// zin werd op komma's geknipt, en het brokstuk "such as a champion or a character." stond als knop
// tussen de echte regels. Een zin blijft één geheel; alleen een echte regellijst wordt gesplitst.
test('Hydra\'s Tooth: its text stays one piece, with the source line break', () => {
  const regels = BT.magicItemRules(TEXT['hydra-s-tooth'].body);
  assert.deepEqual(regels, [
    'A Hydra\'s Tooth is a missile weapon with the following profile:\n'
    + 'Notes: This weapon can target a specific model within the target unit, such as a champion or a character.',
  ]);
  assert.equal(BT.isItemProza(regels[0]), true);
});

test('item texts: a sentence is never chopped on commas, a rule list still is', () => {
  let lijsten = 0;
  for (const [id, tx] of Object.entries(O.mergeExtraMagicText(TEXT, EXTRA_TEXT))) {
    if (!tx.body || !tx.body.trim()) continue;
    const regels = BT.magicItemRules(tx.body);
    const plat = tx.body.replace(/\s+/g, ' ').trim();
    if (regels.length === 1 && BT.isItemProza(regels[0])) {
      assert.equal(regels[0].replace(/\s+/g, ' '), plat, `${id}: prose is the whole text, verbatim`);
      continue;
    }
    lijsten++;
    for (const r of regels) {
      assert.ok(r.length <= 45 && !/[.!?:]$/.test(r), `${id}: "${r}" is a rule name, not a piece of a sentence`);
      assert.equal(BT.isItemProza(r), false);
    }
  }
  assert.ok(lijsten >= 20, `rule lists still exist (${lijsten})`);
  assert.deepEqual(BT.magicItemRules('Armour Bane (1), Magical Attacks'), ['Armour Bane (1)', 'Magical Attacks']);
  assert.deepEqual(BT.magicItemRules('This Vampire gains the Terror special rule.'), ['This Vampire gains the Terror special rule.']);
});

// 08-12-2026 (Joost, Black Dragon Egg): een wapen dat het item GEEFT krijgt z'n regelpagina eronder.
test('item gives a weapon: Black Dragon Egg -> Noxious Breath, a mention alone is not enough', () => {
  const W = require(path.join(root, 'src/lib/itemWapens.ts'));
  const RULES = json('rules.json').rules;
  const RENEGADE = json('renegade/de-renegade-v2.json').magicItemText;
  assert.deepEqual(W.itemWapens(TEXT['black-dragon-egg'].body, RULES), ['noxious-breath']);
  assert.deepEqual(W.itemWapens(RENEGADE['black-dragon-egg'].body, RULES), ['noxious-breath']);
  assert.deepEqual(W.itemWapens(TEXT['loremaster'].body, RULES), ['sword-of-hoeth']);
  assert.deepEqual(W.itemWapens(TEXT['chracian-hunter'].body, RULES), ['chracian-great-blade']);
  // Noemen is geen geven, en "gains the Armour Bane" is geen Armour.
  for (const k of ['master-rune-of-breaking', 'razor-standard', 'aspect-of-the-cat', 'banner-of-the-bastion', 'ogre-blade']) {
    assert.deepEqual(W.itemWapens(TEXT[k].body, RULES), [], k);
  }
  // Over alle teksten: elk gevonden wapen is een Weapons of War-pagina met een wapenprofiel.
  let n = 0;
  for (const v of Object.values(TEXT)) {
    for (const s of W.itemWapens(v.body, RULES)) {
      n++;
      assert.equal(RULES[s].parentSlug, 'weapons-of-war', s);
      assert.match(JSON.stringify(RULES[s].body), /weaponProfile/, s);
    }
  }
  assert.ok(n >= 7 && n <= 12, `${n} weapons found across all item texts`);
});
