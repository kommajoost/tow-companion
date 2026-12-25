// Ogre Kingdoms Renegades V1.5.3.2.1 (December 2026). Expected values are typed over from the document, not from
// the built json. Uses the same TS modules as the app; no reimplementation of the overlay engine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const lib = (n) => require(path.join(root, `src/lib/${n}.ts`));
const [ov, ow, bt, ar, ws, mh, ud] = ['overlays', 'owbBuilder', 'builderToArmy', 'armyRules', 'weaponStats', 'mathhammer', 'unitDetails'].map(lib);
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const ID = 'ok-renegade-v2-2026-12';
const overlay = read(`public/renegade/${ID}.json`), v2 = read('public/renegade/ok-renegade-v2.json');
const reference = read(`public/renegade/${ID}-reference.json`);
const base = read('public/owb/ogre-kingdoms.json'), itemsBase = read('public/owb/magic-items.json');
const rulesBase = read('public/rules.json').rules, statsBase = read('public/owb/rules-index.json');
const world = (o) => ({ o, cat: ov.catalogueFor(base, o.id, o), items: ov.itemsFor(itemsBase, o.id, o), rules: ov.applyOverlayRules(rulesBase, o), stats: ov.applyOverlayStatIndex(statsBase, o),
  mounts: ov.applyOverlayMountText(read('public/owb/mount-text.json'), o), details: ud.detailsMetPack(read('public/unit-details.json').units, o.profiles) });
const now = world(overlay), old = world(v2);
const { cat, items, rules, stats, mounts, details } = now;
const catOf = (id, w = now) => ow.CATEGORIES.find((c) => w.cat[c]?.some((u) => u.id === id));
const unit = (id, w = now) => w.cat[catOf(id, w)].find((u) => u.id === id);
let n = 0;
const entry = (id, opts = [], count = 1, more = {}) => ({ uid: `${id}-${n += 1}`, cat: catOf(id), unitId: id, count, opts, ...more });
const pts = (e, w = now) => ow.entryPoints(unit(e.unitId, w), e, w.items);
const list = (entries, points = 2000, w = now) => ({ name: 'Test', composition: w.o.id, rule: 'grand-army', points, entries });
const validate = (entries, points = 2000, w = now) => ow.validate(list(entries, points, w), (c, id) => ow.findUnit(w.cat, c, id), w.items);
const warned = (r, re) => r.entryWarnings.filter((w) => re.test(w.message)).length;
const LIMIT = /Shared choice limit|per 1,?000|0-1/;
const game = (e) => bt.builderListToArmy(list([e], 4000), cat, (name) => ov.overlayStatsFor(stats, name, overlay), {
  faction: 'Ogre Kingdoms', overlayId: ID, itemsData: items, mountText: mounts, troopTypeFor: (name) => stats[name.toLowerCase()]?.troopType,
}).units[0];
const eq = (u) => ud.equipmentVoor(u, details, 'Ogre Kingdoms');
const line = (r) => ['M', 'WS', 'BS', 'S', 'T', 'W', 'I', 'A', 'Ld'].map((k) => r[k]).join(' ');
const allowed = () => ow.CATEGORIES.flatMap((c) => (cat[c] ?? []).filter((u) => ow.unitAllowedIn(u, ID)).map((u) => [c, u]));

const TYRANT = 'Armour Bane (1)**, Bull Charge, Fear, Impact Hits (2), Ogre Club, Ogre Kingdoms Charge, Ravenous Hunger';
const EMISSARY = 'Armour Bane (1), Fear, Impact Hits (2), Lore of the Great Maw, Ogre Club, Ogre Kingdoms Charge, Ravenous Hunger';
const CREW = 'Ogre Crew - 3 3 4 - - 2 3 7', RIDER = 'Ogre Beast Rider (x1) - 3 3 4 - - 2 4 7', RHINOX = 'Rhinox (x1) 6 3 - 5 - - 2 3 -';
// id: [category, points, minimum, maximum, special rules (null = checked elsewhere), "name statline"…]
const DOC = {
  tyrant: ['characters', 185, 0, 0, TYRANT, 'Tyrant 6 6 4 5 5 5 5 5 9'],
  bruiser: ['characters', 110, 0, 0, TYRANT, 'Bruiser 6 5 3 5 5 4 4 4 8'],
  slaughtermaster: ['characters', 180, 0, 0, EMISSARY, 'Slaughtermaster 6 4 3 4 5 5 3 4 8'],
  butcher: ['characters', 95, 0, 0, EMISSARY, 'Butcher 6 3 2 4 5 4 2 3 7'],
  hunter: ['characters', 115, 0, 0, 'Armour Bane (1)**, Fear, Impact Hits (1), Loner, Move Through Cover, Ogre Club, Ogre Kingdoms Charge, Ravenous Hunger, Running with the Pack, Vanguard', 'Hunter 6 5 4 5 5 4 3 4 9'],
  firebelly: ['characters', 110, 0, 0, 'Armour Bane (1), Blessings of the Volcano God, Fear, Flaming Attacks, Impact Hits (1), Ogre Club, Ogre Kingdoms Charge, Ravenous Hunger', 'Firebelly 6 3 2 4 5 4 2 3 7'],
  'ogre-bulls': ['core', 31, 3, 0, 'Armour Bane (1), Close Order, Fear, Impact Hits (1), Ogre Club, Ogre Kingdoms Charge, Ravenous Hunger', 'Ogre 6 3 2 4 4 3 2 3 7', 'Crusher 6 3 2 4 4 3 2 4 7'],
  ironguts: ['core', 39, 3, 0, null, 'Irongut 6 3 2 4 4 3 2 3 8', 'Gutlord 6 3 2 4 4 3 2 4 8'],
  'gnoblar-fighters': ['core', 2.5, 20, 0, null, 'Gnoblar Fighter 4 2 3 2 3 1 3 1 5', 'Groinbiter 4 2 3 2 3 1 3 2 5'],
  'gnoblar-trappers': ['core', 5, 10, 0, 'Entourage, Largely Insignificant, Move through Cover, Scouts, Skirmishers, Traps & Snares', 'Gnoblar Trapper 4 2 3 2 3 1 3 1 5', 'Snarefinger 4 2 4 2 3 1 3 1 5'],
  'sabretusk-packs': ['core', 17, 2, 10, null, 'Sabretusk 8 4 0 4 4 2 4 2 6'],
  leadbelchers: ['special', 39, 2, 0, 'Fear, Impact Hits (1), Ogre Club, Ogre Kingdoms Charge, Open Order, Ravenous Hunger', 'Leadbelcher 6 3 3 4 4 3 2 3 7', 'Thunderfist 6 3 4 4 4 3 2 4 7'],
  maneaters: ['special', 54, 2, 0, 'Close Order, Fear, Impact Hits (1), Motley Crew, Ogre Club, Ogre Kingdoms Charge, Ravenous Hunger, Veteran', 'Maneater 6 4 4 5 4 3 3 4 8', 'Maneater Captain 6 4 4 5 4 3 3 5 8'],
  'mournfang-cavalry': ['special', 64, 2, 0, 'Armoured Hide (1), Close Order, Fear, Impact Hits (D3), Mournfang Charge, Ogre Club, Swiftstride', 'Ogre - 3 2 4 4 4 2 3 7', 'Crusher - 3 2 4 4 4 2 4 7', 'Mournfang 8 3 - 5 - - 2 3 -'],
  yhetees: ['special', 43, 3, 0, 'Fear, Furious Charge, Loner, Move through Cover, Numbing Chill, Open Order, Ravenous Hunger, Swiftstride', 'Yhetee 7 3 0 5 4 3 4 3 7', 'Greyback 7 3 0 5 4 3 4 4 7'],
  ironblaster: ['special', 185, 1, 1, 'Armour Bane (2, Rhinox only), Close Order, Fear, First Charge, Impact Hits (D6+1), Large Target, Ogre Club (Leadbelcher only)', 'Ironblaster - - - 5 6 5 - - -', 'Leadbelcher (x1) - 3 3 4 - - 2 3 7', 'Gnoblar Scrapper (x1) - 2 3 2 - - 3 1 5', RHINOX],
  'gnoblar-scraplauncher': ['special', 130, 1, 1, 'Armour Bane (2, Rhinox only), Close Order, Fear, First Charge, Impact Hits (D6+1), Large Target', 'Scraplauncher - - - 5 5 5 - - -', 'Gnoblar Scrapper (x7) - 2 3 2 - - 3 1 5', RHINOX],
  'stonehorn-riders': ['rare', 220, 1, 1, 'Armour Bane (2, Stonehorn only), Close Order, First Charge, Howdah, Impact Hits (D6+1), Large Target, Ogre Club, Stomp Attacks (D3), Stone Skeleton, Swiftstride, Terror, Thunderous Charge', 'Stonehorn 7 3 - 6 6 6 2 4 -', RIDER, CREW],
  'thundertusk-riders': ['rare', 190, 1, 1, 'Close Order, First Charge, Howdah, Impact Hits (D3), Large Target, Numbing Chill, Ogre Club, Stomp Attacks (D3+1), Smooth Ride, Terror, Thunderous Charge', 'Thundertusk 6 3 - 6 6 6 2 4 -', RIDER, CREW],
  giant: ['rare', 200, 1, 1, 'Close Order, Giant Attacks, Immune to Psychology, Large Target, Pick Up And…, Stomp Attacks (D6), Terror, Timmm-berrr!, Unbreakable', 'Giant 6 3 1 6 7 6 2 * 10'],
  gorgers: ['rare', 90, 1, 1, 'Ambushers, Open Order, Fear, Frenzy, Ravenous Hunger, Regeneration (6+), Swiftstride, Unbreakable', 'Gorger 6 3 0 5 5 5 2 4 8'],
  'bonegrinder-giant': ['mercenaries', 300, 1, 1, null],
};

test('Exactly the units of the document: points, unit size, special rules and statlines', () => {
  assert.equal(overlay.packVersion, '1.5.3.2.1');
  assert.deepEqual(allowed().map(([c, u]) => `${c}/${u.id}`).sort(), Object.entries(DOC).map(([id, [c]]) => `${c}/${id}`).sort());
  for (const [c, u] of allowed()) {
    const [, points, min, max, special, ...lines] = DOC[u.id];
    assert.equal(ow.unitCategoryFor(u, ID, c), c, u.id);
    assert.deepEqual([u.points, u.minimum || 0, u.maximum || 0], [points, min, max], u.id);
    if (special) assert.equal(u.specialRules.name_en, special, u.id);
    if (lines.length) assert.deepEqual(ov.overlayStatsFor(stats, u.name_en, overlay).map((r) => `${r.Name} ${line(r)}`), lines, u.id);
  }
});

const crew = 'Ogre Crew, Hand weapon (Ogre Crew), Harpoon launcher (Ogre Crew) 25';
const MOUNTS = ['mounts: Stonehorn 195', `mounts: Stonehorn > ${crew}`, 'mounts: Thundertusk 160', `mounts: Thundertusk > ${crew}`];
const LORD = ['command: General 0', 'equipment: Hand weapon 0', 'equipment: Additional hand weapon 3', 'equipment: Ogre Kingdoms Ironfist 6', 'equipment: Great weapon 5', 'armor: Light armour 0', 'armor: Heavy armour 3',
  'options: Ogre pistol 6', 'options: Brace of Ogre pistols 12', 'mounts: On foot 0', ...MOUNTS];
const wizard = (a, b) => ['command: General 0', 'equipment: Hand weapon 0', 'equipment: Additional hand weapon 4', 'options: Butcher\'s Cauldron 30', 'options: Wizard 0', `options: Wizard > Level ${a} Wizard 0`, `options: Wizard > Level ${b} Wizard 30`];
const beast = (gear) => ['Chaintrap (Ogre Beast Rider) 0', 'Blood vulture (Ogre Beast Rider) 5', 'Harpoon launcher (Ogre Beast Rider) 15'].map((w) => `equipment: Hand weapon, ${gear}, ${w}`)
  .concat(['options: Additional hand weapon (Ogre Beast Rider) 3', 'options: Great weapon (Ogre Beast Rider) 4', 'options: Ogre Kingdoms Ironfist (Ogre Beast Rider) 4', `options: ${crew}`]);
const rank = (champion, a, standard, bellower, extra = []) => [`command: ${champion} (champion) ${a}`, `command: Standard bearer ${standard}`, ...extra, `command: Bellower (musician) ${bellower}`];
const PRICES = {
  tyrant: LORD, bruiser: [...LORD, 'command: Battle Standard Bearer 25'],
  slaughtermaster: wizard(3, 4), butcher: wizard(1, 2),
  hunter: ['equipment: Hand weapon, Great throwing spears 0', 'equipment: Great weapon 5', 'armor: Light armour 0', 'options: Additional hand weapon 4', 'options: Harpoon launcher 15', 'options: Blood Vulture 5',
    'mounts: On foot 0', 'mounts: On foot > Ambushers 6', 'mounts: On foot > Scouts 4', 'mounts: On foot > None 0', ...MOUNTS],
  firebelly: ['command: General 0', 'equipment: Hand weapon, Flaming breath {ogre kingdoms} 0', 'options: Great weapon 5', 'options: Wizard 0', 'options: Wizard > Level 1 Wizard 0', 'options: Wizard > Level 2 Wizard 30'],
  'ogre-bulls': [...rank('Crusher', 7, 6, 6, ['command: Standard bearer > Look-out Gnoblar 5']), 'equipment: Hand weapon 0', 'equipment: Additional hand weapons 2/model', 'equipment: Ogre Kingdoms Ironfists 4/model', 'armor: Light armour 0'],
  ironguts: [...rank('Gutlord', 7, 7, 7), 'equipment: Hand weapons, Great weapons 0', 'armor: Heavy armour 0', 'options: Look-out Gnoblar (Standard bearer) 5', 'options: Veteran 2/model'],
  'gnoblar-fighters': ['command: Groinbiter (champion) 5', 'equipment: Hand weapons, Throwing weapons (Sharp stuff) 0'],
  'gnoblar-trappers': ['command: Snarefinger (champion) 5', 'equipment: Hand weapons, Throwing weapons (Sharp stuff) 0'],
  'sabretusk-packs': ['equipment: Hand weapons (Claws and fangs) 0', 'options: Ambushers 3/model', 'options: Scouts 2/model', 'options: Vanguard 1/model'],
  leadbelchers: ['command: Thunderfist (champion) 7', 'command: Bellower (musician) 6', 'equipment: Hand weapons, Leadbelcher guns {renegade} 0', 'armor: Light armour 0', 'options: Veteran 2/model', 'options: Close Order 0'],
  maneaters: [...rank('Maneater Captain', 7, 7, 7, ['command: Standard bearer > Look-out Gnoblar 5']), 'equipment: Hand weapons 0', 'armor: Light armour 0',
    ...['Ambushers', 'Immune to Psychology', 'Move Through Cover', 'Poisoned Attacks', 'Scouts', 'Stubborn', 'Vanguard'].map((x) => `options: ${x} 0`),
    'options: Additional hand weapons 2*', 'options: Ogre Kingdoms Ironfists 4*', 'options: Great weapons 4*', 'options: Ogre pistols 0*', 'options: Brace of Ogre pistols 6*', 'options: Heavy armour 3*'],
  'mournfang-cavalry': [...rank('Crusher', 7, 7, 7), 'command: Crusher (champion) > Brace of Ogre pistols 12', 'equipment: Hand weapon, Monstrous tusks (Mournfang) 0', 'equipment: Ogre Kingdoms Ironfist 4/model', 'equipment: Great weapon 4/model',
    'armor: Light armour 0', 'armor: Heavy armour 3/model', 'options: First Charge 10'],
  yhetees: ['command: Greyback (champion) 7', 'equipment: Grimfrost weapons 0', 'armor: Light armour (Calloused hide) 0', 'options: Ambushers 3/model', 'options: Scouts 2/model', 'options: Vanguard 1/model'],
  ironblaster: ['equipment: Cannon of the Sky-titans {renegade}, Hand weapons 0'],
  'gnoblar-scraplauncher': ['equipment: Scraplauncher catapult, Hand weapons 0'],
  'stonehorn-riders': beast('Horns of stone (Stonehorn)'),
  'thundertusk-riders': beast('Great tusks (Thundertusk), Sphere of Frost-wreathed Ice (Thundertusk)'),
  giant: ['equipment: Giant\'s club 0', 'armor: Light armour (Calloused hide) 0'],
  gorgers: ['equipment: Wicked claws, Distensible jaw 0', 'armor: Heavy armour (Frozen Pelt) 0', 'options: Scouts 3', 'options: Vanguard 3'],
};

test('Every option and mount price, and no option the document does not have', () => {
  const flat = (g, l, prefix = '') => (l ?? []).filter((o) => !o.hidden).flatMap((o) => [
    `${g}: ${prefix}${o.name_en} ${o.points ?? 0}${o.stackable ? '*' : o.points && o.perModel ? '/model' : ''}`, ...flat(g, o.options, `${prefix}${o.name_en} > `)]);
  for (const [c, u] of allowed()) {
    if (u.id === 'bonegrinder-giant') continue;
    const single = c === 'characters' || u.maximum === 1;
    const found = ['command', 'equipment', 'armor', 'options', 'mounts'].flatMap((g) => flat(g, u[g])).map((s) => (single ? s.replace(/\/model$/, '') : s));
    assert.deepEqual(found.sort(), [...PRICES[u.id]].sort(), u.id);
  }
  for (const [id, av] of [['ironblaster', '4+'], ['gnoblar-scraplauncher', '4+'], ['stonehorn-riders', '4+'], ['thundertusk-riders', '5+']]) assert(game(entry(id)).options.includes(av), `${id} armour value`);
});

test('Magic item allowances', () => {
  const sections = (id) => (unit(id).items ?? []).filter((s) => s.types.length).map((s) => (s.types.includes('big-name') ? 'big name' : s.maxPoints));
  assert.deepEqual(['tyrant', 'bruiser', 'slaughtermaster', 'butcher', 'hunter', 'firebelly'].map(sections),
    [[100, 'big name'], [50, 'big name'], [100, 'big name'], [50, 'big name'], [75, 'big name'], [50]]);
  const magic = (id, i) => unit(id).command[i].magic;
  assert.deepEqual([magic('ogre-bulls', 1), magic('ironguts', 1), magic('maneaters', 1), magic('mournfang-cavalry', 1)].map((m) => [m.types.join(), m.maxPoints, m.unitLimit?.perPoints ?? null]),
    [['banner', 50, 1000], ['banner', 50, null], ['banner', 100, 1000], ['banner', 50, 1000]]);
  assert.deepEqual([magic('ironguts', 0), magic('maneaters', 0), magic('mournfang-cavalry', 0)].map((m) => m.maxPoints), [25, 50, 25]);
  assert(!unit('ogre-bulls').command[0].magic && !unit('leadbelchers').command[0].magic);
  assert.deepEqual([magic('bruiser', 1).types.join(), magic('bruiser', 1).maxPoints], ['banner', 0]); // "with no points limit"
  const captain = ow.magicCategories(unit('maneaters'), ['general', 'ogre-kingdoms', 'big-names'], items, entry('maneaters', ['command/0'], 2));
  assert(captain.some((c) => c.items.some((i) => i.type === 'big-name')), 'the Captain may take a Big Name');
});

const ITEMS = { Thundermace: 90, Tenderiser: 70, Skullplucker: 45, Bloodcleaver: 30, 'Gut Maw': 45, 'Mastodon Armour': 40, Spangleshard: 30, 'Cathayan Jet Pendant*': 10, 'Dragonhide Banner': 80, 'Rune Maw': 40,
  'Cannibal Totem': 30, 'Bull Standard': 20, 'Jade Lion': 25, 'Daemon-Slayer Scars*': 20, 'Fistful of Laurels*': 15, 'Halfling Cookbook': 30, Hellheart: 20, 'Grut\'s Sickle': 40 };
const NAMES = { Beastkiller: 40, Mawseeker: 30, Wallcrusher: 30, Mountaineater: 25, Giantbreaker: 20, Kineater: 15, Longstrider: 20, Deathcheater: 5 };

test('Magic items and Big Names: prices, no duplicates, the Tooth-Gnoblar is gone, texts and weapon rows', () => {
  const priced = (l) => l.filter((i) => !i.foreign).map((i) => [i.name_en, i.points]).sort();
  assert.deepEqual(priced(items['ogre-kingdoms']), Object.entries(ITEMS).sort());
  assert.deepEqual(priced(items['big-names']), Object.entries(NAMES).sort());
  assert.equal(items['ogre-kingdoms'].find((i) => /Tooth-Gnoblar/.test(i.name_en)).foreign, true);
  for (const i of items['ogre-kingdoms'].filter((x) => !x.foreign)) assert.equal(!!i.stackable, i.name_en.endsWith('*'), i.name_en);
  const row = (slug) => { const [p] = overlay.magicItemText[slug].profiel; return [p.range, p.strength, p.ap, p.specialRules].join(' | '); };
  assert.equal(row('thundermace'), 'Combat | S+2 | -2 | Armour Bane (1), Magical Attacks, Requires Two Hands, Strike Last');
  assert.equal(row('tenderiser'), 'Combat | S+2 | -3 | Extra Attacks (+1), Magical Attacks, Multiple Wounds (D3), Strike Last');
  assert.equal(row('skullplucker'), 'Combat | S | - | Killing Blow, Magical Attacks, Strike First');
  assert.equal(row('bloodcleaver'), 'Combat | +1 | -1 | Magical Attacks');
  assert.match(overlay.magicItemText['dragonhide-banner'].body, /re-roll any rolls To Hit of a natural 1.*Numbing Chill special rule/);
  assert.match(overlay.magicItemText.longstrider.body, /\+2 modifier to their Movement/);
});

const item = (name) => { const i = [...items['ogre-kingdoms'], ...items['big-names']].find((x) => x.name_en === name); return `magic/${i.type}/${ow.magicItemId(i)}`; };
test('Who may take a Big Name: Hunter only, characters only, infantry only, 0-1 per army', () => {
  const says = (r, note) => r.entryWarnings.filter((w) => w.message.includes(note)).length;
  assert.equal(says(validate([entry('hunter', [item('Beastkiller')])]), 'Hunter only'), 0);
  assert(says(validate([entry('bruiser', [item('Beastkiller')])]), 'Hunter only') > 0);
  const maw = (id) => entry(id, [item('Mawseeker')]);
  assert.equal(says(validate([maw('bruiser')]), '0-1 per army'), 0);
  assert(says(validate([maw('bruiser'), maw('butcher')]), '0-1 per army') > 0);
  assert.equal(says(validate([entry('bruiser', [item('Giantbreaker')]), entry('butcher', [item('Giantbreaker')])]), '0-1'), 0);
  assert.equal(says(validate([entry('bruiser', [item('Longstrider')])]), 'infantry'), 0);
  assert(says(validate([entry('bruiser', [item('Longstrider'), 'mounts/1'])]), 'infantry') > 0);
  assert(says(validate([entry('tyrant', [item('Bloodcleaver')])]), 'Emissaries of the Great Maw only.') > 0);
  assert.equal(says(validate([entry('butcher', [item('Bloodcleaver')])]), 'Emissaries'), 0);
  assert.equal(pts(entry('bruiser', [item('Longstrider')])), 130);
});

test('2.5 points per model stay exact in units, totals, limits, display and text import', () => {
  const g = (count, opts = []) => entry('gnoblar-fighters', opts, count);
  assert.deepEqual([20, 21, 25].map((c) => pts(g(c))), [50, 52.5, 62.5]);
  assert.equal(pts(g(21, ['command/0'])), 57.5);
  const r = validate([g(21), entry('ogre-bulls', [], 3)], 1000);
  assert.equal(r.byCategory.core.points, 145.5);
  // 25% of 1,250 is 312.5: exactly on the Core minimum is enough, half a point less is not.
  assert.equal(validate([g(125)], 1250).byCategory.core.under, false);
  assert.equal(validate([g(124)], 1250).byCategory.core.under, true);
  const army = lib('armyParser').parseArmyList('===\nTest [145.5 pts]\nWarhammer: The Old World, Ogre Kingdoms, Renegade V2 (Dec 2026)\n===\n\n++ Core [145.5 pts] ++\n\n21 Gnoblar Fighters [52.5 pts]\n- Hand weapons\n');
  assert.deepEqual([army.points, army.units[0].name, army.units[0].count, army.units[0].points], [145.5, 'Gnoblar Fighters', 21, 52.5]);
  const source = fs.readFileSync(path.join(root, 'src/components/builder/primitives.tsx'), 'utf8');
  assert.match(source, /export const fmt[^;]*maximumFractionDigits: 2/);
  assert.doesNotMatch(source.match(/export const fmt[^;]*;/)[0], /Math\.round/);
});

test('Army composition: shared and per-1,000 limits', () => {
  const placed = (ids, points) => warned(validate(ids.map((id) => entry(id, [], unit(id).minimum || 1)), points), LIMIT);
  assert.equal(placed(['tyrant', 'slaughtermaster'], 2000), 0);
  assert(placed(['tyrant', 'slaughtermaster'], 1999) > 0, 'Tyrant and Slaughtermaster share one limit');
  for (const id of ['maneaters', 'mournfang-cavalry', 'ironblaster', 'thundertusk-riders', 'stonehorn-riders']) {
    assert.equal(placed([id], 1000), 0, id);
    assert.equal(placed([id, id], 2000), 0, id);
    assert(placed([id, id], 1999) > 0, id);
  }
  assert.equal(placed(['stonehorn-riders', 'thundertusk-riders'], 1000), 0); // two separate limits
  assert.equal(placed(['gorgers', 'gorgers', 'gorgers', 'gorgers', 'giant', 'giant'], 1000), 0); // "0-3" is struck through
  assert.equal(placed(['bonegrinder-giant'], 2000), 0);
  assert(placed(['bonegrinder-giant', 'bonegrinder-giant'], 4000) > 0);
  assert(warned(validate([entry('bruiser', ['command/1']), entry('bruiser', ['command/1'])], 4000), LIMIT) > 0, 'one Battle Standard Bearer');
  assert(warned(validate([entry('slaughtermaster', ['options/0']), entry('butcher', ['options/0'])], 4000), LIMIT) > 0, 'one Cauldron per army');
  assert.equal(warned(validate([entry('butcher', ['options/0']), entry('butcher')], 4000), LIMIT), 0);
});

test('Upgrades for 0-1 unit per 1,000 points', () => {
  const banner = `magic/banner/${ow.magicItemId(items['ogre-kingdoms'].find((i) => i.name_en === 'Bull Standard'))}`;
  const count = (entries, points) => warned(validate(entries, points), LIMIT);
  const bulls = () => entry('ogre-bulls', ['command/1', banner], 3);
  assert.equal(count([bulls(), entry('ogre-bulls', ['command/1'], 3)], 1000), 0); // a plain standard bearer is free of the limit
  assert(count([bulls(), bulls()], 1999) > 0);
  assert.equal(count([bulls(), bulls()], 2000), 0);
  const irongut = () => entry('ironguts', ['command/1', banner], 3);
  assert.equal(count([irongut(), irongut()], 1000), 0); // "Any unit may"
  const yhetee = (o) => entry('yhetees', [`options/${o}`], 3);
  assert(count([yhetee(0), yhetee(2)], 1000) > 0);
  assert.equal(count([yhetee(0), entry('yhetees', [], 3)], 1000), 0);
  // Magic standard and First Charge of the Mournfang Cavalry are one counter.
  const m = (opts) => entry('mournfang-cavalry', opts, 2);
  assert.equal(pts(m(['options/0'])), 138); // 2 x 64 + 10 per unit
  assert.equal(count([m(['options/0', 'command/1', banner])], 1000), 0);
  assert(validate([m(['options/0']), m(['command/1', banner])], 1999).entryWarnings.some((w) => /Shared choice limit/.test(w.message)));
  assert.equal(count([m(['options/0']), m(['command/1', banner])], 2000), 0);
});

test('One-of groups', () => {
  const swap = (id, a, b) => ow.toggleOption(unit(id), entry(id, [a], unit(id).minimum || 1), b);
  assert.deepEqual(swap('hunter', 'options/1', 'options/2'), ['options/2']);       // Harpoon Launcher or Blood Vulture
  assert.deepEqual(swap('hunter', 'options/0', 'options/1').sort(), ['options/0', 'options/1']);
  assert.deepEqual(swap('sabretusk-packs', 'options/0', 'options/1'), ['options/1']);
  assert.deepEqual(swap('yhetees', 'options/0', 'options/2'), ['options/2']);
  assert.deepEqual(swap('mournfang-cavalry', 'equipment/2', 'equipment/3'), ['equipment/3']);
  assert.equal(pts(entry('hunter')), 115); // on foot without Ambushers or Scouts
  assert.equal(pts(entry('hunter', ['subopt/mounts/0/0'])), 121);
  assert.equal(pts(entry('hunter', ['equipment/1', 'options/0', 'options/1'])), 139);
});

test('Options that change the unit itself: mounts, Cauldron, Close Order, Ogre Crew', () => {
  const rulesOf = (id, opts, count) => game(entry(id, opts, count)).specialRules.join(', ');
  assert.equal(rulesOf('tyrant', []), TYRANT);
  assert.equal(rulesOf('tyrant', ['mounts/1']), 'Armour Bane (1)**, Fear, Ogre Club');
  assert.equal(rulesOf('hunter', ['mounts/2']), 'Armour Bane (1)**, Fear, Loner, Ogre Club');
  assert.match(rulesOf('butcher', ['options/0']), /Impact Hits \(D3\+1\)/);
  assert.doesNotMatch(rulesOf('butcher', ['options/0']), /Impact Hits \(2\)/);
  assert.match(rulesOf('leadbelchers', ['options/1'], 2), /Close Order/);
  assert.doesNotMatch(rulesOf('leadbelchers', ['options/1'], 2), /Open Order/);
  const riders = (opts) => game(entry('stonehorn-riders', opts));
  assert.deepEqual(riders([]).profiles.map((p) => p.label), ['Stonehorn', 'Ogre Beast Rider (x1)']);
  assert.deepEqual(riders(['options/4']).profiles.map((p) => p.label), ['Stonehorn', 'Ogre Beast Rider (x1)', 'Ogre Crew']);
  assert(!riders(['equipment/2']).options.some((o) => /Chaintrap/.test(o)), 'the harpoon launcher replaces the chaintrap');
  assert.equal(pts(entry('stonehorn-riders', ['equipment/2', 'options/4'])), 260);
  assert.equal(pts(entry('tyrant', ['mounts/2', 'subopt/mounts/2/0'])), 370);
  const mounted = game(entry('tyrant', ['mounts/1', 'subopt/mounts/1/0'])).mounts[0];
  assert.deepEqual(mounted.profiles.map((p) => `${p.label} ${p.stats.map((s) => s.v).join(' ')}`), ['Stonehorn 7 3 - 6 6 5 2 4 -', CREW]);
});

const weapon = (slug) => { const p = overlay.rules[slug]?.weaponProfile; return p && [p.range, p.strength, p.ap, p.specialRules].join(' | '); };
test('Weapon profiles as printed', () => {
  const W = {
    'harpoon-launcher-profile': '36" | 6 | -2 | Cumbersome, Multiple Wounds (2), Through & Through',
    'ogre-kingdoms-ironfist-profile': 'Combat | S | -1 | Requires Two Hands',
    'ogre-kingdoms-ironfist-combat-profile': 'Combat | S | - | Extra Attacks (+1), Requires Two Hands',
    'ogre-pistol-profile': '24" | 4 | -1 | Armour Bane (1), Quick Shot',
    'brace-of-ogre-pistols-ranged-profile': '24" | 4 | -1 | Armour Bane (1), Multiple Shots (2), Quick Shot',
    'brace-of-ogre-pistols-combat-profile': 'Combat | S | - | Extra Attacks (1), Requires Two Hands',
    'chaintrap-profile': '12" | S+1 | - | Killing Blow',
    'blood-vulture-profile': '36" | 4 | -1 | Ignores Cover, Move & Shoot, Quick Shot',
    'great-throwing-spears-profile': '12" | S+1 | -1 | Move & Shoot, Quick Shot',
    'flaming-breath-profile': 'N/A | 4 | -1 | Breath Weapon, Flaming Attacks',
    'leadbelcher-gun-profile': '24" | 5 | -2 | Armour Bane (1), Cumbersome, Multiple Wounds (2)',
    'leadbelcher-gun-ranged-profile': '18" | 4 | -1 | Armour Bane (1), Multiple Shots (D3)',
    'grimfrost-weapon-profile': 'Combat | S | -1 | Armour Bane (1), Magical Attacks',
    'monstrous-tusks-profile': 'Combat | S | -1 | Armour Bane (1)',
    'cannon-of-the-sky-titans-profile': '36" | 10 | -3 | Armour Bane (2), Cannon Fire, Cumbersome, Multiple Wounds (D3+1)',
    'cannon-of-the-sky-titans-ranged-profile': '12" | 4 | -1 | Cumbersome, Needs More Nails',
    'scraplauncher-catapult-profile': '12-48" | 3 (4) | - (-2) | Bombardment, Cumbersome, Deluge of Sharp Instruments',
    'horns-of-stone-profile': 'Combat | S | -2 | -', 'great-tusks-profile': 'Combat | S | -1 | Armour Bane (2)',
    'sphere-of-frost-wreathed-ice-profile': '6-24" | 3(6) | -1(-2) | Bombardment, Cumbersome, Multiple Wounds (D3)',
    'wicked-claws-profile': 'Combat | S | -2 | -', 'distensible-jaw-profile': 'Combat | S | - | Killing Blow',
  };
  for (const [slug, printed] of Object.entries(W)) assert.equal(weapon(slug), printed, slug);
  for (const [c, u] of allowed()) for (const o of (u.equipment ?? []).filter((x) => !x.hidden)) for (const label of o.name_en.split(',')) {
    const found = ws.unitWeapons({ options: [label.trim()] }, rules);
    assert(found.melee.length + found.ranged.length > 0, `${c}/${u.id}: ${label} has no profile`);
  }
  const both = ws.unitWeapons(game(entry('leadbelchers', [], 2)), rules).ranged.map((w) => w.name);
  assert.deepEqual(both, ['Leadbelcher Gun Solid Shot', 'Leadbelcher Gun Scatter Shot']);
});

test('Misfire tables and Giant Attacks: every die result once', () => {
  const dice = (slug) => overlay.rules[slug].body.find((b) => b.tabel).tabel.rows.map((r) => r[0]);
  const covers = (list) => list.flatMap((d) => { const [a, b = a] = d.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
  for (const slug of ['ironblaster-misfire-table', 'scraplauncher-catapult-misfire-table', 'giant-attacks']) assert.deepEqual(covers(dice(slug)), [1, 2, 3, 4, 5, 6], slug);
});

test('Lore of the Great Maw: Toothcracker and Trollguts', () => {
  assert.deepEqual(overlay.lores['lore-of-the-great-maw'].spells.map((s) => s.name), ['Toothcracker', 'Trollguts']);
  const idx = ar.buildRuleIndex(rules);
  assert.match(rules[ar.resolveRuleSlug('Lore of the Great Maw', idx, 'Ogre Kingdoms')].bodyIndex, /Toothcracker[\s\S]*Trollguts/);
  const fields = (slug) => overlay.rules[slug].body[0].tabel.rows.map((r) => r[1]);
  assert.deepEqual([fields('spell-toothcracker'), fields('spell-trollguts')], [['Enchantment', '7+/10+', '12"'], ['Enchantment', '7+/10+', '15"']]);
  assert.match(rules['spell-trollguts'].bodyIndex, /Remains in play\./);
  assert.doesNotMatch(rules['spell-trollguts'].bodyIndex, /Start of Turn/);
});

test('Every special rule and equipment link opens a rule', () => {
  const idx = ar.buildRuleIndex(rules);
  for (const [c, u] of allowed()) for (const l of ar.splitCompoundLabel(u.specialRules?.name_en ?? '')) assert(ar.resolveRuleSlug(l, idx, 'Ogre Kingdoms'), `${c}/${u.id}: ${l}`);
  for (const [k, p] of Object.entries(overlay.profiles)) for (const l of (p.equipmentLinks ?? []).flat()) assert(ar.resolveRuleSlug(l.rule, idx), `${k}: ${l.rule}`);
  assert.match(rules[ar.resolveRuleSlug('Bull Charge', idx)].bodyIndex, /^Impact Hits caused by this model have an Armour Piercing characteristic of -1\./);
});

test('Calculator follows the printed texts', () => {
  const bulls = game(entry('ogre-bulls', [], 6)), giant = game(entry('giant'));
  const calc = (a, d, soort, more = {}) => mh.berekenAanval(a, d, { soort, modellen: a.count || 1, uitrusting: eq(a), ...more }, rules);
  const group = (r, re) => r.groepen.find((g) => re.test(g.naam));
  const text = (g) => JSON.stringify(g.stappen);
  // Ogre Club: AP -1 with a hand weapon, not with an Ironfist-less great weapon and not for the mount.
  const mounted = calc(game(entry('tyrant', ['mounts/1', 'subopt/mounts/1/0'])), bulls, 'combat', { situaties: { charged: true } });
  assert.match(text(group(mounted, /^Tyrant/)), /Ogre Club/);
  assert.doesNotMatch(text(group(mounted, /^Stonehorn/)), /Ogre Club/);
  // "**Note that these special rules do not apply to this model's mount": nor to the crew on it.
  assert.match(text(group(mounted, /^Tyrant/)), /Armour Bane \(1\)/);
  assert.doesNotMatch(text(group(mounted, /^Ogre Crew/)), /Armour Bane/);
  assert.match(text(group(mounted, /^Impact Hits/)), /Thunderous Charge: AP -2/);
  assert.match(text(group(calc(game(entry('tyrant')), bulls, 'combat', { situaties: { charged: true } }), /^Impact Hits/)), /Bull Charge: AP -1/);
  // The crew's harpoon launcher uses the crew's BS 3; +1 To Hit against a Monster.
  const shot = (opts, target) => { const a = game(entry('tyrant', opts)); return text(calc(a, target, 'schieten', { wapenSlug: 'harpoon-launcher-profile' }).groepen[0]); };
  assert.match(shot(['mounts/1', 'subopt/mounts/1/0'], bulls), /BS3/);
  assert.match(shot(['mounts/1', 'subopt/mounts/1/0'], giant), /Monster \+1/);
  // Leadbelcher guns: no penalty for long range, Multiple Shots or moving.
  const lead = game(entry('leadbelchers', [], 4));
  const scatter = calc(lead, bulls, 'schieten', { wapenSlug: 'leadbelcher-gun-ranged-profile', situaties: { long: true, moved: true } });
  const [hit] = scatter.groepen[0].stappen;
  assert.deepEqual([hit.label, hit.worp, hit.toelichting], ['To Hit', '4+', 'BS3']);
});

test('Converting a V2 list: every option slot keeps its meaning, prices become the new ones', () => {
  const before = read('scripts/tests/fixtures/ok-renegade-v2-1.5.2.2-slots.json');
  const RENAMED = [[/^Ironfist/, 'Ogre Kingdoms Ironfist'], [/^Hand weapon, Great throwing spear$/, 'Hand weapon, Great throwing spears'], [/^Greyback$/, 'Greyback (champion)'],
    [/, Harpoon launcher \(Ogre Crew\)/, ''], [/Chill breath/, 'Sphere of Frost-wreathed Ice'], [/^Light armour \(Calloused hide\)$/, 'Heavy armour (Frozen Pelt)']];
  const bare = (s) => s.replace(/ \[hidden\]/g, '').replace(/ \{renegade\}/g, '');
  for (const [key, groups] of Object.entries(before)) {
    const u = unit(key.split('/')[1]);
    for (const [g, names] of Object.entries(groups)) if (g !== 'items') names.forEach((name, i) => {
      const [own, kids] = bare(name).split(' > ');
      const got = bare(u[g]?.[i]?.name_en ?? '');
      const renamed = RENAMED.reduce((s, [a, b]) => s.replace(a, b), own);
      assert(got === own || got === renamed, `${key} ${g}/${i}: ${own} became ${got}`);
      if (kids) kids.split(', ').forEach((kid, k) => assert.equal(bare(u[g][i].options[k].name_en), kid, `${key} ${g}/${i}/${k}`));
    });
  }
  // The same stored entries, switched in List settings.
  const cases = [
    ['tyrant', ['equipment/1', 'mounts/2'], 1, 185 + 4 + 165, 185 + 3 + 160],
    ['ogre-bulls', ['equipment/1', 'command/0'], 6, 6 * 34 + 6, 6 * 33 + 7],
    ['gnoblar-fighters', ['command/0'], 25, 55, 67.5],
    ['firebelly', ['options/0'], 1, 116, 115],
    ['leadbelchers', ['command/0', 'options/0'], 4, 4 * 41 + 8, 4 * 41 + 7],
    ['gnoblar-scraplauncher', [], 1, 140, 130],
    ['thundertusk-riders', ['equipment/1'], 1, 220, 195],
  ];
  for (const [id, opts, count, was, is] of cases) { const e = entry(id, opts, count); assert.deepEqual([pts(e, old), pts(e)], [was, is], id); }
  // Stored choices that no longer exist are not charged, and are reported.
  const stale = entry('stonehorn-riders', ['options/0']);
  assert.equal(pts(stale), 220);
  assert(validate([stale]).entryWarnings.some((w) => /under Equipment/.test(w.message)));
  assert.equal(pts(entry('hunter', ['subopt/mounts/0/2'])), 115);
});

test('Two-way text comparison: every sentence of the document is in the app, no struck-through text is', () => {
  const norm = (s) => String(s).toLowerCase().replace(/[’‘]/g, '\'').replace(/[”“]/g, '"').replace(/\*/g, ' ').replace(/([().,:])/g, ' $1 ').replace(/\s+/g, ' ').trim();
  const strings = [];
  const walk = (x) => { if (typeof x === 'string') strings.push(x); else if (x && typeof x === 'object') { if (x.rows) x.rows.forEach((r) => strings.push(r.join(' '))); Object.values(x).forEach(walk); } };
  for (const r of Object.values(overlay.rules)) if (r.weaponProfile) strings.push([r.name_en.replace(' (Profile)', ''), ...Object.values(r.weaponProfile)].join(' '));
  walk({ ...overlay, units: Object.values(overlay.units).map((u) => ({ ...u, options: u.options?.map((o) => (o.renameTo ? { ...o, name_en: '' } : o)) })) });
  const app = norm(strings.join(' ¦ '));
  // Prose blocks: rules, notes, items, spells, composition. Prices, statlines and weapon rows are structured data (tested above).
  const label = /^(Troop Type|Equipment|Special Rules|Base Size|Unit Size|Armour Value):/;
  const from = reference.blocks.findIndex((b) => b.id === 'b0053');
  const missing = [];
  let checked = 0;
  for (const b of reference.blocks.slice(from)) {
    if (b.type !== 'paragraph' || label.test(b.text)) continue;
    for (const s of b.text.split(/(?<=[.!?])\s+(?=[A-Z“])/)) if (s.trim()) { checked += 1; if (!app.includes(norm(s))) missing.push(`${b.id}: ${s}`); }
  }
  assert(checked > 200, String(checked));
  // b0070 only introduces the rules page; b0114/b0117/b0118 are the spells' Type / Casting Value / Range, the others
  // weapon rows split over two paragraphs: structured data, tested above.
  assert.deepEqual(missing.map((m) => m.slice(0, 5)), ['b0070', 'b0096', 'b0114', 'b0117', 'b0118', 'b0304', 'b0305', 'b0344']);
  const struck = [];
  const find = (x) => { if (Array.isArray(x)) x.forEach(find); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k === 'struckText') [v].flat().forEach((s) => struck.push(String(s))); else find(v); } };
  find(reference.blocks);
  assert(struck.length > 10);
  // Both phrases are struck in one rule and printed in another (Longstrider, Toothcracker).
  const elsewhere = [/^Models whose troop type is ‘infantry’ only\.$/, /^This spell lasts until your next Start of Turn sub-phase\.$/];
  for (const s of struck.map((x) => x.trim()).filter((x) => x.length > 24 && !elsewhere.some((re) => re.test(x)))) assert(!app.includes(norm(s)), s);
  for (const slug of ['mawseeker', 'mountaineater']) assert.doesNotMatch(overlay.magicItemText[slug].body, /infantry/);
  for (const gone of ['chill breath', 'flammable', 'ponderous', 'armoured hide (2)', '&nbsp;']) assert(!app.includes(gone), gone);
});

test('Generator is idempotent, refuses another pack and leaves the source data alone; the compiler reproduces the file', async () => {
  const { correctOgreKingdomsV2Dec2026: build } = await import('../patch-ogre-kingdoms-v2-2026-12.mjs');
  assert.deepEqual(build(structuredClone(overlay)), overlay);
  assert.deepEqual(build({ ...structuredClone(v2), id: ID }).units, overlay.units);
  assert.throws(() => build(structuredClone(v2)), /another pack/);
  assert.deepEqual(base, read('public/owb/ogre-kingdoms.json'));
  const tempRoot = path.resolve(os.tmpdir());
  const scratch = fs.mkdtempSync(path.join(tempRoot, 'tow-ok-v2-test-'));
  try {
    for (const file of ['scripts/compile-renegade-v2.mjs', 'scripts/renegade-edition.mjs', 'scripts/patch-ogre-kingdoms-v2-2026-12.mjs', 'scripts/patch-dark-elves-v2.mjs', 'scripts/patch-dark-elves-v2-2026-12.mjs', 'scripts/patch-vampire-counts-v2.mjs',
      'public/rules.json', 'public/owb/magic-items.json', 'public/owb/magic-item-text.json', 'public/owb/ogre-kingdoms.json', 'public/owb/orc-and-goblin-tribes.json', `public/renegade/${ID}.json`, `public/renegade/${ID}-reference.json`]) {
      const dest = path.join(scratch, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(root, file), dest);
    }
    const run = () => execFileSync(process.execPath, [path.join(scratch, 'scripts/compile-renegade-v2.mjs'), 'ok'], { env: { ...process.env, RENEGADE_EDITION: '2026-12' }, timeout: 30000, stdio: 'pipe', windowsHide: true });
    run();
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(scratch, `public/renegade/${ID}.json`), 'utf8')), overlay);
    const ref = path.join(scratch, `public/renegade/${ID}-reference.json`);
    fs.writeFileSync(ref, fs.readFileSync(ref, 'utf8').replace('1.5.3.2.1', '1.5.4'));
    assert.throws(run, /Re-review/);
  } finally {
    // Only the exact temporary directory created by this test.
    assert.equal(path.dirname(path.resolve(scratch)), tempRoot);
    assert(path.basename(scratch).startsWith('tow-ok-v2-test-'));
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('Two editions side by side', () => {
  const am = lib('armies');
  assert.equal(v2.packVersion, '1.5.2.2');
  assert.deepEqual(ov.overlayCompsFor('ogre-kingdoms'), ['ok-renegade-v2', ID]);
  assert.equal(am.compName('ok-renegade-v2', 'ogre-kingdoms'), 'Renegade V2');
  assert.equal(am.compName(ID, 'ogre-kingdoms'), 'Renegade V2 (Dec 2026)');
  assert.equal(ov.inferOverlayId('Renegade V2 (Dec 2026)', 'Ogre Kingdoms'), ID);
  assert.equal(ov.inferOverlayId('Renegade V2', 'Ogre Kingdoms'), 'ok-renegade-v2');
});
