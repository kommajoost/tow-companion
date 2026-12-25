// Exercise the same TS modules used by the app; no reimplementation of the overlay engine.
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
const ov = require(path.join(root, 'src/lib/overlays.ts'));
const ow = require(path.join(root, 'src/lib/owbBuilder.ts'));
const bt = require(path.join(root, 'src/lib/builderToArmy.ts'));
const ar = require(path.join(root, 'src/lib/armyRules.ts'));
const ws = require(path.join(root, 'src/lib/weaponStats.ts'));
const mh = require(path.join(root, 'src/lib/mathhammer.ts'));
const ud = require(path.join(root, 'src/lib/unitDetails.ts'));
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const overlay = read('public/renegade/de-renegade-v2-2026-12.json');
const base = read('public/owb/dark-elves.json');
const rulesBase = read('public/rules.json').rules;
const statsBase = read('public/owb/rules-index.json');
const cat = ov.catalogueFor(base, overlay.id, overlay);
const rules = ov.applyOverlayRules(rulesBase, overlay);
const stats = ov.applyOverlayStatIndex(statsBase, overlay);
const mounts = ov.applyOverlayMountText(read('public/owb/mount-text.json'), overlay);
const items = ov.applyOverlayItems(read('public/owb/magic-items.json'), overlay);
const unit = (id, category) => category ? cat[category].find((u) => u.id === id) : Object.values(cat).flat().find((u) => u.id === id);
const entry = (id, category = 'characters', count = 1, opts = []) => ({ uid: `${category}:${id}`, cat: category, unitId: id, count, opts });
const list = (entries, points = 2000) => ({ name: 'DOCX regression', composition: overlay.id, rule: 'grand-army', points, entries });
const game = (entries) => bt.builderListToArmy(list(entries), cat, (n) => ov.overlayStatsFor(stats, n, overlay), {
  faction: 'Dark Elves', overlayId: overlay.id, itemsData: items, mountText: mounts,
});
const validate = (entries, points = 2000) => ow.validate(list(entries, points), (c, id) => ow.findUnit(cat, c, id), items);
const optKey = (u, g, name) => `${g}/${u[g].findIndex((o) => o.name_en === name)}`;
const countWarnings = (result) => result.entryWarnings.filter((w) => /Shared choice limit/.test(w.message));

test('Shades armour included; upgrades share a per-1000 UNIT cap', () => {
  const u = unit('dark-elf-shades');
  const e = entry(u.id, 'special', 5);
  assert.equal(ow.entryPoints(u, e), 75);
  assert(ow.loadoutLabels(u, e).includes('Light armour'));
  for (const name of ['Ambushers', 'Chariot Runners', 'Veteran', 'Feigned Flight']) {
    const o = u.options.find((o) => o.name_en === name);
    assert.deepEqual(o.unitLimit, { group: 'de-v2-shades-upgrades', max: 1, perPoints: 1000 });
    assert.match(o.notes.name_en, /1,000/);
  }
  const a = { ...e, opts: [optKey(u, 'options', 'Ambushers'), optKey(u, 'options', 'Veteran')] };
  const b = { ...e, uid: 'second', opts: [optKey(u, 'options', 'Feigned Flight')] };
  assert.equal(ow.entryPoints(u, a), 85);
  assert.equal(countWarnings(validate([a], 1000)).length, 0); // two upgrades on ONE unit
  assert.equal(countWarnings(validate([a, b], 1999)).length, 2);
  assert.equal(countWarnings(validate([a, b], 2000)).length, 0);
  assert.equal(countWarnings(validate([a], 999)).length, 1);
  assert.equal(validate([e, { ...e, uid: 'unupgraded' }], 1000).entryWarnings.length, 0);
});

test('Champion names, allowances and actual profile rows', () => {
  const ex = unit('har-ganeth-executioners'), si = unit('sisters-of-slaughter');
  assert.equal(ex.command[0].magic.maxPoints, 50);
  assert.equal(si.command[0].name_en, 'Handmaiden of Shards (champion)');
  assert.equal(si.command[0].points, 7);
  assert.equal(si.command[0].magic.maxPoints, 50);
  for (const [u, max] of [[ex, 50], [si, 50]]) {
    const c = ow.magicCategories(u, ['general', 'dark-elves'], items, entry(u.id, 'special', 5, ['command/0']));
    assert(c.some((c) => c.budgetGroup === 'opt:command:0' && c.maxPoints === max));
  }
  const e = entry(si.id, 'rare', 5);
  assert.deepEqual(game([e]).units[0].profiles.map((p) => p.label), ['Sister of Slaughter']);
  assert.deepEqual(game([{ ...e, opts: ['command/0'] }]).units[0].profiles.map((p) => p.label), ['Sister of Slaughter', 'Handmaiden of Shards']);
  assert.deepEqual(stats['sisters of slaughter'].stats.map((p) => p.Name), ['Sister of Slaughter', 'Handmaiden of Shards']);
});

test('Noble missile choices are exclusive without losing shields or cloak; saved invalid combinations warn', () => {
  for (const id of ['dark-elf-dreadlord', 'dark-elf-master']) {
    const u = unit(id), e = entry(id);
    const shield = optKey(u, 'options', 'Shield'), cloak = optKey(u, 'options', 'Sea Dragon Cloak');
    const crossbow = optKey(u, 'options', 'Repeater crossbow'), handbow = optKey(u, 'options', 'Repeater handbow');
    const selected = { ...e, opts: [shield, cloak, crossbow] };
    const next = ow.toggleOption(u, selected, handbow);
    assert.deepEqual(next, [shield, cloak, handbow]);
    assert.deepEqual(ow.toggleOption(u, { ...e, opts: next }, handbow), [shield, cloak]);
    assert(validate([{ ...e, opts: [crossbow, handbow] }]).entryWarnings.some((w) => /choose only one/.test(w.message)));
    assert.equal(u.mounts.find((m) => m.name_en === 'Cold One Chariot').points, 115);
  }
});

test('Champion allowance permits multiple item types within ONE budget and preserves saved keys', () => {
  const pool = { test: [
    { name_en: 'Test weapon', type: 'weapon', points: 15 },
    { name_en: 'Test armour', type: 'armor', points: 10 },
    { name_en: 'Other weapon', type: 'weapon', points: 5 },
    { name_en: 'Test talisman', type: 'talisman', points: 30 },
  ] };
  for (const id of ['black-ark-corsairs', 'witch-elves']) { // 25 points each
    const u = unit(id), e = entry(id, 'special', 5, ['command/0', 'magic/weapon/test-weapon']);
    assert.equal(ow.magicWouldExceed(u, e, 'weapon', pool.test[1], pool), false);
    assert.equal(ow.magicWouldExceed(u, e, 'weapon', pool.test[2], pool), true);
    e.opts.push('magic/weapon/test-armour');
    assert.equal(ow.magicItemsPoints(u, e, pool), 25);
    assert.equal(ow.selectedMagicItems(u, e, pool).length, 2);
    assert.equal(ow.magicWouldExceed(u, e, 'weapon', pool.test[3], pool), true);
  }
});

test('Cold One character mounts have a profile, +1T and Counter Charge in battle', () => {
  for (const id of ['dark-elf-dreadlord', 'dark-elf-master', 'supreme-sorceress', 'sorceress']) {
    const u = unit(id), e = entry(id);
    const foot = game([e]).units[0];
    const mounted = game([{ ...e, opts: [optKey(u, 'mounts', 'Cold One {dark elves}')] }]).units[0];
    const toughness = (x) => Number(x.profiles[0].stats.find((s) => s.k === 'T').v);
    assert.equal(toughness(mounted), toughness(foot) + 1);
    assert.equal(mounted.mounts[0].profiles[0].label, 'Cold One');
    assert(mounted.mounts[0].specialRules.includes('Counter Charge'));
  }
});

test('Monster armour, Medusa halberds and Hydra export loadout', () => {
  for (const [id, av] of [['war-hydra', '5+'], ['kharibdyss', '4+']]) for (const c of ['special', 'rare']) {
    assert.equal(unit(id, c).armor[0].name_en, av);
  }
  for (const id of ['bloodwrack-medusas', 'bloodwrack-shrines']) {
    assert(ow.loadoutLabels(unit(id), entry(id, 'rare')).includes('Halberd'));
  }
  const hydra = game([entry('war-hydra', 'rare')]).units[0];
  assert(hydra.options.includes('Serrated maws'));
  assert(ws.unitWeapons(hydra, rules).melee.some((w) => /Serrated maws/i.test(w.name)));
});

test('Murderous and Hidden resolve to DOCX wording, including old labels', () => {
  const idx = ar.buildRuleIndex(rules);
  for (const label of ['Murderous', 'Murderous {renegade}']) for (const faction of [undefined, 'Dark Elves']) {
    const text = rules[ar.resolveRuleSlug(label, idx, faction)].bodyIndex;
    assert.match(text, /When engaged in combat/);
    assert.doesNotMatch(text, /first round/);
    assert.match(text, /mundane weapons/);
    assert.match(text, /natural 6 made by a model with this special rule benefit from the Armour Bane \(1\)/);
  }
  for (const faction of [undefined, 'Dark Elves']) {
    const text = rules[ar.resolveRuleSlug('Hidden', idx, faction)].bodyIndex;
    assert.match(text, /five or more/);
    assert.match(text, /excluding Harpies, including units with the Khainite special rule/);
    assert.doesNotMatch(text, /Loner|Dragged Along/);
  }
});

test('Sisters and Bloodwrack Stare use the revised rules; Petrifying gaze and Stony Stare are the base rules again', () => {
  assert.match(mounts['sisters of slaughter'].notes.join(' '), /counts as both a hand weapon and shield and allows the use of the Parry/);
  assert.match(rules['dance-of-death'].bodyIndex, /^Models with this special rule have a 6\+ Ward save .* and a 5\+ Ward save .* during the Combat phase\.$/);
  assert.match(rules['lash-and-buckler'].bodyIndex, /Parry/);
  const weapons = ws.unitWeapons({ options: ['Hand weapon, Halberd', 'Bloodwrack Stare', 'Ravager harpoon', 'Lash & buckler'] }, rules);
  const [ranged, combat] = [weapons.ranged, weapons.melee].map((l) => l.find((w) => /Bloodwrack Stare/.test(w.name)));
  assert.equal(ranged.range, '18"');
  assert.equal(ranged.multiShots, 'D3');
  assert.deepEqual(ranged.specialRules, ['Avert Your Gaze!', 'Magical Attacks', 'Move & Shoot', 'Multiple Shots (D3)', 'Quick Shot']);
  assert.deepEqual(combat.specialRules, ['Avert Your Gaze!', 'Magical Attacks']);
  for (const w of [ranged, combat]) {
    assert.equal(w.sAbs, 2);
    assert.equal(w.apLabel, 'N/A');
    assert.equal(w.woundsOnInitiative, true);
    assert.equal(w.noArmourSave, true);
    assert.equal(w.additionalAttacks, 'D3');
    assert.match(w.notes, /substitute the target’s Toughness with its Initiative/);
  }
  const page = JSON.stringify(rules['bloodwrack-stare'].body);
  assert(page.includes('Bloodwrack Stare (ranged)') && page.includes('Bloodwrack Stare (combat)'));
  const harpoon = weapons.ranged.find((w) => /Ravager/i.test(w.name));
  assert.deepEqual([harpoon.sAbs, harpoon.ap, harpoon.specialRules], [6, -3, ['Cumbersome', 'Move & Shoot', 'Multiple Wounds (D3)']]);
  for (const slug of ['petrifying-gaze', 'petrifying-gaze-profile', 'stony-stare', 'noxious-breath', 'noxious-breath-profile', 'fiery-breath-lizardmen', 'hidden-skaven']) {
    if (rulesBase[slug]) assert.deepEqual(rules[slug], rulesBase[slug], slug);
  }
  assert(rulesBase['petrifying-gaze'] && rulesBase['stony-stare']);
});

test('Core Witch Elves require Death Hag and share a flat 0–1 cap; Special is unrestricted', () => {
  const core = unit('witch-elves', 'core'), special = unit('witch-elves', 'special');
  assert.equal(ow.unitCategoryFor(core, overlay.id, 'core'), 'core');
  assert.equal(ow.unitCategoryFor(special, overlay.id, 'special'), 'special');
  const a = entry('witch-elves', 'core', 5), b = { ...a, uid: 'second' }, hag = entry('death-hag');
  assert(validate([a]).entryWarnings.some((w) => /Death Hags/.test(w.message)));
  assert(!validate([a, hag]).entryWarnings.some((w) => /Death Hags/.test(w.message)));
  assert.equal(countWarnings(validate([a, b, hag], 3000)).length, 2);
  const s = entry('witch-elves', 'special', 5);
  assert.equal(countWarnings(validate([s, { ...s, uid: 's2' }, a, hag])).length, 0);
  assert.equal(validate([a, hag]).byCategory.core.points, ow.entryPoints(core, a));
});

test('Special Hydra/Kharibdyss require Beastmaster and share ONE slot; Rare stays unlimited', () => {
  const h = entry('war-hydra', 'special'), k = entry('kharibdyss', 'special'), b = entry('high-beastmaster');
  assert.equal(ow.unitCategoryFor(unit(h.unitId, 'special'), overlay.id, 'special'), 'special');
  assert.equal(ow.unitCategoryFor(unit(h.unitId, 'rare'), overlay.id, 'rare'), 'rare');
  assert(validate([h]).entryWarnings.some((w) => /High Beastmaster/.test(w.message)));
  assert(!validate([h, b]).entryWarnings.some((w) => /High Beastmaster/.test(w.message)));
  assert.equal(countWarnings(validate([h, k, b], 4000)).length, 2);
  assert.equal(countWarnings(validate([{ ...h, cat: 'rare' }, { ...k, cat: 'rare' }])).length, 0);
  assert.equal(ow.unitNote(unit('war-hydra', 'rare'), overlay.id), undefined);
  assert.equal(ow.unitNote(unit('kharibdyss', 'rare'), overlay.id), undefined);
});

test('Merwyrm is Rare, uses the referenced High Elf datasheet but not its army restriction', () => {
  const m = unit('merwyrms', 'rare');
  assert(m && ow.unitAllowedIn(m, overlay.id));
  assert.equal(m.points, 200);
  assert.equal(m.maximum, 1);
  assert.equal(ow.unitCategoryFor(m, overlay.id, 'rare'), 'rare');
  assert.doesNotMatch(ow.unitNote(m, overlay.id) ?? '', /Sea Guard/);
  assert.equal(game([entry(m.id, 'rare')]).units[0].profiles[0].label, 'Merwyrm');
});

// ── FINAL V1.5.3.2.1, field by field ──
// Typed over from the PDF, independently of scripts/patch-dark-elves-v2.mjs. If the two disagree, one of them is wrong.
const COLS = ['M', 'WS', 'BS', 'S', 'T', 'W', 'I', 'A', 'Ld'];
const line = (r) => COLS.map((c) => r[c]).join(' ');
const STEED = ['9 3 - 3 - - 4 1 -'], HANDLERS = '6 4 - 3 - - 4 1 8';
const DOC = {
  // id: [category, points, minimum, maximum, special rules, statlines]
  'dark-elf-dreadlord': ['characters', 130, 0, 0, 'Eternal Hatred, Hatred (all enemies)*, Strike First*', ['5 7 7 4 3 3 6 4 10']],
  'dark-elf-master': ['characters', 70, 0, 0, 'Eternal Hatred, Hatred (all enemies)*, Strike First*', ['5 6 6 4 3 2 5 3 9']],
  'supreme-sorceress': ['characters', 155, 0, 0, 'Elven Reflexes, Eternal Hatred, Hatred (High Elves), Hekarti’s Blessing, Lore of Naggaroth', ['5 4 4 3 3 3 5 2 8']],
  sorceress: ['characters', 80, 0, 0, 'Elven Reflexes, Eternal Hatred, Hatred (High Elves), Hekarti’s Blessing, Lore of Naggaroth', ['5 4 4 3 3 2 4 1 8']],
  'high-beastmaster': ['characters', 75, 1, 1, 'Eternal Hatred, Goad Beast, Hatred (all enemies)*, Strike First*', ['- 7 7 4 3 3 5 3 9']],
  'death-hag': ['characters', 70, 1, 1, 'Eternal Hatred, Frenzy, Hatred (all enemies), Khainite, Murderous, Poisoned Attacks, Strike First, Warband', ['5 6 6 4 3 2 7 3 8']],
  'khainite-assassin': ['characters', 80, 1, 1, 'Ambushers, Eternal Hatred, Feint, Hatred (all enemies), Hidden, Immune to Psychology, Khainite, Murderous, Scouts, Strike First, Poisoned Attacks', ['5 8 7 4 3 2 7 3 8']],
  'dark-elf-warriors': ['core', 7, 5, 0, 'Close Order, Elven Reflexes, Hatred (High Elves), Martial Prowess', ['5 4 4 3 3 1 4 1 8', '5 4 4 3 3 1 4 2 8']],
  'repeater-crossbowmen': ['core', 9, 5, 0, 'Close Order, Elven Reflexes, Hatred (High Elves), Martial Prowess', ['5 4 4 3 3 1 4 1 8', '5 4 5 3 3 1 4 1 8']],
  'black-ark-corsairs': ['core', 9, 5, 0, 'Elven Reflexes, Hatred (High Elves), Move through Cover, Open Order, Sea Dragon Cloak, Vanguard', ['5 4 4 3 3 1 4 1 8', '5 4 5 3 3 1 4 2 8']],
  'dark-riders': ['core', 15, 4, 0, 'Elven Reflexes, Fast Cavalry, Hatred (High Elves), Open Order, Skirmishers, Swiftstride', ['- 4 4 3 3 1 4 1 8', '- 4 4 3 3 1 4 2 8', ...STEED]],
  'witch-elves': [['core', 'special'], 11, 5, 0, 'Close Order, Elven Reflexes, Frenzy, Furious Charge, Hatred (High Elves), Horde, Khainite, Martial Prowess, Murderous, Poisoned Attacks, Warband', ['5 4 4 3 3 1 5 1 8', '5 4 4 3 3 1 5 2 8']],
  'black-guard-of-naggarond': [['core', 'special'], 15, 5, 0, 'Close Order, Drilled, Elven Reflexes, Eternal Hatred, Hatred (all enemies), Immune to Psychology, Martial Prowess, Stubborn', ['5 5 4 3 3 1 5 1 9', '5 5 4 3 3 1 5 2 9']],
  'har-ganeth-executioners': ['special', 14, 5, 0, 'Close Order, Elven Reflexes, Furious Charge, Hatred (High Elves), Khainite, Murderous, Veteran', ['5 5 4 4 3 1 5 1 9', '5 5 4 4 3 1 5 2 9']],
  'dark-elf-shades': ['special', 15, 5, 0, 'Elven Reflexes, Evasive, Hatred (High Elves), Move through Cover, Scouts, Skirmishers, Fire & Flee', ['5 5 5 3 3 1 5 1 8', '5 5 6 3 3 1 5 1 8']],
  harpies: ['special', 11, 5, 0, 'Fly (10), Move through Cover, Scouts, Skirmishers, Swiftstride', ['5 3 0 3 3 1 5 2 6']],
  'cold-one-knights': ['special', 27, 3, 0, 'Armour Bane (1, Cold One only), Armoured Hide (1), Close Order, Elven Reflexes, Fear, First Charge, Hatred (High Elves), Stupidity, Swiftstride, Counter Charge', ['- 5 4 4 4 1 5 1 9', '- 5 4 4 4 1 5 2 9', '7 3 - 4 - - 2 2 -']],
  'scourgerunner-chariots': ['special', 85, 1, 3, 'Elven Reflexes, Hatred (High Elves), Impact Hits (D6), Open Order, Sea Dragon Cloak, Swiftstride', ['- - - 4 4 4 - - -', '- 4 4 3 - - 4 1 8', ...STEED]],
  'cold-one-chariots': ['special', 115, 1, 1, 'Armour Bane (1, Cold One only), Close Order, Elven Reflexes, Fear, First Charge, Hatred (High Elves), Impact Hits (D6+1), Stupidity', ['- - - 5 5 4 - - -', '- 5 4 4 - - 5 1 9', '7 3 - 4 - - 2 2 -']],
  'war-hydra': [['special', 'rare'], 175, 1, 1, 'Close Order, Extra Attacks (+remaining Wounds), Immune to Psychology, Large Target, Monster Handlers, Regeneration (4+), Flammable, Stomp Attacks (D3+1), Terror, If One Head is Severed… Another Takes Its Place', ['6 4 0 5 5 5 3 2 6', HANDLERS]],
  kharibdyss: [['special', 'rare'], 165, 1, 1, 'Abyssal Howl, Close Order, Immune to Psychology, Large Target, Monster Handlers, Stomp Attacks (D3+1), Terror', ['6 5 0 7 6 5 4 5 6', HANDLERS]],
  'sisters-of-slaughter': ['rare', 15, 5, 0, 'Dance of Death, Elven Reflexes, Hatred (High Elves), Martial Prowess, Open Order, Skirmishers, Warband, First Charge, First to the Fray', ['5 6 4 4 3 1 6 2 9', '5 6 4 4 3 1 6 3 9']],
  'bloodwrack-shrines': ['rare', 150, 1, 1, 'Aura of Agony, Close Order, Elven Reflexes, Furious Charge (Bloodwrack Medusa only), Hatred (all enemies, Bloodwrack Medusa only), Impact Hits (D6+1), Large Target, Magic Resistance (-1), Poisoned Attacks, Terror, Impetuous', ['7 - - 5 5 5 - - -', '- 4 4 3 - - 5 1 8', '- 5 5 4 - - 5 3 -']],
  'bloodwrack-medusas': ['rare', 85, 1, 1, 'Close Order, Elven Reflexes, Fear, Furious Charge, Hatred (All Enemies), Magic Resistance (-1), Poisoned Attacks, Impetuous', ['7 5 5 4 4 4 5 3 7']],
  'doomfire-warlocks': ['rare', 22, 4, 0, 'Cursed Coven, Dark Runes, Elven Reflexes, Fast Cavalry, Hatred (High Elves), Open Order, Poisoned Attacks (Doomfire Warlocks and Master only), Swiftstride', ['- 4 4 4 3 1 5 1 8', '- 4 4 4 3 1 5 2 8', ...STEED]],
  'reaper-bolt-throwers': ['rare', 70, 1, 1, 'Elven Reflexes, Hatred (High Elves), Skirmishers', ['- - - - 6 2 - - -', '5 4 4 3 3 2 4 2 8']],
  'cauldron-of-blood': ['rare', 150, 1, 1, 'Close Order, Will of the Gods, Elven Reflexes, Frenzy, Hatred (High Elves), Impact Hits (D6+1), Large Target, Magic Resistance (-1), Terror, Blessings Of Khaine, Altar of Khaine, Furious Charge (Witch Elf Crew only), Murderous (Witch Elf Crew only), Poisoned Attacks (Witch Elf Crew only)', ['5 - - 5 5 5 - - -', '- 4 4 3 - - 5 1 8']],
  merwyrms: ['rare', 200, 1, 1, null, null],
};
// Every visible option with a price, "group: name price[/model]"; free options are listed with 0.
const nobleArms = ['equipment: Hand weapon 0', 'equipment: Additional hand weapon 3', 'equipment: Great weapon 4', 'equipment: Halberd 3', 'equipment: Lance (if appropriately mounted) 4',
  'armor: Light armour 0', 'armor: Heavy armour 3', 'armor: Full plate armour 6', 'options: Shield 2', 'options: Repeater crossbow 6', 'options: Repeater handbow 5',
  'options: Brace of Repeater handbows 10', 'options: Sea Dragon Cloak 4', 'mounts: On foot 0', 'mounts: Dark Steed 14', 'mounts: Cold One {dark elves} 18', 'mounts: Dark Pegasus 35', 'mounts: Cold One Chariot 115'];
const manticore = ['mounts: Manticore {renegade} 120', 'mounts: Manticore {renegade} > Venomous tail 15'];
const PRICES = {
  'dark-elf-dreadlord': ['command: General 0', ...nobleArms, 'mounts: Black Dragon 280', ...manticore],
  'dark-elf-master': ['command: General 0', 'command: Battle Standard Bearer 25', ...nobleArms, ...manticore],
  'supreme-sorceress': ['command: General 0', 'equipment: Hand weapon 0', 'options: Wizard 0', 'options: Wizard > Level 3 Wizard 0', 'options: Wizard > Level 4 Wizard 30',
    'mounts: On foot 0', 'mounts: Dark Steed 14', 'mounts: Cold One {dark elves} 18', 'mounts: Dark Pegasus 35', 'mounts: Black Dragon 280'],
  sorceress: ['command: General 0', 'equipment: Hand weapon 0', 'options: Wizard 0', 'options: Wizard > Level 1 Wizard 0', 'options: Wizard > Level 2 Wizard 30',
    'mounts: On foot 0', 'mounts: Dark Steed 14', 'mounts: Cold One {dark elves} 18', 'mounts: Dark Pegasus 35'],
  'high-beastmaster': ['command: General 0', 'equipment: Hand weapon, Whip 0', 'equipment: Hand weapon, Whip, Cavalry spear 2', 'armor: Light armour 0', 'armor: Heavy armour 3',
    'options: Repeater crossbow 6', 'options: Shield 2', 'options: Sea Dragon Cloak 4', 'mounts: Scourgerunner Chariot 85', ...manticore],
  'death-hag': ['command: General 0', 'command: Battle Standard Bearer 25', 'equipment: Two hand weapons 0', 'mounts: On foot 0', 'mounts: Cauldron of Blood {renegade} 150'],
  'khainite-assassin': ['equipment: Hand weapon, Throwing weapons 0', 'equipment: Hand weapon, Throwing weapons, Additional hand weapon 3', 'equipment: Hand weapon, Throwing weapons, Repeater handbow 5', 'mounts: On foot 0'],
  'dark-elf-warriors': ['command: Lordling (champion) 5', 'command: Standard bearer 5', 'command: Musician 5', 'equipment: Hand weapons 0', 'equipment: Thrusting spears 1/model', 'armor: Light armour, Shields 0',
    'options: Veteran 1/model', 'options: Shieldwall 10'],
  'repeater-crossbowmen': ['command: Lordling (champion) 5', 'command: Standard bearer 5', 'command: Musician 5', 'equipment: Hand weapons, Repeater crossbows 0', 'armor: Light armour 0', 'options: Shields 1/model', 'options: Veteran 1/model'],
  'black-ark-corsairs': ['command: Reaver (champion) 7', 'command: Standard bearer 5', 'command: Musician 5', 'equipment: Hand weapons, Additional hand weapons 0', 'equipment: Hand weapons, Repeater handbows 0',
    'equipment: Hand weapons, Additional hand weapons, Repeater handbows 1/model', 'armor: Light armour 0', 'options: Veteran 1/model', 'options: Ambushers 1/model', 'options: Skirmishers 1/model'],
  'dark-riders': ['command: Herald (champion) 6', 'command: Standard bearer 6', 'command: Musician 6', 'equipment: Hand weapons, Cavalry spears 0', 'equipment: Hand weapons, Cavalry spears, Repeater crossbows 2/model',
    'armor: Light armour 0', 'options: Shields 1/model', 'options: Fire & Flee 1/model', 'options: Scouts 1/model', 'options: Reserve Move 1/model'],
  'witch-elves': ['command: Hag (champion) 6', 'command: Standard bearer 5', 'command: Musician 5', 'equipment: Two hand weapons 0'],
  'black-guard-of-naggarond': ['command: Tower Master (champion) 7', 'command: Standard bearer 7', 'command: Musician 7', 'equipment: Hand weapons, Dread halberds 0', 'armor: Full plate armour 0'],
  'har-ganeth-executioners': ['command: Draich Master (champion) 6', 'command: Standard bearer 6', 'command: Musician 6', 'equipment: Hand weapons, Har Ganeth greatswords 0', 'armor: Heavy armour 0', 'options: Drilled 1/model'],
  'dark-elf-shades': ['command: Bloodshade (champion) 6', 'equipment: Hand weapons, Repeater crossbows 0', 'equipment: Hand weapons, Repeater crossbows, Additional hand weapons 1/model',
    'equipment: Hand weapons, Repeater crossbows, Great weapons 2/model', 'armor: Light armour 0', 'options: Ambushers 1/model', 'options: Chariot Runners 1/model', 'options: Veteran 1/model', 'options: Feigned Flight 1/model'],
  harpies: ['equipment: Hand weapons (Claws) 0'],
  'cold-one-knights': ['command: Dread Knight (champion) 7', 'command: Standard bearer 7', 'command: Musician 7', 'equipment: Hand weapons, Lances, Shields 0', 'armor: Heavy armour 0', 'armor: Full plate armour 4/model', 'options: Drilled 2/model'],
  'scourgerunner-chariots': ['equipment: Ravager harpoon, Hand weapons, Cavalry spears, Repeater crossbows 0', 'armor: 5+ 0'],
  'cold-one-chariots': ['equipment: Hand weapons, Cavalry spears, Repeater crossbows 0', 'armor: 3+ 0'],
  'war-hydra': ['equipment: Wicked claws, Serrated maws, Fiery breath {dark elves}, Hand weapons, Whips 0', 'armor: 5+ 0'],
  kharibdyss: ['equipment: Cavernous maw, Writhing tentacles {dark elves}, Hand weapons, Whips 0', 'armor: 4+ 0'],
  'sisters-of-slaughter': ['command: Handmaiden of Shards (champion) 7', 'command: Standard bearer 7', 'command: Musician 7', 'equipment: Hand weapons, Lash & buckler 0'],
  'bloodwrack-shrines': ['equipment: Cavalry spears, Halberd, Bloodwrack Stare 0', 'armor: 4+ 0'],
  'bloodwrack-medusas': ['equipment: Hand weapon, Halberd, Bloodwrack Stare 0', 'armor: Light armour 0'],
  'doomfire-warlocks': ['command: Master (champion) 6', 'equipment: Hand weapon 0'],
  'reaper-bolt-throwers': ['equipment: Repeater bolt thrower, Hand weapons 0', 'armor: Light armour 0'],
  'cauldron-of-blood': ['equipment: Two hand weapons 0', 'armor: 4+ 0'],
};
// Champion / standard / character allowances in points (0 on the standard of a Battle Standard Bearer = no points limit).
const MAGIC = {
  'dark-elf-dreadlord': { items: [100] }, 'dark-elf-master': { items: [50], bsb: 0 }, 'supreme-sorceress': { items: [100] }, sorceress: { items: [50] },
  'high-beastmaster': { items: [75] }, 'death-hag': { items: [20, 75], bsb: 0 }, 'khainite-assassin': { items: [15, 50] },
  'dark-elf-warriors': { standard: 50 }, 'repeater-crossbowmen': { standard: 50 }, 'black-ark-corsairs': { champion: 25, standard: 50 },
  'dark-riders': { champion: 25 }, 'witch-elves': { champion: 25, standard: 50 }, 'black-guard-of-naggarond': { champion: 50, standard: 100 },
  'har-ganeth-executioners': { champion: 50, standard: 50 }, 'dark-elf-shades': { champion: 50 }, 'cold-one-knights': { champion: 50, standard: 50 },
  'sisters-of-slaughter': { champion: 50, standard: 50 }, 'doomfire-warlocks': { champion: 25 },
};
const ITEMS = {
  'dark-elves': { 'Executioner\'s Axe': 70, 'Sword of Ruin': 65, Lifetaker: 35, 'Whip of Agony': 20, 'Shield of Ghrond': 40, 'Blood Armour': 30, 'Pendant of Khaeleth': 40, 'Pearl of Infinite Bleakness': 15,
    'Banner of Nagarythe': 50, 'Standard of Slaughter': 40, 'Banner of Har Ganeth': 25, 'Cold-Blooded Banner': 20, 'Black Dragon Egg': 35, 'Hydra\'s Tooth': 30, 'The Guiding Eye': 25, 'Black Staff': 55,
    'Focus Familiar*': 10, 'Tome of Furion*': 15 },
  'gifts-of-khaine': { 'Cry of War': 15, 'Rune of Khaine': 10, Witchbrew: 20 },
  'forbidden-poisons': { 'Black Lotus': 5, 'Dark Venom': 15, Manbane: 15 },
};
const allowedUnits = () => ['characters', 'core', 'special', 'rare'].flatMap((c) => (cat[c] ?? []).filter((u) => ow.unitAllowedIn(u, overlay.id)).map((u) => [c, u]));

test('V1.5.3.2.1: exactly the units of the document, with points, unit size, special rules and statlines', () => {
  assert.equal(overlay.packVersion, '1.5.3.2.1');
  const expected = Object.entries(DOC).flatMap(([id, [c]]) => [c].flat().map((x) => `${x}/${id}`)).sort();
  assert.deepEqual(allowedUnits().map(([c, u]) => `${c}/${u.id}`).sort(), expected);
  for (const [c, u] of allowedUnits()) {
    const [cats, points, min, max, rulesText, lines] = DOC[u.id];
    assert([cats].flat().includes(ow.unitCategoryFor(u, overlay.id, c)), `${c}/${u.id} category`);
    assert.equal(u.points, points, `${c}/${u.id} points`);
    assert.equal(u.minimum || 0, min, `${c}/${u.id} minimum`);
    assert.equal(u.maximum || 0, max, `${c}/${u.id} maximum`);
    if (rulesText) assert.equal(u.specialRules.name_en, rulesText, `${c}/${u.id} special rules`);
    if (lines) assert.deepEqual(ov.overlayStatsFor(stats, u.name_en, overlay).map(line), lines, `${c}/${u.id} statline`);
  }
});

test('V1.5.3.2.1: every option and mount price, and no option the document does not have', () => {
  const flat = (group, list, prefix = '') => (list ?? []).filter((o) => !o.hidden).flatMap((o) => [
    `${group}: ${prefix}${o.name_en} ${o.points ?? 0}${o.points && o.perModel ? '/model' : ''}`, ...flat(group, o.options, `${prefix}${o.name_en} > `)]);
  for (const [c, u] of allowedUnits()) {
    if (u.id === 'merwyrms') continue;
    // A single character pays once either way: "per model" only means something on a unit.
    const strip = c === 'characters' ? (s) => s.replace(/\/model$/, '') : (s) => s;
    const found = ['command', 'equipment', 'armor', 'options', 'mounts'].flatMap((g) => flat(g, u[g])).map(strip);
    assert.deepEqual(found.sort(), [...PRICES[u.id]].sort(), `${c}/${u.id}`);
  }
  // perModel really multiplies, and Shieldwall is a price per unit.
  const w = unit('dark-elf-warriors');
  assert.equal(ow.entryPoints(w, entry(w.id, 'core', 20, [optKey(w, 'options', 'Shieldwall')])), 150);
  assert.equal(ow.entryPoints(w, entry(w.id, 'core', 20, [optKey(w, 'options', 'Veteran')])), 160);
  const cors = unit('black-ark-corsairs');
  assert.equal(ow.entryPoints(cors, entry(cors.id, 'core', 10, ['equipment/2', 'options/0', 'options/2'])), 120);
});

test('Provenance (`_was`, `_changed`) says what really differs from the official list', () => {
  const [ck, medusa] = ['cold-one-knights', 'bloodwrack-medusas'].map((id) => overlay.units[id]);
  assert.deepEqual([ck._was, ck._changed], [31, ['points', 'unit-size', 'special-rules', 'options']]);
  assert.deepEqual([medusa._was, medusa.points], [undefined, 85]);
  for (const [id, p] of Object.entries(overlay.units)) {
    const official = Object.values(base).flat().find((u) => u.id === id);
    assert.equal((p._changed ?? []).includes('special-rules'), p.specialRules !== official.specialRules.name_en, id);
    assert.equal((p._changed ?? []).includes('points'), p.points !== official.points, id);
  }
});

test('V1.5.3.2.1: magic item allowances of characters, champions and standards', () => {
  for (const [, u] of allowedUnits()) {
    const want = MAGIC[u.id] ?? {};
    assert.deepEqual((u.items ?? []).map((i) => i.maxPoints).sort((a, b) => a - b), [...(want.items ?? [])].sort((a, b) => a - b), `${u.id} items`);
    const cmd = (re) => (u.command ?? []).find((o) => re.test(o.name_en))?.magic;
    assert.equal(cmd(/\(champion\)/)?.maxPoints, want.champion, `${u.id} champion`);
    assert.equal(cmd(/^Standard bearer$/)?.maxPoints, want.standard, `${u.id} standard`);
    assert.equal(cmd(/^Battle Standard Bearer$/)?.maxPoints, want.bsb, `${u.id} battle standard`);
  }
});

test('V1.5.3.2.1: every magic item, gift and poison price, and the changed weapon profiles', () => {
  for (const [listId, want] of Object.entries(ITEMS)) {
    assert.deepEqual(Object.fromEntries(items[listId].map((i) => [i.name_en, i.points])), want);
  }
  // "Extremely common" items carry an asterisk and may be taken more than once in an army.
  for (const i of items['dark-elves']) assert.equal(!!i.stackable, /\*$/.test(i.name_en), i.name_en);
  const file = read('public/owb/magic-item-text.json');
  const text = ov.applyOverlayMagicText(file.items ?? file, overlay);
  const p = (slug) => { const { range, strength, ap, specialRules } = text[slug].profiel[0]; return [range, strength, ap, specialRules].join(' | '); };
  assert.equal(p('executioner-s-axe'), 'Combat | S | -2 | Killing Blow, Magical Attacks, Strike Last');
  assert.equal(p('sword-of-ruin'), 'Combat | S+1 | * | Magical Attacks');
  assert.equal(p('lifetaker'), '24" | 4 | -1 | Armour Bane (1), Magical Attacks, Multiple Shots (D3+1), Poisoned Attacks');
  assert.equal(p('whip-of-agony'), 'Combat | S+1 | -1 | Magical Attacks, Strike First');
  assert.equal(p('hydra-s-tooth'), '9" | S | -3 | Magical Attacks, Move & Shoot, Multiple Wounds (2), Quick Shot');
  assert.match(text['executioner-s-axe'].body, /gains the Murderous special rule/);
  assert.match(text['whip-of-agony'].body, /-1 modifier to its Toughness/);
  assert.doesNotMatch(text['whip-of-agony'].body, /High Beastmaster/);
  assert.match(text['focus-familiar'].body, /360° vision arc/);
  assert.equal(Object.keys(overlay.magicItemText).length, 18);
  for (const slug of Object.keys(overlay.magicItemText)) assert(text[slug].body.length > 40, slug);
});

test('V1.5.3.2.1: Lore of Naggaroth is Cursing Word and Black Horror, nothing else', () => {
  const lore = ov.applyOverlayLores(read('public/rules.json').lores, overlay)['lore-of-naggaroth'];
  assert.deepEqual(lore.spells.map((s) => s.name), ['Cursing Word', 'Black Horror']);
  assert.match(rules['spell-cursing-word'].bodyIndex, /Type Hex Casting Value 9\+ Range 18" Effect: .*suffers a -2 modifier to either its Weapon Skill characteristic or its Ballistic Skill/);
  assert.match(rules['spell-black-horror'].bodyIndex, /Type Magical Vortex Casting Value 9\+ Range 18" Effect: .*scatters D6".*make D3\+3 Strength tests/);
  for (const slug of ['lore-of-naggaroth', 'lore-of-naggaroth-renegade']) assert.doesNotMatch(rules[slug].bodyIndex, /Power of Darkness/);
});

test('V1.5.3.2.1: every weapon profile that the loadout and the calculator read', () => {
  const p = (label) => { const w = ws.unitWeapons({ options: [label] }, rules); return [...w.ranged, ...w.melee].map((x) => [x.range, x.sLabel ?? x.sAbs ?? `S${x.sMod ? `+${x.sMod}` : ''}`, x.apLabel ?? x.ap, x.specialRules.join(', ')].join(' | ')); };
  assert.deepEqual(p('Dread halberds'), ['Combat | S+1 | -1 (-2) | Armour Bane (1), Fight in Extra Rank, Requires Two Hands']);
  assert.deepEqual(p('Har Ganeth greatswords'), ['Combat | S+2 | -2 | Cleaving Blow, Requires Two Hands']);
  assert.deepEqual(p('Lash & buckler'), ['Combat | S | -1 | Armour Bane (1), Fight in Extra Rank']);
  assert.deepEqual(p('Ravager harpoon'), ['24" | 6 | -3 | Cumbersome, Move & Shoot, Multiple Wounds (D3)']);
  assert.deepEqual(p('Wicked claws'), ['Combat | S | -2 | ']);
  assert.deepEqual(p('Serrated maw'), ['Combat | S | 0 | Armour Bane (2), Multiple Wounds (2)']);
  assert.deepEqual(p('Serrated maws'), ['Combat | S | 0 | Armour Bane (2), Multiple Wounds (2)']);
  assert.deepEqual(p('Venomous tail'), ['Combat | S | 0 | Poisoned Attacks, Strike First']);
  assert.deepEqual(p('Fiery breath {dark elves}'), ['N/A | * | -1 | Breath Weapon, Flaming Attacks']);
  assert.deepEqual(p('Cavernous maw'), ['Combat | S | -2 | Armour Bane (1), Killing Blow, Monster Slayer']);
  assert.deepEqual(p('Writhing tentacles {dark elves}'), ['Combat | S | -2 | Poisoned Attacks']);
  assert.match(rules['noxious-breath'].bodyIndex, /-1 modifier to its Weapon Skill characteristic \(to a minimum of 1\)\. No armour save is permitted/);
});

test('V1.5.3.2.1: mounts show the pack\'s own statline, rules, armour value and tappable weapons', () => {
  const idx = ar.buildRuleIndex(rules);
  const M = {
    'dark steed': ['9 3 - 3 - - 4 1 -', 'Fast Cavalry, Swiftstride'],
    'cold one': ['7 3 - 4 (+1) - 2 2 -', 'Armour Bane (1, Cold One only), Armoured Hide (1), Fear, First Charge, Stupidity, Swiftstride, Counter Charge'],
    'dark pegasus': ['8 3 - 4 - (+1) 4 3 -', 'Armour Bane (1, Dark Pegasus only), Counter Charge, First Charge, Fly (10), Swiftstride'],
    'black dragon': ['6 6 - 7 (+3) (+6) 4 6 -', 'Close Order, Fly (10), Hatred (High Elves), Large Target, Stomp Attacks (D6), Swiftstride, Terror'],
    manticore: ['6 5 - 5 (+2) (+4) 5 4 -', 'Close Order, Fly (9), Large Target, Stomp Attacks (D3), Swiftstride, Terror, Wilful Beast'],
  };
  for (const [key, [stat, special]] of Object.entries(M)) {
    assert.deepEqual(overlay.profiles[key].stats.map(line), [stat], key);
    assert.equal(mounts[key].specialRules.join(', '), special, key);
  }
  for (const [key, av] of [['scourgerunner chariot', '5+'], ['cold one chariot', '3+'], ['cauldron of blood', '4+'], ['bloodwrack shrine', '4+'], ['war hydra', '5+'], ['kharibdyss', '4+']]) assert.equal(mounts[key].armourValue, av, key);
  for (const [key, p] of Object.entries(overlay.profiles)) for (const l of (p.equipmentLinks ?? []).flat()) assert(ar.resolveRuleSlug(l.rule, idx), `${key}: ${l.rule} opens nothing`);
  const u = unit('dark-elf-master');
  const m = game([entry(u.id, 'characters', 1, [optKey(u, 'mounts', 'Manticore {renegade}')])]).units[0];
  const cell = (k) => m.profiles[0].stats.find((s) => s.k === k).v;
  assert.deepEqual([cell('T'), cell('W')], ['5', '6']);
});

test('V1.5.3.2.1: every special rule opens the pack text or an existing rule', () => {
  const idx = ar.buildRuleIndex(rules);
  for (const [c, u] of allowedUnits()) for (const label of ar.splitCompoundLabel(u.specialRules?.name_en ?? '')) {
    assert(ar.resolveRuleSlug(label, idx, 'Dark Elves'), `${c}/${u.id}: ${label}`);
  }
  assert.match(rules['goad-beast'].bodyIndex, /\+D3 modifier to its Attacks/);
  assert.match(rules['cursed-coven'].bodyIndex, /Unit Strength of 5 or more/);
  assert.match(rules['hekartis-blessing'].bodyIndex, /Lore of Naggaroth or Dark Magic.*\+1 modifier/);
  assert.match(rules['blessings-of-khaine'].bodyIndex, /Fury of Khaine: The Extra Attacks \(\+1\)/);
  assert.match(rules[ar.resolveRuleSlug('Will of the Gods', idx)].bodyIndex, /loses the Lumbering special rule/);
  assert.match(rules[ar.resolveRuleSlug('Khainite', idx)].bodyIndex, /cannot be joined by a character without/);
});

test('0-1 Dreadlord or Supreme Sorceress per 1,000 points is one shared limit', () => {
  const d = entry('dark-elf-dreadlord'), s = entry('supreme-sorceress');
  assert.equal(countWarnings(validate([d, s], 2000)).length + validate([d, s], 2000).entryWarnings.filter((w) => /per 1,?000/.test(w.message)).length, 0);
  assert(validate([d, s], 1999).entryWarnings.some((w) => /Dreadlord|Sorceress|1,?000/.test(w.message)));
});

test('Cauldron: 0-1 per 1,000 points INCLUDING character mounts', () => {
  const hag = unit('death-hag'), mount = optKey(hag, 'mounts', 'Cauldron of Blood {renegade}');
  const ridden = entry('death-hag', 'characters', 1, [mount]), loose = entry('cauldron-of-blood', 'rare');
  assert.equal(ow.entryPoints(hag, ridden), 220);
  assert.equal(countWarnings(validate([loose], 1000)).length, 0);
  assert.equal(countWarnings(validate([ridden], 1000)).length, 0);
  assert(countWarnings(validate([ridden, loose], 1999)).length > 0, 'mount and separate Cauldron count together');
  assert.equal(countWarnings(validate([ridden, loose], 2000)).length, 0);
  assert(countWarnings(validate([ridden, { ...loose }, { ...loose, uid: 'c2' }], 2999)).length > 0);
  assert(countWarnings(validate([loose], 999)).length > 0);
});

test('Black Guard: Special without a limit, one unit Core when the General is a Dreadlord', () => {
  const bg = entry('black-guard-of-naggarond', 'core', 5);
  const general = (id) => entry(id, 'characters', 1, [optKey(unit(id), 'command', 'General')]);
  const complaint = (r) => r.entryWarnings.filter((w) => w.uid === bg.uid);
  assert(complaint(validate([bg, general('dark-elf-master')])).length > 0);
  assert(complaint(validate([bg, entry('dark-elf-dreadlord'), general('dark-elf-master')])).length > 0, 'a Dreadlord who is not the General does not unlock it');
  assert.equal(complaint(validate([bg, general('dark-elf-dreadlord')])).length, 0);
  assert.equal(countWarnings(validate([bg, { ...bg, uid: 'second' }, general('dark-elf-dreadlord')], 4000)).length, 2);
  const s = entry('black-guard-of-naggarond', 'special', 5);
  assert.equal(validate([s, { ...s, uid: 's2' }], 4000).entryWarnings.length, 0);
  assert.equal(validate([bg, general('dark-elf-dreadlord')]).byCategory.core.points, 75);
});

test('Battle Standard: one Master OR Death Hag, with a magic standard of any price', () => {
  const [m, h] = ['dark-elf-master', 'death-hag'].map((id) => entry(id, 'characters', 1, [optKey(unit(id), 'command', 'Battle Standard Bearer')]));
  assert.equal(countWarnings(validate([m], 3000)).length, 0);
  assert.equal(countWarnings(validate([h], 3000)).length, 0);
  assert(countWarnings(validate([m, h], 3000)).length > 0);
  const u = unit('death-hag');
  const standard = items['dark-elves'].find((i) => i.name_en === 'Banner of Nagarythe');
  const bucket = ow.magicCategories(u, ['dark-elves'], items, h).find((c) => c.items?.some((i) => i.name_en === standard.name_en));
  assert(bucket, 'a Death Hag with the battle standard may pick a magic standard');
  assert(!(unit('khainite-assassin').command ?? []).some((o) => /General/.test(o.name_en)));
});

test('City Guard: Warriors and Repeater Crossbowmen share ONE 0-1 per 1,000 points; other upgrades per datasheet', () => {
  const w = unit('dark-elf-warriors'), x = unit('repeater-crossbowmen'), c = unit('black-ark-corsairs'), r = unit('dark-riders');
  const wv = entry(w.id, 'core', 10, [optKey(w, 'options', 'Veteran')]), xv = entry(x.id, 'core', 10, [optKey(x, 'options', 'Veteran')]);
  assert(countWarnings(validate([wv, xv], 1999)).length > 0);
  assert.equal(countWarnings(validate([wv, xv], 2000)).length, 0);
  const cv = entry(c.id, 'core', 10, ['equipment/0', optKey(c, 'options', 'Skirmishers'), optKey(c, 'options', 'Veteran')]);
  const rr = entry(r.id, 'core', 5, [optKey(r, 'options', 'Reserve Move'), optKey(r, 'options', 'Scouts')]);
  assert.equal(countWarnings(validate([wv, cv, rr], 1000)).length, 0);
  assert(countWarnings(validate([rr, { ...rr, uid: 'r2' }], 1999)).length > 0);
  // Shieldwall, spears and shields are outside that limit.
  const sw = entry(w.id, 'core', 10, [optKey(w, 'options', 'Shieldwall'), 'equipment/1']);
  assert.equal(countWarnings(validate([sw, { ...sw, uid: 'sw2' }, xv], 1000)).length, 0);
});

test('Rare limits: 0-1 Warlocks and 0-2 Reapers per 1,000 points, the others unlimited', () => {
  const many = (id, n, count = 1) => Array.from({ length: n }, (_, i) => ({ ...entry(id, 'rare', count), uid: `${id}${i}` }));
  assert.equal(countWarnings(validate(many('doomfire-warlocks', 1, 4), 1000)).length, 0);
  assert(countWarnings(validate(many('doomfire-warlocks', 2, 4), 1999)).length > 0);
  assert.equal(countWarnings(validate(many('reaper-bolt-throwers', 2), 1999)).length, 0);
  assert(countWarnings(validate(many('reaper-bolt-throwers', 3), 1999)).length > 0);
  for (const id of ['bloodwrack-shrines', 'bloodwrack-medusas', 'war-hydra', 'kharibdyss', 'merwyrms']) assert.equal(countWarnings(validate(many(id, 3), 1000)).length, 0, id);
  assert.deepEqual(overlay.composition.mercenaries, [{ army: 'orc-and-goblin-tribes', units: ['badland-ogre-bulls'] }]);
  assert(read('public/owb/orc-and-goblin-tribes.json') && JSON.stringify(read('public/owb/orc-and-goblin-tribes.json')).includes('"badland-ogre-bulls"'));
});

test('Saved lists: every option slot of V1.5.2.2 keeps its place', () => {
  const before = read('scripts/tests/fixtures/de-renegade-v2-1.5.2.2-slots.json');
  const RENAMED = {
    'Lance': 'Lance (if appropriately mounted)',
    'Hand weapons, Additional hand weapon': 'Hand weapons, Additional hand weapons',
    'Ravager harpoon*, Hand weapons, Cavalry spears, Repeater crossbows': 'Ravager harpoon, Hand weapons, Cavalry spears, Repeater crossbows',
    'Cavalry spears, Halberd, Petrifying gaze': 'Cavalry spears, Halberd, Bloodwrack Stare',
    'Hand weapon, Halberd, Petrifying gaze': 'Hand weapon, Halberd, Bloodwrack Stare',
  };
  for (const [key, groups] of Object.entries(before)) {
    const [c, id] = key.split('/');
    const u = unit(id, c);
    assert(u, `${key} disappeared`);
    for (const [g, names] of Object.entries(groups)) {
      if (g === 'items' || g === 'armor') continue; // allowances are tested above; "4+" → "5+" is the armour value itself
      names.forEach((old, i) => {
        const now = u[g][i];
        const full = (now?.name_en ?? '') + ((now?.options ?? []).length ? ` > ${now.options.map((o) => o.name_en).join(' / ')}` : '');
        const want = old.replace(' [hidden]', '');
        assert.equal(full, RENAMED[want] ?? want, `${key} ${g}/${i}`);
      });
    }
  }
  // The struck "+1 Drilled" of the Black Guard: hidden, free, its slot intact.
  const bg = unit('black-guard-of-naggarond', 'special');
  assert.deepEqual([bg.options[0].name_en, bg.options[0].hidden, ow.entryPoints(bg, entry(bg.id, 'special', 5, ['options/0']))], ['Drilled', true, 75]);
});

test('Deleted (struck-through) text is nowhere in the catalogue, rules, items or notes', () => {
  const reference = read('public/renegade/de-renegade-v2-2026-12-reference.json');
  const struck = [];
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k === 'struckText') [v].flat().forEach((s) => struck.push(String(s))); else walk(v); } };
  walk(reference.blocks);
  assert(struck.length >= 19);
  const own = JSON.stringify([allowedUnits().map(([, u]) => u), overlay.rules, overlay.magicItemText, overlay.profiles, overlay.composition],
    // The base catalogue also carries translations (name_de, ...); the app only ever reads name_en.
    (k, v) => (/^name_(?!en$)/.test(k) ? undefined : v));
  const flatOwn = own.replace(/\s+/g, ' ');
  // Whole struck sentences; single struck words ("Loner", "0") are checked by name below and in the tables above.
  for (const s of struck.map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x.length > 24)) assert(!flatOwn.includes(JSON.stringify(s).slice(1, -1)), `struck text in the app: ${s}`);
  for (const gone of ['Power of Darkness', 'Loner', 'Dragged Along', 'Stony Stare', 'Petrifying', '&deg;', '&nbsp;']) assert(!own.includes(gone), gone);
});

test('Calculator: Bloodwrack Stare, pack Murderous, dread halberd and the Ward saves use the pack\'s text', () => {
  const details = ud.detailsMetPack(read('public/unit-details.json').units, overlay.profiles);
  const eq = (u) => ud.equipmentVoor(u, details, 'Dark Elves');
  const one = (id, c, count = 1, opts = []) => game([entry(id, c, count, opts)]).units[0];
  const fight = (a, d, extra = {}) => mh.berekenAanval(a, d, { soort: 'combat', modellen: a.count ?? 1, uitrusting: eq(a), ...extra }, rules);
  const step = (r, name) => r.groepen.find((g) => name.test(g.naam));
  const warriors = one('dark-elf-warriors', 'core', 20);

  const medusa = one('bloodwrack-medusas', 'rare');
  const shot = mh.berekenAanval(medusa, warriors, { soort: 'schieten', modellen: 1, uitrusting: eq(medusa) }, rules);
  const wound = (g) => g.stappen.find((s) => /wound/i.test(s.stap ?? s.naam ?? ''));
  assert.match(JSON.stringify(shot.groepen), /S2 vs I4 \(Initiative instead of Toughness\)/);
  assert(shot.meegerekend.some((m) => /No armour save/.test(m.effect)));
  const melee = fight(medusa, warriors);
  assert(step(melee, /Bloodwrack Stare.*additional/), JSON.stringify(melee.groepen.map((g) => g.naam)));
  assert(step(melee, /Halberd/));

  // On the Shrine only the Medusa charges furiously, hates and stares; the Shrinekeepers keep their spears.
  const shrine = one('bloodwrack-shrines', 'rare');
  const s = fight(shrine, warriors, { situaties: { charged: true, firstRound: true } });
  const names = s.groepen.map((g) => g.naam);
  assert(names.some((n) => /^Shrinekeeper · Cavalry spear/i.test(n)), names.join());
  assert(names.some((n) => /^Bloodwrack Medusa · Halberd/i.test(n)), names.join());
  assert(names.some((n) => /^Bloodwrack Medusa · Bloodwrack Stare/i.test(n)), names.join());
  const attacks = (re) => s.groepen.find((g) => re.test(g.naam)).aanvallen;
  assert.equal(attacks(/^Shrinekeeper/), '2'); // two crew, 1 attack each, no Furious Charge
  assert.equal(attacks(/^Bloodwrack Medusa · Halberd/), '4'); // 3 + Furious Charge
  assert.match(JSON.stringify(s.groepen.find((g) => /^Bloodwrack Medusa · Halberd/.test(g.naam))), /Hatred/);
  assert.doesNotMatch(JSON.stringify(s.groepen.find((g) => /^Shrinekeeper/.test(g.naam))), /Hatred/);

  // Murderous: two hand weapons (mundane) count now, in every round, with Armour Bane (1) on a natural 6.
  const witches = one('witch-elves', 'special', 10);
  const later = fight(witches, warriors, { situaties: { firstRound: false } });
  assert(later.meegerekend.some((m) => m.regel === 'Murderous' && /Armour Bane \(1\)/.test(m.effect)));
  const baseText = { ...rules, murderous: rulesBase.murderous, 'murderous-renegade': rulesBase['murderous-renegade'] };
  const official = mh.berekenAanval(witches, warriors, { soort: 'combat', modellen: 10, uitrusting: eq(witches), situaties: { firstRound: false } }, baseText);
  assert(!official.meegerekend.some((m) => m.regel === 'Murderous'));
  assert(later.wounds > official.wounds);

  // Dread halberd: AP -1, and -2 on the charge.
  const halberd = ws.unitWeapons(one('black-guard-of-naggarond', 'special', 10), rules).melee.find((w) => /Dread Halberd/i.test(w.name));
  assert.deepEqual([ws.effectiveMelee(3, halberd, false), ws.effectiveMelee(3, halberd, true)].map((e) => [e.s, e.ap]), [[4, -1], [4, -2]]);

  // Ward saves printed under a rule's own name.
  const ward = (id, c, count, soort) => {
    const a = soort === 'combat' ? warriors : one('repeater-crossbowmen', 'core', 20);
    return mh.berekenAanval(a, one(id, c, count), { soort, modellen: 20 }, rules).meegerekend.filter((m) => /Ward save after/.test(m.effect)).map((m) => m.regel);
  };
  assert.deepEqual(ward('sisters-of-slaughter', 'rare', 10, 'combat'), ['Dance of Death (5+ Ward save)']);
  assert.deepEqual(ward('sisters-of-slaughter', 'rare', 10, 'schieten'), ['Dance of Death (6+ Ward save)']);
  assert.deepEqual(ward('doomfire-warlocks', 'rare', 5, 'schieten'), ['Dark Runes (4+ Ward save)']);
  assert.deepEqual(ward('khainite-assassin', 'characters', 1, 'combat'), ['Feint (6+ Ward save)']);
  assert.deepEqual(ward('cauldron-of-blood', 'rare', 1, 'combat'), ['Altar of Khaine (5+ Ward save)']);

  // "*": the Dreadlord hates everybody and strikes first; his Black Dragon does neither.
  const d = unit('dark-elf-dreadlord');
  const lord = one(d.id, 'characters', 1, [optKey(d, 'mounts', 'Black Dragon')]);
  const l = fight(lord, warriors, { situaties: { firstRound: true } });
  const dragon = l.groepen.find((g) => /^Black Dragon/.test(g.naam)), rider = l.groepen.find((g) => /^Dark Elf Dreadlord/.test(g.naam));
  assert.match(JSON.stringify(rider), /Hatred/);
  assert.doesNotMatch(JSON.stringify(dragon), /Hatred/);
});

test('A special rule with a comma inside its brackets stays one rule in the game and in the search', () => {
  assert(game([entry('cold-one-knights', 'special', 5)]).units[0].specialRules.includes('Armour Bane (1, Cold One only)'));
  assert(game([entry('bloodwrack-shrines', 'rare')]).units[0].specialRules.includes('Hatred (all enemies, Bloodwrack Medusa only)'));
});

test('Correction generator is idempotent; input catalogues/rules stay untouched', async () => {
  const { correctDarkElvesV2 } = await import('../patch-dark-elves-v2-2026-12.mjs');
  assert.deepEqual(correctDarkElvesV2(structuredClone(overlay)), overlay);
  assert.throws(() => correctDarkElvesV2({ ...structuredClone(overlay), id: 'vc-renegade-v2' }), /another pack/);
  assert.deepEqual(base, read('public/owb/dark-elves.json'));
  assert.deepEqual(rulesBase, read('public/rules.json').rules);
  assert.deepEqual(statsBase, read('public/owb/rules-index.json'));
  assert.equal(base.characters[0].mounts.find((m) => m.name_en === 'Cold One Chariot').points, 125);
  assert.equal(ow.toggleOption({ options: [{ name_en: 'A' }, { name_en: 'B' }] }, { opts: ['options/0'] }, 'options/1').length, 2);
});

test('A real compiler rerun retains the reviewed corrections (isolated copy)', () => {
  const tempRoot = path.resolve(os.tmpdir());
  const scratch = fs.mkdtempSync(path.join(tempRoot, 'tow-de-v2-test-'));
  try {
    for (const file of [
      'scripts/compile-renegade-v2.mjs', 'scripts/renegade-edition.mjs', 'scripts/patch-dark-elves-v2-2026-12.mjs', 'scripts/patch-dark-elves-v2.mjs',
      'scripts/patch-vampire-counts-v2.mjs',
      'public/rules.json', 'public/owb/magic-items.json', 'public/owb/magic-item-text.json', 'public/owb/dark-elves.json', 'public/owb/high-elf-realms.json',
      'public/renegade/de-renegade-v2-2026-12.json', 'public/renegade/de-renegade-v2-2026-12-reference.json',
    ]) {
      const dest = path.join(scratch, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(root, file), dest);
    }
    execFileSync(process.execPath, [path.join(scratch, 'scripts/compile-renegade-v2.mjs'), 'de'], { env: { ...process.env, RENEGADE_EDITION: '2026-12' }, timeout: 30000, stdio: 'pipe', windowsHide: true });
    const rebuilt = JSON.parse(fs.readFileSync(path.join(scratch, 'public/renegade/de-renegade-v2-2026-12.json'), 'utf8'));
    const rebuiltCat = ov.catalogueFor(base, rebuilt.id, rebuilt);
    const shades = rebuiltCat.special.find((u) => u.id === 'dark-elf-shades');
    assert.equal(ow.entryPoints(shades, entry(shades.id, 'special', 5)), 75);
    assert.equal(shades.options.find((o) => o.name_en === 'Feigned Flight').unitLimit.max, 1);
    assert.equal(rebuilt.composition.units['witch-elves'].byCategory.core.requiresUnitIds[0], 'death-hag');
    assert.equal(rebuiltCat.characters[0].mounts.find((m) => m.name_en === 'Cold One Chariot').points, 115);
    assert.match(ov.applyOverlayRules(rulesBase, rebuilt)['murderous-renegade'].bodyIndex, /When engaged/);
    assert(rebuiltCat.rare.some((u) => u.id === 'merwyrms'));
    assert.equal(rebuilt.profiles['sisters of slaughter'].replaceStats, true);
    assert.deepEqual(rebuilt, overlay); // the compiler reproduces the shipped file exactly
    // A NEW document version must fail loudly instead of being read with the old block ids.
    const ref = path.join(scratch, 'public/renegade/de-renegade-v2-2026-12-reference.json');
    fs.writeFileSync(ref, fs.readFileSync(ref, 'utf8').replace('1.5.3.2.1', '1.5.4'));
    assert.throws(() => execFileSync(process.execPath, [path.join(scratch, 'scripts/compile-renegade-v2.mjs'), 'de'], { env: { ...process.env, RENEGADE_EDITION: '2026-12' }, timeout: 30000, stdio: 'pipe', windowsHide: true }), /Re-review/);
  } finally {
    // Only the exact temporary directory created by this test, never the workspace or temp root.
    assert.equal(path.dirname(path.resolve(scratch)), tempRoot);
    assert(path.basename(scratch).startsWith('tow-de-v2-test-'));
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('Two editions side by side: V2 stays what it was, December 2026 is its own choice', () => {
  const am = require(path.join(root, 'src/lib/armies.ts'));
  const nr = require(path.join(root, 'src/lib/newRecruitParser.ts'));
  const old = read('public/renegade/de-renegade-v2.json');
  assert.equal(old.packVersion, '1.5.2.2');
  assert.equal(overlay.packVersion, '1.5.3.2.1');
  assert.deepEqual(ov.overlayCompsFor('dark-elves'), ['de-renegade-v2', 'de-renegade-v2-2026-12']);
  assert.equal(am.compName('de-renegade-v2', 'dark-elves'), 'Renegade V2');
  assert.equal(am.compName('de-renegade-v2-2026-12', 'dark-elves'), 'Renegade V2 (Dec 2026)');
  assert.equal(overlay.label, 'Renegade V2 (Dec 2026)');
  assert(ov.isRenegadePack('de-renegade-v2') && ov.isRenegadePack('de-renegade-v2-2026-12') && !ov.isRenegadePack('de-renegade'));
  assert.equal(ov.inferOverlayId('Renegade V2', 'Dark Elves'), 'de-renegade-v2');
  assert.equal(ov.inferOverlayId('Renegade V2 (Dec 2026)', 'Dark Elves'), 'de-renegade-v2-2026-12');
  assert.equal(ov.inferOverlayId('Renegade V2 (Dec 2026)', 'Skaven'), undefined === ov.inferOverlayId('Renegade V2', 'Skaven') ? undefined : 'sk-renegade-v2');
  const armies = [{ slug: 'dark-elves', name: 'Dark Elves' }];
  const comps = { 'dark-elves': ['dark-elves', 'de-renegade', ...ov.overlayCompsFor('dark-elves')] };
  const header = (composition) => nr.resolveNewRecruitHeader({ faction: 'Dark Elves', composition, ruleText: '' }, armies, comps).composition;
  assert.equal(header('Renegades v2.0'), 'de-renegade-v2');
  assert.equal(header('Renegade V2 (Dec 2026)'), 'de-renegade-v2-2026-12');
  // The same saved choices, switched in List settings: old price in V2, new price in the December edition.
  const both = [old, overlay].map((o) => {
    const c = ov.catalogueFor(base, o.id, o);
    return ow.entryPoints(c.core.find((u) => u.id === 'dark-elf-warriors'), entry('dark-elf-warriors', 'core', 10));
  });
  assert.deepEqual(both, [80, 70]);
});
