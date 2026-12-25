// Reviewed data set for Ogre Kingdoms Renegades V1.5.3.2.1, December 2026 (Google Doc
// 1VgWX6gYlYBYgSPPPWsuJrGVhPPCT2FqZ7_JO_UxYsjs), reviewed field by field on 25-12-2026.
//
// Same method as patch-dark-elves-v2-2026-12.mjs: this script REBUILDS every part of the overlay it owns,
// so no 1.5.2.2 value can survive a new run of the compiler. Every sentence is read from the imported
// reference by block id (struck-through text is already excluded there) and never typed here; every price and
// statline goes through `price()` and `rows()`, which throw when the document says something else.
//
// LIST CONVERSION. Lists store options by index ("command/0", "mounts/2"). Where V2 (ok-renegade-v2) has a
// slot, this pack keeps its meaning, so a list can be switched to this edition: existing slots are patched in
// place, a choice that is gone is hidden, new options go at the end.
//
// Only this overlay changes; OWB/Legacy, V2 and the other packs remain source data. Idempotent.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VERSION = '1.5.3.2.1';
const PACK_ID = 'ok-renegade-v2-2026-12';
const read = (name) => JSON.parse(readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8'));
const tidy = (value) => String(value ?? '').replace(/\s+/g, ' ').replace(/\( /g, '(').trim();
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

export function correctOgreKingdomsV2Dec2026(overlay) {
  if (overlay.id !== PACK_ID) throw new Error('Ogre Kingdoms December 2026 data called for another pack');
  const reference = read(`renegade/${PACK_ID}-reference.json`);
  if (tidy(reference.version).replace(/^V/i, '') !== VERSION) {
    throw new Error(`Re-review the Ogre Kingdoms data against the new document (reference ${reference.version}, reviewed ${VERSION})`);
  }
  const base = read('owb/ogre-kingdoms.json');
  const baseRules = read('rules.json').rules;
  const itemBase = read('owb/magic-items.json');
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
  const need = (id, expected) => {
    if (!textOf(id).includes(expected)) throw new Error(`${id}: the document does not say "${expected}" (found "${textOf(id).slice(0, 240)}")`);
    return expected;
  };
  /** The price the document prints behind `label` in this block ("+3 points", "+1 point per model", "Free"). */
  const price = (id, label) => {
    const b = block(id);
    const lines = b.type === 'list' ? items(id) : [textOf(id)];
    const hits = lines.filter((line) => line.toLowerCase().startsWith(label.toLowerCase()));
    const found = hits.map((line) => line.slice(label.length).match(/^\s*(?:(Free)|\+?(\d+(?:\.\d+)?) points?(?: per (model|unit))?)$/i)).filter(Boolean);
    if (found.length !== 1) throw new Error(`${id}: "${label}" has ${found.length} prices in "${lines.join(' / ').slice(0, 240)}"`);
    const [, free, points, per] = found[0];
    return { points: free ? 0 : Number(points), ...(per ? { perModel: per.toLowerCase() === 'model' } : {}) };
  };
  const flat = ({ points }) => ({ points });
  /** Magic-item allowance as printed: "… up to a total of 50 points" / "… worth up to 50 points". */
  const allowance = (id, start, expected) => {
    const line = items(id).filter((x) => x.toLowerCase().startsWith(start.toLowerCase()));
    if (line.length !== 1) throw new Error(`${id}: "${start}" matches ${line.length} lines`);
    const m = line[0].match(/up to(?: a total of)? (\d+) points$/i);
    if (!m) throw new Error(`${id}: no allowance in "${line[0]}"`);
    if (expected != null && Number(m[1]) !== expected) throw new Error(`${id}: allowance ${m[1]}, expected ${expected}`);
    return Number(m[1]);
  };

  // ── statlines ──
  const COLS = ['M', 'WS', 'BS', 'S', 'T', 'W', 'I', 'A', 'Ld'];
  const row = (Name, stats) => {
    const cells = stats.split(' ');
    if (cells.length !== 9) throw new Error(`${Name}: ${cells.length} characteristics`);
    return { Name, ...Object.fromEntries(COLS.map((k, i) => [k, cells[i]])) };
  };
  /** [name, "M WS BS S T W I A Ld", points as printed]; the exact sequence must be in the table. */
  const rows = (id, ...wanted) => wanted.map(([Name, stats, points]) => {
    need(id, `${Name} ${stats}${points ? ` ${points}` : ''}`);
    return row(Name, stats);
  });

  // ── overlay skeleton ──
  overlay.label = 'Renegade V2 (Dec 2026)';
  overlay.packVersion = VERSION;
  overlay.status = 'stable';
  overlay.scope = 'points-and-rules';
  overlay.inheritsComposition = 'ok-renegade';
  overlay.units = {};
  overlay.profiles = {};
  overlay.rules = {};
  overlay.magicItemText = {};
  overlay.addedUnits = {};
  // Pack-wide text without a unit, item or rule of its own: the FAQ (is a mounted character on a monster?).
  need('b0047', 'FAQ');
  overlay.notes = ['b0048', 'b0049', 'b0050', 'b0051'].map(textOf);

  const setUnit = (id, values) => {
    const u = unit(id);
    const target = overlay.units[id] ??= {};
    if (values.points != null && values.points !== u.points) target._was = u.points;
    Object.assign(target, values);
    return target;
  };
  /** Patch an existing slot (throws when the catalogue does not have it). */
  const option = (id, group, name, changes) => {
    const all = (list) => (list ?? []).flatMap((o) => [o, ...all(o.options)]);
    if (!all(unit(id)[group]).some((o) => sameName(o.name_en, name))) throw new Error(`Missing source option ${id}/${group}/${name}`);
    (setUnit(id, {}).options ??= []).push({ group, action: 'patch', name_en: name, ...changes });
  };
  /** Append a new option behind the existing slots. */
  const extra = (id, group, name, changes) => {
    if ((unit(id)[group] ?? []).some((o) => sameName(o.name_en, name))) throw new Error(`${id}/${group}/${name} already exists`);
    (setUnit(id, {}).options ??= []).push({ group, action: 'upsert', name_en: name, ...changes });
  };
  const gone = (id, group, name, reason) => option(id, group, name, { option: { hidden: true, unavailableReason: reason } });
  const CHAMPION_ITEMS = ['weapon', 'armor', 'talisman', 'enchanted-item'];
  const championItems = (maxPoints) => ({ types: CHAMPION_ITEMS, maxPoints, multipleItems: true });
  const perThousand = (group) => ({ group, max: 1, perPoints: 1000 });
  const upgrade = (id, name) => flat(price(id, `Upgrade one model to a ${name}`));
  /** The Ironfist slots: the document calls the weapon "Ogre Kingdoms Ironfist" everywhere. */
  const ironfist = (id, group, name, changes) => option(id, group, name, { ...changes, renameTo: name.replace(/^Ironfist/, 'Ogre Kingdoms Ironfist') });

  // ════════ CHARACTERS ════════
  // Tyrant and Bruiser (b0132-b0141)
  const overlordStats = rows('b0132', ['Tyrant', '6 6 4 5 5 5 5 5 9', '185'], ['Bruiser', '6 5 3 5 5 4 4 4 8', '110']);
  need('b0132', 'Monstrous infantry (character) 40 x 40 mm 1 Hand weapon and light armour');
  need('b0133', 'May take one of the following:');
  need('b0135', 'May take one of the following:');
  need('b0137', 'May be mounted*');
  need('b0137', 'May take a single Big Name');
  need('b0139', '*Note that if this option is chosen, this model loses the Impact Hits (2), Bull Charge, Ogre Kingdoms Charge and Ravenous Hunger special rules.');
  need('h0081', 'A Tyrant, Bruiser or Hunter may be mounted on a:');
  const CREW = 'May add 1 Ogre Crew with Hand weapon and harpoon launcher';
  /** "May add 1 Ogre Crew …": the label names the weapons, so the loadout and the calculator find them. */
  const crew = (id) => ({ name_en: 'Ogre Crew, Hand weapon (Ogre Crew), Harpoon launcher (Ogre Crew)', ...flat(price(id, CREW)), addsProfile: 'Ogre Crew', notes: { name_en: need(id, CREW) } });
  const mounts = (id, removed, noteId) => {
    for (const [name, crewBlock] of [['Stonehorn', 'b0323'], ['Thundertusk', 'b0341']]) {
      option(id, 'mounts', name, { ...flat(price('b0184', name)), option: {
        rulesChange: { remove: removed }, notes: { name_en: textOf(noteId).replace(/^\*/, '') }, options: [crew(crewBlock)],
      } });
    }
  };
  // The mount tables repeat both prices.
  need('b0329', 'Points +195'); need('b0329', '+25'); need('b0348', 'Points +160'); need('b0348', '+25');
  const [charLords] = items('b0054');
  const bsbPoints = Number(need('b0067', 'Battle Standard Bearer for +25 points').match(/\+(\d+)/)[1]);
  need('b0067', 'A single Bruiser in your army');
  need('b0068', 'a single magic standard with no points limit');
  for (const [id, points] of [['tyrant', 185], ['bruiser', 110]]) {
    setUnit(id, { points, specialRules: rulesLine('b0138') });
    option(id, 'equipment', 'Additional hand weapon', flat(price('b0134', 'Additional hand weapon')));
    ironfist(id, 'equipment', 'Ironfist', flat(price('b0134', 'Ogre Kingdoms Ironfist')));
    option(id, 'equipment', 'Great weapon', flat(price('b0134', 'Great weapon')));
    option(id, 'armor', 'Heavy armour', flat(price('b0137', 'May replace light armour with heavy armour')));
    option(id, 'options', 'Ogre pistol', flat(price('b0136', 'Ogre pistol')));
    option(id, 'options', 'Brace of Ogre pistols', flat(price('b0136', 'Brace of Ogre pistols')));
    mounts(id, ['Impact Hits (2)', 'Bull Charge', 'Ogre Kingdoms Charge', 'Ravenous Hunger'], 'b0139');
  }
  // maxPoints 0 is the catalogue's own way of saying "no points limit".
  option('bruiser', 'command', 'Battle Standard Bearer', { points: bsbPoints, option: {
    magic: { types: ['banner'], maxPoints: 0 }, unitLimit: { group: 'ok-v2-battle-standard-bearer', max: 1 },
  } });
  allowance('b0137', 'A Tyrant may purchase magic items', 100);
  allowance('b0137', 'A Bruiser may purchase magic items', 50);

  // Slaughtermaster and Butcher (b0142-b0157)
  const emissaryStats = rows('b0142', ['Slaughtermaster', '6 4 3 4 5 5 3 4 8', '180'], ['Butcher', '6 3 2 4 5 4 2 3 7', '95']);
  need('b0146', 'A Slaughtermaster is a Level 3 Wizard. A Butcher is a Level 1 Wizard.');
  if (items('b0147').join() !== 'Battle Magic,Elementalism,Illusion') throw new Error('Emissary lores');
  need('b0148', '0-1 per army may:');
  need('b0148', 'May take a single Big Name');
  need('b0155', 'This character replaces the Impact Hits (2) special rule with the Impact Hits (D3+1) special rule.');
  for (const [id, points] of [['slaughtermaster', 180], ['butcher', 95]]) {
    setUnit(id, { points, specialRules: rulesLine('b0154') });
    if (unit(id).lores.join() !== 'battle-magic,elementalism,illusion') throw new Error(`${id}: lores`);
    option(id, 'equipment', 'Additional hand weapon', flat(price('b0148', 'May take an additional hand weapon')));
    option(id, 'options', 'Butcher\'s Cauldron', { ...flat(price('b0149', 'Take a Butcher’s Cauldron')), perModel: false, option: {
      rulesChange: { remove: ['Impact Hits (2)'], add: ['Impact Hits (D3+1)'] },
      unitLimit: { group: 'ok-v2-butchers-cauldron', max: 1 }, notes: { name_en: '0-1 per army' },
    } });
  }
  option('slaughtermaster', 'options', 'Level 4 Wizard', flat(price('b0151', 'Be a Level 4 Wizard')));
  option('butcher', 'options', 'Level 2 Wizard', flat(price('b0153', 'Be a Level 2 Wizard')));
  allowance('b0151', 'Purchase magic items', 100);
  allowance('b0153', 'Purchase magic items', 50);

  // Hunter (b0158-b0172)
  const hunterStats = rows('b0158', ['Hunter', '6 5 4 5 5 4 3 4 9', '115']);
  need('b0161', 'Hand weapon, great throwing spears (see below) and light armour');
  need('b0163', 'May take one of the following:');
  need('b0165', 'Unless mounted, may have one of the following:');
  need('b0167', 'May take a single Big Name');
  setUnit('hunter', { points: 115, specialRules: rulesLine('b0168') });
  // "May take an additional hand weapon / Great weapon" adds to the equipment: the base stays, the great weapon is a toggle.
  option('hunter', 'equipment', 'Hand weapon, Great throwing spear', { points: 0, renameTo: 'Hand weapon, Great throwing spears', option: { equippedDefault: true } });
  extra('hunter', 'equipment', 'Great weapon', flat(price('b0162', 'Great weapon')));
  option('hunter', 'options', 'Additional hand weapon', flat(price('b0162', 'May take an additional hand weapon')));
  const missile = { option: { exclusiveGroup: 'hunter-missile-weapon' } };
  option('hunter', 'options', 'Harpoon launcher', { ...flat(price('b0164', 'Harpoon Launcher')), ...missile });
  extra('hunter', 'options', 'Blood Vulture', { ...flat(price('b0164', 'Blood Vulture')), ...missile });
  // One of two, or neither: "None" is the free default (without it the first one is charged unasked). Vanguard,
  // an option in V2, is now in the special-rules line.
  option('hunter', 'mounts', 'On foot', { points: 0, option: { options: [
    { name_en: 'Ambushers', ...flat(price('b0166', 'The Ambushers special rule')), exclusive: true },
    { name_en: 'Scouts', ...flat(price('b0166', 'The Scouts special rule')), exclusive: true },
    { name_en: 'Vanguard', points: 0, exclusive: true, hidden: true },
    { name_en: 'None', points: 0, exclusive: true, active: true },
  ] } });
  need('b0169', 'this model loses the Impact Hits (1), Ogre Kingdoms Charge, Move Through Cover, Running with the Pack, Vanguard and Ravenous Hunger special rules.');
  mounts('hunter', ['Impact Hits (1)', 'Ogre Kingdoms Charge', 'Move Through Cover', 'Running with the Pack', 'Vanguard', 'Ravenous Hunger'], 'b0169');
  const hunterItems = allowance('b0167', 'May purchase magic items', 75);
  setUnit('hunter', { replace: { items: unit('hunter').items.map((s) => (s.types.includes('weapon') ? { ...s, maxPoints: hunterItems } : s)) } });

  // Firebelly (b0173-b0182): no Big Name in its options.
  const firebellyStats = rows('b0173', ['Firebelly', '6 3 2 4 5 4 2 3 7', '110']);
  need('b0177', 'A Firebelly is a Level 1 Wizard.');
  if (items('b0178').join() !== 'Battle Magic,Elementalism' || unit('firebelly').lores.join() !== 'battle-magic,elementalism') throw new Error('Firebelly lores');
  setUnit('firebelly', { points: 110, specialRules: rulesLine('b0180') });
  option('firebelly', 'options', 'Great weapon', flat(price('b0179', 'May take a great weapon')));
  option('firebelly', 'options', 'Level 2 Wizard', flat(price('b0179', 'May be a Level 2 Wizard')));
  allowance('b0179', 'May purchase magic items', 50);

  // ════════ UNITS ════════
  // Ogre Bulls (b0185-b0195)
  const bullStats = rows('b0185', ['Ogre', '6 3 2 4 4 3 2 3 7', '31'], ['Crusher', '6 3 2 4 4 3 2 4 7', '+7']);
  need('b0188', 'Unit Size: 3+'); need('b0190', 'The entire unit may take one of the following:');
  setUnit('ogre-bulls', { points: 31, minimum: 3, specialRules: rulesLine('b0195') });
  option('ogre-bulls', 'equipment', 'Additional hand weapons', price('b0191', 'Additional hand weapons'));
  ironfist('ogre-bulls', 'equipment', 'Ironfists', price('b0191', 'Ogre Kingdoms Ironfists'));
  option('ogre-bulls', 'command', 'Crusher (champion)', upgrade('b0193', 'Crusher (champion)'));
  const limitedStandard = need('b0194', '0-1 unit per 1,000 points may purchase a magic standard worth up to 50 points');
  option('ogre-bulls', 'command', 'Standard bearer', { ...upgrade('b0193', 'standard bearer'), option: {
    magic: { types: ['banner'], maxPoints: allowance('b0194', '0-1 unit per 1,000 points may purchase a magic standard'), unitLimit: perThousand('ok-v2-bulls-standard') },
    notes: { name_en: limitedStandard },
  } });
  option('ogre-bulls', 'command', 'Look-out Gnoblar', flat(price('b0194', 'A standard bearer may have the Look-out Gnoblar special rule')));
  option('ogre-bulls', 'command', 'Bellower (musician)', upgrade('b0193', 'Bellower (musician)'));

  // Ironguts (b0196-b0205)
  const irongutStats = rows('b0196', ['Irongut', '6 3 2 4 4 3 2 3 8', '39'], ['Gutlord', '6 3 2 4 4 3 2 4 8', '+7']);
  need('b0199', 'Unit Size: 3+'); need('b0203', 'Any unit may:');
  setUnit('ironguts', { points: 39, minimum: 3, specialRules: rulesLine('b0205') });
  option('ironguts', 'command', 'Gutlord (champion)', { ...upgrade('b0202', 'Gutlord (champion)'), option: { magic: championItems(allowance('b0203', 'A Gutlord may purchase magic items')) } });
  option('ironguts', 'command', 'Standard bearer', { ...upgrade('b0202', 'standard bearer'), option: { magic: { types: ['banner'], maxPoints: allowance('b0204', 'Purchase a magic standard') } } });
  option('ironguts', 'command', 'Bellower (musician)', upgrade('b0202', 'Bellower (musician)'));
  option('ironguts', 'options', 'Look-out Gnoblar (Standard bearer)', { ...flat(price('b0203', 'A standard bearer may have the Look-out Gnoblar special rule')), option: { notes: { name_en: need('b0203', 'A standard bearer may have the Look-out Gnoblar special rule') } } });
  option('ironguts', 'options', 'Veteran', price('b0204', 'Have the Veteran special rule'));

  // Leadbelchers (b0206-b0217)
  const leadbelcherStats = rows('b0206', ['Leadbelcher', '6 3 3 4 4 3 2 3 7', '39'], ['Thunderfist', '6 3 4 4 4 3 2 4 7', '+7']);
  need('b0209', 'Unit Size: 2+');
  setUnit('leadbelchers', { points: 39, minimum: 2, specialRules: rulesLine('b0215') });
  option('leadbelchers', 'command', 'Thunderfist (champion)', upgrade('b0212', 'Thunderfist (champion)'));
  option('leadbelchers', 'command', 'Bellower (musician)', upgrade('b0212', 'Bellower (musician)'));
  option('leadbelchers', 'options', 'Veteran', price('b0214', 'Have the Veteran special rule'));
  extra('leadbelchers', 'options', 'Close Order', { ...flat(price('b0214', 'Replace Open Order for Close Order')), option: {
    rulesChange: { remove: ['Open Order'], add: ['Close Order'] }, notes: { name_en: need('b0214', 'Replace Open Order for Close Order') },
  } });

  // Gnoblars (b0218-b0226, b0241-b0247)
  const trapperStats = rows('b0218', ['Gnoblar Trapper', '4 2 3 2 3 1 3 1 5', '5'], ['Snarefinger', '4 2 4 2 3 1 3 1 5', '+5']);
  need('b0221', 'Unit Size: 10+');
  setUnit('gnoblar-trappers', { points: 5, minimum: 10, specialRules: rulesLine('b0224') });
  option('gnoblar-trappers', 'command', 'Snarefinger (champion)', flat(price('b0223', 'Any unit may upgrade one model to a Snarefinger (champion)')));
  const fighterStats = rows('b0241', ['Gnoblar Fighter', '4 2 3 2 3 1 3 1 5', '2.5'], ['Groinbiter', '4 2 3 2 3 1 3 2 5', '+5']);
  need('b0244', 'Unit Size: 20+');
  setUnit('gnoblar-fighters', { points: 2.5, minimum: 20, specialRules: rulesLine('b0247') });
  option('gnoblar-fighters', 'command', 'Groinbiter (champion)', flat(price('b0246', 'Any unit may upgrade one model to a Groinbiter (champion)')));

  // Maneaters (b0227-b0240)
  const maneaterStats = rows('b0227', ['Maneater', '6 4 4 5 4 3 3 4 8', '54'], ['Maneater Captain', '6 4 4 5 4 3 3 5 8', '+7']);
  need('b0230', 'Unit Size: 2+');
  const anyModel = need('b0232', 'Any model in the unit may take one of the following:');
  need('b0234', anyModel);
  setUnit('maneaters', { points: 54, minimum: 2, specialRules: rulesLine('b0240') });
  need('b0238', 'A Maneater Captain may take a single Big Name');
  option('maneaters', 'command', 'Maneater Captain (champion)', { ...upgrade('b0237', 'Maneater Captain (champion)'), option: {
    magic: championItems(allowance('b0238', 'A Maneater Captain may purchase magic items')),
    magicAllowances: [{ types: ['big-name'], maxPoints: 0, maxItemsPerCategory: 1 }],
  } });
  option('maneaters', 'command', 'Standard bearer', { ...upgrade('b0237', 'standard bearer'), option: {
    magic: { types: ['banner'], maxPoints: allowance('b0238', '0-1 unit per 1,000 points may purchase a magic standard'), unitLimit: perThousand('ok-v2-maneaters-standard') },
    notes: { name_en: items('b0238')[3] },
  } });
  option('maneaters', 'command', 'Look-out Gnoblar', flat(price('b0238', 'A standard bearer may have the Look-out Gnoblar special rule')));
  option('maneaters', 'command', 'Bellower (musician)', upgrade('b0237', 'Bellower (musician)'));
  // V2 offered the Look-out Gnoblar twice; the second slot stays recognisable for a converted list.
  extra('maneaters', 'command', 'A standard bearer may have the Look-out Gnoblar', { points: 0, option: { hidden: true, unavailableReason: 'take the Look-out Gnoblar under the Standard bearer' } });
  const weaponNote = { option: { notes: { name_en: anyModel } } };
  option('maneaters', 'options', 'Additional hand weapons', { ...flat(price('b0233', 'Additional hand weapon')), ...weaponNote });
  ironfist('maneaters', 'options', 'Ironfists', { ...flat(price('b0233', 'Ogre Kingdoms Ironfist')), ...weaponNote });
  option('maneaters', 'options', 'Great weapons', { ...flat(price('b0233', 'Great weapon')), ...weaponNote });
  option('maneaters', 'options', 'Ogre pistols', { ...flat(price('b0235', 'Ogre pistol')), ...weaponNote });
  option('maneaters', 'options', 'Brace of Ogre pistols', { ...flat(price('b0235', 'Brace of Ogre pistols')), ...weaponNote });
  option('maneaters', 'options', 'Heavy armour', flat(price('b0236', 'Any model in the unit may replace light armour with heavy armour')));
  need('b0238', 'Any unit may have 0-2 of the following special rules:');
  // The builder counts these two per unit from the catalogue's own wording of the same limit.
  const twoOf = { option: { notes: { name_en: 'A unit may have 0-2 of these options' } } };
  for (const name of ['Immune to Psychology', 'Poisoned Attacks', 'Stubborn', 'Vanguard']) option('maneaters', 'options', name, { ...flat(price('b0239', name)), ...twoOf });
  for (const name of ['Ambushers', 'Move Through Cover', 'Scouts']) extra('maneaters', 'options', name, { ...flat(price('b0239', name)), ...twoOf });
  if (items('b0239').length !== 7) throw new Error('Maneaters: number of special rules');

  // Yhetees (b0248-b0256)
  const yheteeStats = rows('b0248', ['Yhetee', '7 3 0 5 4 3 4 3 7', '43'], ['Greyback', '7 3 0 5 4 3 4 4 7', '+7']);
  need('b0251', 'Unit Size: 3+');
  need('b0252', 'Grimfrost weapons and calloused hide (counts as light armour)');
  setUnit('yhetees', { points: 43, minimum: 3, specialRules: rulesLine('b0255') });
  option('yhetees', 'command', 'Greyback', { ...flat(price('b0253', 'Any unit may upgrade one model to a Greyback (champion)')), renameTo: 'Greyback (champion)' });
  extra('yhetees', 'armor', 'Light armour (Calloused hide)', { points: 0, option: { active: true } });
  const yheteeRule = { exclusiveGroup: 'yhetee-special-rule', unitLimit: perThousand('ok-v2-yhetee-special-rule'), notes: { name_en: need('b0253', '0-1 unit per 1,000 points may have one of the following:') } };
  for (const name of ['Scouts', 'Vanguard']) option('yhetees', 'options', name, { ...price('b0254', `The ${name} special rule`), option: yheteeRule });
  extra('yhetees', 'options', 'Ambushers', { ...price('b0254', 'The Ambushers special rule'), option: yheteeRule });

  // Sabretusk Packs (b0257-b0264)
  const sabretuskStats = rows('b0257', ['Sabretusk', '8 4 0 4 4 2 4 2 6', '17']);
  need('b0260', 'Unit Size: 2-10');
  setUnit('sabretusk-packs', { points: 17, minimum: 2, maximum: 10, specialRules: rulesLine('b0264') });
  need('b0262', 'one of the following:');
  for (const name of ['Ambushers', 'Scouts', 'Vanguard']) option('sabretusk-packs', 'options', name, { ...price('b0263', `The ${name} special rule`), option: { exclusiveGroup: 'sabretusk-special-rule' } });

  // Mournfang Cavalry (b0265-b0282)
  const mournfangStats = rows('b0265', ['Ogre', '- 3 2 4 4 4 2 3 7', '64'], ['Crusher', '- 3 2 4 4 4 2 4 7', '+7'], ['Mournfang', '8 3 - 5 - - 2 3 -', '-']);
  need('b0268', 'Unit Size: 2+');
  setUnit('mournfang-cavalry', { points: 64, minimum: 2, specialRules: rulesLine('b0278') });
  need('b0270', 'The entire unit may take one of the following:');
  const oneWeapon = { option: { exclusiveGroup: 'mournfang-weapon' } };
  ironfist('mournfang-cavalry', 'equipment', 'Ironfist', { ...price('b0271', 'Ogre Kingdoms Ironfists'), ...oneWeapon });
  option('mournfang-cavalry', 'equipment', 'Great weapon', { ...price('b0271', 'Great weapons'), ...oneWeapon });
  option('mournfang-cavalry', 'armor', 'Heavy armour', price('b0272', 'The entire unit may replace light armour with heavy armour'));
  option('mournfang-cavalry', 'command', 'Crusher (champion)', { ...upgrade('b0273', 'Crusher (champion)'), option: { magic: championItems(allowance('b0275', 'Magic items')) } });
  option('mournfang-cavalry', 'command', 'Brace of Ogre pistols', flat(price('b0275', 'A brace of Ogre pistols')));
  // "0-1 unit per 1,000 points may": the magic standard and First Charge share one counter.
  const mournfangLimit = perThousand('ok-v2-mournfang-upgrades');
  const mournfangNote = (i) => ({ name_en: `${need('b0276', '0-1 unit per 1,000 points may')} ${items('b0277')[i].replace(/^Have/, 'have')}` });
  option('mournfang-cavalry', 'command', 'Standard bearer', { ...upgrade('b0273', 'standard bearer'), option: {
    magic: { types: ['banner'], maxPoints: allowance('b0277', 'purchase a magic standard'), unitLimit: mournfangLimit }, notes: mournfangNote(0),
  } });
  option('mournfang-cavalry', 'command', 'Bellower (musician)', upgrade('b0273', 'Bellower (musician)'));
  extra('mournfang-cavalry', 'options', 'First Charge', { ...price('b0277', 'Have the First Charge Special Rule'), option: { unitLimit: mournfangLimit, notes: mournfangNote(1) } });

  // War machines on chariots (b0283-b0312)
  const ironblasterStats = rows('b0283', ['Ironblaster', '- - - 5 6 5 - - -', '185'], ['Leadbelcher (x1)', '- 3 3 4 - - 2 3 7', '-'], ['Gnoblar Scrapper (x1)', '- 2 3 2 - - 3 1 5', '-'], ['Rhinox (x1)', '6 3 - 5 - - 2 3 -', '-']);
  setUnit('ironblaster', { points: 185, minimum: 1, maximum: 1, specialRules: rulesLine('b0289') });
  const scraplauncherStats = rows('b0297', ['Scraplauncher', '- - - 5 5 5 - - -', '130'], ['Gnoblar Scrapper (x7)', '- 2 3 2 - - 3 1 5', '-'], ['Rhinox (x1)', '6 3 - 5 - - 2 3 -', '-']);
  setUnit('gnoblar-scraplauncher', { points: 130, minimum: 1, maximum: 1, specialRules: rulesLine('b0303') });

  // Stonehorn and Thundertusk Riders (b0313-b0349)
  const riderRow = ['Ogre Beast Rider (x1)', '- 3 3 4 - - 2 4 7', '-'];
  const crewRow = ['Ogre Crew', '- 3 3 4 - - 2 3 7', '25'];
  const stonehornStats = rows('b0313', ['Stonehorn', '7 3 - 6 6 6 2 4 -', '220'], riderRow, crewRow);
  const thundertuskStats = rows('b0331', ['Thundertusk', '6 3 - 6 6 6 2 4 -', '190'], riderRow, crewRow);
  need('b0329', 'Stonehorn Mount M WS BS 7 3 - S T W I 6 6 5 2 A Ld 4 -');
  need('b0329', 'Ogre Crew - 3 3 4 - - 2 3 7');
  need('b0348', 'Thundertusk Mount M WS BS 6 3 - S T W I 6 6 5 2 A Ld 4 -');
  need('b0348', 'Ogre Crew (x1) - 3 3 4 - - 2 3 7');
  const riders = (id, points, rulesId, gear, oldGear, { replaceIds, priceIds, weaponIds, crewId }) => {
    setUnit(id, { points, minimum: 1, maximum: 1, specialRules: rulesLine(rulesId) });
    const replace = need(replaceIds, 'The Ogre Beast Rider may replace their chaintrap with one of the following:');
    const old = (weapon) => `Hand weapon, ${oldGear}, Harpoon launcher (Ogre Crew), ${weapon} (Ogre Beast Rider)`;
    const now = (weapon) => `Hand weapon, ${gear}, ${weapon} (Ogre Beast Rider)`;
    option(id, 'equipment', old('Chaintrap'), { points: 0, renameTo: now('Chaintrap') });
    option(id, 'equipment', old('Blood vulture'), { ...flat(price(priceIds, 'A blood vulture (see below)')), renameTo: now('Blood vulture'), option: { notes: { name_en: replace } } });
    extra(id, 'equipment', now('Harpoon launcher'), { ...flat(price(priceIds, 'A harpoon launcher')), perModel: false, option: { notes: { name_en: replace } } });
    // It replaces the chaintrap, so it is an equipment choice now; the old toggle left the chaintrap in place.
    gone(id, 'options', 'Harpoon launcher (Ogre Beast Rider)', 'choose the harpoon launcher of the Ogre Beast Rider under Equipment, where it replaces the chaintrap');
    need(weaponIds[0], 'The Ogre Beast Rider may take:');
    for (const name of ['Additional hand weapon', 'Great weapon', 'Ogre Kingdoms Ironfist']) extra(id, 'options', `${name} (Ogre Beast Rider)`, flat(price(weaponIds[1], name)));
    const { name_en, points: crewPoints, ...more } = crew(crewId);
    extra(id, 'options', name_en, { points: crewPoints, option: more });
  };
  riders('stonehorn-riders', 220, 'b0324', 'Horns of stone (Stonehorn)', 'Horns of stone (Stonehorn)', { replaceIds: 'b0319', priceIds: 'b0320', weaponIds: ['b0321', 'b0322'], crewId: 'b0323' });
  riders('thundertusk-riders', 190, 'b0342', 'Great tusks (Thundertusk), Sphere of Frost-wreathed Ice (Thundertusk)', 'Great tusks (Thundertusk), Chill breath (Thundertusk)', { replaceIds: 'b0337', priceIds: 'b0338', weaponIds: ['b0339', 'b0340'], crewId: 'b0341' });

  // Giant and Gorger (b0350-b0382). "*Giant Attacks" and "*Pick Up And…": the asterisk is a footnote mark.
  const giantStats = rows('b0350', ['Giant', '6 3 1 6 7 6 2 * 10', '200']);
  const giantRules = rulesLine('b0354', textOf('b0355')).replace(/\*(?=Giant Attacks|Pick Up And)/g, '');
  setUnit('giant', { points: 200, minimum: 1, maximum: 1, specialRules: giantRules });
  need('b0353', 'calloused hide (counts as light armour)');
  const gorgerStats = rows('b0375', ['Gorger', '6 3 0 5 5 5 2 4 8', '90']);
  setUnit('gorgers', { points: 90, minimum: 1, maximum: 1, specialRules: rulesLine('b0380') });
  need('b0378', 'Frozen Pelt (counts as heavy armour)');
  option('gorgers', 'armor', 'Light armour (Calloused hide)', { points: 0, renameTo: 'Heavy armour (Frozen Pelt)' });
  for (const name of ['Scouts', 'Vanguard']) option('gorgers', 'options', name, flat(price('b0379', `May have the ${name} special rule`)));

  // ════════ COMPOSITION ════════
  const [, specialManeaters, specialMournfang, specialIronblaster] = items('b0058');
  const [, rareThundertusk, rareStonehorn] = items('b0060');
  const [mercGiant] = items('b0062');
  const limitedPlace = (category, notes, limitGroup) => ({ category, notes, maxUnits: 1, perPoints: 1000, limitGroup });
  const place = (category, ...ids) => Object.fromEntries(ids.map((id) => [id, { category, notes: '' }]));
  overlay.composition = {
    includeOnly: true,
    units: {
      tyrant: limitedPlace('characters', charLords, 'ok-v2-lords'),
      slaughtermaster: limitedPlace('characters', charLords, 'ok-v2-lords'),
      ...place('characters', 'bruiser', 'butcher', 'hunter', 'firebelly'),
      ...place('core', 'ogre-bulls', 'ironguts', 'gnoblar-fighters', 'gnoblar-trappers', 'sabretusk-packs'),
      ...place('special', 'leadbelchers', 'yhetees', 'gnoblar-scraplauncher'),
      maneaters: limitedPlace('special', specialManeaters, 'ok-v2-maneaters'),
      'mournfang-cavalry': limitedPlace('special', specialMournfang, 'ok-v2-mournfang'),
      ironblaster: limitedPlace('special', specialIronblaster, 'ok-v2-ironblaster'),
      ...place('rare', 'gorgers', 'giant'),
      'thundertusk-riders': limitedPlace('rare', rareThundertusk, 'ok-v2-thundertusk'),
      'stonehorn-riders': limitedPlace('rare', rareStonehorn, 'ok-v2-stonehorn'),
    },
    sourceRules: {
      Characters: [textOf('b0053'), ...items('b0054')],
      Core: [textOf('b0055'), ...items('b0056')],
      Special: [textOf('b0057'), ...items('b0058')],
      Rare: [textOf('b0059'), ...items('b0060')],
      Mercenaries: [textOf('b0061'), ...items('b0062')],
      Allies: [textOf('b0063'), ...items('b0064')],
      'Ogre Kingdoms Allies': [textOf('b0065'), textOf('b0066')],
      'Battle Standard Bearer': [`${textOf('b0067')} ${textOf('b0068')}`],
    },
  };
  // The structured limits above, checked against the sentences they come from.
  for (const [value, expected] of [
    [charLords, '0-1 Tyrant or Slaughtermaster per 1,000 points'],
    [items('b0054')[1], 'Bruisers, Butchers, Hunters and Firebellies'],
    [textOf('b0056'), 'Ogre Bulls, Ironguts, Gnoblar Fighters, Gnoblar Trappers and Sabretusk Packs'],
    [items('b0058')[0], 'Leadbelchers, Yhetees and Gnoblar Scraplaunchers'],
    [specialManeaters, '0-1 unit of Maneaters per 1,000 points'],
    [specialMournfang, '0-1 unit of Mournfang Cavalry per 1,000 points'],
    [specialIronblaster, '0-1 Ironblaster per 1,000 points'],
    [items('b0060')[0], 'Gorgers and Giants'],
    [rareThundertusk, '0-1 Thundertusk Riders per 1,000 points'],
    [rareStonehorn, '0-1 Stonehorn Riders per 1,000 points'],
    [mercGiant, '0-1 Bonegrinder Giant (see Arcane Journal: Orc & Goblin Tribes)'],
  ]) if (value !== expected) throw new Error(`Composition clause changed: "${value}"`);
  for (const [cat, arr] of Object.entries(base)) for (const u of Array.isArray(arr) ? arr : []) if (!overlay.composition.units[u.id]) throw new Error(`No placement for ${cat}/${u.id}`);

  // The Bonegrinder Giant refers to its own Arcane Journal: that catalogue's exact datasheet.
  const bonegrinder = read('owb/orc-and-goblin-tribes.json').mercenaries.find((u) => u.id === 'bonegrinder-giant');
  if (!bonegrinder) throw new Error('Missing referenced Bonegrinder Giant datasheet');
  overlay.addedUnits.mercenaries = [{
    ...structuredClone(bonegrinder), minimum: 1, maximum: 1, notes: {},
    armyComposition: { [PACK_ID]: { category: 'mercenaries', maxUnits: 1, limitGroup: 'ok-v2-bonegrinder', notes: { name_en: mercGiant } } },
  }];

  // ════════ PROFILES (statlines, troop type, base, armour value, equipment per model) ════════
  // [printed words, rule they open]; longest first.
  const LINKS = [
    ['Cannon of the Sky-titans', 'Cannon of the Sky-Titans'], ['Scraplauncher catapult', 'Scraplauncher Catapult'], ['Sphere of Frost-wreathed Ice', 'Sphere of Frost-wreathed Ice'],
    ['great throwing spears', 'Great Throwing Spears'], ['throwing weapons', 'Throwing Weapon'], ['leadbelcher guns', 'Leadbelcher Gun'], ['harpoon launcher', 'Harpoon Launcher'],
    ['Grimfrost weapons', 'Grimfrost Weapon'], ['Monstrous tusks', 'Monstrous Tusks'], ['Horns of stone', 'Horns of Stone'], ['distensible jaw', 'Distensible Jaw'],
    ['flaming breath', 'Flaming Breath (Ogre Kingdoms)'], ['great weapons', 'Great Weapon'], ['Wicked claws', 'Wicked Claws'], ['Giant’s club', 'Giant\'s Club'],
    ['heavy armour', 'Heavy Armour'], ['light armour', 'Light Armour'], ['hand weapons', 'Hand Weapon'], ['hand weapon', 'Hand Weapon'], ['Great tusks', 'Great Tusks'], ['chaintrap', 'Chaintrap'],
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
  const perModel = (line) => {
    const m = line.match(/^([^:]+): (.+)$/);
    return m ? { model: m[1], line: m[2] } : { model: null, line };
  };
  const profile = (keys, stats, { troop, baseSize, armour, equipment, rules, notes, weapons } = {}) => {
    for (const key of [keys].flat()) overlay.profiles[key] = {
      stats: structuredClone(stats), replaceStats: true,
      ...(troop ? { troopType: troop } : {}),
      ...(baseSize ? { baseSize } : {}),
      ...(armour ? { armourValue: armour } : {}),
      ...(equipment ? { equipment: [...equipment], equipmentLinks: equipment.map(linksIn) } : {}),
      ...(weapons ? { equipmentPerModel: weapons.map(perModel) } : {}),
      ...(rules ? { specialRules: [...rules] } : {}),
      ...(notes ? { notes: [...notes] } : {}),
    };
  };
  const troop = (id) => after(id, 'Troop Type:');
  const baseSize = (id) => after(id, 'Base Size:');
  const armour = (id) => after(id, 'Armour Value:');
  const equip = (id) => [after(id, 'Equipment:')];
  const split = (value) => value.split(/,(?![^()]*\))/).map((r) => r.trim()).filter(Boolean);

  // A mounted character shares the model with an Ogre Crew that has weapons of its own (BS and Strength differ).
  const crewLine = `Ogre Crew: ${need('b0323', 'Hand weapon and harpoon launcher')}`;
  need('b0341', 'Hand weapon and harpoon launcher');
  const withCrew = (name, line) => [`${name}: ${line}`, items('b0318')[0], items('b0336')[0], crewLine];
  const overlord = { troop: 'Monstrous infantry (character)', baseSize: '40 x 40 mm', equipment: ['Hand weapon and light armour'], notes: [textOf('b0139'), textOf('b0140')] };
  profile('tyrant', [overlordStats[0]], { ...overlord, weapons: withCrew('Tyrant', overlord.equipment[0]) });
  profile('bruiser', [overlordStats[1]], { ...overlord, weapons: withCrew('Bruiser', overlord.equipment[0]) });
  const emissary = { troop: troop('b0143'), baseSize: baseSize('b0144'), equipment: equip('b0145'), notes: [textOf('b0146')] };
  profile('slaughtermaster', [emissaryStats[0]], emissary);
  profile('butcher', [emissaryStats[1]], emissary);
  profile('hunter', hunterStats, { troop: troop('b0159'), baseSize: baseSize('b0160'), equipment: equip('b0161'), weapons: withCrew('Hunter', equip('b0161')[0]), notes: [textOf('b0169'), textOf('b0170')] });
  profile('firebelly', firebellyStats, { troop: troop('b0174'), baseSize: baseSize('b0175'), equipment: equip('b0176'), notes: [textOf('b0177')] });
  profile('ogre bulls', bullStats, { troop: troop('b0186'), baseSize: baseSize('b0187'), equipment: equip('b0189') });
  profile('ironguts', irongutStats, { troop: troop('b0197'), baseSize: baseSize('b0198'), equipment: equip('b0200') });
  profile(['leadbelchers', 'leadbelchers renegade'], leadbelcherStats, { troop: troop('b0207'), baseSize: baseSize('b0208'), equipment: equip('b0210') });
  profile('gnoblar trappers', trapperStats, { troop: troop('b0219'), baseSize: baseSize('b0220'), equipment: equip('b0222') });
  profile('maneaters', maneaterStats, { troop: troop('b0228'), baseSize: baseSize('b0229'), equipment: equip('b0231') });
  profile('gnoblar fighters', fighterStats, { troop: troop('b0242'), baseSize: baseSize('b0243'), equipment: equip('b0245') });
  profile('yhetees', yheteeStats, { troop: troop('b0249'), baseSize: baseSize('b0250'), equipment: equip('b0252') });
  profile('sabretusk pack', sabretuskStats, { troop: troop('b0258'), baseSize: baseSize('b0259'), equipment: equip('b0261') });
  profile('mournfang cavalry', mournfangStats, { troop: troop('b0266'), baseSize: baseSize('b0267'), equipment: items('b0269'), weapons: items('b0269') });
  profile('ironblaster', ironblasterStats, { troop: troop('b0284'), baseSize: baseSize('b0285'), armour: armour('b0287'), equipment: items('b0288'), rules: split(rulesLine('b0289')), weapons: items('b0288') });
  profile('gnoblar scraplauncher', scraplauncherStats, { troop: troop('b0298'), baseSize: baseSize('b0299'), armour: armour('b0301'), equipment: items('b0302'), rules: split(rulesLine('b0303')), weapons: items('b0302') });
  profile('stonehorn riders', stonehornStats, { troop: troop('b0314'), baseSize: baseSize('b0315'), armour: armour('b0317'), equipment: items('b0318'), rules: split(rulesLine('b0324')), weapons: [...items('b0318'), crewLine] });
  profile('thundertusk riders', thundertuskStats, { troop: troop('b0332'), baseSize: baseSize('b0333'), armour: armour('b0335'), equipment: items('b0336'), rules: split(rulesLine('b0342')), weapons: [...items('b0336'), crewLine] });
  // As a character's mount: "the character replaces the Ogre Beast Rider".
  profile('stonehorn', [row('Stonehorn', '7 3 - 6 6 5 2 4 -'), row('Ogre Crew', '- 3 3 4 - - 2 3 7')], {
    troop: troop('b0314'), baseSize: baseSize('b0315'), armour: armour('b0317'), equipment: [items('b0318')[0]], rules: split(rulesLine('b0324')), notes: [textOf('b0328'), textOf('b0330')],
  });
  profile('thundertusk', [row('Thundertusk', '6 3 - 6 6 5 2 4 -'), row('Ogre Crew', '- 3 3 4 - - 2 3 7')], {
    troop: troop('b0332'), baseSize: baseSize('b0333'), armour: armour('b0335'), equipment: [items('b0336')[0]], rules: split(rulesLine('b0342')), notes: [textOf('b0347'), textOf('b0349')],
  });
  profile('giant', giantStats, { troop: troop('b0351'), baseSize: baseSize('b0352'), equipment: equip('b0353') });
  profile('gorger', gorgerStats, { troop: troop('b0376'), baseSize: baseSize('b0377'), equipment: equip('b0378') });

  // ════════ RULES ════════
  /** `slugs`: every base record (alias, faction-tagged copy) this rule replaces for this pack. No slugs = a new
   *  pack rule, `<key>-renegade-v2`. */
  const rule = (key, name_en, body, { slugs = [key], ...more } = {}) => {
    for (const slug of slugs) if (!baseRules[slug]) throw new Error(`Rule ${name_en}: base slug ${slug} is gone`);
    if (!slugs.length) overlay.rules[key] = { name_en, body: structuredClone(body), ...structuredClone(more), overrides: null };
    for (const slug of slugs) overlay.rules[slug] = { name_en, body: structuredClone(body), ...structuredClone(more), overrides: slug };
  };
  const NEW = { slugs: [] };
  rule('bellowers-and-musicians', 'Bellowers & Musicians', under('h0012', 'Bellowers & Musicians', 'b0069'));
  rule('ogre-kingdoms-charge', 'Ogre Kingdoms Charge', under('h0014', 'Ogre Kingdoms Charge', 'b0071', 'b0072', 'b0073'), NEW);
  rule('ravenous-hunger', 'Ravenous Hunger', under('h0015', 'Ravenous Hunger', 'b0074'));
  rule('largely-insignificant', 'Largely Insignificant', under('h0016', 'Largely Insignificant', 'b0075'));
  rule('look-out-gnoblar', 'Look-Out Gnoblar', under('h0017', 'Look-Out Gnoblar', 'b0076'));
  rule('numbing-chill', 'Numbing Chill', under('h0018', 'Numbing Chill', 'b0077'));
  rule('ogre-club', 'Ogre Club', under('h0019', 'Ogre Club', 'b0078', 'b0079'), NEW);
  rule('big-names', 'Big Names', under('h0020', 'Big Names', 'b0080'));
  rule('ogre-kingdoms-magic-items', 'Ogre Kingdoms Magic Items', [...under('h0029', 'Ogre Kingdoms Magic Items', 'h0030'), textOf('b0091')]);
  rule('bull-charge', 'Bull Charge', under('h0069', 'Bull Charge', 'b0141'));
  rule('butchers-cauldron', 'Butcher’s Cauldron', [...under('h0073', 'Butcher’s Cauldron', 'b0155'), { lijst: items('b0156') }, textOf('b0157')]);
  rule('running-with-the-pack', 'Running With The Pack', under('h0076', 'Running With The Pack', 'b0171'), { slugs: ['running-with-the-pack', 'running-with-the-pack-renegade'] });
  rule('blessings-of-the-volcano-god', 'Blessings Of The Volcano God', under('h0079', 'Blessings Of The Volcano God', 'b0181'));
  rule('character-mounts', 'Character Mounts', [...under('h0080', 'Character Mounts', 'b0183'), textOf('h0081'), { lijst: items('b0184') }], NEW);
  rule('traps-and-snares', 'Traps & Snares', under('h0086', 'Traps & Snares', 'b0225'));
  rule('entourage', 'Entourage', under('h0087', 'Entourage', 'b0226'), NEW);
  rule('mournfang-charge', 'Mournfang Charge', under('h0095', 'Mournfang Charge', 'b0280', 'b0281', 'b0282'));
  rule('deluge-of-sharp-instruments', 'Deluge of Sharp Instruments', under('h0104', 'Deluge of Sharp Instruments', 'b0307'), NEW);
  rule('thunderous-charge', 'Thunderous Charge', under('h0110', 'Thunderous Charge', 'b0326'));
  rule('stone-skeleton', 'Stone Skeleton', under('h0111', 'Stone Skeleton', 'b0327'));
  rule('smooth-ride', 'Smooth Ride', under('h0116', 'Smooth Ride', 'b0346'), NEW);

  /** "1 Kaboom! …" → ['1', 'Kaboom! …'], with every following block that belongs to the same row. */
  const results = (...groups) => groups.map((ids) => {
    const [, die, text] = ids.map(textOf).join(' ').match(/^(\d(?:-\d)?) (.+)$/);
    return [die, text];
  });
  const d6 = (resultRows) => ({ headers: ['D6', 'Result'], rows: resultRows });
  need('h0099', 'D6 Result'); need('h0106', 'D6 Result'); need('h0120', 'D6 Result');
  const cannonMisfire = d6(results(['b0292'], ['b0293', 'b0294'], ['b0295'], ['b0296']));
  const scrapMisfire = d6(results(['b0308'], ['b0309', 'b0310'], ['b0311'], ['b0312']));
  need('h0098', 'Ironblaster Misfire Table'); need('h0105', 'Scraplauncher Catapult Misfire Table');
  rule('ironblaster-misfire-table', 'Ironblaster Misfire Table', [{ tabel: cannonMisfire }], NEW);
  rule('scraplauncher-catapult-misfire-table', 'Scraplauncher Catapult Misfire Table', [{ tabel: scrapMisfire }], NEW);

  // Giant (b0356-b0372). The numbers 1, 2, 5 and 6 are list numbering in the document and get lost in its text
  // export; only "3-4" is printed as text. With 3-4 in the middle, the five rows in order are 1, 2, 3-4, 5, 6.
  const mightySwing = need('b0361', '3-4 Mighty Swing:') && textOf('b0361').slice(4);
  const giantAttacks = [
    ['1', `${items('b0358')[0]} ${textOf('b0359')}`], ['2', textOf('b0360')], ['3-4', mightySwing],
    ['5', `${items('b0362')[0]} ${textOf('b0363')}`], ['6', `${items('b0364')[0]} ${textOf('b0365')}`],
  ];
  rule('giant-attacks', 'Giant Attacks', [...under('h0118', '*Giant Attacks', 'b0356', 'b0357'), { kop: textOf('h0119') }, { tabel: d6(giantAttacks) }]);
  for (const [i, [slug, name, label]] of [
    ['eadbutt-giant', '\'Eadbutt', '’Eadbutt'], ['belly-flop', 'Belly Flop', 'Belly Flop'], ['mighty-swing-giant', 'Mighty Swing', 'Mighty Swing'],
    ['thump-with-club', 'Thump With Club', 'Thump With Club'], ['jump-up-and-down', 'Jump Up & Down', 'Jump Up & Down'],
  ].entries()) {
    const value = giantAttacks[i][1];
    if (!value.startsWith(`${label}: `)) throw new Error(`Giant attack ${i}: "${value.slice(0, 40)}"`);
    rule(slug, name, [value.slice(label.length + 2)]);
  }
  rule('pick-up-and', 'Pick Up And...', [
    ...under('h0121', '*Pick Up And…', 'b0366', 'b0367'), { lijst: items('b0368') }, textOf('b0369'), { lijst: items('b0370') }, textOf('b0371'), textOf('b0372'),
  ]);

  // ── weapons ──
  /** The printed row is checked as one string; a typographic inch sign becomes a plain one. */
  const printed = (id, expected, value) => { need(id, expected); return value.map((v) => v.replace(/”/g, '"')); };
  const HEAD = ['', 'R', 'S', 'AP', 'Special Rules'];
  /** A weapon: its rule page plus every profile record that the loadout, the calculator and the sheets read. */
  const weapon = (name, [range, strength, ap, specialRules], notes, slugs, profileSlugs = slugs.map((s) => `${s}-profile`)) => {
    const weaponProfile = { range, strength, ap, specialRules };
    for (const slug of slugs) overlay.rules[slug] = { name_en: name, overrides: slug, body: [...notes], weaponProfile };
    for (const slug of profileSlugs) overlay.rules[slug] = { name_en: `${name} (Profile)`, overrides: slug, body: [...notes], weaponProfile: { ...weaponProfile } };
  };
  /** Two rows under one name: one page with both, and one record per row ([row name, cells, record slugs]). */
  const twoModes = (name, notes, slugs, modes, more = {}) => {
    for (const slug of slugs) overlay.rules[slug] = { name_en: name, overrides: slug, body: [...notes, ...(more.body ?? [])], tables: [{ headers: HEAD, rows: modes.map(([mode, cells]) => [mode, ...cells]) }] };
    for (const [mode, [range, strength, ap, specialRules], records] of modes) for (const slug of records) {
      overlay.rules[slug] = { name_en: `${name} ${mode} (Profile)`, overrides: slug, body: [...notes], weaponProfile: { range, strength, ap, specialRules } };
    }
  };

  need('h0060', 'Harpoon Launcher');
  weapon('Harpoon Launcher', printed('b0120', 'Harpoon launcher 36" 6 -2 Cumbersome, Multiple Wounds (2), Through & Through', ['36"', '6', '-2', 'Cumbersome, Multiple Wounds (2), Through & Through']), [textOf('b0121')], ['harpoon-launcher']);
  twoModes('Ogre Kingdoms Ironfist', [textOf('b0123')], ['ogre-kingdoms-ironfist'], [
    ['Stab', printed('b0122', 'Stab Combat S -1 Requires Two Hands', ['Combat', 'S', '-1', 'Requires Two Hands']), ['ogre-kingdoms-ironfist-profile']],
    ['Smash', printed('b0122', 'Smash Combat S - Extra Attacks (+1), Requires Two Hands', ['Combat', 'S', '-', 'Extra Attacks (+1), Requires Two Hands']), ['ogre-kingdoms-ironfist-combat-profile']],
  ]);
  weapon('Ogre Pistol', printed('b0124', 'Ogre pistol 24" 4 -1 Armour Bane (1), Quick Shot', ['24"', '4', '-1', 'Armour Bane (1), Quick Shot']), [], ['ogre-pistol']);
  need('b0126', 'Quick Shot');
  twoModes('Brace of Ogre Pistols', [textOf('b0128')], ['brace-of-ogre-pistols'], [
    ['Ranged', printed('b0125', 'Ranged 24" 4 -1 Armour Bane (1), Multiple Shots (2),', ['24"', '4', '-1', 'Armour Bane (1), Multiple Shots (2), Quick Shot']), ['brace-of-ogre-pistols-ranged-profile']],
    ['Combat', printed('b0127', 'Combat Combat S - Extra Attacks (1), Requires Two Hands', ['Combat', 'S', '-', 'Extra Attacks (1), Requires Two Hands']), ['brace-of-ogre-pistols-combat-profile']],
  ]);
  weapon('Chaintrap', printed('b0129', 'Chaintrap 12" S+1 - Killing Blow', ['12"', 'S+1', '-', 'Killing Blow']), [textOf('b0130')], ['chaintrap']);
  weapon('Blood Vulture', printed('b0131', 'Blood vulture 36" 4 -1 Ignores Cover, Move & Shoot, Quick Shot', ['36"', '4', '-1', 'Ignores Cover, Move & Shoot, Quick Shot']), [], ['blood-vulture']);
  need('b0172', 'spears');
  weapon('Great Throwing Spears', printed('b0172', 'Great throwing 12" S+1 -1 Move & Shoot, Quick Shot', ['12"', 'S+1', '-1', 'Move & Shoot, Quick Shot']), [], ['great-throwing-spears']);
  // The loadout drops "{ogre kingdoms}" before it looks for "<name>-profile", so that untagged record is needed too.
  weapon('Flaming Breath', printed('b0182', 'Flaming breath N/A 4 -1 Breath Weapon, Flaming Attacks', ['N/A', '4', '-1', 'Breath Weapon, Flaming Attacks']), [], ['flaming-breath-ogre-kingdoms'], ['flaming-breath-ogre-kingdoms-profile', 'flaming-breath-profile']);
  twoModes('Leadbelcher Gun', [textOf('b0217')], ['leadbelcher-gun', 'leadbelcher-gun-renegade'], [
    ['Solid Shot', printed('b0216', 'Solid shot 24" 5 -2 Armour Bane (1), Cumbersome, Multiple Wounds (2)', ['24"', '5', '-2', 'Armour Bane (1), Cumbersome, Multiple Wounds (2)']), ['leadbelcher-gun-profile', 'leadbelcher-gun-solid-shot-profile']],
    ['Scatter Shot', printed('b0216', 'Scatter shot 18" 4 -1 Armour Bane (1), Multiple Shots (D3)', ['18"', '4', '-1', 'Armour Bane (1), Multiple Shots (D3)']), ['leadbelcher-gun-ranged-profile', 'leadbelcher-gun-scatter-shot-profile', 'leadbelcher-gun-scatter-shot-renegade-profile']],
  ]);
  weapon('Grimfrost Weapon', printed('b0256', 'Grimfrost weapon Combat S -1 Armour Bane (1), Magical Attacks', ['Combat', 'S', '-1', 'Armour Bane (1), Magical Attacks']), [], ['grimfrost-weapon']);
  weapon('Monstrous Tusks', printed('b0279', 'Monstrous tusks Combat S -1 Armour Bane (1)', ['Combat', 'S', '-1', 'Armour Bane (1)']), [], ['monstrous-tusks']);
  twoModes('Cannon of the Sky-Titans', [textOf('b0291')], ['cannon-of-the-sky-titans', 'cannon-of-the-sky-titans-renegade'], [
    ['Solid Shot', printed('b0290', 'Solid shot 36" 10 -3 Armour Bane (2), Cannon Fire, Cumbersome, Multiple Wounds (D3+1)', ['36"', '10', '-3', 'Armour Bane (2), Cannon Fire, Cumbersome, Multiple Wounds (D3+1)']), ['cannon-of-the-sky-titans-profile', 'cannon-of-the-sky-titans-solid-shot-profile']],
    ['Scatter Shot', printed('b0290', 'Scatter shot 12” 4 -1 Cumbersome, Needs More Nails', ['12”', '4', '-1', 'Cumbersome, Needs More Nails']), ['cannon-of-the-sky-titans-ranged-profile', 'cannon-of-the-sky-titans-scatter-shot-profile']],
  ], { body: [{ kop: textOf('h0098') }, { tabel: cannonMisfire }] });
  need('b0305', 'catapult Deluge of Sharp Instruments');
  weapon('Scraplauncher Catapult', printed('b0304', 'Scraplauncher 12-48" 3 (4) - (-2) Bombardment, Cumbersome,', ['12-48"', '3 (4)', '- (-2)', 'Bombardment, Cumbersome, Deluge of Sharp Instruments']), [textOf('b0306')], ['scraplauncher-catapult']);
  overlay.rules['scraplauncher-catapult'].body.push({ kop: textOf('h0105') }, { tabel: structuredClone(scrapMisfire) });
  weapon('Horns of Stone', printed('b0325', 'Horns of stone Combat S -2 -', ['Combat', 'S', '-2', '-']), [], ['horns-of-stone']);
  weapon('Great Tusks', printed('b0343', 'Great tusks Combat S -1 Armour Bane (2)', ['Combat', 'S', '-1', 'Armour Bane (2)']), [], ['great-tusks']);
  weapon('Sphere of Frost-wreathed Ice', printed('b0344', 'Sphere of 6-24” 3(6) -1(-2) Bombardment, Cumbersome, Multiple Frost-wreathed Ice Wounds (D3)', ['6-24”', '3(6)', '-1(-2)', 'Bombardment, Cumbersome, Multiple Wounds (D3)']), [textOf('b0345')], ['sphere-of-frost-wreathed-ice']);
  weapon('Giant\'s Club', printed('b0373', 'Giant’s club Combat * * *', ['Combat', '*', '*', '*']), [textOf('b0374')], ['giants-club']);
  weapon('Wicked Claws', printed('b0381', 'Wicked claws Combat S -2 -', ['Combat', 'S', '-2', '-']), [], ['wicked-claws']);
  weapon('Distensible Jaw', printed('b0381', 'Distensible jaw Combat S - Killing Blow,', ['Combat', 'S', '-', 'Killing Blow']), [textOf('b0382')], ['distensible-jaw']);

  // ════════ LORE OF THE GREAT MAW ════════
  const fields = (value) => {
    const m = value.match(/^Type: (.+?) Casting Value: (.+?) Range: (.+)$/);
    if (!m) throw new Error(`Spell fields: "${value}"`);
    return { tabel: { headers: [], rows: [['Type', m[1]], ['Casting Value', m[2]], ['Range', m[3]]] } };
  };
  const spells = [
    { name: under('h0057', 'Toothcracker') && 'Toothcracker', rows: fields(textOf('b0114')), effect: `${textOf('b0115')} ${textOf('b0116')}` },
    { name: under('h0058', 'Trollguts') && 'Trollguts', rows: fields(`${textOf('b0117')} ${textOf('b0118')}`), effect: textOf('b0119') },
  ];
  rule('lore-of-the-great-maw', 'Lore of the Great Maw', [
    ...under('h0056', 'Lore Of The Great Maw', 'b0113'), ...spells.flatMap((s) => [{ kop: s.name }, s.rows, s.effect]),
  ], { slugs: ['lore-of-the-great-maw', 'lore-of-the-great-maw-renegade'] });
  for (const s of spells) rule(`spell-${s.name.toLowerCase()}`, s.name, [s.rows, s.effect]);
  overlay.lores = { 'lore-of-the-great-maw': { name: 'Lore of the Great Maw', spells: spells.map((s) => ({ slug: `spell-${s.name.toLowerCase()}`, name: s.name, number: null, signature: true })) } };

  // ════════ MAGIC ITEMS AND BIG NAMES ════════
  const characters = ['tyrant', 'bruiser', 'slaughtermaster', 'butcher', 'hunter'];
  /** A restriction printed with the item; `note` is the document's sentence. */
  const restrict = (id, note, limits) => ({ restrict: { ...limits, note: need(id, note) } });
  // Common items are marked with an asterisk (b0091): more than one model may carry them.
  const common = { onePerArmy: false, stackable: true };
  // [catalogue name, slug, heading block, points, text blocks, weapon row, extra fields]
  const itemRows = [
    ['Thundermace', 'thundermace', 'h0032', 90, ['b0093'], printed('b0092', 'Thundermace Combat S+2 -2 Armour Bane (1), Magical Attacks, Requires Two Hands, Strike Last', ['Combat', 'S+2', '-2', 'Armour Bane (1), Magical Attacks, Requires Two Hands, Strike Last'])],
    ['Tenderiser', 'tenderiser', 'h0033', 70, [], printed('b0094', 'Tenderiser Combat S+2 -3 Extra Attacks (+1), Magical Attacks, Multiple Wounds (D3), Strike Last', ['Combat', 'S+2', '-3', 'Extra Attacks (+1), Magical Attacks, Multiple Wounds (D3), Strike Last'])],
    ['Skullplucker', 'skullplucker', 'h0034', 45, [], printed('b0095', 'Skullplucker Combat S - Killing Blow, Magical Attacks, Strike First', ['Combat', 'S', '-', 'Killing Blow, Magical Attacks, Strike First'])],
    ['Bloodcleaver', 'bloodcleaver', 'h0035', 30, ['b0097'], printed('b0096', 'Bloodcleaver Combat +1 -1 Magical Attacks', ['Combat', '+1', '-1', 'Magical Attacks']),
      restrict('b0097', 'Emissaries of the Great Maw only.', { unitIds: ['slaughtermaster', 'butcher'] })],
    ['Gut Maw', 'gut-maw', 'h0038', 45, ['b0098']],
    ['Mastodon Armour', 'mastodon-armour', 'h0039', 40, ['b0099']],
    ['Spangleshard', 'spangleshard', 'h0041', 30, ['b0100']],
    ['Cathayan Jet Pendant*', 'cathayan-jet-pendant', 'h0042', 10, ['b0101'], null, common],
    ['Dragonhide Banner', 'dragonhide-banner', 'h0044', 80, ['b0102']],
    ['Rune Maw', 'rune-maw', 'h0045', 40, ['b0103']],
    ['Cannibal Totem', 'cannibal-totem', 'h0046', 30, ['b0104']],
    ['Bull Standard', 'bull-standard', 'h0047', 20, ['b0105']],
    ['Jade Lion', 'jade-lion', 'h0049', 25, ['b0106']],
    ['Daemon-Slayer Scars*', 'daemon-slayer-scars', 'h0050', 20, ['b0107'], null, common],
    ['Fistful of Laurels*', 'fistful-of-laurels', 'h0051', 15, ['b0108'], null, common],
    ['Halfling Cookbook', 'halfling-cookbook', 'h0053', 30, ['b0109']],
    ['Hellheart', 'hellheart', 'h0054', 20, ['b0110']],
    ['Grut\'s Sickle', 'grut-s-sickle', 'h0055', 40, ['b0111', 'b0112']],
  ];
  const once = { maxPerArmy: 1 };
  const bigNameRows = [
    ['Beastkiller', 'beastkiller', 'h0021', 40, ['b0081', 'b0082'], null, restrict('b0081', '0-1 per army. Hunter only.', { unitIds: ['hunter'], ...once })],
    ['Mawseeker', 'mawseeker', 'h0022', 30, ['b0083'], null, restrict('b0083', '0-1 per army.', once)],
    ['Wallcrusher', 'wallcrusher', 'h0023', 30, ['b0084', 'b0085']],
    ['Mountaineater', 'mountaineater', 'h0024', 25, ['b0086'], null, restrict('b0086', '0-1 per army.', once)],
    ['Giantbreaker', 'giantbreaker', 'h0025', 20, ['b0087']],
    ['Kineater', 'kineater', 'h0026', 15, ['b0088'], null, restrict('b0088', 'Characters only.', { unitIds: characters })],
    ['Longstrider', 'longstrider', 'h0027', 20, ['b0089'], null, restrict('b0089', 'Models whose troop type is ‘infantry’ only.', { notMounted: true })],
    ['Deathcheater', 'deathcheater', 'h0028', 5, ['b0090']],
  ];
  const itemText = read('owb/magic-item-text.json');
  const texts = itemText.items ?? itemText;
  const plain = (value) => value.toLowerCase().replace(/’/g, '\'');
  const build = (list, itemSet, defaults) => {
    const names = new Set(itemSet.map(([name]) => plain(name)));
    for (const i of itemBase[list]) if (!names.has(plain(i.name_en)) && i.name_en !== 'Tooth-Gnoblar*') throw new Error(`${list}: "${i.name_en}" is not in the document`);
    return itemSet.map(([name_en, slug, heading, points, ids, weaponRow, more = {}]) => {
      // The LAST entry of a name is the one applyOverlayItems patches.
      const found = itemBase[list].filter((i) => plain(i.name_en) === plain(name_en)).at(-1);
      if (!found) throw new Error(`Missing source item ${name_en}`);
      if (!plain(textOf(heading)).startsWith(plain(name_en)) || plain(textOf(heading)) !== `${plain(name_en)} ${points} points`) throw new Error(`${heading}: expected ${name_en} ${points}, found "${textOf(heading)}"`);
      overlay.magicItemText[slug] = {
        body: ids.map(textOf).join('\n'),
        ...(weaponRow ? { profiel: [{ naam: texts[slug]?.profiel?.[0]?.naam ?? `${name_en} (Profile)`, range: weaponRow[0], strength: weaponRow[1], ap: weaponRow[2], specialRules: weaponRow[3] }] } : {}),
      };
      // Tagged for this pack, so a second catalogue entry with the same name and another price drops out.
      return { name: found.name, name_en, points, type: found.type, ...(points !== found.points ? { _was: found.points } : {}), ...defaults, ...more, armyComposition: PACK_ID };
    });
  };
  const toothGnoblar = itemBase['ogre-kingdoms'].find((i) => i.name_en === 'Tooth-Gnoblar*');
  need('b0033', 'Removed the Tooth-Gnoblar');
  overlay.magicItems = {
    // Removed from the list: an older list still shows and prices it, but it is not offered.
    'ogre-kingdoms': [...build('ogre-kingdoms', itemRows, { onePerArmy: true, stackable: false }), { name: toothGnoblar.name, name_en: toothGnoblar.name_en, points: toothGnoblar.points, type: toothGnoblar.type, foreign: true }],
    // A Big Name without "0-1 per army" has no army limit; the ones with it carry `restrict`.
    'big-names': build('big-names', bigNameRows, { onePerArmy: false }),
  };

  // Provenance, shown by the MCP ("changed: …"): compared with the catalogue, in the compiler's vocabulary.
  const allOptions = (list) => (list ?? []).flatMap((o) => [o, ...allOptions(o.options)]);
  for (const [id, patch] of Object.entries(overlay.units)) {
    const u = unit(id);
    const differs = (p) => {
      const source = allOptions(u[p.group]).find((o) => sameName(o.name_en, p.name_en));
      if (p.action === 'upsert' || !source || p.renameTo) return true;
      if (p.points != null && p.points !== (source.points ?? 0)) return true;
      if (p.points && p.perModel != null && !!p.perModel !== !!source.perModel) return true;
      return Object.entries(p.option ?? {}).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(source[key]));
    };
    const gear = (p) => p.group === 'equipment' || p.group === 'armor';
    const changed = [
      patch._was != null && 'points',
      ['minimum', 'maximum'].some((key) => patch[key] != null && patch[key] !== (u[key] ?? 0)) && 'unit-size',
      patch.specialRules && patch.specialRules !== u.specialRules?.name_en && 'special-rules',
      (patch.options ?? []).some((p) => gear(p) && differs(p)) && 'equipment',
      ((patch.options ?? []).some((p) => !gear(p) && differs(p)) || patch.replace) && 'options',
    ].filter(Boolean);
    if (changed.length) patch._changed = changed;
  }

  // Nothing from the previous version may survive in what the app reads.
  // (`name_en` of a renaming patch is the catalogue's own label, needed to find the slot.)
  const all = JSON.stringify(overlay, (key, value) => (value && typeof value === 'object' && value.renameTo ? { ...value, name_en: undefined } : value));
  for (const stale of ['Ogre Charge', 'Chill breath', 'chill breath', 'Monstrous Ranks', 'Flammable', 'Armoured Hide (2)', 'D6 Result', 'R S AP', '&deg;']) {
    if (all.includes(stale)) throw new Error(`Stale text in the Ogre Kingdoms overlay: ${stale}`);
  }
  return overlay;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const url = new URL(`../public/renegade/${PACK_ID}.json`, import.meta.url);
  const overlay = correctOgreKingdomsV2Dec2026(JSON.parse(readFileSync(url, 'utf8')));
  writeFileSync(url, `${JSON.stringify(overlay, null, 2)}\n`);
  console.log(`Ogre Kingdoms V${VERSION} data applied (idempotent).`);
}
