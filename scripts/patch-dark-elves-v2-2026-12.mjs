// Reviewed data set for Dark Elves Renegades, FINAL V1.5.3.2.1 (Google Doc
// 1bBIh_5iF_xPgQOMYukj0gz_Q5OaLf7I5NpWYoYnoQtQ), reviewed field by field on 25-12-2026.
// SHA256 of the .docx export: df9ae3786392f4e005bd650d91f34cd80cdd8ced5e4b07ba6ef37c7e124f53f2
// SHA256 of the .html export: 9e39f14205b9661b93f143786603c0460b689c7e2d01c16ef47aecf265755b97
//
// WHY THIS IS AUTHORITATIVE (new in 1.5.3.2.1). The generic compiler only ADDS what it recognises: a price
// it cannot place keeps the old value with a warning, and existing rule prose is never replaced. For a
// version jump that leaves stale 1.5.2.2 values behind without anyone noticing. So this script rebuilds
// every part of the overlay it owns: units, profiles, rules, items, lore, composition and added units.
//
// WHERE THE TEXT COMES FROM. Every sentence is read from the imported reference by block id, never typed
// here, and struck-through text is already excluded there. Every price and statline goes through `price()`
// and `rows()`, which throw when the document says something else. The block ids belong to exactly this
// version; the guards below make a new import fail loudly instead of quietly pointing at another paragraph.
//
// SAVED LISTS store options by index ("command/0", "mounts/4"): existing slots are patched in place, a
// removed option is hidden, and new options go at the end.
//
// Only this overlay changes; OWB/Legacy and the other Renegade packs remain source data.
// Reapplied after compilation so a future import cannot silently undo these decisions (idempotent).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VERSION = '1.5.3.2.1';
const read = (name) => JSON.parse(readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8'));
// "( All Enemies)": the Google Doc splits that text over two runs, the PDF prints no space.
const tidy = (value) => String(value ?? '').replace(/\s+/g, ' ').replace(/\( /g, '(').trim();
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

export function correctDarkElvesV2(overlay) {
  if (overlay.id !== 'de-renegade-v2-2026-12') throw new Error('Dark Elves correction called for another pack');
  const reference = read('renegade/de-renegade-v2-2026-12-reference.json');
  if (tidy(reference.version).replace(/^V/i, '') !== VERSION) {
    throw new Error(`Re-review the Dark Elves data against the new document (reference ${reference.version}, reviewed ${VERSION})`);
  }
  const base = read('owb/dark-elves.json');
  const baseRules = read('rules.json').rules;
  const baseUnits = Object.values(base).filter(Array.isArray).flat();
  const unit = (id) => {
    const found = baseUnits.find((u) => u.id === id);
    if (!found) throw new Error(`Missing source unit ${id}`);
    return found;
  };

  // ── the document ──
  const blocks = new Map(reference.blocks.map((b) => [b.id, b]));
  const block = (id) => {
    const b = blocks.get(id);
    if (!b) throw new Error(`Missing reference block ${id}`);
    return b;
  };
  /** The full text of a block: paragraph, list items or table cells, struck text excluded. */
  const textOf = (id) => {
    const b = block(id);
    return tidy(b.type === 'table' ? b.rows.flat().map((c) => c.text).join(' ')
      : b.type === 'list' ? b.items.map((i) => i.text).join(' ') : b.text);
  };
  const items = (id) => {
    const b = block(id);
    if (b.type !== 'list') throw new Error(`${id} is not a list`);
    return b.items.map((i) => tidy(i.text));
  };
  /** Paragraph(s) under a heading; the heading is checked so an id can never point at another rule. */
  const under = (headingId, heading, ...ids) => {
    if (textOf(headingId).toLowerCase() !== heading.toLowerCase()) throw new Error(`${headingId}: expected heading "${heading}", found "${textOf(headingId)}"`);
    return ids.map(textOf);
  };
  /** Text of a block without its label ("Special Rules: …" → "…"). */
  const after = (id, label) => {
    const value = textOf(id);
    if (!value.toLowerCase().startsWith(label.toLowerCase())) throw new Error(`${id}: expected "${label}", found "${value.slice(0, 60)}"`);
    return tidy(value.slice(label.length));
  };
  const rulesLine = (id, more = '') => tidy(`${after(id, 'Special Rules:')} ${more}`).replace(/\s*[.,]$/, '');
  /** From "Notes:" to the end of a block. */
  const notesIn = (id) => {
    const value = textOf(id);
    const at = value.indexOf('Notes:');
    if (at < 0) throw new Error(`${id}: no Notes`);
    return value.slice(at);
  };
  const need = (id, expected) => {
    if (!textOf(id).includes(expected)) throw new Error(`${id}: the document does not say "${expected}" (found "${textOf(id).slice(0, 240)}")`);
    return expected;
  };
  /** The price the document prints behind `label` in this block ("+3 points", "Free", "40 points"). */
  const price = (id, label) => {
    const b = block(id);
    const lines = b.type === 'list' ? items(id) : [textOf(id)];
    const tail = (line) => line.slice(line.toLowerCase().indexOf(label.toLowerCase()) + label.length);
    let hits = lines.filter((line) => line.toLowerCase().includes(label.toLowerCase()));
    // "Cold One +18 points" next to "Cold One Chariot See page 16": the price directly behind the name wins.
    if (hits.length > 1) hits = hits.filter((line) => line.toLowerCase().startsWith(label.toLowerCase()) && new RegExp('^ [+]?[0-9]+ points?').test(tail(line)));
    if (hits.length !== 1) throw new Error(`${id}: "${label}" matches ${hits.length} lines`);
    const rest = tail(hits[0]);
    if (/^\s*Free$/i.test(rest)) return { points: 0 };
    const m = rest.match(/^[^+\d]*\+?(\d+) points?(?: per (model|unit))?$/i);
    if (!m) throw new Error(`${id}: no price behind "${label}" in "${hits[0]}"`);
    return { points: Number(m[1]), ...(m[2] ? { perModel: m[2].toLowerCase() === 'model' } : {}) };
  };
  /** Magic-item allowance as printed: "… up to a total of 50 points" / "… worth up to 50 points". */
  const allowance = (id, start) => {
    const line = items(id).filter((x) => x.toLowerCase().startsWith(start.toLowerCase()));
    if (line.length !== 1) throw new Error(`${id}: "${start}" matches ${line.length} lines`);
    const m = line[0].match(/up to(?: a total of)? (\d+) points$/i);
    if (!m) throw new Error(`${id}: no allowance in "${line[0]}"`);
    return Number(m[1]);
  };

  // ── statlines ──
  const COLS = ['M', 'WS', 'BS', 'S', 'T', 'W', 'I', 'A', 'Ld'];
  /** [name, "M WS BS S T W I A Ld", points as printed]; the exact sequence must be in the table. */
  const rows = (id, ...wanted) => wanted.map(([Name, stats, points, printed = Name]) => {
    const cells = stats.split(' ');
    if (cells.length !== 9) throw new Error(`${id}/${Name}: ${cells.length} characteristics`);
    need(id, `${printed} ${stats}${points ? ` ${points}` : ''}`);
    return { Name, ...Object.fromEntries(COLS.map((k, i) => [k, cells[i]])) };
  });

  // ── overlay skeleton ──
  overlay.packVersion = VERSION;
  overlay.status = 'stable';
  overlay.units = {};
  overlay.profiles = {};
  overlay.rules = {};
  overlay.magicItemText = {};
  overlay.addedUnits = {};
  overlay.notes = [];

  const setUnit = (id, values) => {
    const u = unit(id);
    const target = overlay.units[id] ??= {};
    if (values.points != null && values.points !== u.points) target._was = u.points;
    Object.assign(target, values);
    return target;
  };
  /** Patch an existing slot (throws when the catalogue does not have it). */
  const option = (id, group, name, changes) => {
    const flat = (list) => (list ?? []).flatMap((o) => [o, ...flat(o.options)]);
    if (!flat(unit(id)[group]).some((o) => sameName(o.name_en, name))) throw new Error(`Missing source option ${id}/${group}/${name}`);
    (setUnit(id, {}).options ??= []).push({ group, action: 'patch', name_en: name, ...changes });
  };
  /** Append a new option behind the existing slots. */
  const extra = (id, group, name, changes) => {
    if ((unit(id)[group] ?? []).some((o) => sameName(o.name_en, name))) throw new Error(`${id}/${group}/${name} already exists`);
    (setUnit(id, {}).options ??= []).push({ group, action: 'upsert', name_en: name, ...changes });
  };
  const CHAMPION_ITEMS = ['weapon', 'armor', 'talisman', 'enchanted-item'];
  const championItems = (maxPoints) => ({ option: { magic: { types: CHAMPION_ITEMS, maxPoints, multipleItems: true } } });
  const flat = ({ points }) => ({ points });
  const command = (id, block3, champion, printedChampion, budget) => {
    option(id, 'command', champion, {
      ...flat(price(block3, `Upgrade one model to a ${printedChampion} (champion)`)),
      ...(sameName(champion, `${printedChampion} (champion)`) ? {} : { renameTo: `${printedChampion} (champion)` }),
      ...(budget ? championItems(budget) : {}),
    });
    option(id, 'command', 'Standard bearer', flat(price(block3, 'Upgrade one model to a standard bearer')));
    option(id, 'command', 'Musician', flat(price(block3, 'Upgrade one model to a musician')));
  };
  const standard = (id, blockId, more = {}) => {
    const maxPoints = allowance(blockId, 'Purchase a magic standard');
    const patch = overlay.units[id].options.find((p) => p.group === 'command' && p.name_en === 'Standard bearer');
    patch.option = { ...more.option, magic: { types: ['banner'], maxPoints, ...(more.unitLimit ? { unitLimit: more.unitLimit } : {}) } };
  };
  const perThousand = (group) => ({ group, max: 1, perPoints: 1000 });
  /** An upgrade under "0-1 unit per 1,000 points may:". */
  const limited = (group, note) => ({ option: { notes: { name_en: note }, unitLimit: perThousand(group) } });

  // ════════ CHARACTERS ════════
  const bsbPoints = Number(need('b0130', 'Battle Standard Bearer for +25 points').match(/\+(\d+)/)[1]);
  need('b0130', 'A single Dark Elf Master or Death Hag');
  need('b0130', 'a single magic standard with no points limit');
  // maxPoints 0 is the catalogue's own way of saying "no points limit" (OWB data, unchanged).
  const bsb = { points: bsbPoints, option: { magic: { types: ['banner'], maxPoints: 0 }, unitLimit: { group: 'de-v2-battle-standard-bearer', max: 1 } } };

  // Nobles (b0223-b0237)
  const nobleRules = rulesLine('b0236');
  const nobleStats = rows('b0223',
    ['Dark Elf Dreadlord', '5 7 7 4 3 3 6 4 10', '130'],
    ['Dark Elf Master', '5 6 6 4 3 2 5 3 9', '70']);
  const mountPrice = (id, name) => flat(price(id, name));
  const chariotPoints = 115;
  const manticore = Number(need('b0530', '4 - +120').match(/\+(\d+)/)[1]);
  const dragon = Number(need('b0513', '6 - +280').match(/\+(\d+)/)[1]);
  const tail = price('b0537', 'venomous tail (see below)').points;
  for (const [id, points] of [['dark-elf-dreadlord', 130], ['dark-elf-master', 70]]) {
    setUnit(id, { points, specialRules: nobleRules });
    option(id, 'equipment', 'Additional hand weapon', flat(price('b0230', 'Additional hand weapon')));
    option(id, 'equipment', 'Great weapon', flat(price('b0230', 'Great weapon')));
    option(id, 'equipment', 'Halberd', flat(price('b0230', 'Halberd')));
    option(id, 'equipment', 'Lance', { ...flat(price('b0230', 'Lance (if appropriately mounted)')), renameTo: 'Lance (if appropriately mounted)' });
    option(id, 'armor', 'Heavy armour', flat(price('b0234', 'Heavy armour')));
    option(id, 'armor', 'Full plate armour', flat(price('b0234', 'Full plate armour')));
    option(id, 'options', 'Shield', flat(price('b0233', 'May take a shield')));
    // "May take one of the following": one missile choice, next to the shield and the cloak.
    for (const name of ['Repeater crossbow', 'Repeater handbow', 'Brace of Repeater handbows']) {
      option(id, 'options', name, { ...flat(price('b0232', name)), option: { exclusiveGroup: 'noble-missile-weapon' } });
    }
    option(id, 'options', 'Sea Dragon Cloak', flat(price('b0235', 'May have the Sea Dragon Cloak special rule')));
    option(id, 'mounts', 'Dark Steed', mountPrice('b0299', 'Dark Steed'));
    option(id, 'mounts', 'Cold One {dark elves}', mountPrice('b0299', 'Cold One'));
    option(id, 'mounts', 'Dark Pegasus', mountPrice('b0299', 'Dark Pegasus'));
    option(id, 'mounts', 'Cold One Chariot', { points: chariotPoints });
  }
  need('b0299', 'Black Dragon (Dreadlord only)');
  need('b0299', 'Manticore See page 19');
  option('dark-elf-dreadlord', 'mounts', 'Black Dragon', { points: dragon });
  option('dark-elf-dreadlord', 'mounts', 'Manticore {renegade}', { points: manticore });
  option('dark-elf-dreadlord', 'mounts', 'Venomous tail', { points: tail });
  extra('dark-elf-master', 'mounts', 'Manticore {renegade}', {
    points: manticore, option: { options: [{ name_en: 'Venomous tail', points: tail }] },
  });
  if (allowance('b0235', 'A Dreadlord may purchase magic items') !== 100 || allowance('b0235', 'A Master may purchase magic items') !== 50) throw new Error('Noble item allowance');
  option('dark-elf-master', 'command', 'Battle Standard Bearer', bsb);

  // Sorceresses (b0239-b0251)
  const sorceressStats = rows('b0239',
    ['Supreme Sorceress', '5 4 4 3 3 3 5 2 8', '155'],
    ['Sorceress', '5 4 4 3 3 2 4 1 8', '80']);
  need('b0244', 'A Supreme Sorceress is a Level 3 Wizard. A Sorceress is a Level 1 Wizard.');
  if (items('b0245').join() !== 'Battle Magic,Daemonology,Dark Magic,Elementalism,Illusion') throw new Error('Sorceress lores');
  for (const [id, points] of [['supreme-sorceress', 155], ['sorceress', 80]]) {
    setUnit(id, { points, specialRules: rulesLine('b0251') });
    for (const lore of ['battle-magic', 'daemonology', 'dark-magic', 'elementalism', 'illusion']) if (!unit(id).lores.includes(lore)) throw new Error(`${id}: lore ${lore}`);
    option(id, 'mounts', 'Dark Steed', mountPrice('b0301', 'Dark Steed'));
    option(id, 'mounts', 'Cold One {dark elves}', mountPrice('b0301', 'Cold One'));
    option(id, 'mounts', 'Dark Pegasus', mountPrice('b0301', 'Dark Pegasus'));
  }
  option('supreme-sorceress', 'options', 'Level 4 Wizard', flat(price('b0248', 'Be a Level 4 Wizard')));
  option('sorceress', 'options', 'Level 2 Wizard', flat(price('b0250', 'Be a Level 2 Wizard')));
  need('b0301', 'Black Dragon (Supreme Sorceress only)');
  option('supreme-sorceress', 'mounts', 'Black Dragon', { points: dragon });
  if (allowance('b0248', 'Purchase magic items') !== 100 || allowance('b0250', 'Purchase magic items') !== 50) throw new Error('Sorceress item allowance');

  // High Beastmaster (b0253-b0263)
  const beastmasterStats = rows('b0253', ['High Beastmaster', '- 7 7 4 3 3 5 3 9', '75']);
  const scourgerunnerPoints = 85;
  setUnit('high-beastmaster', { points: 75, minimum: 1, maximum: 1, specialRules: rulesLine('b0262') });
  option('high-beastmaster', 'equipment', 'Hand weapon, Whip, Cavalry spear', flat(price('b0259', 'May take a cavalry spear')));
  option('high-beastmaster', 'armor', 'Heavy armour', flat(price('b0259', 'May replace light armour with heavy armour')));
  option('high-beastmaster', 'options', 'Repeater crossbow', flat(price('b0259', 'May take a repeater crossbow')));
  option('high-beastmaster', 'options', 'Shield', flat(price('b0259', 'May take a shield')));
  option('high-beastmaster', 'options', 'Sea Dragon Cloak', flat(price('b0261', 'May have the Sea Dragon Cloak special rule')));
  option('high-beastmaster', 'mounts', 'Scourgerunner Chariot', { points: scourgerunnerPoints });
  option('high-beastmaster', 'mounts', 'Manticore {renegade}', { points: manticore });
  option('high-beastmaster', 'mounts', 'Venomous tail', { points: tail });
  if (allowance('b0261', 'May purchase magic items') !== 75) throw new Error('High Beastmaster item allowance');

  // Death Hag (b0267-b0274)
  const hagStats = rows('b0267', ['Death Hag', '5 6 6 4 3 2 7 3 8', '70']);
  const CAULDRON_GROUP = 'de-v2-cauldron';
  const cauldronPoints = 150;
  setUnit('death-hag', { points: 70, minimum: 1, maximum: 1, specialRules: rulesLine('b0271') });
  extra('death-hag', 'command', 'General', { points: 0 });
  extra('death-hag', 'command', 'Battle Standard Bearer', structuredClone(bsb));
  option('death-hag', 'mounts', 'Cauldron of Blood {renegade}', {
    points: cauldronPoints,
    option: { notes: { name_en: items('b0111')[2] }, unitLimit: perThousand(CAULDRON_GROUP) },
  });
  if (allowance('b0270', 'May purchase magic items') !== 75) throw new Error('Death Hag item allowance');
  const gifts = [['Cry of War', 15], ['Rune of Khaine', 10], ['Witchbrew', 20]];
  const poisons = [['Black Lotus', 5], ['Dark Venom', 15], ['Manbane', 15]];
  const itemBase = read('owb/magic-items.json');
  const itemPatch = (listId, blockId, wanted) => wanted.map(([name, points]) => {
    const found = itemBase[listId].find((i) => sameName(i.name_en, name));
    if (!found || price(blockId, name).points !== points) throw new Error(`${listId}/${name}`);
    return { name: found.name, name_en: found.name_en, points, type: found.type };
  });

  // Khainite Assassin (b0276-b0287)
  const assassinStats = rows('b0276', ['Khainite Assassin', '5 8 7 4 3 2 7 3 8', '80']);
  setUnit('khainite-assassin', { points: 80, minimum: 1, maximum: 1, specialRules: rulesLine('b0287') });
  option('khainite-assassin', 'equipment', 'Hand weapon, Throwing weapons, Additional hand weapon', flat(price('b0283', 'Additional hand weapon')));
  option('khainite-assassin', 'equipment', 'Hand weapon, Throwing weapons, Repeater handbow', flat(price('b0283', 'Repeater handbow')));
  if (allowance('b0286', 'May purchase magic items') !== 50) throw new Error('Assassin item allowance');

  // ════════ CORE ════════
  const CITY = 'de-v2-city-guard-upgrades';
  // One datasheet ("Dark Elf City Guard") covers both units, so its "0-1 unit per 1,000 points may:" is one counter.
  const oneInThousand = need('b0336', '0-1 unit per 1,000 points may:').replace(/ may:$/, '');
  const cityNote = `Dark Elf City Guard: ${oneInThousand}`;
  const cityStats = {
    warriors: rows('b0323', ['Dark Elf Warrior', '5 4 4 3 3 1 4 1 8', '7'], ['Lordling', '5 4 4 3 3 1 4 2 8', '+5']),
    crossbows: rows('b0323', ['Repeater Crossbowman', '5 4 4 3 3 1 4 1 8', '9'], ['Lordling', '5 4 5 3 3 1 4 1 8', '+5']),
  };
  const size = (id, minimum) => { if (after(id, 'Unit Size:') !== `${minimum}+`) throw new Error(`${id}: unit size`); return minimum; };
  for (const [id, points] of [['dark-elf-warriors', 7], ['repeater-crossbowmen', 9]]) {
    setUnit(id, { points, minimum: size('b0326', 5), specialRules: rulesLine('b0338') });
    command(id, 'b0331', 'Lordling (champion)', 'Lordling');
    standard(id, 'b0337', { unitLimit: perThousand(CITY), option: { notes: { name_en: `${cityNote} may purchase a magic standard worth up to 50 points` } } });
    option(id, 'options', 'Veteran', { ...price('b0337', 'Have the Veteran special rule'), ...limited(CITY, cityNote) });
  }
  option('dark-elf-warriors', 'equipment', 'Thrusting spears', price('b0333', 'Thrusting spears'));
  extra('dark-elf-warriors', 'options', 'Shieldwall', price('b0333', 'The Shieldwall special rule'));
  option('repeater-crossbowmen', 'options', 'Shields', price('b0335', 'Shields'));

  // Corsairs (b0340-b0352)
  const CORSAIR = 'de-v2-corsair-upgrades';
  const corsairStats = rows('b0340', ['Corsair', '5 4 4 3 3 1 4 1 8', '9'], ['Reaver', '5 4 5 3 3 1 4 2 8', '+7']);
  setUnit('black-ark-corsairs', { points: 9, minimum: size('b0343', 5), specialRules: rulesLine('b0352') });
  command('black-ark-corsairs', 'b0349', 'Reaver (champion)', 'Reaver', allowance('b0350', 'A Reaver may purchase magic items'));
  need('b0350', '0-1 unit per 1,000 points may:');
  standard('black-ark-corsairs', 'b0351', { unitLimit: perThousand(CORSAIR), option: { notes: { name_en: `${oneInThousand} may purchase a magic standard worth up to 50 points` } } });
  need('b0347', 'Additional hand weapons Free');
  need('b0347', 'Repeater handbows Free');
  option('black-ark-corsairs', 'equipment', 'Hand weapons, Additional hand weapon', { points: 0, renameTo: 'Hand weapons, Additional hand weapons' });
  option('black-ark-corsairs', 'equipment', 'Hand weapons, Repeater handbows', { points: 0 });
  extra('black-ark-corsairs', 'equipment', 'Hand weapons, Additional hand weapons, Repeater handbows', price('b0347', 'Additional hand weapons and repeater handbows'));
  extra('black-ark-corsairs', 'options', 'Veteran', { ...price('b0351', 'Have the Veteran special rule'), ...limited(CORSAIR, oneInThousand) });
  extra('black-ark-corsairs', 'options', 'Ambushers', { ...price('b0351', 'Have the Ambushers special rule'), ...limited(CORSAIR, oneInThousand) });
  extra('black-ark-corsairs', 'options', 'Skirmishers', {
    ...price('b0351', 'Replace the Open Order special rule with Skirmishers'),
    ...limited(CORSAIR, `${oneInThousand}: Replace the Open Order special rule with Skirmishers`),
  });

  // Dark Riders (b0433-b0442)
  const RIDERS = 'de-v2-dark-rider-upgrades';
  need('b0433', '30 x 60 mm 4+');
  const riderStats = rows('b0433', ['Dark Rider', '- 4 4 3 3 1 4 1 8', '15'], ['Herald', '- 4 4 3 3 1 4 2 8', '+6'], ['Dark Steed', '9 3 - 3 - - 4 1 -', '-']);
  setUnit('dark-riders', { points: 15, minimum: 4, specialRules: rulesLine('b0442') });
  command('dark-riders', 'b0439', 'Herald (champion)', 'Herald', allowance('b0440', 'A Herald may purchase magic items'));
  need('b0440', '0-1 unit per 1,000 points may:');
  option('dark-riders', 'equipment', 'Hand weapons, Cavalry spears, Repeater crossbows', price('b0437', 'Repeater crossbows'));
  option('dark-riders', 'options', 'Shields', price('b0437', 'Shields'));
  option('dark-riders', 'options', 'Fire & Flee', { ...price('b0441', 'Have the Fire & Flee special rule'), ...limited(RIDERS, oneInThousand) });
  option('dark-riders', 'options', 'Scouts', { ...price('b0441', 'Have the Scouts special rule'), ...limited(RIDERS, oneInThousand) });
  extra('dark-riders', 'options', 'Reserve Move', { ...price('b0441', 'Have the Reserve Move special rule'), ...limited(RIDERS, oneInThousand) });

  // ════════ SPECIAL ════════
  // Black Guard (b0354-b0365)
  const guardStats = rows('b0354', ['Black Guard', '5 5 4 3 3 1 5 1 9', '15'], ['Tower Master', '5 5 4 3 3 1 5 2 9', '+7']);
  setUnit('black-guard-of-naggarond', { points: 15, minimum: size('b0357', 5), specialRules: rulesLine('b0363') });
  command('black-guard-of-naggarond', 'b0361', 'Tower Master (champion)', 'Tower Master', allowance('b0362', 'A Tower Master may purchase magic items'));
  standard('black-guard-of-naggarond', 'b0361');
  // Drilled is now one of the unit's own special rules; the paid option is struck. The slot stays (hidden, free).
  need('b0363', 'Drilled');
  option('black-guard-of-naggarond', 'options', 'Drilled', { points: 0, option: { hidden: true } });

  // Executioners (b0367-b0377)
  const executionerStats = rows('b0367', ['Executioner', '5 5 4 4 3 1 5 1 9', '14'], ['Draich Master', '5 5 4 4 3 1 5 2 9', '+6']);
  setUnit('har-ganeth-executioners', { points: 14, minimum: size('b0370', 5), specialRules: rulesLine('b0376') });
  command('har-ganeth-executioners', 'b0374', 'Draich Master (champion)', 'Draich Master', allowance('b0375', 'A Draich Master may purchase magic items'));
  standard('har-ganeth-executioners', 'b0374');
  option('har-ganeth-executioners', 'options', 'Drilled', price('b0374', 'Have the Drilled special rule'));

  // Shades (b0378-b0388)
  const SHADES = 'de-v2-shades-upgrades';
  const shadeStats = rows('b0378', ['Shade', '5 5 5 3 3 1 5 1 8', '15'], ['Bloodshade', '5 5 6 3 3 1 5 1 8', '+6']);
  need('b0382', 'light armour');
  need('b0386', '0-1 unit per 1,000 points may:');
  setUnit('dark-elf-shades', { points: 15, minimum: size('b0381', 5), specialRules: rulesLine('b0388') });
  option('dark-elf-shades', 'command', 'Bloodshade (champion)', {
    ...flat(price('b0386', 'Any unit may upgrade one model to a Bloodshade (champion)')),
    ...championItems(allowance('b0386', 'A Bloodshade may purchase magic items')),
  });
  option('dark-elf-shades', 'equipment', 'Hand weapons, Repeater crossbows, Additional hand weapons', price('b0385', 'Additional hand weapons'));
  option('dark-elf-shades', 'equipment', 'Hand weapons, Repeater crossbows, Great weapons', price('b0385', 'Great weapons'));
  option('dark-elf-shades', 'armor', 'Light armour', { points: 0, option: { active: true } });
  for (const name of ['Ambushers', 'Chariot Runners', 'Veteran']) option('dark-elf-shades', 'options', name, { ...price('b0387', `Have the ${name} special rule`), ...limited(SHADES, oneInThousand) });
  extra('dark-elf-shades', 'options', 'Feigned Flight', { ...price('b0387', 'Have the Feigned Flight special rule'), ...limited(SHADES, oneInThousand) });

  // Witch Elves (b0390-h0005)
  const witchStats = rows('b0390', ['Witch Elf', '5 4 4 3 3 1 5 1 8', '11'], ['Hag', '5 4 4 3 3 1 5 2 8', '+6']);
  setUnit('witch-elves', { points: 11, minimum: size('b0393', 5), specialRules: rulesLine('h0005') });
  command('witch-elves', 'b0397', 'Hag (champion)', 'Hag', allowance('b0398', 'A Hag may purchase magic items'));
  standard('witch-elves', 'b0397');

  // Harpies (b0399-b0404)
  const harpyStats = rows('b0399', ['Harpy', '5 3 0 3 3 1 5 2 6', '11']);
  setUnit('harpies', { points: 11, minimum: size('b0402', 5), specialRules: rulesLine('b0404') });

  // Cold One Knights (b0422-b0432)
  const knightStats = rows('b0422', ['Cold One Knight', '- 5 4 4 4 1 5 1 9', '27'], ['Dread Knight', '- 5 4 4 4 1 5 2 9', '+7'], ['Cold One', '7 3 - 4 - - 2 2 -', '-']);
  setUnit('cold-one-knights', { points: 27, minimum: size('b0425', 3), specialRules: rulesLine('b0432') });
  command('cold-one-knights', 'b0430', 'Dread Knight (champion)', 'Dread Knight', allowance('b0431', 'A Dread Knight may purchase magic items'));
  standard('cold-one-knights', 'b0430');
  option('cold-one-knights', 'armor', 'Full plate armour', price('b0430', 'Replace heavy armour with full plate armour'));
  extra('cold-one-knights', 'options', 'Drilled', price('b0430', 'Have the Drilled special rule'));

  // Chariots (b0478-b0496)
  const scourgeStats = rows('b0478', ['Chariot', '- - - 4 4 4 - - -', String(scourgerunnerPoints)], ['Beastmaster Crew (x2)', '- 4 4 3 - - 4 1 8', '-'], ['Dark Steed (x2)', '9 3 - 3 - - 4 1 -', '-']);
  need('b0481', 'Unit Size: 1-3');
  setUnit('scourgerunner-chariots', { points: scourgerunnerPoints, minimum: 1, maximum: 3, specialRules: rulesLine('b0485') });
  option('scourgerunner-chariots', 'equipment', 'Ravager harpoon*, Hand weapons, Cavalry spears, Repeater crossbows', { renameTo: 'Ravager harpoon, Hand weapons, Cavalry spears, Repeater crossbows' });
  const coldChariotStats = rows('b0488', ['Chariot', '- - - 5 5 4 - - -', String(chariotPoints)], ['Knight Charioteer (x2)', '- 5 4 4 - - 5 1 9', '-'], ['Cold One (x2)', '7 3 - 4 - - 2 2 -', '-']);
  setUnit('cold-one-chariots', { points: chariotPoints, minimum: 1, maximum: 1, specialRules: rulesLine('b0495') });
  option('cold-one-chariots', 'armor', '4+', { renameTo: after('b0492', 'Armour Value:') });

  // ════════ RARE ════════
  // Sisters of Slaughter (b0406-b0420)
  const sisterStats = rows('b0406', ['Sister of Slaughter', '5 6 4 4 3 1 6 2 9', '15'], ['Handmaiden of Shards', '5 6 4 4 3 1 6 3 9', '+7']);
  setUnit('sisters-of-slaughter', { points: 15, minimum: size('b0409', 5), specialRules: rulesLine('h0006') });
  command('sisters-of-slaughter', 'b0413', 'Hag (champion)', 'Handmaiden of Shards', allowance('b0414', 'A Handmaiden of Shards may purchase magic items'));
  standard('sisters-of-slaughter', 'b0413');

  // Monsters and shrines
  const shrineStats = rows('b0498', ['Bloodwrack Shrine', '7 - - 5 5 5 - - -', '150'], ['Shrinekeeper (x2)', '- 4 4 3 - - 5 1 8', '-'], ['Bloodwrack Medusa', '- 5 5 4 - - 5 3 -', '-']);
  setUnit('bloodwrack-shrines', { points: 150, minimum: 1, maximum: 1, specialRules: rulesLine('b0505') });
  option('bloodwrack-shrines', 'equipment', unit('bloodwrack-shrines').equipment[0].name_en, { renameTo: 'Cavalry spears, Halberd, Bloodwrack Stare' });
  const medusaStats = rows('b0563', ['Bloodwrack Medusa', '7 5 5 4 4 4 5 3 7', '85']);
  need('b0567', 'Equipment: Hand weapon, Halberd, Bloodwrack Stare (see below) and light armour');
  setUnit('bloodwrack-medusas', { points: 85, minimum: 1, maximum: 1, specialRules: rulesLine('b0568') });
  option('bloodwrack-medusas', 'equipment', unit('bloodwrack-medusas').equipment[0].name_en, { renameTo: 'Hand weapon, Halberd, Bloodwrack Stare' });
  const HANDLERS = ['Beastmaster Handlers (x2)', '6 4 - 3 - - 4 1 8', '-'];
  const hydraStats = rows('b0546', ['War Hydra', '6 4 0 5 5 5 3 2 6', '175'], HANDLERS);
  setUnit('war-hydra', { points: 175, minimum: 1, maximum: 1, specialRules: rulesLine('b0553') });
  option('war-hydra', 'armor', '5+', { renameTo: after('b0550', 'Armour Value:') });
  // This pack is already scoped. Its own weapon must not look like a foreign faction on export.
  option('war-hydra', 'equipment', unit('war-hydra').equipment[0].name_en, {
    renameTo: unit('war-hydra').equipment[0].name_en.replace('Serrated maws {renegade}', 'Serrated maws'),
  });
  const kharibdyssStats = rows('b0574', ['Kharibdyss', '6 5 0 7 6 5 4 5 6', '165'], HANDLERS);
  setUnit('kharibdyss', { points: 165, minimum: 1, maximum: 1, specialRules: rulesLine('b0581') });
  option('kharibdyss', 'armor', '5+', { renameTo: after('b0578', 'Armour Value:') });
  const warlockStats = rows('b0444', ['Doomfire Warlock', '- 4 4 4 3 1 5 1 8', '22'], ['Master', '- 4 4 4 3 1 5 2 8', '+6'], ['Dark Steed', '9 3 - 3 - - 4 1 -', '-']);
  setUnit('doomfire-warlocks', { points: 22, minimum: size('b0447', 4), specialRules: rulesLine('b0452', textOf('b0453')) });
  option('doomfire-warlocks', 'command', 'Master (champion)', {
    ...flat(price('b0451', 'Any unit may upgrade one model to a Master (champion)')),
    ...championItems(allowance('b0451', 'A Master may purchase magic items')),
  });
  const reaperStats = rows('b0587', ['Reaper Bolt Thrower', '- - - - 6 2 - - -', '70'], ['Dark Elf Crew', '5 4 4 3 3 2 4 2 8', '-']);
  setUnit('reaper-bolt-throwers', { points: 70, minimum: 1, maximum: 1, specialRules: rulesLine('b0592') });

  // Cauldron of Blood (b0460-b0476). "Special Rules (Witch Elf Crew): …" uses the document's own
  // "(X only)" form (as in "Furious Charge (Bloodwrack Medusa only)"), because a unit has one rules line.
  const cauldronStats = rows('b0460', ['Cauldron of Blood', '5 - - 5 5 5 - - -', String(cauldronPoints)], ['Witch Elf Crew (x2)', '- 4 4 3 - - 5 1 8', '-']);
  const crewRules = after('b0468', 'Special Rules (Witch Elf Crew):').split(',').map((r) => `${r.trim()} (Witch Elf Crew only)`);
  const cauldronRules = `${rulesLine('b0467')}, ${crewRules.join(', ')}`;
  const cauldronArmour = after('b0464', 'Armour Value:');

  // ════════ COMPOSITION ════════
  const [charNobles, , charCauldron] = items('b0111');
  const [, coreWitches, coreGuard] = items('b0114');
  const [, specialMonster] = items('b0117');
  const [, rareCauldron, rareWarlocks, rareReapers] = items('b0120');
  // The document's own mark for mount-less rules: shown with the unit; the parser stops at the colon.
  const nobleMark = textOf('b0237');
  const conditional = (category, placement) => ({ category: 'rare', notes: '', byCategory: { [category]: { category, ...placement } } });
  overlay.composition = {
    includeOnly: true,
    units: {
      'dark-elf-dreadlord': { category: 'characters', notes: `${charNobles}: ${nobleMark}` },
      'dark-elf-master': { category: 'characters', notes: nobleMark },
      'supreme-sorceress': { category: 'characters', notes: charNobles },
      sorceress: { category: 'characters', notes: '' },
      'high-beastmaster': { category: 'characters', notes: textOf('b0263') },
      'death-hag': { category: 'characters', notes: '' },
      'khainite-assassin': { category: 'characters', notes: '' },
      'dark-elf-warriors': { category: 'core', notes: '' },
      'repeater-crossbowmen': { category: 'core', notes: '' },
      'black-ark-corsairs': { category: 'core', notes: '' },
      'dark-riders': { category: 'core', notes: '' },
      // Retain BOTH catalogue slots, with the condition on the promoted category only.
      'witch-elves': { category: 'special', notes: '', byCategory: {
        core: { category: 'core', requiresUnitIds: ['death-hag'], maxUnits: 1, limitGroup: 'de-v2-core-witches', notes: coreWitches },
      } },
      'black-guard-of-naggarond': { category: 'special', notes: '' },
      'cold-one-chariots': { category: 'special', notes: '' },
      'cold-one-knights': { category: 'special', notes: '' },
      'dark-elf-shades': { category: 'special', notes: '' },
      'har-ganeth-executioners': { category: 'special', notes: '' },
      harpies: { category: 'special', notes: '' },
      'scourgerunner-chariots': { category: 'special', notes: '' },
      'war-hydra': conditional('special', { requiresUnitIds: ['high-beastmaster'], maxUnits: 1, limitGroup: 'de-v2-special-monster', notes: specialMonster }),
      kharibdyss: conditional('special', { requiresUnitIds: ['high-beastmaster'], maxUnits: 1, limitGroup: 'de-v2-special-monster', notes: specialMonster }),
      'sisters-of-slaughter': { category: 'rare', notes: '' },
      'bloodwrack-shrines': { category: 'rare', notes: '' },
      'bloodwrack-medusas': { category: 'rare', notes: '' },
      'doomfire-warlocks': { category: 'rare', notes: rareWarlocks, maxUnits: 1, perPoints: 1000, limitGroup: 'de-v2-warlocks' },
      'reaper-bolt-throwers': { category: 'rare', notes: rareReapers, maxUnits: 2, perPoints: 1000, limitGroup: 'de-v2-reapers' },
    },
    mercenaries: [{ army: 'orc-and-goblin-tribes', units: ['badland-ogre-bulls'] }],
    sourceRules: {
      Characters: [textOf('b0110'), ...items('b0111')],
      Core: [textOf('b0113'), ...items('b0114')],
      Special: [textOf('b0116'), ...items('b0117')],
      Rare: [textOf('b0119'), ...items('b0120')],
      Mercenaries: [textOf('b0122'), ...items('b0123')],
      Allies: [textOf('b0125'), ...items('b0126')],
      'Dark Elves Allies': [textOf('b0128')],
      'Battle Standard Bearer': [textOf('b0130')],
    },
  };
  // The numbers in the structured limits above, checked against the sentences they come from.
  for (const [value, expected] of [
    [charNobles, '0-1 Dark Elf Dreadlord or Supreme Sorceress per 1,000 points'],
    [charCauldron, '0-1 Cauldron of Blood per 1,000 points (taken as a mount for a Death Hag)'],
    [coreWitches, 'If your army includes one or more Death Hags, 0-1 unit of Witch Elves may be taken as a Core choice'],
    [coreGuard, 'If your General is a Dark Elf Dreadlord, 0-1 unit of Black Guard of Naggarond may be taken as a Core choice'],
    [specialMonster, 'If your army includes a High Beastmaster, 0-1 War Hydra or Kharibdyss may be taken as a Special choice'],
    [rareCauldron, '0-1 Cauldron of Blood (including character mounts) per 1,000 points'],
    [rareWarlocks, '0-1 unit of Doomfire Warlocks per 1,000 points'],
    [rareReapers, '0-2 Reaper Bolt Throwers per 1,000 points'],
  ]) if (value !== expected) throw new Error(`Composition clause changed: "${value}"`);

  // ── units the synced catalogue does not have (in that category) ──
  const placed = (placement) => ({ armyComposition: { [overlay.id]: { ...placement, ...(placement.notes ? { notes: { name_en: placement.notes } } : {}) } } });
  // The same Black Guard, a second time as a Core choice: complete data, because added units are not patched.
  const guardPatch = overlay.units['black-guard-of-naggarond'];
  const guard = structuredClone(unit('black-guard-of-naggarond'));
  for (const p of guardPatch.options) {
    const target = guard[p.group].find((o) => sameName(o.name_en, p.name_en));
    Object.assign(target, p.option ?? {}, p.points != null ? { points: p.points } : {});
  }
  overlay.addedUnits.core = [{
    ...guard, points: guardPatch.points, minimum: guardPatch.minimum, specialRules: { name_en: guardPatch.specialRules }, notes: {},
    ...placed({ category: 'core', requiresGeneralIds: ['dark-elf-dreadlord'], maxUnits: 1, limitGroup: 'de-v2-core-black-guard', notes: coreGuard }),
  }];
  // Rare refers to page 45 of Arcane Journal: High Elf Realms for the Merwyrm. Reuse that catalogue's exact
  // datasheet, not its High Elf composition restriction (Lothern Sea Guard is NOT required here).
  need('b0120', 'Merwyrms (See page 45 of Arcane Journal: High Elf Realms)');
  const merwyrm = read('owb/high-elf-realms.json').rare.find((u) => u.id === 'merwyrms');
  if (!merwyrm) throw new Error('Missing referenced Merwyrm datasheet');
  overlay.addedUnits.rare = [
    { ...structuredClone(merwyrm), minimum: 1, maximum: 1, notes: {}, ...placed({ category: 'rare' }) },
    {
      name_en: 'Cauldron of Blood', id: 'cauldron-of-blood', points: cauldronPoints, minimum: 1, maximum: 1,
      command: [], options: [], mounts: [], notes: {},
      equipment: [{ name_en: 'Two hand weapons', points: 0, active: true }],
      armor: [{ name_en: cauldronArmour, points: 0, active: true }],
      specialRules: { name_en: cauldronRules },
      ...placed({ category: 'rare', maxUnits: 1, perPoints: 1000, limitGroup: CAULDRON_GROUP, notes: rareCauldron }),
    },
  ];

  // ════════ PROFILES (statlines, troop type, base, armour value, equipment per model) ════════
  // [printed words, rule they open]; longest first, so "serrated maws" never opens "Serrated Maw".
  const LINKS = [
    ['Repeater bolt thrower', 'Repeater Bolt Thrower (Profile)'], ['repeater crossbows', 'Repeater Crossbow'], ['writhing tentacles', 'Writhing Tentacles (Dark Elves)'],
    ['full plate armour', 'Full Plate Armour'], ['Bloodwrack Stare', 'Bloodwrack Stare'], ['Ravager harpoon', 'Ravager Harpoon'], ['cavalry spears', 'Cavalry Spear'],
    ['noxious breath', 'Noxious Breath'], ['Cavernous maw', 'Cavernous Maw'], ['serrated maws', 'Serrated Maws'], ['Wicked claws', 'Wicked Claws'],
    ['serrated maw', 'Serrated Maw'], ['heavy armour', 'Heavy Armour'], ['light armour', 'Light Armour'], ['fiery breath', 'Fiery Breath (Dark Elves)'],
    ['hand weapons', 'Hand Weapon'], ['hand weapon', 'Hand Weapon'], ['shields', 'Shield'], ['Halberd', 'Halberd'], ['lances', 'Lance'], ['whips', 'Whip'],
  ];
  const linksIn = (line) => {
    const found = [];
    for (const [text, rule] of LINKS) {
      const at = line.toLowerCase().indexOf(text.toLowerCase());
      if (at < 0 || found.some((f) => at < f.at + f.text.length && f.at < at + text.length)) continue;
      found.push({ at, text: line.slice(at, at + text.length), rule });
    }
    return found.sort((a, b) => a.at - b.at).map(({ text, rule }) => ({ text, rule }));
  };
  /** "Shrinekeepers: Cavalry spears" → { model: 'Shrinekeepers', line: 'Cavalry spears' }. */
  const perModel = (line) => {
    const m = line.match(/^([^:]+): (.+)$/);
    return m ? { model: m[1], line: m[2] } : { model: null, line };
  };
  const profile = (keys, stats, meta = {}) => {
    const { troop, baseSize, armour, equipment, rules, notes, weaponsPerModel } = meta;
    for (const key of [keys].flat()) overlay.profiles[key] = {
      stats: structuredClone(stats), replaceStats: true,
      ...(troop ? { troopType: troop } : {}),
      ...(baseSize ? { baseSize } : {}),
      ...(armour ? { armourValue: armour } : {}),
      ...(equipment ? { equipment: [...equipment], equipmentLinks: equipment.map(linksIn) } : {}),
      ...(weaponsPerModel ? { equipmentPerModel: equipment.map(perModel) } : {}),
      ...(rules ? { specialRules: [...rules] } : {}),
      ...(notes ? { notes: [...notes] } : {}),
    };
  };
  const troop = (id) => after(id, 'Troop Type:');
  const baseSize = (id) => after(id, 'Base Size:');
  const armour = (id) => after(id, 'Armour Value:');
  const equip = (id) => [after(id, 'Equipment:')];
  const list = (id) => items(id);
  const split = (value) => value.split(/,(?![^()]*\))/).map((r) => r.trim()).filter(Boolean);

  profile('dark elf dreadlord', [nobleStats[0]], { troop: troop('b0224'), baseSize: baseSize('b0225') });
  profile('dark elf master', [nobleStats[1]], { troop: troop('b0224'), baseSize: baseSize('b0225') });
  profile('supreme sorceress', [sorceressStats[0]], { troop: troop('b0240'), baseSize: baseSize('b0241') });
  profile('sorceress', [sorceressStats[1]], { troop: troop('b0240'), baseSize: baseSize('b0241') });
  profile('high beastmaster', beastmasterStats, { troop: troop('b0254'), baseSize: baseSize('b0255') });
  need('b0267', 'Regular infantry (character) 25 x 25 mm 1 Two hand weapons');
  profile('death hag', hagStats, { troop: 'Regular infantry (character)', baseSize: '25 x 25 mm' });
  profile('khainite assassin', assassinStats, { troop: troop('b0277'), baseSize: baseSize('b0278') });

  // Mounts (b0306-b0321, b0513-b0544)
  need('b0307', 'Light cavalry 30 x 60 mm 1 Hooves (counts as a hand weapon) Fast Cavalry, Swiftstride');
  profile('dark steed', rows('b0306', ['Dark Steed', '9 3 - 3 - - 4 1 -', '+14']), {
    troop: 'Light cavalry', baseSize: '30 x 60 mm', equipment: ['Hooves (counts as a hand weapon)'], rules: ['Fast Cavalry', 'Swiftstride'],
  });
  // The printed row reads "4 (+1) - 2 2 -": the characteristics after WS 3 are BS -, S 4, T (+1), W -, I 2, A 2.
  profile('cold one', rows('b0308', ['Cold One', '7 3 - 4 (+1) - 2 2 -', '+18']), {
    troop: troop('b0310'), baseSize: baseSize('b0311'), equipment: equip('b0312'), rules: split(rulesLine('b0313')), notes: [textOf('b0309')],
  });
  profile('dark pegasus', rows('b0315', ['Dark Pegasus', '8 3 - 4 - (+1) 4 3 -', '+35']), {
    troop: troop('b0317'), baseSize: baseSize('b0318'), equipment: equip('b0319'), rules: split(rulesLine('b0320')), notes: [textOf('b0316'), textOf('b0321')],
  });
  profile('black dragon', rows('b0513', ['Black Dragon', '6 6 - 7 (+3) (+6) 4 6 -', '+280']), {
    troop: troop('b0515'), baseSize: baseSize('b0516'), equipment: [`${after('b0518', 'Equipment:')} ${textOf('b0519')}`],
    rules: split(rulesLine('b0520')), notes: [textOf('b0514'), textOf('b0528')],
  });
  profile('manticore', rows('b0530', ['Manticore', '6 5 - 5 (+2) (+4) 5 4 -', '+120']), {
    troop: troop('b0532'), baseSize: baseSize('b0533'), equipment: equip('b0535'), rules: split(rulesLine('b0538')), notes: [textOf('b0531'), textOf('b0544')],
  });

  profile('dark elf warriors', cityStats.warriors, { troop: troop('b0324'), baseSize: baseSize('b0325') });
  profile('repeater crossbowmen', cityStats.crossbows, { troop: troop('b0324'), baseSize: baseSize('b0325') });
  profile('black ark corsairs', corsairStats, { troop: troop('b0341'), baseSize: baseSize('b0342') });
  profile('black guard of naggarond', guardStats, { troop: troop('b0355'), baseSize: baseSize('b0356') });
  profile('har ganeth executioners', executionerStats, { troop: troop('b0368'), baseSize: baseSize('b0369') });
  profile('dark elf shades', shadeStats, { troop: troop('b0379'), baseSize: baseSize('b0380'), equipment: equip('b0382') });
  profile('witch elves', witchStats, { troop: troop('b0391'), baseSize: baseSize('b0392') });
  profile('harpies', harpyStats, { troop: troop('b0400'), baseSize: baseSize('b0401'), equipment: equip('b0403') });
  profile('sisters of slaughter', sisterStats, { troop: troop('b0407'), baseSize: baseSize('b0408'), notes: [textOf('b0420')] });
  profile('cold one knights', knightStats, { troop: troop('b0423'), baseSize: baseSize('b0424'), equipment: list('b0427') });
  need('b0433', 'Light cavalry 30 x 60 mm');
  profile('dark riders', riderStats, { troop: 'Light cavalry', baseSize: '30 x 60 mm', equipment: list('b0434') });
  profile('doomfire warlocks', warlockStats, { troop: troop('b0445'), baseSize: baseSize('b0446'), equipment: list('b0449') });
  profile('cauldron of blood', cauldronStats, {
    troop: troop('b0461'), baseSize: baseSize('b0462'), armour: cauldronArmour, equipment: list('b0466'), rules: split(cauldronRules), notes: [textOf('b0476')],
  });
  profile(['scourgerunner chariots', 'scourgerunner chariot'], scourgeStats, {
    troop: troop('b0479'), baseSize: baseSize('b0480'), armour: armour('b0482'), equipment: list('b0484'), rules: split(rulesLine('b0485')), notes: [textOf('b0496')],
  });
  profile('cold one chariot', coldChariotStats, {
    troop: troop('b0489'), baseSize: baseSize('b0490'), armour: armour('b0492'), equipment: list('b0494'), rules: split(rulesLine('b0495')), notes: [textOf('b0496')],
  });
  profile(['bloodwrack shrines', 'bloodwrack shrine'], shrineStats, {
    troop: troop('b0499'), baseSize: baseSize('b0500'), armour: armour('b0502'), equipment: list('b0504'), rules: split(rulesLine('b0505')),
    // The official line gives this Medusa "Cavalry spear and petrifying gaze"; the loadout and the calculator need this one.
    weaponsPerModel: true,
  });
  // Statline only under the singular key: that name is also a ROW inside the Shrine, whose info button
  // would otherwise show the separate Medusa datasheet.
  profile('bloodwrack medusa', medusaStats);
  profile('bloodwrack medusas', medusaStats, { troop: troop('b0564'), baseSize: baseSize('b0565'), equipment: equip('b0567'), weaponsPerModel: true });
  profile('war hydra', hydraStats, { troop: troop('b0547'), baseSize: baseSize('b0548'), armour: armour('b0550'), equipment: list('b0552') });
  profile('kharibdyss', kharibdyssStats, { troop: troop('b0575'), baseSize: baseSize('b0576'), armour: armour('b0578'), equipment: list('b0580') });
  profile('reaper bolt thrower', reaperStats, { troop: troop('b0588'), baseSize: baseSize('b0589'), equipment: equip('b0591') });

  // ════════ RULES ════════
  /** `slugs`: every base record (alias, faction-tagged copy) this rule replaces for this pack; the first
   *  key is the canonical one. A name without a base record becomes a new pack rule. */
  const rule = (key, name_en, body, { slugs = [key], ...more } = {}) => {
    for (const slug of slugs) if (!baseRules[slug]) throw new Error(`Rule ${name_en}: base slug ${slug} is gone`);
    if (!slugs.length) overlay.rules[key] = { name_en, body: structuredClone(body), ...structuredClone(more), overrides: null };
    for (const slug of slugs) overlay.rules[slug] = { name_en, body: structuredClone(body), ...structuredClone(more), overrides: slug };
  };
  /** A weapon: its rule page plus every profile record that the loadout, the calculator and the sheets read. */
  const weapon = (name, [range, strength, ap, specialRules], notes, slugs, profileSlugs) => {
    const weaponProfile = { range, strength, ap, specialRules };
    const body = notes ? [notes] : [];
    for (const slug of slugs) overlay.rules[slug] = { name_en: name, overrides: slug, body, weaponProfile };
    for (const slug of profileSlugs) overlay.rules[slug] = { name_en: `${name} (Profile)`, overrides: slug, body: [...body], weaponProfile: { ...weaponProfile } };
  };

  rule('cleaving-blow', 'Cleaving Blow', under('b0134', 'Cleaving Blow', 'b0135', 'b0136'));
  rule('elven-reflexes', 'Elven Reflexes', under('b0137', 'Elven Reflexes', 'b0138'));
  rule('eternal-hatred', 'Eternal Hatred', under('b0139', 'Eternal Hatred', 'b0140', 'b0141'));
  rule('will-of-the-gods', 'Will of the Gods', under('b0142', 'Will of the Gods', 'b0143'), { slugs: [] });
  rule('hekartis-blessing', 'Hekarti’s Blessing', under('b0144', 'Hekarti’s Blessing', 'b0145'));
  rule('khainite', 'Khainite', under('b0146', 'Khainite', 'b0147'), { slugs: [] });
  rule('martial-prowess', 'Martial Prowess', [under('b0148', 'Martial Prowess', 'b0149', 'b0150').join(' ')]);
  rule('murderous', 'Murderous', under('b0151', 'Murderous', 'b0152', 'b0153'), { slugs: ['murderous', 'murderous-renegade'] });
  rule('sea-dragon-cloak', 'Sea Dragon Cloak', under('b0154', 'Sea Dragon Cloak', 'b0155'));

  rule('goad-beast', 'Goad Beast', under('b0264', 'Goad Beast', 'b0265'));
  rule('gifts-of-khaine', 'Gifts of Khaine', [...under('b0272', 'Gifts Of Khaine', 'b0273'), { lijst: items('b0274') }]);
  for (const [i, [name]] of gifts.entries()) rule(name.toLowerCase().replace(/ /g, '-'), name, [labelled(items('b0274')[i], name)]);
  rule('feint', 'Feint', under('b0288', 'Feint', 'b0289'), { slugs: [] });
  rule('hidden', 'Hidden', under('b0290', 'Hidden', 'b0291', 'b0292'), { slugs: [] });
  rule('hidden-dark-elves', 'Hidden', under('b0290', 'Hidden', 'b0291', 'b0292'));
  rule('forbidden-poisons', 'Forbidden Poisons', [...under('b0293', 'Forbidden Poisons', 'b0294'), { lijst: items('b0295') }]);
  for (const [i, [name]] of poisons.entries()) rule(name.toLowerCase().replace(/ /g, '-'), name, [labelled(items('b0295')[i], name)]);
  rule('dance-of-death', 'Dance of Death', under('b0415', 'Dance Of Death', 'b0416'));
  rule('first-to-the-fray', 'First to the Fray', under('b0417', 'First to the Fray', 'b0418'));
  rule('cursed-coven', 'Cursed Coven', [...under('b0454', 'Cursed Coven', 'b0455'), { lijst: items('b0456') }]);
  rule('dark-runes', 'Dark Runes', under('b0457', 'Dark Runes', 'b0458'));
  rule('altar-of-khaine', 'Altar of Khaine', under('b0469', 'Altar of Khaine', 'b0470'), { slugs: [] });
  rule('blessings-of-khaine', 'Blessings Of Khaine', [
    ...under('b0471', 'Blessings Of Khaine', 'b0472'), { lijst: items('b0473') }, textOf('b0474'), textOf('b0475'),
  ], { slugs: ['blessings-of-khaine', 'blessings-of-khaine-renegade'] });
  rule('aura-of-agony', 'Aura of Agony', under('b0506', 'Aura of Agony', 'b0507'), { slugs: [] });
  rule('avert-your-gaze', 'Avert Your Gaze!', under('b0508', 'Avert Your Gaze!', 'b0509'), { slugs: [] });
  if (textOf('b0570') !== textOf('b0509')) throw new Error('Avert Your Gaze! differs between Shrine and Medusa');
  rule('wilful-beast', 'Wilful Beast', under('b0539', 'Wilful Beast', 'b0540', 'b0541'));
  rule('if-one-head-is-severed-another-takes-its-place', textOf('b0554'), [textOf('b0555')], { slugs: [] });
  rule('abyssal-howl', 'Abyssal Howl', under('b0582', 'Abyssal Howl', 'b0583'));

  /** "Cry of War: Enemy units …" → "Enemy units …" for the page that already carries the name. */
  function labelled(value, name) {
    if (!value.startsWith(`${name}: `)) throw new Error(`Expected "${name}: …", found "${value.slice(0, 50)}"`);
    return value.slice(name.length + 2);
  }

  // Weapons. The printed row is checked cell by cell as one string.
  const printed = (id, expected, value) => { need(id, expected); return value; };
  weapon('Dread Halberd', printed('b0364', 'Dread halberd Combat S+1 -1 (-2) Armour Bane (1), Fight in Extra Rank, Requires Two Hands',
    ['Combat', 'S+1', '-1 (-2)', 'Armour Bane (1), Fight in Extra Rank, Requires Two Hands']), textOf('b0365'), ['dread-halberd'], ['dread-halberd-profile']);
  weapon('Har Ganeth Greatsword', printed('b0377', 'Har Ganeth Combat S+2 -2 Cleaving Blow, Requires Two Hands greatsword',
    ['Combat', 'S+2', '-2', 'Cleaving Blow, Requires Two Hands']), '', ['har-ganeth-greatsword'], ['har-ganeth-greatsword-profile']);
  weapon('Lash & Buckler', printed('b0419', 'Lash & buckler Combat S -1 Armour Bane (1), Fight in Extra Rank',
    ['Combat', 'S', '-1', 'Armour Bane (1), Fight in Extra Rank']), textOf('b0420'), ['lash-and-buckler'], ['lash-and-buckler-profile']);
  if (/Two Hands/.test(textOf('b0419'))) throw new Error('Lash & buckler: struck rule came back');
  weapon('Ravager Harpoon', printed('b0486', 'Ravager harpoon 24" 6 -3 Cumbersome, Move & Shoot, Multiple Wounds (D3)',
    ['24"', '6', '-3', 'Cumbersome, Move & Shoot, Multiple Wounds (D3)']), textOf('b0487'), ['ravager-harpoon'], ['ravager-harpoon-profile']);
  need('b0522', 'Wicked claws Combat S -2 -');
  need('b0542', 'Wicked claws Combat S -2 -');
  weapon('Wicked Claws', printed('b0557', 'Wicked claws Combat S -2 -', ['Combat', 'S', '-2', '-']), '', ['wicked-claws'], ['wicked-claws-profile']);
  weapon('Serrated Maw', printed('b0524', 'Serrated maw Combat S - Armour Bane (2), Multiple Wounds (2)',
    ['Combat', 'S', '-', 'Armour Bane (2), Multiple Wounds (2)']), textOf('b0525'), ['serrated-maw'], ['serrated-maw-profile']);
  // Noxious breath: identical to the base record (profile and Notes), so that record stays in place.
  need('b0526', 'Noxious breath N/A 4 N/A Breath Weapon');
  if (tidy(baseRules['noxious-breath']?.bodyIndex).replace(/^Breath Weapon /, '') !== textOf('b0527')) throw new Error('Noxious breath differs from the base rule: override it');
  weapon('Venomous Tail', printed('b0542', 'Venomous tail Combat S - Poisoned Attacks, Strike First',
    ['Combat', 'S', '-', 'Poisoned Attacks, Strike First']), textOf('b0543'), ['venomous-tail'], ['venomous-tail-profile']);
  weapon('Serrated Maws', printed('b0559', 'Serrated maws Combat S - Armour Bane (2), Multiple Wounds (2)',
    ['Combat', 'S', '-', 'Armour Bane (2), Multiple Wounds (2)']), notesIn('b0559'),
  ['serrated-maws', 'serrated-maws-renegade'], ['serrated-maws-profile', 'serrated-maws-renegade-profile']);
  // "Fiery breath {dark elves}" and "Writhing tentacles {dark elves}": the loadout drops the tag before it
  // looks for "<name>-profile", so that untagged record is needed next to the faction-tagged base pages.
  weapon('Fiery Breath', printed('b0560', 'Fiery breath N/A * -1 Breath Weapon, Flaming Attacks',
    ['N/A', '*', '-1', 'Breath Weapon, Flaming Attacks']), textOf('b0561'), ['fiery-breath-dark-elves'], ['fiery-breath-dark-elves-profile', 'fiery-breath-profile']);
  weapon('Cavernous Maw', printed('b0584', 'Cavernous maw Combat S -2 Armour Bane (1), Killing Blow, Monster Slayer',
    ['Combat', 'S', '-2', 'Armour Bane (1), Killing Blow, Monster Slayer']), textOf('b0585'), ['cavernous-maw'], ['cavernous-maw-profile']);
  weapon('Writhing Tentacles', printed('b0586', 'Writhing Tentacles Combat S -2 Poisoned Attacks',
    ['Combat', 'S', '-2', 'Poisoned Attacks']), '', ['writhing-tentacles-dark-elves'], ['writhing-tentacles-dark-elves-profile', 'writhing-tentacles-profile']);

  // Bloodwrack Stare: one page with both rows, and one record per profile for the loadout.
  const stareRows = [
    ['Bloodwrack Stare (ranged)', '18"', '2', 'N/A', 'Avert Your Gaze!, Magical Attacks, Move & Shoot, Multiple Shots (D3), Quick Shot'],
    ['Bloodwrack Stare (combat)', 'Combat', '2', 'N/A', 'Avert Your Gaze!, Magical Attacks'],
  ];
  for (const id of ['b0510', 'b0571']) for (const row of stareRows) need(id, row.join(' '));
  if (textOf('b0511') !== textOf('b0572')) throw new Error('Bloodwrack Stare Notes differ between Shrine and Medusa');
  overlay.rules['bloodwrack-stare'] = {
    name_en: 'Bloodwrack Stare', overrides: 'bloodwrack-stare', body: [textOf('b0511')],
    tables: [{ headers: ['', 'R', 'S', 'AP', 'Special Rules'], rows: stareRows }],
  };
  for (const [slug, [name, range, strength, ap, specialRules]] of [['ranged', stareRows[0]], ['combat', stareRows[1]]]) {
    overlay.rules[`bloodwrack-stare-${slug}-profile`] = {
      name_en: `${name} (Profile)`, overrides: `bloodwrack-stare-${slug}-profile`, body: [textOf('b0511')], weaponProfile: { range, strength, ap, specialRules },
    };
  }

  // ════════ LORE OF NAGGAROTH ════════
  const spell = (heading, name, typeId, castId, rangeId, effectId) => ({
    name,
    rows: { tabel: { headers: [], rows: [
      ['Type', after(typeId, 'Type:')], ['Casting Value', after(castId, 'Casting Value:')], ['Range', after(rangeId, 'Range:')],
    ] } },
    effect: (under(heading, name), textOf(effectId)),
  });
  const spells = [
    spell('b0212', 'Cursing Word', 'b0213', 'b0214', 'b0215', 'b0216'),
    spell('b0217', 'Black Horror', 'b0218', 'b0219', 'b0220', 'b0221'),
  ];
  rule('lore-of-naggaroth', 'Lore of Naggaroth', [
    ...under('b0210', 'Lore Of Naggaroth', 'b0211'),
    ...spells.flatMap((s) => [{ kop: s.name }, s.rows, s.effect]),
  ], { slugs: ['lore-of-naggaroth', 'lore-of-naggaroth-renegade'] });
  rule('spell-cursing-word', 'Cursing Word', [spells[0].rows, spells[0].effect]);
  rule('spell-black-horror', 'Black Horror', [spells[1].rows, spells[1].effect]);
  overlay.lores = { 'lore-of-naggaroth': { name: 'Lore of Naggaroth', spells: [
    { slug: 'spell-cursing-word', name: 'Cursing Word', number: null, signature: true },
    { slug: 'spell-black-horror', name: 'Black Horror', number: null, signature: true },
  ] } };

  // ════════ MAGIC ITEMS ════════
  // [catalogue name, slug, heading block, points, text, weapon profile, extra fields]
  const itemRows = [
    ['Executioner\'s Axe', 'executioner-s-axe', 'b0160', 70, [notesIn('b0162')],
      printed('b0162', 'Executioner’s Axe Combat S -2 Killing Blow, Magical Attacks, Strike Last Notes:', ['Combat', 'S', '-2', 'Killing Blow, Magical Attacks, Strike Last'])],
    ['Sword of Ruin', 'sword-of-ruin', 'b0163', 65, [textOf('b0166')],
      printed('b0165', 'Sword of Ruin Combat S+1 * Magical Attacks', ['Combat', 'S+1', '*', 'Magical Attacks'])],
    ['Lifetaker', 'lifetaker', 'b0167', 35, ['Armour Bane (1), Magical Attacks, Multiple Shots (D3+1), Poisoned Attacks'],
      printed('b0168', 'Lifetaker 24" 4 -1 Armour Bane (1), Magical Attacks, Multiple Shots (D3+1), Poisoned Attacks',
        ['24"', '4', '-1', 'Armour Bane (1), Magical Attacks, Multiple Shots (D3+1), Poisoned Attacks'])],
    ['Whip of Agony', 'whip-of-agony', 'b0169', 20, [textOf('b0172')],
      printed('b0171', 'Whip of Agony Combat S+1 -1 Magical Attacks, Strike First', ['Combat', 'S+1', '-1', 'Magical Attacks, Strike First'])],
    ['Shield of Ghrond', 'shield-of-ghrond', 'b0174', 40, [textOf('b0175')]],
    ['Blood Armour', 'blood-armour', 'b0176', 30, [textOf('b0177')]],
    ['Pendant of Khaeleth', 'pendant-of-khaeleth', 'b0179', 40, [textOf('b0180')]],
    ['Pearl of Infinite Bleakness', 'pearl-of-infinite-bleakness', 'b0181', 15, [textOf('b0182')]],
    ['Banner of Nagarythe', 'banner-of-nagarythe', 'b0184', 50, [`${textOf('b0185')} ${textOf('b0186')}`]],
    ['Standard of Slaughter', 'standard-of-slaughter', 'b0187', 40, [textOf('b0188')]],
    ['Banner of Har Ganeth', 'banner-of-har-ganeth', 'b0189', 25, [textOf('b0190')]],
    ['Cold-Blooded Banner', 'cold-blooded-banner', 'b0191', 20, [textOf('b0192')]],
    ['Black Dragon Egg', 'black-dragon-egg', 'b0194', 35, [textOf('b0195')]],
    ['Hydra\'s Tooth', 'hydra-s-tooth', 'b0196', 30, [textOf('b0197'), notesIn('b0200')],
      printed('b0200', 'Move & Shoot, Multiple Wounds (2), Quick Shot Notes:', ['9"', 'S', '-3', 'Magical Attacks, Move & Shoot, Multiple Wounds (2), Quick Shot'])],
    ['The Guiding Eye', 'the-guiding-eye', 'b0201', 25, [textOf('b0202')]],
    ['Black Staff', 'black-staff', 'b0204', 55, [textOf('b0205')]],
    ['Focus Familiar*', 'focus-familiar', 'b0206', 10, [textOf('b0207')]],
    // The asterisk in the heading marks an Extremely Common item (b0158); the catalogue still had it once per army.
    ['Tome of Furion*', 'tome-of-furion', 'b0208', 15, [textOf('b0209')], null, { onePerArmy: false, stackable: true }],
  ];
  need('b0199', '9" S -3 Magical Attacks,');
  const itemText = read('owb/magic-item-text.json');
  const texts = itemText.items ?? itemText;
  overlay.magicItems = { 'dark-elves': itemRows.map(([name_en, slug, heading, points, text, weaponRow, more = {}]) => {
    const found = itemBase['dark-elves'].find((i) => sameName(i.name_en.replace('*', ''), name_en.replace('*', '')));
    if (!found) throw new Error(`Missing source item ${name_en}`);
    if (!texts[slug]) throw new Error(`Missing source item text ${slug}`);
    if (textOf(heading).toLowerCase().replace(/’/g, '\'') !== `${name_en} ${points} points`.toLowerCase()) throw new Error(`${heading}: expected ${name_en} ${points}, found "${textOf(heading)}"`);
    overlay.magicItemText[slug] = {
      body: text.join('\n'),
      ...(weaponRow ? { profiel: [{ naam: texts[slug].profiel?.[0]?.naam ?? `${name_en} (Profile)`, range: weaponRow[0], strength: weaponRow[1], ap: weaponRow[2], specialRules: weaponRow[3] }] } : {}),
    };
    return { name: found.name, name_en, points, type: found.type, ...(points !== found.points ? { _was: found.points } : {}), ...more };
  }),
  'gifts-of-khaine': itemPatch('gifts-of-khaine', 'b0269', gifts),
  'forbidden-poisons': itemPatch('forbidden-poisons', 'b0285', poisons) };
  if (itemBase['dark-elves'].length !== itemRows.length) throw new Error('The catalogue has another number of Dark Elf items than the document');

  // Provenance, shown by the MCP ("Renegade V2 vs official: changed: …"): compared with the official catalogue,
  // in the compiler's own vocabulary.
  for (const [id, patch] of Object.entries(overlay.units)) {
    const u = unit(id);
    const flatOptions = (list) => (list ?? []).flatMap((o) => [o, ...flatOptions(o.options)]);
    const differs = (p) => {
      const source = flatOptions(u[p.group]).find((o) => sameName(o.name_en, p.name_en));
      if (p.action === 'upsert' || !source || p.renameTo || !!p.hidden !== !!source.hidden) return true;
      if (p.points != null && p.points !== (source.points ?? 0)) return true;
      if (p.points && p.perModel != null && !!p.perModel !== !!source.perModel) return true;
      const added = { ...p.option };
      return Object.entries(added).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(source[key]));
    };
    const gear = (p) => p.group === 'equipment' || p.group === 'armor';
    const changed = [
      patch._was != null && 'points',
      ['minimum', 'maximum'].some((key) => patch[key] != null && patch[key] !== (u[key] ?? 0)) && 'unit-size',
      patch.specialRules && patch.specialRules !== u.specialRules?.name_en && 'special-rules',
      (patch.options ?? []).some((p) => gear(p) && differs(p)) && 'equipment',
      (patch.options ?? []).some((p) => !gear(p) && differs(p)) && 'options',
    ].filter(Boolean);
    if (changed.length) patch._changed = changed;
  }

  // Nothing from the previous version may survive in what the app reads.
  // (`name_en` of a renaming patch is the catalogue's own label, needed to find the slot.)
  const all = JSON.stringify(overlay, (key, value) => (value && typeof value === 'object' && value.renameTo ? { ...value, name_en: undefined } : value));
  for (const stale of ['Power of Darkness', 'Loner', 'Dragged Along', 'Petrifying', 'petrifying', 'Stony Stare', '&deg;']) {
    if (all.includes(stale)) throw new Error(`Stale text in the Dark Elves overlay: ${stale}`);
  }
  return overlay;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const url = new URL('../public/renegade/de-renegade-v2-2026-12.json', import.meta.url);
  const overlay = correctDarkElvesV2(JSON.parse(readFileSync(url, 'utf8')));
  writeFileSync(url, `${JSON.stringify(overlay, null, 2)}\n`);
  console.log(`Dark Elves V${VERSION} data applied (idempotent).`);
}
