// 28-11-2026: beperkingen op OPTIE-niveau en voorwaardelijke composition-rules.
//  1. Optie-notities ("0-1 unit of Slayers with a Unit Strength of 10 or less", "0-1 character per
//     1000 points", "Only if Ungrim Ironfist is not in your list") worden getoetst waar ze eenduidig zijn.
//  2. OWB's requires/perUnit/requiresGeneral/requiresMagicItem/min-regels uit composition-rules.json
//     worden getoetst zoals validation.js het doet, alleen waar de notitie van de unit het noemt.
//  3. Geen valse meldingen: legale lijsten blijven schoon, en validate() gooit nergens.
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

const json = (p) => JSON.parse(fs.readFileSync(path.join(root, 'public', p), 'utf8'));
const META = json('owb/the-old-world.json');
const ITEMS = json('owb/magic-items.json');
const RULES = json('owb/composition-rules.json');
const overlay = (comp) => (O.OVERLAY_FILES[comp] ? json(`renegade/${O.OVERLAY_FILES[comp]}`) : null);
function ctx(army, comp) {
  const ov = overlay(comp);
  const cat = O.catalogueFor(json(`owb/${army}.json`), comp, ov);
  const items = O.itemsFor(ITEMS, comp, ov);
  const unit = (id) => B.CATEGORIES.flatMap((c) => cat[c] ?? []).find((u) => u.id === id);
  const getUnit = (c, id) => B.findUnit(cat, c, id);
  return { cat, items, unit, getUnit };
}
let n = 0;
const keyOf = (unit, group, name) => {
  const i = B.groupItems(unit, group).findIndex((o) => o.name_en === name && !o.hidden);
  assert.ok(i >= 0, `${unit.id}: geen ${group} "${name}"`);
  return `${group}/${i}`;
};
const entry = (unit, cat, extra = {}) => ({ uid: `e${++n}`, cat, unitId: unit.id, count: Math.max(1, unit.minimum ?? 1), opts: [], ...extra });
const lijst = (comp, entries, points = 2000, rule = 'open-war') => ({ composition: comp, rule, points, entries });
const run = (c, comp, entries, points, rule) => B.validate(lijst(comp, entries, points, rule), c.getUnit, c.items, undefined, RULES);
const heeft = (v, re) => v.warnings.some((w) => re.test(w));
const voor = (v, uid, re) => v.entryWarnings.some((w) => w.uid === uid && re.test(w.message));
// Optie-beperkingen zijn NIET BLOKKEREND (review 28-11-2026): ze staan in `advisories`, nooit in
// `warnings` (die gaan als `fouten` naar de campagne, en de server weigert een lijst met fouten).
const adv = (v, uid, re) => v.advisories.some((w) => w.uid === uid && re.test(w.message));
const advHeeft = (v, re) => v.advisories.some((w) => re.test(w.message));
const nietBlokkerend = (v, re) => {
  assert.ok(!v.warnings.some((w) => re.test(w)), `in warnings: ${v.warnings.join(' | ')}`);
  assert.ok(!v.entryWarnings.some((w) => re.test(w.message)), 'in entryWarnings');
};

// ── Slayer Host ────────────────────────────────────────────────────────────────────────────────
const DW = 'dwarfen-mountain-holds';
const SH = 'slayer-host';
const sh = ctx(DW, SH);
const slayers = (count, ambush = false) => {
  const u = sh.unit('slayers');
  return entry(u, 'special', { count, opts: ambush ? [keyOf(u, 'options', 'Ambushers, Skirmishers')] : [] });
};
const slayerChar = (id, { scouts = false, general = false } = {}) => {
  const u = sh.unit(id);
  const opts = [];
  if (scouts) opts.push(keyOf(u, 'options', 'Scouts'));
  if (general) opts.push(keyOf(u, 'command', 'General'));
  return entry(u, 'characters', { opts });
};
const AMBUSH = /0-1 unit of Slayers with a Unit Strength of 10 or less/;
const SCOUTS = /0-1 character per 1000 points/;

test('parser: de Slayer Host-notities', () => {
  const p = (t) => B.parseCompNote(t, { optie: true }).limits[0];
  assert.deepEqual({ ...p('0-1 unit of Slayers with a Unit Strength of 10 or less'), text: undefined },
    { max: 1, perPoints: null, names: ['Slayers'], usMax: 10, text: undefined });
  assert.equal(p('0-1 character per 1000 points').soort, 'character');
  assert.equal(p('0-1 character per 1000 points').perPoints, 1000);
  assert.deepEqual(p('Only if Ungrim Ironfist is not in your list').alleenZonder, ['Ungrim Ironfist']);
  assert.equal(p('0-1 unit per 1,000 points may purchase a magic standard').aankoop, true);
  // Onduidelijk = niet lezen.
  for (const t of ['0-1 if Frydaal is in the army', '0-1 Close Order and 0-1 Skirmishers per 1000 points',
    '0-1 unit of Outriders in a City-state of Nuln army', '0-1 unit for each character with the Noble Outlaw Infamous Origin',
    'Ambushers OR Scouts', 'Requires Sea Guard Elven Honour', '0-1 unit if Miao Ying is the army\'s General']) {
    assert.equal(B.parseCompNote(t, { optie: true }).limits.length, 0, t);
  }
  // Unit-notities lezen ongewijzigd: "0-1 unit per 1000 points" blijft daar ongelezen.
  assert.equal(B.parseCompNote('0-1 unit per 1000 points').limits.length, 0);
});

test('Slayer Host: twee Slayers-units met Ambushers -> melding met de letterlijke notitie', () => {
  const a = slayers(10, true);
  const b = slayers(8, true);
  const v = run(sh, SH, [a, b], 2000);
  assert.ok(adv(v, a.uid, AMBUSH) && adv(v, b.uid, AMBUSH), JSON.stringify(v.advisories));
  nietBlokkerend(v, AMBUSH);
});

test('Slayer Host: een unit van 10 met Ambushers -> geen melding; 12 -> ook niet (Unit Strength niet getoetst)', () => {
  assert.ok(!advHeeft(run(sh, SH, [slayers(10, true)], 2000), AMBUSH));
  // Bewust: de Unit Strength-helft wordt getoond, niet getoetst (geen betrouwbare US in validate()).
  assert.ok(!advHeeft(run(sh, SH, [slayers(12, true)], 2000), AMBUSH));
  // Een unit zonder de optie telt niet mee.
  assert.ok(!advHeeft(run(sh, SH, [slayers(10, true), slayers(10)], 2000), AMBUSH));
});

test('campagnepad: twee Ambushers-units veranderen `warnings` niet (geen compRules, geen campaignMods)', () => {
  // Precies zoals renderedLists -> deriveList het doet: validate(list, getUnit, items).
  // Groot genoeg dat Core boven de 25% zit: dan heeft de lijst zonder de optie geen enkele warning, en
  // kan de +1/model van de optie geen andere melding laten verschuiven.
  const zonder = [slayerChar('daemon-slayer', { general: true }), slayers(25, true), slayers(25)];
  const met = [zonder[0], zonder[1], { ...zonder[2], opts: slayers(10, true).opts }];
  const vZonder = B.validate(lijst(SH, zonder, 2000), sh.getUnit, sh.items);
  const vMet = B.validate(lijst(SH, met, 2000), sh.getUnit, sh.items);
  assert.deepEqual(vMet.warnings, vZonder.warnings);
  assert.ok(adv(vMet, met[2].uid, AMBUSH), 'de melding staat er wel, als advisory');
});

test('Slayer Host: Scouts op twee characters bij 1000 punten -> melding, bij 2000 niet', () => {
  const d = slayerChar('daemon-slayer', { scouts: true });
  const g = slayerChar('dragon-slayer', { scouts: true });
  const v1000 = run(sh, SH, [d, g, slayers(10)], 1000);
  assert.ok(adv(v1000, d.uid, SCOUTS) && adv(v1000, g.uid, SCOUTS), JSON.stringify(v1000.advisories));
  nietBlokkerend(v1000, SCOUTS);
  assert.ok(!advHeeft(run(sh, SH, [d, g, slayers(10)], 2000), SCOUTS));
  assert.ok(!advHeeft(run(sh, SH, [d, slayerChar('dragon-slayer'), slayers(10)], 1000), SCOUTS));
});

test('Slayer Host: 0-2 Dragon Slayers per unit of Slayers', () => {
  const drie = [1, 2, 3].map(() => slayerChar('dragon-slayer'));
  const re = /0-2 Dragon Slayers per unit of Slayers taken/;
  const v1 = run(sh, SH, [...drie, slayers(10)], 2000);
  assert.ok(drie.every((x) => voor(v1, x.uid, re)), v1.warnings.join('\n'));
  assert.ok(!heeft(run(sh, SH, [...drie, slayers(10), slayers(10)], 2000), re));
});

test('Slayer Host: 0-4 Doomseekers per Daemon Slayer of Dragon Slayer', () => {
  const doom = (k) => Array.from({ length: k }, () => entry(sh.unit('doomseeker'), 'special'));
  const re = /0-4 Doomseekers per Daemon Slayer or Dragon Slayer taken/;
  assert.ok(heeft(run(sh, SH, [slayerChar('daemon-slayer'), ...doom(5)], 3000), re));
  assert.ok(!heeft(run(sh, SH, [slayerChar('daemon-slayer'), ...doom(4)], 3000), re));
  assert.ok(!heeft(run(sh, SH, [slayerChar('daemon-slayer'), slayerChar('dragon-slayer'), slayers(10), ...doom(8)], 3000), re));
  assert.ok(heeft(run(sh, SH, doom(1), 2000), re), 'zonder slayer-character mag er geen');
});

test('Slayer Host: Hammerers alleen met Ungrim Ironfist', () => {
  const ham = entry(sh.unit('hammerers'), 'special');
  const re = /0-1 unit if your army includes Ungrim Ironfist/;
  const zonder = run(sh, SH, [ham], 2000);
  assert.ok(voor(zonder, ham.uid, re), zonder.warnings.join('\n'));
  assert.ok(!heeft(run(sh, SH, [ham, entry(sh.unit('ungrim-ironfist'), 'characters')], 2000), re));
});

test('Slayer Host: General op een Slayer alleen zonder Ungrim Ironfist', () => {
  const d = slayerChar('daemon-slayer', { general: true });
  const re = /Only if Ungrim Ironfist is not in your list/;
  const met = run(sh, SH, [d, entry(sh.unit('ungrim-ironfist'), 'characters')], 2000);
  assert.ok(adv(met, d.uid, re), JSON.stringify(met.advisories));
  nietBlokkerend(met, re);
  assert.ok(!advHeeft(run(sh, SH, [d], 2000), re));
});

// ── Andere legers ──────────────────────────────────────────────────────────────────────────────
test('Empire: "0-1 unit per 1000 points" (Drilled) telt per unit-soort', () => {
  const c = ctx('empire-of-man', 'empire-of-man');
  const ek = c.unit('empire-knights');
  const kp = c.unit('empire-knights-panther');
  const drilled = (u, cat) => entry(u, cat, { opts: [keyOf(u, 'options', 'Drilled')] });
  const re = /Drilled .*0-1 unit per 1000 points/;
  const a = drilled(ek, 'core');
  const b = drilled(ek, 'core');
  const v = run(c, 'empire-of-man', [a, b], 1000);
  assert.ok(adv(v, a.uid, re) && adv(v, b.uid, re), JSON.stringify(v.advisories));
  nietBlokkerend(v, re);
  assert.ok(!advHeeft(run(c, 'empire-of-man', [a, b], 2000), re));
  // Andere unit-soort: eigen teller (de ruimste lezing van een notitie zonder unitnaam).
  assert.ok(!advHeeft(run(c, 'empire-of-man', [a, drilled(kp, 'special')], 1000), re));
});

test('Dark Elves: Veteran gedeeld tussen Warriors en Repeater Crossbowmen', () => {
  const c = ctx('dark-elves', 'dark-elves');
  const w = c.unit('dark-elf-warriors');
  const x = c.unit('repeater-crossbowmen');
  const vet = (u) => entry(u, 'core', { opts: [keyOf(u, 'options', 'Veteran')] });
  const re = /0-1 Dark Elf Warriors or Repeater Crossbowman per 1000 points/;
  const a = vet(w);
  const b = vet(x);
  const v = run(c, 'dark-elves', [a, b], 1000);
  assert.ok(adv(v, a.uid, re) && adv(v, b.uid, re), JSON.stringify(v.advisories));
  nietBlokkerend(v, re);
  assert.ok(!advHeeft(run(c, 'dark-elves', [vet(w), vet(x)], 2000), re));
});

test('Dark Elves: "may purchase a magic standard" telt pas bij een gekochte standaard', () => {
  const c = ctx('dark-elves', 'dark-elves');
  const w = c.unit('dark-elf-warriors');
  const sb = keyOf(w, 'command', 'Standard bearer');
  const re = /may purchase a magic standard/;
  // Twee standaarddragers zonder magic standard: geen melding.
  assert.ok(!advHeeft(run(c, 'dark-elves', [entry(w, 'core', { opts: [sb] }), entry(w, 'core', { opts: [sb] })], 1000), re));
  const e1 = entry(w, 'core', { opts: [sb] });
  const cats = B.magicCategories(w, META.armies.find((a) => a.id === 'dark-elves').items, c.items, e1);
  const banner = cats.find((k) => k.budgetGroup === `opt:command:${sb.split('/')[1]}`);
  assert.ok(banner && banner.items.length, 'standaard-toelage gevonden');
  const item = banner.items.find((i) => (i.points ?? 0) <= (banner.maxPoints ?? Infinity));
  const met = (e) => ({ ...e, opts: [...e.opts, `magic/${banner.id}/${B.magicItemId(item)}`] });
  const e2 = entry(w, 'core', { opts: [sb] });
  const v = run(c, 'dark-elves', [met(e1), met(e2)], 1000);
  assert.ok(adv(v, e1.uid, re) && adv(v, e2.uid, re), JSON.stringify(v.advisories));
  nietBlokkerend(v, re);
  assert.ok(!advHeeft(run(c, 'dark-elves', [met(e1), entry(w, 'core', { opts: [sb] })], 1000), re));
});

test('Ogre Kingdoms: Maneaters "A unit may have 0-2 of these options"', () => {
  const c = ctx('ogre-kingdoms', 'ogre-kingdoms');
  const m = c.unit('maneaters');
  const opts = ['Immune to Psychology', 'Poisoned Attacks', 'Stubborn'].map((nm) => keyOf(m, 'options', nm));
  const re = /A unit may have 0-2 of these options/;
  const e = entry(m, 'special', { opts });
  const v = run(c, 'ogre-kingdoms', [e], 2000);
  assert.ok(adv(v, e.uid, re), JSON.stringify(v.advisories));
  nietBlokkerend(v, re);
  assert.ok(!advHeeft(run(c, 'ogre-kingdoms', [entry(m, 'special', { opts: opts.slice(0, 2) })], 2000), re));
});

test('Battle March: een optie "per 1000 points" is de ene 0-X-keuze', () => {
  const c = ctx('orc-and-goblin-tribes', 'orc-and-goblin-tribes');
  const wr = c.unit('goblin-wolf-rider-mob');
  const ff = entry(wr, 'core', { opts: [keyOf(wr, 'options', 'Feigned Flight')] });
  const bm = /Battle March allows (a single|only one)/;
  // Alleen deze optie: toegestaan (geen "0 allowed" door floor(750/1000)).
  const v1 = run(c, 'orc-and-goblin-tribes', [ff], 750, 'battle-march');
  assert.ok(!heeft(v1, bm) && !advHeeft(v1, bm) && !advHeeft(v1, /Feigned Flight .*allowed/), JSON.stringify(v1.advisories));
  // Twee units met de optie: twee keuzes -> een advisory per unit, maar NIET in warnings (de optie
  // hoogt de blokkerende Battle March-telling niet op).
  const ff2 = entry(wr, 'core', { opts: [keyOf(wr, 'options', 'Feigned Flight')] });
  const v2 = run(c, 'orc-and-goblin-tribes', [ff, ff2], 750, 'battle-march');
  assert.ok(adv(v2, ff.uid, bm) && adv(v2, ff2.uid, bm), JSON.stringify(v2.advisories));
  nietBlokkerend(v2, bm);
});

test('Bretonnia: Knights Errant per unit Knights of the Realm', () => {
  const c = ctx('kingdom-of-bretonnia', 'kingdom-of-bretonnia');
  const ke = entry(c.unit('knights-errant'), 'core');
  const re = /0-1 unit of Knights Errant per unit of Knights of the Realm/;
  assert.ok(voor(run(c, 'kingdom-of-bretonnia', [ke], 2000), ke.uid, re));
  assert.ok(!heeft(run(c, 'kingdom-of-bretonnia', [ke, entry(c.unit('mounted-knights-of-the-realm'), 'core')], 2000), re));
});

test('Daemons: Bloodletters vragen een General van Khorne (requiresGeneral + requiresOption)', () => {
  const c = ctx('daemons-of-chaos', 'daemons-of-chaos');
  const dp = c.unit('daemon-prince');
  const gen = keyOf(dp, 'command', 'General');
  const bl = entry(c.unit('bloodletters-of-khorne'), 'core');
  const re = /If your General is a Daemon of Khorne/;
  const zonder = run(c, 'daemons-of-chaos', [entry(dp, 'characters', { opts: [gen] }), bl], 2000);
  assert.ok(voor(zonder, bl.uid, re), zonder.warnings.join('\n'));
  const khorne = entry(dp, 'characters', { opts: [gen, keyOf(dp, 'options', 'Daemon of Khorne')] });
  assert.ok(!heeft(run(c, 'daemons-of-chaos', [khorne, bl], 2000), re));
});

test('High Elves: Lion Chariot vraagt een General met Chracian Hunter', () => {
  const c = ctx('high-elf-realms', 'high-elf-realms');
  const pr = c.unit('prince');
  const gen = keyOf(pr, 'command', 'General');
  const lc = entry(c.unit('lion-chariot-of-chrace'), 'special');
  const re = /Chracian Hunter Elven Honour/;
  assert.ok(voor(run(c, 'high-elf-realms', [entry(pr, 'characters', { opts: [gen] }), lc], 2000), lc.uid, re));
  const cats = B.magicCategories(pr, META.armies.find((a) => a.id === 'high-elf-realms').items, c.items, entry(pr, 'characters'));
  const hon = cats.find((k) => k.items.some((i) => i.name_en === 'Chracian Hunter'));
  assert.ok(hon, 'Elven Honours-categorie gevonden');
  const met = entry(pr, 'characters', { opts: [gen, `magic/${hon.id}/chracian-hunter`] });
  assert.ok(!heeft(run(c, 'high-elf-realms', [met, lc], 2000), re));
});

test('Minimum: Tomb Kings zonder priester -> "1+ High Priest or Mortuary Priest"', () => {
  const c = ctx('tomb-kings-of-khemri', 'tomb-kings-of-khemri');
  const tk = c.unit('tomb-king');
  const re = /1\+ High Priest or Mortuary Priest/;
  const base = [entry(tk, 'characters', { opts: [keyOf(tk, 'command', 'General')] }), entry(c.unit('skeleton-warriors'), 'core', { count: 20 })];
  assert.ok(heeft(run(c, 'tomb-kings-of-khemri', base, 2000), re));
  assert.ok(!heeft(run(c, 'tomb-kings-of-khemri', [...base, entry(c.unit('mortuary-priest'), 'characters')], 2000), re));
});

test('Reinforcement detachment: geen minimum- of requires-meldingen (die staan in het hoofdleger)', () => {
  const doom = entry(sh.unit('doomseeker'), 'special');
  const l = { ...lijst(SH, [doom], 625), versterking: { basis: 1250 } };
  const v = B.validate(l, sh.getUnit, sh.items, undefined, RULES);
  assert.ok(!heeft(v, /Doomseekers per/), v.warnings.join('\n'));
});

test('geen valse melding: een legale Slayer Host- en Dark Elves-lijst', () => {
  // Slayer Host, 2000: Daemon Slayer General met Scouts, Dragon Slayer, twee Slayers-units (een met
  // Ambushers), 4 Doomseekers. Alles binnen de letterlijke notities.
  const lijstSH = [
    slayerChar('daemon-slayer', { general: true, scouts: true }), slayerChar('dragon-slayer'),
    slayers(10, true), slayers(20),
    ...Array.from({ length: 4 }, () => entry(sh.unit('doomseeker'), 'special')),
  ];
  const vSH = run(sh, SH, lijstSH, 2000);
  const nieuw = /(\(0-|\(Only if|\(If your|\(1\+|Dragon Slayers per|Doomseekers per|Hammerers)/;
  assert.ok(!vSH.warnings.some((w) => nieuw.test(w)), vSH.warnings.join('\n'));
  assert.ok(!advHeeft(vSH, nieuw), JSON.stringify(vSH.advisories));
  // Dark Elves, 2000: Dreadlord General, twee units Warriors (een Veteran), Repeater Crossbowmen.
  const c = ctx('dark-elves', 'dark-elves');
  const dl = c.unit('dark-elf-dreadlord');
  const w = c.unit('dark-elf-warriors');
  const lijstDE = [
    entry(dl, 'characters', { opts: [keyOf(dl, 'command', 'General')] }),
    entry(w, 'core', { count: 20, opts: [keyOf(w, 'options', 'Veteran')] }), entry(w, 'core', { count: 20 }),
    entry(c.unit('repeater-crossbowmen'), 'core', { count: 10 }),
  ];
  const vDE = run(c, 'dark-elves', lijstDE, 2000);
  assert.ok(!vDE.warnings.some((w2) => nieuw.test(w2)), vDE.warnings.join('\n'));
  assert.ok(!advHeeft(vDE, nieuw), JSON.stringify(vDE.advisories));
});

// ── Brede regressie ──────────────────────────────────────────────────────────────────────────
test('elke compositie: lege lijst en een kleine lijst gooien niet', () => {
  let telling = 0;
  for (const a of META.armies) {
    if (!fs.existsSync(path.join(root, 'public/owb', `${a.id}.json`))) continue;
    for (const comp of [...new Set([a.id, ...(a.armyComposition ?? []), ...O.overlayCompsFor(a.id)])]) {
      const c = ctx(a.id, comp);
      for (const rule of ['open-war', 'battle-march']) {
        assert.doesNotThrow(() => run(c, comp, [], 2000, rule), `${comp} leeg`);
        // Een entry per beschikbare unit, met elke optie aangevinkt: alle code-paden, geen crash.
        const entries = B.CATEGORIES.flatMap((cat) => (c.cat[cat] ?? []).filter((u) => B.unitAllowedIn(u, comp)).map((u) => {
          const opts = [];
          for (const { key: g } of B.OPTION_GROUPS) B.groupItems(u, g).forEach((o, i) => { if (!o.hidden) opts.push(`${g}/${i}`); });
          return entry(u, cat, { opts });
        }));
        assert.doesNotThrow(() => run(c, comp, entries, rule === 'battle-march' ? 750 : 2000, rule), `${comp} ${rule}`);
        telling += 1;
      }
    }
  }
  assert.ok(telling > 50, `getoetst: ${telling}`);
});

// ── Unit Strength (review 28-11-2026) ────────────────────────────────────────────────────────────
// Alleen getoetst als de aanroeper `usVoor` meegeeft (de builder, met de rules-index). De campagne-
// route geeft hem niet mee en blijft dus ongewijzigd.
test('Slayer Host: Ambushers op een unit met Unit Strength boven 10 -> melding, alleen met usVoor', () => {
  const T = require(path.join(root, 'src/lib/troopTypes.ts'));
  const usVoor = T.makeUnitStrengthLookup(json('owb/rules-index.json'));
  const metUs = (entries) => B.validate(lijst(SH, entries, 2000), sh.getUnit, sh.items, undefined, RULES, usVoor);
  assert.equal(usVoor('Slayers', 12), 12, 'Slayers zijn infanterie: Unit Strength 1 per model');
  const twaalf = slayers(12, true);
  const v12 = metUs([twaalf]);
  assert.ok(adv(v12, twaalf.uid, /Unit Strength 12 .*0-1 unit of Slayers with a Unit Strength of 10 or less/), JSON.stringify(v12.advisories));
  nietBlokkerend(v12, AMBUSH);
  // Tien of minder: geen melding. Zonder de optie: ook niet, hoe groot ook.
  assert.ok(!advHeeft(metUs([slayers(10, true)]), AMBUSH));
  assert.ok(!advHeeft(metUs([slayers(30, false)]), AMBUSH));
  // Onbekend troop type (lookup geeft null): niet raden, geen melding.
  const vNull = B.validate(lijst(SH, [slayers(12, true)], 2000), sh.getUnit, sh.items, undefined, RULES, () => null);
  assert.ok(!advHeeft(vNull, AMBUSH));
});

// ── Percentages per army composition (review 28-11-2026) ─────────────────────────────────────────
// De builder rekende voor elke compositie met de Grand Army-percentages. De data kent er eigen
// waarden. De RUIMERE zijn overgenomen (COMPOSITION_PERCENT / MERCENARY_PERCENT); de STRENGERE staan
// hieronder als bekende, nog niet overgenomen lijst: dat is een besluit voor Joost (lopende
// campagnelijsten). Verschuift de data, dan valt deze test om en zie je wat er veranderd is.
test('percentages per compositie: ruimere waarden uit de data overgenomen, strengere bekend', () => {
  const NOG_STRENGER = {
    'errantry-crusades': ['core min 33'],
    'nehekharan-royal-hosts': ['core min 33'],
    'mortuary-cults': ['core min 33'],
    'troll-horde': ['core min 33'],
    'heralds-of-darkness': ['core min 33'],
    'hordes-of-chaos': ['core min 33', 'special max 33'],
    'minotaur-blood-herd': ['core min 33'],
    'wild-herd': ['core min 33'],
    'the-chracian-warhost': ['core min 33'],
    'sea-guard-garrison': ['core min 33'],
    'bretonnian-exiles': ['special max 33'],
    'renegade-crowns': ['special max 33'],
  };
  const gevonden = {};
  for (const [comp, blok] of Object.entries(RULES)) {
    const lim = B.limitsFor('open-war', comp);
    for (const cat of ['characters', 'core', 'special', 'rare', 'mercenaries', 'allies']) {
      const d = blok[cat];
      if (!d) continue;
      const soort = d.minPercent != null ? 'min' : 'max';
      const data = soort === 'min' ? d.minPercent : d.maxPercent;
      const app = soort === 'min' ? lim[cat].minPercent : lim[cat].maxPercent;
      if (data == null || data === app) continue;
      // Wat nog afwijkt mag alleen STRENGER zijn in de data dan in de app.
      const strenger = soort === 'min' ? data > app : data < app;
      assert.ok(strenger, `${comp} ${cat}: data ${soort} ${data}, app ${app} -- de app is strenger dan de data`);
      (gevonden[comp] ??= []).push(`${cat} ${soort} ${data}`);
    }
  }
  assert.deepEqual(gevonden, NOG_STRENGER);
  assert.equal(B.limitsFor('open-war', SH).core.minPercent, 20);
  assert.equal(B.limitsFor('open-war', 'expeditionary-force').rare.maxPercent, 33);
  assert.equal(B.limitsFor('open-war', DW).core.minPercent, 25);
});

// 29-12-2026 (Joost): de minor-adjustments-melding zei alleen hoeveel, niet welke unit.
test('minor adjustments: the message and the unit rows say which units became cheaper', () => {
  const K = require(path.join(root, 'src/lib/krimp.ts'));
  const W = require(path.join(root, 'src/lib/owbBuilder.ts'));
  const units = { a: { id: 'a', name_en: 'Dark Riders', points: 10 }, b: { id: 'b', name_en: 'Warriors', points: 10 } };
  const entries = [
    { uid: 'u1', cat: 'core', unitId: 'a', count: 5, opts: [] },
    { uid: 'u2', cat: 'core', unitId: 'b', count: 10, opts: [], customName: 'Guard' },
    { uid: 'u3', cat: 'core', unitId: 'b', count: 10, opts: [] },
  ];
  const g = (laatsteKosten) => ({ max: null, basis: 1, introFase: 1, staffel: 25, laatsteKosten });
  const check = (krimpCap) => W.validate({ name: 't', composition: 'x', rule: 'grand-army', points: 2000, entries },
    (_c, id) => units[id], undefined, { groei: { u1: g(70), u2: g(144), u3: g(90) }, krimpCap });
  const v = check(50);
  const msg = v.warnings.filter((w) => /Minor adjustments/.test(w));
  assert.equal(msg.length, 1);
  assert.match(msg[0], /64 pts cheaper .* put 14 pts back\. Now cheaper: Guard -44 \(144 → 100\), Dark Riders -20 \(70 → 50\)\.$/);
  const rij = v.entryWarnings.filter((w) => /last submitted list/.test(w.message));
  assert.deepEqual(rij.map((w) => w.uid), ['u1', 'u2']);
  assert.ok(!check(64).entryWarnings.some((w) => /last submitted list/.test(w.message)), 'binnen het budget: geen melding');
  assert.deepEqual(K.krimpUitKeuring({
    baseline: [{ uid: 'u1', laatsteKosten: 70 }, { uid: 'u2', laatsteKosten: null }],
    units: [{ uid: 'u1', naam: 'Dark Riders', punten: 50 }, { uid: 'u2', naam: 'B', punten: 5 }, { uid: 'n', naam: 'C', punten: 5 }],
  }), [{ uid: 'u1', naam: 'Dark Riders', van: 70, naar: 50 }]);
});

// ── Combined Arms: een eigen beperking gaat voor (FAQ & Errata 1.5.3) ───────────────────────────
test('Combined Arms: vijf Doomseekers mogen met twee Slayer-characters, met een geldt de eigen 0-4', () => {
  const c = ctx('dwarfen-mountain-holds', SH);
  const dragon = () => entry(c.unit('dragon-slayer'), 'characters');
  const doom = Array.from({ length: 5 }, () => entry(c.unit('doomseeker'), 'special'));
  const slayers = entry(c.unit('slayers'), 'core', { count: 20 });
  const twee = run(c, SH, [dragon(), dragon(), slayers, ...doom], 1500, 'combined-arms-grand-melee');
  assert.ok(!twee.warnings.some((w) => /Doomseeker/.test(w)), twee.warnings.join(' | '));
  const een = run(c, SH, [dragon(), slayers, ...doom], 1500, 'combined-arms-grand-melee');
  assert.ok(een.warnings.some((w) => /Doomseeker: 5 taken, 4 allowed/.test(w)) || een.entryWarnings.some((w) => /Doomseeker: 5 taken, 4 allowed/.test(w.message)));
  assert.ok(!een.warnings.some((w) => /Combined Arms allows/.test(w)));
});

test('Combined Arms: zonder eigen beperking blijft de grens, en 1+ is geen beperking', () => {
  const c = ctx('dwarfen-mountain-holds', SH);
  const vijf = run(c, SH, Array.from({ length: 5 }, () => entry(c.unit('slayers'), 'core', { count: 10 })), 2000, 'combined-arms');
  assert.ok(vijf.warnings.some((w) => /Slayers: 5 taken, Combined Arms allows 0-4/.test(w)), vijf.warnings.join(' | '));
  const w = ctx('wood-elf-realms', 'wood-elf-realms');
  const gg = run(w, 'wood-elf-realms', Array.from({ length: 5 }, () => entry(w.unit('glade-guard'), 'core', { count: 10 })), 2000, 'combined-arms');
  assert.ok(gg.warnings.some((x) => /Glade Guard: 5 taken, Combined Arms allows 0-4/.test(x)), gg.warnings.join(' | '));
});

test('eigenMaximum: maximum wel; minimum, upgrade, mount, detachment en een andere unit niet', () => {
  const max = (note, naam, punten = 2000) => B.eigenMaximum(note, naam, punten);
  for (const [t, naam, grens] of [
    ['0-1 per 1000 points', 'Varghulf', 2],
    ['0-1 Lord Magistrate, Gate Master or Supreme Astromancer per 1,000 points', 'Gate Master', 2],
    ['0-3', 'Corpse Cart', 3], ['0-4 Doomseeker per army', 'Doomseeker', 4],
    ['1 Bear of Loren per Beast Keeper', 'Bear of Loren', null], ['1-3 Forest Cats per Beast Keeper', 'Forest Cat', null],
    ['0-4 Doomseekers per Daemon Slayer or Dragon Slayer taken', 'Doomseeker', null],
    ['1+ High Priest or Mortuary Priest, 0-1 Tomb King or High Priest per 1000 points', 'High Priest', 2],
    ['0-2 war machines chosen from the following list per 1000 points: Helblaster Volley Gun, Helstorm Rocket Battery, 0-1 Steam Tank per 1000 points', 'Helblaster Volley Gun', 4],
    ['If your General is a King, 0-1 unit of Longbeards may be taken as a Core choice', 'Longbeards', 1],
  ]) assert.deepEqual(max(t, naam), { bovengrens: grens }, t);
  for (const [t, naam] of [
    [undefined, 'Slayers'], ['', 'Slayers'], ['1+', 'Infernal Guard'], ['1+ per 1,000 points', 'Clanrats'],
    ['If your General is a Daemon of Khorne', 'Bloodletters of Khorne'],
    ['1+ High Priest or Mortuary Priest, 0-1 Tomb King or High Priest per 1000 points', 'Mortuary Priest'],
    ['0-1 Cauldron of Blood per 1000 points (taken as a mount for a Death Hag)', 'Death Hag'],
    ['0-1 Grand Master or Chapter Master in your army may be upgraded to belong to your chosen Knightly Order', 'Chapter Master'],
    ['0-1 unit of Imperial Dwarf Mercenaries per 1000 points may purchase Standard runes', 'Imperial Dwarf Mercenaries'],
    ['0-1 unit per 1000 points may have one of the following: The Scouts special rule, The Vanguard special rule', 'Skink Skirmishers'],
    ['1+ regiment of Nuln State Troops or Nuln Veteran State Troops, 1-2 detachments of State Missile Troops and/or State Troops', 'Nuln State Troops'],
  ]) assert.equal(max(t, naam), null, String(t));
});

test('Combined Arms: boven het eigen maximum noemt de melding de legerlijst, precies een keer', () => {
  const c = ctx('empire-of-man', 'city-state-of-nuln');
  const vts = c.unit('veteran-state-troops');
  const v = run(c, 'city-state-of-nuln', Array.from({ length: 5 }, () => entry(vts, 'core', { count: 10 })), 2000, 'combined-arms');
  const m = v.warnings.filter((w) => /Veteran State Troops: 5 taken/.test(w));
  assert.equal(m.length, 1, v.warnings.join(' | '));
  assert.match(m[0], /2 allowed \(0-1 unit of Veteran State Troops per 1000 points\)/);
});
