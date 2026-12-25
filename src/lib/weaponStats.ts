import type { ArmyUnit, Rule, RichNode } from '../types';

// Turns the verbatim weapon "(Profile)" tables in rules.json (columns R | S | AP | Special Rules)
// into structured weapon profiles, and computes a unit's EFFECTIVE combat stats once a weapon /
// loadout is chosen — e.g. a Dark Rider's S 3 → 4 with a cavalry spear on the charge — plus the
// shooting To Hit from the model's Ballistic Skill.

export interface WeaponProfile {
  slug: string;
  name: string; // clean name, without the "(Profile)" suffix
  kind: 'melee' | 'ranged';
  range: string; // "Combat" or e.g. `24"`
  /** Relative Strength modifier for melee weapons (e.g. +1 for a cavalry spear), else null. */
  sMod: number | null;
  /** Absolute Strength (ranged weapons, e.g. 3), else null. */
  sAbs: number | null;
  /** Armour Piercing as a number (0 = none, -1, -2 …). */
  ap: number;
  /** Preserve a non-numeric source value such as N/A; it must not display as AP 0. Also a split value
   *  like "-2 (-3)" (mortar/stone thrower: the second number is for the model under the central hole). */
  apLabel?: string;
  /** Strength as printed when it is not a single number, e.g. "2 (6)" for a mortar. */
  sLabel?: string;
  /** True when the weapon does not roll To Hit with the crew's Ballistic Skill (Bombardment,
   *  Cannon Fire, or a Notes line that says so). The card then shows no To Hit value. */
  noToHit?: boolean;
  /** Explicit Notes carried by a compiled profile, e.g. Initiative instead of Toughness. */
  notes?: string;
  /** halberd / dread halberd: "has an AP of -2 against enemy models the wielder charged this turn." */
  chargeAp?: number;
  /** petrifying gaze / Bloodwrack Stare: "When making a roll To Wound for an attack made with this weapon,
   *  substitute the target's Toughness with its Initiative." */
  woundsOnInitiative?: true;
  /** "No armour save is permitted against wounds caused by this weapon (Ward and Regeneration saves can be
   *  attempted as normal)." */
  noArmourSave?: true;
  /** "may make an additional D3 attacks each turn, each of which must be made with this weapon" → "D3". */
  additionalAttacks?: string;
  /** Single-shot count (the "fire normally" mode) — almost always 1. */
  shots: number;
  /** The multiple-shots count when the weapon can fire more — the "X" of "Multiple Shots (X)"
   * (e.g. "2", "D3+3"), or "D3+3" for a Rapid Fire bolt thrower; null if it can't. Firing the
   * multiple-shots mode costs an extra −1 To Hit (the "Multiple Shots" rule). */
  multiShots: string | null;
  /** A DISTINCT profile used in the multiple-shots mode, when the weapon switches to a different
   * (usually weaker) profile rather than just reusing this one — i.e. a Rapid Fire bolt thrower
   * fires "smaller bolts" (lower Strength/AP, Armour Bane). null = the multiple-shots mode reuses
   * this same profile at −1 To Hit (ordinary "Multiple Shots (X)" weapons, e.g. a repeater crossbow). */
  multiProfile: WeaponProfile | null;
  /** Attacks modifier (e.g. +1 from an additional hand weapon / "Extra Attacks (+1)"). */
  aMod: number;
  specialRules: string[];
  /** True when the Strength/AP bonus applies only on the charge (cavalry spear, lance). */
  chargeBonus: boolean;
  /** Notes: "suffers no negative modifiers for firing at long range, for using the Multiple Shots (D3) special
   *  rule, or Moving and Shooting" (Leadbelcher gun, Ogre Kingdoms Renegade V1.5.3.2.1). */
  noShootingPenalties?: true;
  /** Notes: "When firing at an enemy with troop type Monster, the user may apply a +1 modifier on their rolls to
   *  hit" (Harpoon launcher, same document). */
  monsterToHit?: number;
}

const norm = (s: string) =>
  s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// Flatten the text of a rich-text node.
function textOf(node: RichNode | undefined): string {
  if (!node) return '';
  if (node.nodeType === 'text') return node.value ?? '';
  return (node.content ?? []).map(textOf).join('');
}

// Pull the rows (each a list of cell texts) out of the first table in a rich-text body.
function tableRows(body: RichNode | null): string[][] {
  const rows: string[][] = [];
  const walk = (n: RichNode | undefined) => {
    if (!n) return;
    if (n.nodeType === 'table-row') {
      const cells: string[] = [];
      const cellWalk = (x: RichNode | undefined) => {
        if (!x) return;
        for (const c of x.content ?? []) {
          if (c.nodeType === 'table-cell' || c.nodeType === 'table-header-cell') cells.push(textOf(c).trim());
          else cellWalk(c);
        }
      };
      cellWalk(n);
      rows.push(cells);
      return;
    }
    (n.content ?? []).forEach(walk);
  };
  walk(body ?? undefined);
  return rows;
}

function splitRules(cell: string): string[] {
  const t = cell.trim();
  if (!t || t === '-' || t === '–') return [];
  return t
    .split(',')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// Parse a "<weapon> (Profile)" rule into a WeaponProfile. `baseRule` is the matching weapon rule
// (slug without "-profile"), read only to detect a charge-only bonus from its notes.
export function parseWeaponProfile(rule: Rule, baseRule?: Rule): WeaponProfile | null {
  const rows = tableRows(rule.body);
  if (rows.length < 2) return null;
  // Header is rows[0] (R | S | AP | Special Rules); the weapon's line is the first data row.
  const [r = '', s = '', ap = '', sr = ''] = rows[1];
  const kind: WeaponProfile['kind'] = /combat/i.test(r) ? 'melee' : 'ranged';

  let sMod: number | null = null;
  let sAbs: number | null = null;
  const sTrim = s.replace(/\s+/g, '');
  const rel = sTrim.match(/^S([+-]\d+)?$/i);
  if (rel) sMod = rel[1] ? parseInt(rel[1], 10) : 0;
  else {
    const abs = sTrim.match(/-?\d+/);
    if (abs) sAbs = parseInt(abs[0], 10);
  }

  const apNum = ap.match(/-?\d+/);
  const specialRules = splitRules(sr);
  // 04-10-2026 (Joost, Empire Mortar): "2(6)" / "-2(-3)" is TWEE waarden: de tweede geldt voor het model
  // onder het gat van de template. Alleen het eerste getal tonen verzweeg de helft van het profiel.
  const gesplitst = (v: string) => /\(/.test(v) ? v.replace(/\s*\(\s*/, ' (').replace(/\s*\)\s*$/, ')').trim() : undefined;
  // "*" = the Notes set the Strength (Fiery Breath: "equal to this model's remaining Wounds"); never print it as S.
  const sLabel = sTrim === '*' ? '*' : gesplitst(s);
  const apSplit = gesplitst(ap);
  // De Notes staan in de algemene wapenregel ("mortars", "stone-throwers"), niet in de profieltabel.
  const notesText = /Notes:/i.test(baseRule?.bodyIndex || '') ? (baseRule!.bodyIndex.split(/Notes:/i)[1] || '').trim() : '';
  // What the Notes change about the attack itself (only these literal sentences; anything else stays text).
  const notes = /^Notes:/i.test(rule.bodyIndex) ? rule.bodyIndex : notesText;
  const chargeAp = notes.match(/has an AP of (-\d) against enemy models the wielder charged this turn/i);
  const additional = notes.match(/may make an additional (D3|D6|\d) attacks each turn, each of which must be made with this weapon/i);
  const noToHit = specialRules.some((x) => /^(bombardment|cannon fire)$/i.test(x))
    || /does not use its crew.s Ballistic Skill/i.test(notesText);
  // Multiple Shots (X) → the player may fire X shots instead of 1 (at −1 To Hit). A Rapid Fire
  // bolt thrower is the same idea (its rule fires Multiple Shots (D3+3)).
  const msExpr = specialRules.find((x) => /multiple shots/i.test(x))?.match(/\(([^)]+)\)/)?.[1]?.trim();
  const rapidFire = specialRules.some((x) => /rapid fire/i.test(x));
  const extraM = specialRules.find((x) => /extra attacks/i.test(x))?.match(/\(\s*\+?(\d+)\s*\)/);

  const chargeBonus = !!baseRule && /a turn in which the wielder charged/i.test(baseRule.bodyIndex || '');

  return {
    slug: rule.slug,
    name: rule.name.replace(/\s*\(profile\)\s*$/i, '').trim(),
    kind,
    range: r || (kind === 'melee' ? 'Combat' : ''),
    sMod,
    sAbs,
    ap: apNum ? parseInt(apNum[0], 10) : 0,
    ...(/^N\/A$/i.test(ap.trim()) ? { apLabel: ap.trim() } : apSplit ? { apLabel: apSplit } : {}),
    ...(sLabel ? { sLabel } : {}),
    ...(notes ? { notes } : {}),
    ...(chargeAp ? { chargeAp: parseInt(chargeAp[1], 10) } : {}),
    ...(/substitute the target.s Toughness with its Initiative/i.test(notes) ? { woundsOnInitiative: true as const } : {}),
    ...(/No armour save is permitted against wounds caused by this weapon/i.test(notes) ? { noArmourSave: true as const } : {}),
    ...(additional ? { additionalAttacks: additional[1] } : {}),
    ...(/suffers no negative modifiers for firing at long range, for using the Multiple Shots \([^)]*\) special rule, or Moving and Shooting/i.test(notes) ? { noShootingPenalties: true as const } : {}),
    ...(/When firing at an enemy with troop type Monster, the user may apply a \+1 modifier on their rolls to hit/i.test(notes) ? { monsterToHit: 1 } : {}),
    ...(noToHit ? { noToHit: true } : {}),
    shots: 1,
    multiShots: msExpr ?? (rapidFire ? 'D3+3' : null),
    multiProfile: null, // resolved in unitWeapons (Rapid Fire → the separate rapid-fire-profile)
    aMod: extraM ? parseInt(extraM[1], 10) : 0,
    specialRules,
    chargeBonus,
  };
}

// Find the "<name>-profile" rule for a wargear/loadout label (handles plurals and bracketed
// suffixes), or null if it isn't a weapon with a profile (armour, shields, command, …).
function weaponProfileSlugs(label: string, rules: Record<string, Rule>): string[] {
  // Strip [bracket], (paren) and {brace} tokens — wizard-level brackets, flavour parens on natural
  // weapons ("Hand weapons (Claws)") and faction/brace tags ("Organ gun {weapon}") that aren't part
  // of the profile slug and would otherwise stop the match.
  const noBracket = label.replace(/\[.*?\]/g, ' ').replace(/\(.*?\)/g, ' ').replace(/\{.*?\}/g, ' ').trim();
  const n = norm(noBracket);
  if (!n) return [];
  const tries = new Set([n]);
  const words = n.split(' ');
  const last = words[words.length - 1];
  if (/s$/.test(last)) tries.add([...words.slice(0, -1), last.replace(/s$/, '')].join(' '));
  // Most weapons have a single "<name>-profile"; some (a brace of pistols, a fireglaive) carry TWO —
  // a ranged shot AND a combat profile — stored as "<name>-ranged-profile" + "<name>-combat-profile".
  for (const t of tries) {
    const base = t.replace(/ /g, '-');
    const found: string[] = [];
    if (rules[`${base}-profile`]) found.push(`${base}-profile`);
    if (rules[`${base}-ranged-profile`]) found.push(`${base}-ranged-profile`);
    if (rules[`${base}-combat-profile`]) found.push(`${base}-combat-profile`);
    if (found.length) return found;
  }
  for (const t of tries) {
    const r = Object.values(rules).find(
      (x) => x.slug.endsWith('-profile') && norm(x.name.replace(/\(profile\)/i, '')) === t,
    );
    if (r) return [r.slug];
  }
  return [];
}

// Resolve a unit's loadout into melee and ranged weapon profiles (in loadout order, de-duplicated).
export function unitWeapons(unit: ArmyUnit, rules: Record<string, Rule>): {
  melee: WeaponProfile[];
  ranged: WeaponProfile[];
} {
  const melee: WeaponProfile[] = [];
  const ranged: WeaponProfile[] = [];
  const seen = new Set<string>();
  for (const opt of unit.options) {
    // An additional / second hand weapon has no weapon-profile table — it grants Extra Attacks
    // (+1). Synthesise it so it shows in the loadout and bumps the model's Attacks.
    if (/additional hand weapon|two hand weapons/i.test(opt) && !seen.has('two-hand-weapons')) {
      seen.add('two-hand-weapons');
      melee.push({
        slug: 'two-hand-weapons-additional-hand-weapon',
        name: 'Two hand weapons',
        kind: 'melee',
        range: 'Combat',
        sMod: 0,
        sAbs: null,
        ap: 0,
        shots: 1,
        multiShots: null,
        multiProfile: null,
        aMod: 1,
        specialRules: ['Extra Attacks (+1)', 'Requires Two Hands'],
        chargeBonus: false,
      });
      continue;
    }
    // A weapon may resolve to more than one profile (e.g. a brace of pistols = a ranged shot AND a
    // combat profile); add each in turn.
    for (const slug of weaponProfileSlugs(opt, rules)) {
      if (seen.has(slug)) continue;
      const basisSlug = slug.replace(/(-ranged|-combat)?-profile$/, '');
      // De algemene regel van een war machine staat vaak in het meervoud ("mortars", "stone-throwers").
      const w = parseWeaponProfile(rules[slug], rules[basisSlug] ?? rules[`${basisSlug}s`]);
      if (!w) continue;
      seen.add(slug);
      // Rapid Fire weapons (the repeater bolt thrower) don't reuse this profile at −1 To Hit — they
      // fire "smaller bolts" with their OWN, weaker profile (the shared `rapid-fire-profile`: lower
      // Strength/AP, Armour Bane, Multiple Shots (D3+3)). Attach it so the multiple-shots mode shows
      // the correct stats, not the single-shot profile with a hit penalty.
      if (w.specialRules.some((r) => /rapid fire/i.test(r)) && rules['rapid-fire-profile']) {
        const rf = parseWeaponProfile(rules['rapid-fire-profile']);
        if (rf) { w.multiProfile = rf; w.multiShots = rf.multiShots ?? w.multiShots; }
      }
      (w.kind === 'ranged' ? ranged : melee).push(w);
    }
  }
  // Magic weapons carry special rules, not a profile table, so they don't resolve above. Surface each
  // as a pickable weapon using the wielder's base profile (melee: sMod 0; ranged: S unknown) + its rules.
  for (const mw of unit.magicWeapons ?? []) {
    const slug = `magic-weapon:${mw.name}`;
    if (seen.has(slug)) continue;
    seen.add(slug);
    (mw.kind === 'ranged' ? ranged : melee).push({
      slug,
      name: mw.name,
      kind: mw.kind,
      range: mw.kind === 'ranged' ? '' : 'Combat',
      sMod: mw.kind === 'ranged' ? null : 0,
      sAbs: null,
      ap: 0,
      shots: 1,
      multiShots: null,
      multiProfile: null,
      aMod: 0,
      specialRules: mw.specialRules,
      chargeBonus: false,
    });
  }
  return { melee, ranged };
}

// Effective melee Strength, AP and Attacks modifier for a model wielding `w`. Charge-only bonuses
// (cavalry spear, lance) apply their Strength/AP only when `charge` is true, and a (dread) halberd's
// second AP value replaces the first then; the Attacks modifier (an additional hand weapon's +1)
// always applies.
export function effectiveMelee(baseS: number, w: WeaponProfile, charge: boolean): { s: number; ap: number; aMod: number } {
  if (w.sAbs != null) return { s: w.sAbs, ap: w.ap, aMod: w.aMod };
  const apply = !w.chargeBonus || charge;
  return { s: baseS + (apply ? w.sMod ?? 0 : 0), ap: charge && w.chargeAp != null ? w.chargeAp : apply ? w.ap : 0, aMod: w.aMod };
}

// Standard shooting To Hit modifiers (To Hit Modifiers chart + Enemy Fire (Skirmishers)). Each
// is a penalty to the roll.
export const SHOOTING_MODS: { key: string; label: string; penalty: number }[] = [
  { key: 'long', label: 'Long range', penalty: 1 },
  { key: 'moved', label: 'Moved & shot', penalty: 1 },
  { key: 'stand', label: 'Stand & shoot', penalty: 1 },
  { key: 'soft', label: 'Partial cover', penalty: 1 },
  { key: 'full', label: 'Full cover', penalty: 2 },
  { key: 'skirmish', label: 'Target skirmishers', penalty: 1 },
];

// Shooting To Hit from Ballistic Skill (Roll to Hit chart: BS1 6+ … BS5 2+) plus penalties.
// `impossible` when the penalties push the required roll above 6.
export function rangedToHit(bs: number, penalty: number): { value: number; impossible: boolean } {
  const base = Math.max(2, Math.min(6, 7 - bs));
  const v = base + penalty;
  return { value: Math.min(6, v), impossible: v > 6 };
}

// Read a numeric characteristic (S, BS, …) from a profile's stat cells; null if absent / "-".
export function statValue(stats: { k: string; v: string }[], key: string): number | null {
  const cell = stats.find((s) => s.k.toUpperCase() === key.toUpperCase());
  if (!cell) return null;
  const m = cell.v.match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}
