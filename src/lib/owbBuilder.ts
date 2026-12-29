import { krimpUitleg, type KrimpUnit } from './krimp';

// Army-list builder logic (Stap 2 PoC, Dark Elves). Points totalling + composition validation,
// using the Old World Builder catalogue (public/owb/) and composition rules ported from OWB's
// src/utils/rules.js (CC BY 4.0). Underlying data © Games Workshop — unofficial personal-use aid.

export type Category = 'characters' | 'core' | 'special' | 'rare' | 'mercenaries' | 'allies';
export const CATEGORIES: Category[] = ['characters', 'core', 'special', 'rare', 'mercenaries', 'allies'];

export interface OwbOption {
  name_en: string; points?: number; perModel?: boolean; active?: boolean;
  /** Hidden by a composition overlay while retaining its catalogue index for saved-list stability. */
  hidden?: boolean;
  unavailableReason?: string;
  /** An option variant that belongs only to one OWB army composition. */
  armyComposition?: string;
  /** OWB's marker for the unit's FREE BASE equipment -- the "Equipment: Hand weapons and light armour"
   *  line of the army list, as opposed to a chooseable variant. Its presence in a group is how the
   *  data tells "may take ANY of the following" (base + stacking upgrades) apart from "may replace X
   *  with Y" (bundled alternatives): see `isRadioGroup`. It was in the JSON all along but not in this
   *  type, so nothing could read it -- which is why great weapons and shields were mutually
   *  exclusive for a Bull Centaur Render until 18-08-2026. */
  equippedDefault?: boolean;
  // `alwaysActive` — the option is always on and cannot be toggled off (a free base, e.g. the
  // "Wizard" header on a Sorceress). `exclusive` — the option is one-of among its SIBLINGS in the
  // same nested list (a radio choice, e.g. "Level 3 Wizard" vs "Level 4 Wizard").
  alwaysActive?: boolean; exclusive?: boolean; minimum?: number; maximum?: number;
  /** Optional one-of group among top-level toggles; indices stay stable for saved lists. */
  exclusiveGroup?: string;
  /** Cap the number of UNITS taking any upgrade in this shared group. Zonder `perPoints` een VASTE
   *  grens voor de hele lijst (19-12-2026, Barrow Kingdoms: "A single Royal Herald in your army may be
   *  upgraded to be your Battle Standard Bearer"); met `perPoints` max × floor(punten / perPoints). */
  unitLimit?: { group: string; max: number; perPoints?: number };
  /** VERPLICHTE BETAALDE KEUZE (29-10-2026). Een radio-default telt normaal pas mee als hij in `opts`
   *  staat; bij een gratis default ("Hand weapon", "On foot") klopt dat. Maar "A Corpse Cart must take
   *  one of the following: Balefire Brazier +10 / Warped Tintinnabulation +15" (VC Renegade V2) heeft
   *  geen gratis keuze: de aangevinkte Balefire moest ook zonder klik 10 punten kosten. Alleen opties
   *  met deze vlag; elke andere catalogus rekent precies zoals voorheen. */
  paidDefault?: boolean;
  // `stackable` — NOT a toggle: a COUNT of how many models in the unit take it, each paying `points`.
  // The army lists word it "Any model in the unit may take one of the following: Additional hand
  // weapon +3 points per model", so a unit can mix — two models with great weapons, one with an
  // ironfist — which a checkbox cannot express. OWB prices these as `count × points` (src/utils/
  // points.js); we had no notion of it, so a checkbox charged the price ONCE for the whole unit.
  // The count lives in `ListEntry.optCounts`, keyed by the same "<group>/<index>" key as `opts`.
  stackable?: boolean;
  // Any option (in any group) may carry NESTED sub-options. These apply only while the parent is
  // active: for a radio group when the parent is the selected choice; for a toggle group when the
  // parent is toggled on (or `alwaysActive`). Exclusive children form a single radio set; the rest
  // are independent toggles. e.g. a Manticore mount → "Venomous tail" toggle; a Sorceress' "Wizard"
  // → the Level radio. Generalised by `subOptionGroups`/`toggleSubOption`/`setExclusiveSubOption`.
  options?: OwbOption[];
  // Some options unlock a magic-item allowance when taken — e.g. a "Standard bearer" command option
  // lets the unit buy a magic standard (`{ types: ["banner"], maxPoints: 50 }`). Surfaced as an extra
  // magic category (gated on the option being active) by `magicCategories`.
  magic?: { types: string[]; maxPoints?: number; maxItemsPerCategory?: number; multipleItems?: boolean;
    /** Zoals `unitLimit`, maar de unit telt pas mee als hij uit DEZE toelage echt een item koopt
     *  (29-10-2026): "0-1 unit per 1,000 points may purchase a magic standard" beperkt de magic
     *  standard, niet de standard bearer zelf (VC Renegade V2, Skeleton Warriors). */
    unitLimit?: { group: string; max: number; perPoints: number } };
  /** Additional, separate budgets unlocked by this option (e.g. Kastellan powers). */
  magicAllowances?: NonNullable<OwbOption['magic']>[];
  /** Namen van opties (in een willekeurige groep van DEZELFDE unit) die niet samen met deze optie
   *  genomen mogen worden. Symmetrisch gelezen: A.notWith B betekent ook B niet met A. Gezet door
   *  `scripts/patch-owb-army-fixes.mjs` (16-10-2026, Skeleton Skirmishers: shields OF warbows). */
  notWith?: string[];
  /** De beperking die OWB bij DEZE optie zet ("0-1 character per 1000 points", "Only if Ungrim
   *  Ironfist is not in your list"). Getoond in de editor; de eenduidige vormen toetst validate(). */
  notes?: { name_en?: string };
  /** What taking this option changes in the unit's special-rules line (25-12-2026, Ogre Kingdoms Renegade
   *  V1.5.3.2.1): "if this option is chosen, this model loses the Impact Hits (2), Bull Charge … special
   *  rules", "This character replaces the Impact Hits (2) special rule with the Impact Hits (D3+1) special
   *  rule", "Replace Open Order for Close Order". Names exactly as in the line. Read by
   *  `effectiveSpecialRules`; without the field nothing changes. */
  rulesChange?: { remove?: string[]; add?: string[] };
  /** This option adds a model with its own profile row (25-12-2026, Ogre Kingdoms Renegade V1.5.3.2.1: "May
   *  add 1 Ogre Crew … +25 points"). The game list drops the row of that name while the option is off. */
  addsProfile?: string;
}
// A unit's magic-item "section" (from the catalogue's per-unit `items[]`). Each section permits a
// set of item `types` (mapping to the `type` field in magic-items.json) and carries its own
// `maxPoints` budget (the data-driven per-character allowance). e.g. a Dreadlord has one "Magic
// Items" section (types weapon/armor/talisman/enchanted-item, maxPoints 100); a Death Hag also has
// a "Gifts of Khaine" section (types gift-of-khaine, maxPoints 20).
export interface OwbItemSection {
  name_en: string; name_cn?: string; name_de?: string; name_es?: string; name_fr?: string;
  types: string[]; maxPoints?: number; maxItemsPerCategory?: number; selected?: unknown[];
  /** OWB tags a section with the composition(s) it belongs to (a string or a list), exactly like an
   *  option. The Dwarfs use an OBJECT here instead ({ "royal-clan": { maxPoints: 150 } }), a per-
   *  composition override -- that shape is not a membership tag and never hides the section. */
  armyComposition?: string | string[] | Record<string, unknown>;
  /** Hidden by `hideForeignOptions` because the section belongs to another composition. Kept in the
   *  array so its index -- and so its budget key `sec:<index>` -- stays where it was. */
  hidden?: boolean;
}
export interface CompositionPlacement {
  category?: Category;
  notes?: { name_en?: string };
  requiresUnitIds?: string[];
  maxUnits?: number;
  limitGroup?: string;
  perPoints?: number;
  perUnitIds?: string[];
  requiresGeneralIds?: string[];
}

export interface OwbUnit {
  id: string; name_en: string; points?: number; minimum?: number; maximum?: number;
  /** De OWB-naam MÉT tag ("Mortar {empire}"), bewaard door catalogueFor voordat die de tag voor de
   *  weergave weghaalt. De statline staat onder die volle naam ("mortar empire"); zonder tag kom je op
   *  de algemene rulebook-pagina "mortar" uit (05-10-2026). Alleen voor opzoeken, nooit tonen. */
  bronNaam?: string;
  command?: OwbOption[]; equipment?: OwbOption[]; armor?: OwbOption[]; options?: OwbOption[];
  mounts?: OwbOption[]; lores?: string[]; specialRules?: { name_en?: string };
  items?: OwbItemSection[]; spellCount?: number;
  /** A named/unique character (Settra, Orion, Galrauch …). Present in the catalogue but never read
   *  until now; the promotion rules use it to keep unique characters out (they have no lighter
   *  version and their profile is one-off). */
  named?: boolean;
  /** Taken as part of a parent regiment, not as its own list entry — see `isDetachment`. */
  detachment?: boolean;
  /** Het minimum als de unit ALS DETACHMENT wordt opgesteld (OWB-veld; 5 bij vrijwel alles). */
  minDetachmentSize?: number;
  /** OWB-vlag naast de special rule "Regimental Unit" (bij de Nuln State Troops). */
  regimentalUnit?: boolean;
  /** The unit's own restriction note, e.g. "0-1 Supreme Sorceress per 1000 points". The
   *  composition-specific note in `armyComposition[<comp>].notes` overrides it — see `unitNote`. */
  notes?: { name_en?: string };
  /** Per army-composition placement (from OWB): { <compId>: { category, notes } }. A unit's list
   *  category can differ per composition (e.g. State Troops are Core normally, Special for a knightly
   *  order), and a unit is only available in the compositions it lists. */
  armyComposition?: Record<string, CompositionPlacement>;
}
export type OwbArmy = Record<Category, OwbUnit[]>;

/** Zoek een unit op id: eerst in de categorie waar de entry in de LIJST staat, daarna in alle andere.
 *
 *  DE ENIGE MANIER om een entry aan zijn catalogusregel te koppelen (22-09-2026). Tot vandaag deed
 *  elke plek `army[e.cat].find(id)`, en dat leek veilig: een entry krijgt zijn `cat` op het moment
 *  dat je hem uit die sectie van de picker kiest. Maar de catalogus is niet bevroren -- de wekelijkse
 *  OWB-sync kan een unit verplaatsen of splitsen (River Troll Mob werd `river-troll-mob` in core plus
 *  `river-troll-mob-special` in special). Een entry die vóór zo'n wijziging is opgeslagen wijst dan
 *  naar een categorie waar zijn id niet meer staat, en `find` gaf undefined terug. Wat er dan gebeurde
 *  was erger dan een foutmelding: deriveList sloeg hem over (`if (!unit) continue`), de roster
 *  toonde hem niet, de punten telden niet mee -- en de speler kon hem niet eens verwijderen, want hij
 *  zag hem niet. Tim (Isle of Celedon, c8) liep daar drie Acts lang tegenaan: een onzichtbare River
 *  Troll Mob van 101 punten die de campagne wél zag ("3 troll units") en de builder niet (750 vs 851).
 *
 *  Een unit-id is binnen een leger uniek, dus ruimer zoeken kan nooit de verkeerde unit opleveren;
 *  hooguit vind je er een die je anders gemist had. `unitCategoryFor` bepaalt daarna ALSNOG de
 *  effectieve sectie voor de telling, dus die klopt ook als de basiscategorie is opgeschoven. */
export function findUnit(army: Partial<OwbArmy> | null | undefined, cat: Category, id: string): OwbUnit | undefined {
  if (!army) return undefined;
  const eigen = army[cat]?.find((u) => u.id === id);
  if (eigen) return eigen;
  for (const c of CATEGORIES) {
    if (c === cat) continue;
    const gevonden = army[c]?.find((u) => u.id === id);
    if (gevonden) return gevonden;
  }
  return undefined;
}

// ---- Army-composition (army-of-infamy) helpers -------------------------------------------------
// The chosen composition (list.composition) can move a unit to a different list category and can drop
// units entirely. These read the unit's `armyComposition` map; a unit without that map is treated as
// always available in its base category (defensive — keeps older/edge data working).
const compMap = (unit: OwbUnit): Record<string, { category?: Category; notes?: { name_en?: string } }> | null => {
  const ac = unit.armyComposition;
  return ac && typeof ac === 'object' && !Array.isArray(ac) && Object.keys(ac).length ? ac : null;
};
/** The unit's list category under `composition` (falls back to `base` when the map doesn't say). */
export function unitCategoryFor(unit: OwbUnit, composition: string, base: Category): Category {
  const c = compMap(unit)?.[composition]?.category;
  return c && (CATEGORIES as readonly string[]).includes(c) ? c : base;
}
/** A detachment entry with NOTHING on it: no equipment, no options, no special rules.
 *
 *  The catalogue spells a detachment twice — as a standalone entry flagged `detachment`, and as the
 *  real profile inside its parent's `detachments` array. Where the standalone copy is empty it can
 *  represent nothing at all: Beastmen "Gors" and "Ungors" sit in Core with no equipment, no options
 *  and no special rules, because all of it lives on the Primal Warherd that fields them. That is how
 *  Joost found them (11-08) — units that look broken.
 *
 *  Only the EMPTY ones are withheld. Upstream Old World Builder filters every `detachment` out of its
 *  picker, but it can also attach them to a parent and we cannot yet; dropping the ones that do carry
 *  points and options (Skaven Weapon Teams, Empire detachments, Night Goblin Fanatics, the Wood Elf
 *  beasts) would leave no way to field them at all. Wrongly placed beats absent, until detachments
 *  are modelled properly. */
export const isStubDetachment = (unit: OwbUnit): boolean => unit.detachment === true
  && !unit.specialRules?.name_en
  && !(unit.command?.length || unit.equipment?.length || unit.armor?.length
    || unit.options?.length || unit.mounts?.length);

/** Whether a unit may be fielded in `composition` (a mapped unit is only available where it's listed).
 *  An empty detachment stub is offered by no composition — there is nothing to field. */
export function unitAllowedIn(unit: OwbUnit, composition: string): boolean {
  if (isStubDetachment(unit)) return false;
  const ac = compMap(unit);
  return !ac || !!ac[composition];
}
/** The composition's restriction note for a unit (e.g. "0-1 General per 1000 points"), if any. */
export function unitCompNote(unit: OwbUnit, composition: string): string | undefined {
  return compMap(unit)?.[composition]?.notes?.name_en || undefined;
}

/** The restriction note that ACTUALLY applies to a unit in this composition: the composition's own
 *  note when it has one, otherwise the unit's base `notes`.
 *
 *  `unitCompNote` alone was not enough, and that was a real gap rather than a nicety: most armies
 *  (Dark Elves, Orcs & Goblins, Ogres …) carry no `armyComposition` map at all, so every one of their
 *  notes — including "0-1 Supreme Sorceress per 1000 points" — resolved to `undefined` and was neither
 *  shown nor checked. */
export function unitNote(unit: OwbUnit, composition: string): string | undefined {
  // An explicitly empty overlay note clears obsolete base restrictions; absence still falls back.
  const own = unit.armyComposition?.[composition]?.notes?.name_en;
  return own != null ? own.trim() || undefined : unit.notes?.name_en?.trim() || undefined;
}

// ---- Restriction notes, PARSED ----------------------------------------------------------------
// The catalogue states a unit's list restriction as free text ("0-1 per 1000 points", "0-1 Black Orc
// Warboss or Black Orc Bigboss"). Until now that text was only ever DISPLAYED — nothing checked it —
// so a 500-point list could field a Supreme Sorceress ("0-1 per 1000 points" ⇒ zero at 500) without a
// murmur. `parseCompNote` reads the handful of shapes that actually occur in `public/owb/*.json` and
// leaves everything else alone.
//
// THE RULE THIS FOLLOWS: a note we cannot parse must NEVER block a list. Every pattern below is
// fully anchored, every name has to resolve against a unit that is really in the list, and any clause
// carrying a word that betrays a shape we do not model (conditionals, per-unit ratios, "may be taken
// as a Core choice", war-machine pick-lists) is dropped on the floor. The cost of that is a missed
// warning; the cost of the opposite is a false accusation about someone's army list.

/** One "you may field at most N of these" limit read out of a restriction note. */
export interface NoteLimit {
  /** The N in "0-N". */
  max: number;
  /** The points step N scales with ("per 1000 points"), or null for a flat maximum. */
  perPoints: number | null;
  /** The entry names the limit is shared between, or null when it is about the unit carrying it. */
  names: string[] | null;
  /** The clause this came from, verbatim — quoted back in the warning so it can be traced. */
  text: string;
  // ---- Alleen bij een OPTIE-notitie (`parseCompNote(note, { optie: true })`, 28-11-2026) --------
  /** Een soortnaam in plaats van unitnamen: "0-1 unit per 1000 points", "0-1 character per 1000
   *  points", "0-1 war machine per 1000 points". `names` is dan null. */
  soort?: 'unit' | 'character' | 'war machine';
  /** "... may purchase a magic standard" / "... may purchase Standard runes": de grens geldt voor het
   *  KOPEN uit de toelage van de optie, niet voor de optie zelf (de standaarddrager mag gewoon). */
  aankoop?: boolean;
  /** "... may take these upgrades": één teller over alle opties met deze notitie op de unit. */
  dezeOpties?: boolean;
  /** "A unit may have 0-2 of these options": een grens PER ENTRY, niet over de lijst. */
  perEntry?: boolean;
  /** "Only if Ungrim Ironfist is not in your list": de optie mag niet als een van deze units in de
   *  lijst staat. `max` is dan 0 en zegt verder niets. */
  alleenZonder?: string[];
  /** "... with a Unit Strength of 10 or less": getoond, NIET getoetst (validate() heeft geen
   *  betrouwbare Unit Strength; zie de optie-notities in validate()). */
  usMax?: number;
}

// Words that mean "this clause is not a plain 0-N cap on a set of named entries". Deliberately broad:
// dropping a clause costs a warning, mis-reading one costs trust.
// NOT in the list, though it looks like it belongs: "general". It reads as the conditional shape
// ("0-1 if General is Doombull or Gorebull") but it is also half of a real entry name — "0-1 General
// of the Empire or Grand Master per 1000 points" — and `if` / `your` already catch every conditional.
const NOTE_STOPWORDS = /\b(if|may|per|units?|army|chosen|following|list|taken|choices?|regiments?|detachments?|your|includes?|additional|upgraded|must|only|purchase|belong(?:ing)?)\b/i;

/** Split the name blob of a note ("Lector of Sigmar or High Priest of Ulric") into entry names, or
 *  null when the blob is not a name list at all. */
function noteNames(blob: string): string[] | null {
  // A parenthetical is either an aside on one name ("Khemrian Warsphinx (not counting character
  // mounts)") or a list inside a list ("Greater Daemon (of Khorne, Nurgle, Slaanesh or Tzeentch)") —
  // and the second kind would otherwise be torn into four fictional entry names by the comma split.
  // Dropped whole; a LEFTOVER bracket means the clause was already cut through one, so give up.
  const flat = blob.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!flat || /[()]/.test(flat)) return null;
  if (NOTE_STOPWORDS.test(flat)) return null;
  const names = flat.split(/\s*,\s*|\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
  return names.length ? names : null;
}

/** One fully-anchored clause → a limit, or null when it is a shape we do not model. */
function parseNoteClause(clause: string): NoteLimit | null {
  const c = clause.trim();
  let m: RegExpMatchArray | null;
  // "0-1 per 1000 points" / "0-2 per 1000 points" — about the unit carrying the note.
  if ((m = c.match(/^0-(\d+)\s+per\s+(\d+)\s*(?:points|pts)$/i))) return { max: +m[1], perPoints: +m[2], names: null, text: c };
  // "0-1 per army" — same, but a flat maximum.
  if ((m = c.match(/^0-(\d+)\s+per\s+army$/i))) return { max: +m[1], perPoints: null, names: null, text: c };
  // "0-1 Dark Elf Dreadlord or Supreme Sorceress per 1000 points" — one slot shared by named entries.
  if ((m = c.match(/^0-(\d+)\s+(.+?)\s+per\s+(\d+)\s*(?:points|pts)$/i))) {
    const names = noteNames(m[2]);
    return names ? { max: +m[1], perPoints: +m[3], names, text: c } : null;
  }
  // "0-4 Dwarf Carts per army".
  if ((m = c.match(/^0-(\d+)\s+(.+?)\s+per\s+army$/i))) {
    const names = noteNames(m[2]);
    return names ? { max: +m[1], perPoints: null, names, text: c } : null;
  }
  // "0-1 Grand Master" / "0-1 Chaos Lord or Daemon Prince" — a flat maximum on named entries.
  if ((m = c.match(/^0-(\d+)\s+(.+)$/i))) {
    const names = noteNames(m[2]);
    return names ? { max: +m[1], perPoints: null, names, text: c } : null;
  }
  return null;
}

/** Een OPTIE-notitie (28-11-2026) → een grens, of null. Leest alleen vormen die in de catalogus echt
 *  voorkomen (inventaris over alle legers + Renegade-packs), en alleen als het HELE zinnetje past.
 *  Alles met een voorwaarde ("0-1 if Frydaal is in the army", "0-1 unit for each character with ..."),
 *  een opsomming ("0-1 Close Order and 0-1 Skirmishers") of een plaatsbepaling ("in a City-state of
 *  Nuln army") valt erbuiten: die notitie wordt getoond, niet getoetst. Joost: "Neem de regels exact
 *  over. Zet er NOOIT eigen interpretatie rules in de builder." */
function parseOptionNote(head: string): Omit<NoteLimit, 'text'> | null {
  let c = head.trim().replace(/\s+/g, ' ');
  let m: RegExpMatchArray | null;
  // "Only if Ungrim Ironfist is not in your list"
  if ((m = c.match(/^only if (.+?) (?:is|are) not in your (?:list|army)$/i))) {
    const names = noteNames(m[1]);
    return names ? { max: 0, perPoints: null, names: null, alleenZonder: names } : null;
  }
  // "A unit may have 0-2 of these options"
  if ((m = c.match(/^a unit may have 0-(\d+) of these options$/i))) return { max: +m[1], perPoints: null, names: null, perEntry: true };
  // Staarten die zeggen WAT er beperkt wordt. Eerst eraf, dan de rest als gewone 0-N-zin lezen.
  let usMax: number | undefined;
  if ((m = c.match(/^(.+?) with a unit strength of (\d+) or less$/i))) { c = m[1]; usMax = +m[2]; }
  let aankoop = false;
  let dezeOpties = false;
  if ((m = c.match(/^(.+?) may purchase (?:a magic standard(?: worth up to \d+ points)?|standard runes)$/i))) { c = m[1]; aankoop = true; }
  else if ((m = c.match(/^(.+?) may take these upgrades$/i))) { c = m[1]; dezeOpties = true; }
  // "0-1 unit per 1000 points may have the Shieldwall special rule": de optie IS die regel.
  else if ((m = c.match(/^(.+?) may have the [a-z' -]+ special rule$/i))) { c = m[1]; }
  const extra = { ...(usMax != null ? { usMax } : {}), ...(aankoop ? { aankoop } : {}), ...(dezeOpties ? { dezeOpties } : {}) };
  // Een soortnaam: "0-1 unit per 1000 points", "0-1 character per 1000 points", "0-1 unit".
  if ((m = c.match(/^0-(\d+) (units?|characters?|war machines?)(?: per (\d+) ?(?:points|pts)| per army)?$/i))) {
    const soort = m[2].toLowerCase().replace(/s$/, '') as 'unit' | 'character' | 'war machine';
    return { max: +m[1], perPoints: m[3] ? +m[3] : null, names: null, soort, ...extra };
  }
  // "0-1 unit of Slayers" -> "0-1 Slayers"; daarna als gewone notitie met namen.
  c = c.replace(/^0-(\d+) units? of /i, '0-$1 ');
  const lim = parseNoteClause(c);
  if (!lim) return null;
  // Een naam met een cijfer of "and" is geen naam maar een tweede clausule ("0-1 Close Order and 0-1
  // Skirmishers per 1000 points"): niet raden.
  if (lim.names?.some((n) => /\d|\band\b/i.test(n))) return null;
  const { text: _t, ...rest } = lim;
  void _t;
  return { ...rest, ...extra };
}

/** Read a restriction note into the limits it states, plus the clauses we could not read.
 *
 *  `unparsed` is returned rather than swallowed so the gap is inspectable — it is diagnostic only and
 *  no caller may treat it as a violation. Notably, the "1+ X" MINIMUM shapes all land there on
 *  purpose: they sit on the very entry that satisfies them, so a list without the entry never reaches
 *  the note and checking it would only ever fire on lists that are already fine. */
export function parseCompNote(note?: string, mode?: { optie?: boolean }): { limits: NoteLimit[]; unparsed: string[] } {
  const raw = (note ?? '').trim();
  if (!raw) return { limits: [], unparsed: [] };
  // "1,000 points" → "1000 points" (so the digit-group comma survives the clause split), and drop the
  // explanatory tail some notes hang behind a colon.
  const head = raw.replace(/(\d),(\d{3})\b/g, '$1$2').split(':')[0].trim();
  if (!head) return { limits: [], unparsed: [raw] };
  // OPTIE-NOTITIES (28-11-2026) lezen een paar vormen meer, maar alleen als het HELE zinnetje past;
  // anders gaat de tekst ongelezen terug. Bewust een aparte modus: een unit-notitie als "0-1 unit per
  // 1000 points" bleef tot nu toe ongelezen, en dat gedrag verandert hier niet.
  if (mode?.optie) {
    const opt = parseOptionNote(head);
    return opt ? { limits: [{ ...opt, text: raw }], unparsed: [] } : { limits: [], unparsed: [raw] };
  }
  // WHOLE FIRST, then per clause: several notes list their shared entries with commas ("0-1 Shugengan
  // Lord, Gate Master, Lord Magistrate or Supreme Astromancer per 1000 points"), which a comma split
  // would tear apart into nonsense.
  const whole = parseNoteClause(head);
  if (whole) return { limits: [whole], unparsed: [] };
  const limits: NoteLimit[] = [];
  const unparsed: string[] = [];
  for (const piece of head.split(/\s*,\s*/)) {
    const p = piece.trim();
    if (!p) continue;
    const one = parseNoteClause(p);
    if (one) limits.push(one); else unparsed.push(p);
  }
  return { limits, unparsed };
}

/** Het eigen maximum dat deze notitie op het aantal keuzes van de unit zet ("0-4 Doomseekers per Daemon
 *  Slayer or Dragon Slayer taken", "0-1 per 1000 points", "1 Bear of Loren per Beast Keeper"), of null
 *  als er geen staat.
 *
 *  Voor Combined Arms (29-12-2026). FAQ & Errata 1.5.3, Matched Play Guide: "Combined Arms composition
 *  rules only restrict units with no other restriction on them. If a unit has any form of restriction,
 *  that takes precedence. Note, however, that 1+ is not a restriction, it's a minimum requirement."
 *  (Versie 1.5.2 zei over 1+ nog het omgekeerde.) Een grens op een upgrade, een mount, losse detachments
 *  of een andere unit in dezelfde notitie beperkt het aantal van DEZE unit niet.
 *
 *  `bovengrens` is het hoogste aantal dat onder geen enkele lezing meer mag; null als het van andere
 *  units afhangt ("per Beast Keeper"). */
export function eigenMaximum(note: string | undefined, naam: string, punten: number): { bovengrens: number | null } | null {
  const kaal = naam.replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const alle = (note ?? '').replace(/(\d),(\d{3})\b/g, '$1$2').split(/,\s*(?=\d+(?:-\d+|\+)?\s)/);
  const genoemd = alle.filter((c) => kaal && c.toLowerCase().includes(kaal));
  const clauses = (genoemd.length ? genoemd : alle)
    .filter((c) => (/\b\d+-\d+\b/.test(c) || /^\s*\d+ .+ per /i.test(c))
      && !/\bmay (?:be upgraded|purchase|have)\b|\bdetachments?\b|\btaken as a mount\b/i.test(c));
  if (!clauses.length) return null;
  let hoogste = 0;
  for (const c of clauses) {
    const max = Number((c.match(/\b\d+-(\d+)\b/) ?? c.match(/^\s*(\d+)/))![1]);
    const perPunten = c.match(/\bper (\d+) ?(?:points|pts)\b/i);
    if (perPunten ? punten <= 0 : /\bper (?!army\b)/i.test(c)) return { bovengrens: null };
    hoogste = Math.max(hoogste, perPunten ? max * Math.floor(punten / Number(perPunten[1])) : max);
  }
  return { bovengrens: hoogste };
}

/** Catalogue bookkeeping out of a name, for comparing a note's wording with an entry's name. */
const plainName = (s: string): string => (s || '').replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();

// The option groups a unit can spend points on (lores are free spell picks → omitted here).
// `radio` groups are single-choice (you carry one weapon loadout, wear one armour, ride one mount);
// the rest are toggles you can mix (musician + standard, Shield + Sea Dragon Cloak, …). OWB marks
// the free default of a single-choice group with `active:true` (e.g. Hand weapon / Light armour /
// On foot) and lists each alternative — including bundled combinations — as its own entry.
export const OPTION_GROUPS: { key: keyof OwbUnit; label: string; radio?: boolean }[] = [
  { key: 'command', label: 'Command' },
  { key: 'equipment', label: 'Equipment', radio: true },
  { key: 'armor', label: 'Armour', radio: true },
  { key: 'options', label: 'Options' },
  { key: 'mounts', label: 'Mounts', radio: true },
];

/**
 * Is een groep voor DEZE unit single-choice? Het antwoord hangt van de unit af, niet van de groep —
 * dat was 18-08-2026 de bron van twee bugs die een speler meldde (Chaos Dwarfs, Renegades v2).
 *
 * `equipment` en `armor` stonden hard op radio, met de aanname "je draagt een loadout, je draagt een
 * armour". Maar het boek kent twee vormen naast elkaar, en OWB codeert ze verschillend:
 *
 *  1. "may REPLACE shields with shortbows" -> ALTERNATIEVEN. OWB schrijft elke variant als een
 *     complete, gebundelde entry ("Hand weapons, Shields" / "Hand weapons, Shortbows"). Radio. Blijft.
 *  2. "may take ANY of the following: great weapons, shields" -> LOSSE UPGRADES op een vaste basis.
 *     OWB markeert die basis met `equippedDefault` en zet elke upgrade als eigen entry. Dat MOETEN
 *     toggles zijn: officieel draag je meerdere wapens en kies je per combat welke je gebruikt
 *     (tow.whfb.app/weapons-of-war/more-than-one-combat-weapon). Een Bull Centaur Render mag dus
 *     great weapons EN shields, en een Dwarf King een great weapon EN een handgun.
 *  3. "may take light armour, +1 point per model" -> een ENKELE optionele upgrade, zonder gratis
 *     alternatief in de groep. Als radio was die niet uit te zetten: `radioSelected` viel bij gebrek
 *     aan een `active`-default terug op de eerste optie, dus de speler betaalde verplicht voor
 *     armour die het boek optioneel noemt. Ook een toggle. Raakt 22 units over 7 legers -- Empire
 *     State Missile Troops betaalden zo 20 punten die ze niet konden weigeren.
 *
 * Voor (3) eist deze functie bewust PRECIES EEN optie. Bij twee of meer betaalde armour-opties
 * zonder gratis default zou toggelen twee armour-types laten stapelen; dat komt in de huidige data
 * niet voor (gemeten: 0 van de 22), en liever hier conservatief dan een nieuwe bug erbij.
 */
export function isRadioGroup(unit: OwbUnit, key: keyof OwbUnit): boolean {
  if (OPTION_GROUPS.find((g) => g.key === key)?.radio !== true) return false;
  const list = (Array.isArray(unit[key]) ? (unit[key] as OwbOption[]) : []).filter((o) => o && !o.hidden);
  if (key === 'equipment' && list.some((o) => o.equippedDefault)) return false;   // (2)
  if (list.length === 1 && !list.some((o) => o.active && (o.points ?? 0) === 0)) return false;  // (3)
  // (4) 16-10-2026: TWEE OF MEER gratis `active`-defaults in één groep zijn geen alternatieven maar
  // samen de basisuitrusting: Skeleton Archers dragen "Hand weapons" EN "Warbows", High Elf
  // Spearmen "Hand weapons" EN "Thrusting spears". Als radio pakte `radioSelected` alleen de eerste,
  // dus de Archers kwamen het spel in zonder warbows en zonder schietprofiel. Een radio heeft per
  // definitie hooguit één default; staan er meer, dan is het een toggle-set waarin die defaults vast
  // aan staan (`isStandardOption`). Verborgen varianten tellen niet mee (de Salamander Packs hebben
  // er twee, één per compositie, en blijven dus een radio).
  if (list.filter((o) => o.active && (o.points ?? 0) === 0).length > 1) return false;
  return true;
}

/** "Great weapons (replace shields)" -> "shields": wat een andere optie van dezelfde unit zegt te
 *  vervangen. Kleine letters, zonder lidwoord. */
const vervangtNamen = (unit: OwbUnit): Set<string> => {
  const uit = new Set<string>();
  for (const { key } of OPTION_GROUPS) {
    for (const o of (Array.isArray(unit[key]) ? (unit[key] as OwbOption[]) : [])) {
      const m = (o?.name_en ?? '').match(/\(\s*replaces?\s+(?:the\s+)?([^)]+)\)/i);
      if (m) uit.add(m[1].trim().toLowerCase());
    }
  }
  return uit;
};

/**
 * Is deze optie VASTE UITRUSTING in plaats van een keuze? Dan toont de editor hem aangevinkt en niet
 * uit te zetten (`alwaysActive`), en telt hij als actieve ouder voor zijn sub-opties.
 *
 * Tot 16-10-2026 gold dat alleen voor `alwaysActive` en de `equippedDefault`-basis. Maar OWB zet ook
 * gewone standaarduitrusting als losse 0-punten-optie met `active: true` in een toggle-groep:
 * Necropolis Knights "Shields", Skeleton Warriors "Shields". Die telden al mee in de loadout (zie
 * `loadoutLabels`), maar de editor toonde ze als UIT-vinkje -- je zag een schild niet dat je wel had.
 *
 * BEWUST NIET (gemeten over de hele catalogus, 25 kandidaten):
 *  - een `exclusive`/`exclusiveGroup`-optie: dat is de DEFAULT van een één-van-set ("The Witch",
 *    "Lore of Yang", "Terracotta Sentinel", "Vanguard" naast Scouts/Ambushers) en moet kiesbaar blijven;
 *  - "Mark of ..." : "Mark of Chaos Undivided" is de default naast de andere marks, die in de data
 *    (nog) niet als één-van gemarkeerd staan -- vastzetten zou er een tweede mark naast laten stapelen;
 *  - een optie die een andere optie zegt te vervangen ("Great weapons (replace shields)" bij de Grave
 *    Guard): dan is het schild juist NIET vast;
 *  - een `stackable` optie (een aantal modellen, geen ja/nee).
 */
export function isStandardOption(unit: OwbUnit, group: keyof OwbUnit, opt: OwbOption | undefined): boolean {
  if (!opt || opt.hidden) return false;
  if (opt.alwaysActive) return true;
  if (isRadioGroup(unit, group)) return false;
  if (opt.equippedDefault) return true;
  if (!opt.active || (opt.points ?? 0) !== 0) return false;
  if (opt.exclusive || opt.exclusiveGroup || opt.stackable) return false;
  const naam = (opt.name_en ?? '').replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  if (/^mark of /i.test(naam)) return false;
  if (vervangtNamen(unit).has(naam.toLowerCase())) return false;
  return true;
}

// An option block ready for the editor: the group's items with their index + whether it's radio.
// `oneOf` (01-10-2026): a set of ONE-OF choices that sits loose among ordinary toggles in the same
// group -- the Wood Elf enchanted arrows next to Fire & Flee and Vanguard, the Wizard levels on a
// Doombull next to his shield. Pick one or none; picking another replaces it.
export interface OptionBlock { key: keyof OwbUnit; label: string; radio: boolean; oneOf?: boolean; items: { i: number; opt: OwbOption }[] }

/** A top-level option that is one-of among the other loose `exclusive` options of its group.
 *  OWB marks these with `exclusive: true`; an option with an explicit `exclusiveGroup` has its own
 *  set and is handled there. Only meaningful in a TOGGLE group (a radio group is one-of anyway). */
export const isLosseEenVan = (opt: OwbOption | undefined): boolean => !!opt && !!opt.exclusive && !opt.exclusiveGroup;
export function unitBlocks(unit: OwbUnit): OptionBlock[] {
  return unitBlocksBasis(unit).flatMap((b) => {
    if (b.radio) return [b];
    const eenVan = b.items.filter(({ opt }) => isLosseEenVan(opt));
    if (eenVan.length < 2) return [b];
    // Zelfde indexen, dus opgeslagen keuzes ('options/3') blijven geldig; alleen de weergave splitst.
    const rest = { ...b, items: b.items.filter(({ opt }) => !isLosseEenVan(opt)) };
    const set: OptionBlock = { key: b.key, label: eenVanLabel(eenVan.map(({ opt }) => opt.name_en)), radio: false, oneOf: true, items: eenVan };
    return rest.items.length ? [rest, set] : [set];
  });
}

/** Kop boven een één-van-set: de pijlen heten wat ze zijn, anders een algemene kop. */
function eenVanLabel(namen: string[]): string {
  const n = namen.join(' ').toLowerCase();
  if (/bodkins|hagbane|trueflight|moonfire|swiftshiver/.test(n)) return 'Enchanted arrows';
  if (/level \d wizard/.test(n)) return 'Wizard level';
  if (/mark of/.test(n)) return 'Mark of Chaos';
  return 'Choose one';
}

function unitBlocksBasis(unit: OwbUnit): OptionBlock[] {
  return OPTION_GROUPS.map(({ key, label }) => {
    const list = Array.isArray(unit[key]) ? (unit[key] as OwbOption[]) : [];
    const radio = isRadioGroup(unit, key);
    return {
      key,
      label,
      radio,
      items: list.map((opt, i) => ({
        i,
        // In een toggle-groep is vaste uitrusting geen keuze maar een gegeven: je kunt "Hand weapons"
        // niet weglaten. `alwaysActive` laat de editor hem als vast aangevinkt tonen in plaats van als
        // uitzetbaar vinkje -- anders zou hij als UIT lezen terwijl hij wel meetelt. Sinds 16-10-2026
        // niet alleen de `equippedDefault`-basis maar alle vaste uitrusting, zie `isStandardOption`.
        opt: !radio && opt && !opt.alwaysActive && isStandardOption(unit, key, opt) ? { ...opt, alwaysActive: true } : opt,
      })).filter(({ opt }) => opt && opt.name_en && !opt.hidden),
    };
  }).filter((b) => b.items.length > 0);
}

/** Toggle one optional choice, removing only siblings in its declared one-of group. */
export function toggleOption(unit: OwbUnit, entry: ListEntry, key: string): string[] {
  if (entry.opts.includes(key)) return entry.opts.filter((k) => k !== key);
  const [group, index] = key.split('/');
  const list = groupItems(unit, group as keyof OwbUnit);
  const exclusiveGroup = list[Number(index)]?.exclusiveGroup;
  // Een losse `exclusive`-optie (01-10-2026) is één-van met de andere losse exclusives van de groep:
  // Arcane Bodkins kiezen haalt Trueflight Arrows weg, net als bij een keuzerondje.
  const losse = isLosseEenVan(list[Number(index)]);
  const siblings = new Set(exclusiveGroup
    ? list.flatMap((opt, i) => opt.exclusiveGroup === exclusiveGroup ? [`${group}/${i}`] : [])
    : losse
      ? list.flatMap((opt, i) => isLosseEenVan(opt) ? [`${group}/${i}`] : [])
      : []);
  return [...entry.opts.filter((k) => !siblings.has(k)), key];
}

// The currently-selected option key in a radio group (the stored choice, else the `active` default).
export function radioSelected(unit: OwbUnit, entry: ListEntry, key: keyof OwbUnit): string {
  const items = (Array.isArray(unit[key]) ? (unit[key] as OwbOption[]) : []);
  const stored = entry.opts.find((k) => k.startsWith(`${key}/`));
  if (stored) {
    const storedIndex = Number(stored.split('/')[1]);
    const chosen = items[storedIndex];
    if (chosen && !chosen.hidden) return stored;
    // A V2 overlay can hide an old composition-specific variant. Redirect an existing saved choice
    // to the visible variant with the same display name without rewriting the saved list.
    if (chosen?.hidden) {
      const name = chosen.name_en.replace(/\s*\{[^}]*\}/g, '').trim().toLowerCase();
      const replacement = items.findIndex((o) =>
        !o.hidden && o.name_en.replace(/\s*\{[^}]*\}/g, '').trim().toLowerCase() === name);
      if (replacement >= 0) return `${String(key)}/${replacement}`;
    }
  }
  const def = items.findIndex((o) => o.active && !o.hidden);
  const first = items.findIndex((o) => !o.hidden);
  return `${String(key)}/${def >= 0 ? def : Math.max(0, first)}`;
}

// ---- Nested sub-options (one level under ANY group item) --------------------------------------
// An option in any group (command/equipment/armor/options/mounts) may carry a nested `options`
// array. Those nested options apply only while the PARENT is active:
//   • radio group (equipment/armor/mounts) — the parent is the currently-selected radio index;
//   • toggle group (command/options)       — the parent is toggled on OR is `alwaysActive`.
// Within an active parent, the nested set is split into:
//   • a single-choice RADIO set  — all children with `exclusive:true` (exactly one selected; the
//     default is the child with `active`, else the first; the free `active` default is implicit);
//   • independent TOGGLES        — the remaining children (each on/off on its own).
// Stored in entry.opts as  subopt/<group>/<parentIndex>/<childIndex>  (new writes). For backwards
// compatibility we ALSO read the legacy mount keys  mountopt/<mountIndex>/<childIndex>  (treated as
// subopt/mounts/...). Stale keys for a no-longer-active parent are simply ignored by points/summary
// (we only consider parents that are currently active) — no need to delete them on radio change.
const SUBOPT_PREFIX = 'subopt';
const MOUNTOPT_PREFIX = 'mountopt'; // legacy (mounts-only) prefix — read, never written
const subOptKey = (group: keyof OwbUnit, parentIndex: number, childIndex: number) =>
  `${SUBOPT_PREFIX}/${String(group)}/${parentIndex}/${childIndex}`;
const legacyMountKey = (parentIndex: number, childIndex: number) =>
  `${MOUNTOPT_PREFIX}/${parentIndex}/${childIndex}`;

// True when a sub-option key (new OR legacy) is currently stored on the entry for this slot.
const hasSubOpt = (entry: ListEntry, group: keyof OwbUnit, parentIndex: number, childIndex: number): boolean => {
  if (entry.opts.includes(subOptKey(group, parentIndex, childIndex))) return true;
  if (group === 'mounts' && entry.opts.includes(legacyMountKey(parentIndex, childIndex))) return true;
  return false;
};

// Is the parent option at `parentIndex` in `group` currently active (so its nested options apply)?
function parentActive(unit: OwbUnit, entry: ListEntry, group: keyof OwbUnit, parent: OwbOption, parentIndex: number): boolean {
  // Per UNIT, niet per groep (18-08-2026): een equipment-groep met een `equippedDefault`-basis is
  // een toggle-set, en dan hangt de actieve staat aan de opgeslagen key, niet aan de radio-keuze.
  if (isRadioGroup(unit, group)) return radioSelected(unit, entry, group) === `${String(group)}/${parentIndex}`;
  // Vaste uitrusting (16-10-2026) is net zo actief als een `alwaysActive`-kop -- zelfde regel als
  // de editor gebruikt, zodat een vast aangevinkte ouder ook echt zijn sub-opties opent.
  return parent.alwaysActive === true || isStandardOption(unit, group, parent)
    || entry.opts.includes(`${String(group)}/${parentIndex}`);
}

// A nested sub-option ready for the editor: its child index, the option, its stored key, selected state.
export interface SubOptionItem { i: number; opt: OwbOption; key: string; selected: boolean }
// A group of nested sub-options under one active parent (radio when `exclusive`, else toggles).
export interface SubOptionGroup {
  group: keyof OwbUnit; parentIndex: number; parentLabel: string;
  parentActive: boolean; alwaysActive: boolean; exclusive: boolean;
  items: SubOptionItem[];
}

// All ACTIVE nested sub-option groups across every option group, split per parent into its exclusive
// (radio) set and its non-exclusive (toggle) set — so one parent can yield up to two groups.
export function subOptionGroups(unit: OwbUnit, entry: ListEntry): SubOptionGroup[] {
  const out: SubOptionGroup[] = [];
  for (const { key: group } of OPTION_GROUPS) {
    const parents = groupItems(unit, group);
    parents.forEach((parent, parentIndex) => {
      // EERST indexeren, DAN verbergen (16-10-2026). De index `i` is het opgeslagen deel van de sleutel
      // `subopt/<groep>/<ouder>/<i>`, dus hij moet blijven tellen over dezelfde lijst als altijd; een
      // kind van een andere compositie (hideForeignOptions zet `hidden`) valt pas daarna weg. Zonder dat
      // kreeg een Tomb King in de Grand Army "Arise!, Level 1 Wizard" aangeboden, dat alleen bij de
      // Nehekharan Royal Hosts hoort. Een opgeslagen keuze voor zo'n verborgen kind telt niet meer mee
      // -- precies zoals een verborgen optie op het hoogste niveau (`selectedOptions`).
      const children = (Array.isArray(parent.options) ? parent.options : []).filter((o) => o && o.name_en)
        .map((opt, i) => ({ opt, i }))
        .filter(({ opt }) => !opt.hidden);
      if (children.length === 0) return;
      if (!parentActive(unit, entry, group, parent, parentIndex)) return;
      const active = true;
      // Find which (if any) exclusive child is the default-active one, for the implicit selection.
      const exclChildren = children.filter(({ opt: c }) => c.exclusive);
      const defExclIdx = exclChildren.length
        ? (exclChildren.find(({ opt: c }) => c.active) ?? exclChildren[0]).i
        : -1;
      const storedExcl = exclChildren.find(({ i }) => hasSubOpt(entry, group, parentIndex, i))?.i ?? -1;
      const selectedExcl = storedExcl >= 0 ? storedExcl : defExclIdx; // nothing stored → the default
      // Emit the exclusive (radio) sub-group, if any.
      const excl = exclChildren
        .map(({ opt, i }) => ({ i, opt, key: subOptKey(group, parentIndex, i), selected: i === selectedExcl }));
      if (excl.length) out.push({ group, parentIndex, parentLabel: parent.name_en, parentActive: active, alwaysActive: !!parent.alwaysActive, exclusive: true, items: excl });
      // Emit the non-exclusive (toggle) sub-group, if any.
      const toggles = children
        .filter(({ opt }) => !opt.exclusive)
        .map(({ opt, i }) => ({ i, opt, key: subOptKey(group, parentIndex, i), selected: hasSubOpt(entry, group, parentIndex, i) }));
      if (toggles.length) out.push({ group, parentIndex, parentLabel: parent.name_en, parentActive: active, alwaysActive: !!parent.alwaysActive, exclusive: false, items: toggles });
    });
  }
  return out;
}

// Pure toggle for a non-exclusive nested sub-option: returns the new opts with it flipped on/off.
// Clears any legacy mount key for the same slot so the new key is authoritative.
export function toggleSubOption(entry: ListEntry, group: keyof OwbUnit, parentIndex: number, childIndex: number): string[] {
  const key = subOptKey(group, parentIndex, childIndex);
  const on = hasSubOpt(entry, group, parentIndex, childIndex);
  const cleared = entry.opts.filter((k) => k !== key && k !== legacyMountKey(parentIndex, childIndex));
  return on ? cleared : [...cleared, key];
}

// Pure radio set for an exclusive nested sub-option: returns the new opts with this child selected,
// dropping any sibling exclusive pick under the same parent (new + legacy keys).
export function setExclusiveSubOption(unit: OwbUnit, entry: ListEntry, group: keyof OwbUnit, parentIndex: number, childIndex: number): string[] {
  const parent = groupItems(unit, group)[parentIndex];
  const children = (Array.isArray(parent?.options) ? parent!.options! : []);
  const siblingKeys = new Set<string>();
  children.forEach((c, i) => { if (c.exclusive) { siblingKeys.add(subOptKey(group, parentIndex, i)); siblingKeys.add(legacyMountKey(parentIndex, i)); } });
  const rest = entry.opts.filter((k) => !siblingKeys.has(k));
  return [...rest, subOptKey(group, parentIndex, childIndex)];
}

// ---- Mount sub-options (legacy shim over the general engine) ----------------------------------
// The mount index currently selected in the `mounts` radio group (resolves the `active` default).
export function selectedMountIndex(unit: OwbUnit, entry: ListEntry): number {
  const sel = radioSelected(unit, entry, 'mounts'); // "mounts/<i>"
  const i = Number(sel.split('/')[1]);
  return Number.isFinite(i) ? i : 0;
}

// A mount sub-option ready for the editor: its index, the option, its stored key and whether it's on.
export interface MountSubOption { i: number; opt: OwbOption; key: string; selected: boolean }

// The nested sub-options of the CURRENTLY-selected mount, each with its index + selected state.
// Empty when the selected mount has no nested options (the common case). Reimplemented on top of
// the general engine; kept for back-compat with existing callers.
export function mountSubOptions(unit: OwbUnit, entry: ListEntry): MountSubOption[] {
  const mIndex = selectedMountIndex(unit, entry);
  return subOptionGroups(unit, entry)
    .filter((g) => g.group === 'mounts' && g.parentIndex === mIndex && !g.exclusive)
    .flatMap((g) => g.items.map(({ i, opt, key, selected }) => ({ i, opt, key, selected })));
}

// Pure toggle: returns the new opts array with the given mount sub-option flipped on/off.
// Writes the new `subopt/mounts/...` key (and clears the legacy key) via the general helper.
export function toggleMountSubOption(entry: ListEntry, mountIndex: number, optIndex: number): string[] {
  return toggleSubOption(entry, 'mounts', mountIndex, optIndex);
}

// The FULL effective loadout of an entry — active base equipment + chosen upgrades + active sub-
// options + magic items — with comma-bundled catalogue labels split into individual wargear names.
// Unlike a roster summary (only the non-default upgrades), this mirrors what an OWB export lists, so
// the game can resolve each weapon's profile — including a unit's FREE base weapon (e.g. a Reaper Bolt
// Thrower's "Repeater bolt thrower", which is the `active` default; leaving it out would give the game
// no shooting profile).
export function loadoutLabels(unit: OwbUnit, entry: ListEntry, itemsData?: MagicItemsData): string[] {
  const labels: string[] = [];
  const add = (name?: string) => {
    if (!name) return;
    for (const part of name.split(',').map((s) => s.trim()).filter(Boolean)) if (!labels.includes(part)) labels.push(part);
  };
  for (const b of unitBlocks(unit)) {
    if (b.radio) {
      // single-choice group: the stored pick, else the free `active` default.
      const i = Number(radioSelected(unit, entry, b.key).split('/')[1]);
      add(b.items.find((it) => it.i === i)?.opt.name_en);
    } else {
      // toggles: every `active` base option plus any the player switched on.
      for (const { i, opt } of b.items) {
        const key = `${String(b.key)}/${i}`;
        if (!opt.active && !entry.opts.includes(key)) continue;
        // A stackable option is a number of models, and the roster line is where a loadout is read
        // without opening the unit — "Great weapon" alone would not say whether that is one model or
        // all of them. Appended whole rather than via `add`, which splits a label on its commas.
        if (opt.stackable) {
          const n = stackTaken(unit, entry, key, opt);
          const label = `${opt.name_en} ×${n}`;
          if (n > 0 && !labels.includes(label)) labels.push(label);
          continue;
        }
        add(opt.name_en);
      }
    }
  }
  for (const g of subOptionGroups(unit, entry)) for (const it of g.items) {
    if (!it.selected) continue;
    if (g.exclusive && it.opt.active) continue; // the implicit default — already covered by its parent
    add(it.opt.name_en);
  }
  if (itemsData) for (const it of selectedMagicItems(unit, entry, itemsData)) add(it.item.name_en);
  return labels;
}

// One chosen entry in the list. `opts` holds selected option keys "group/index".
// `lores`/`spells` (Wizards only) are the lore + spell choices made in the builder, carried into a
// game Army by builderListToArmy (so the in-game spell card is pre-filled).
export interface ListEntry { uid: string; cat: Category; unitId: string; count: number; opts: string[]; optCounts?: Record<string, number>; lores?: string[]; spells?: string[]; customName?: string; parentUid?: string }  // customName: campagne — named unit (veteranen-identiteit in De Grensvorsten)
// `parentUid` (16-10-2026) — alleen bij een DETACHMENT: de uid van het regiment waar hij bij hoort
// ("must be assigned to a regimental unit", rulebook p. 282). Optioneel, dus elke oudere lijst leest
// ongewijzigd terug; een detachment zonder regiment krijgt een melding die niet blokkeert.
// `optCounts` — how many models take each `stackable` option, keyed by its "<group>/<index>" opts key.
// Optional and absent by default, so every list saved before it existed reads back unchanged.
export interface BuilderList {
  composition: string; rule: string; points: number; entries: ListEntry[];
  /** REINFORCEMENT DETACHMENT (23-10-2026, lib/versterking.ts). Alleen op een versterkingslijst: de
   *  battle-grootte (Act-cap) waarop de samenstellingsregels gelden. `points` is dan het maximum van
   *  de detachment zelf (de helft daarvan). Optioneel: elke andere lijst leest ongewijzigd terug. */
  versterking?: VersterkingMeta;
}
/** Zie `BuilderList.versterking`. `voor` = het id van de hoofdlijst waar hij bij gemaakt is (informatief). */
export interface VersterkingMeta { basis: number; voor?: string | null }

/** Stabiele CAMPAGNE-sleutel van één lijst-entry ("De Grensvorsten" hangt hier de veteranen-XP,
 *  abilities en battle scars aan op). OWC en de campagne MOETEN exact dezelfde afleiding gebruiken,
 *  anders landt de XP nergens — daarom staat de afleiding hier, op één plek:
 *    1. `uid` — de builder-uid van de entry: stabiel bij hernoemen én uniek per entry (twee naamloze
 *       units van hetzelfde type vallen dus niet meer samen). Dit is de normale route.
 *    2. anders de oude slug van `customName` (lijsten van vóór de uid-wissel, zonder uid).
 *    3. anders het type-id (`unitId`), 4. anders 'unit'.
 *  Zie ook `ArmyUnit.campaignId` (builderToArmy) en `VetUnit.unitId` (campaignBattle). */
export function campaignUnitId(entry: { uid?: string; customName?: string; unitId?: string }): string {
  const uid = (entry.uid ?? '').trim();
  if (uid) return uid;
  const naam = (entry.customName ?? '').trim();
  if (naam) return naam.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();
  return (entry.unitId ?? '').trim() || 'unit';
}

// Composition category percentage limits — ported from OWB src/utils/rules.js "grand-army".
// (The lords/heroes 25%/25% sub-split needs a lord/hero flag the catalogue doesn't carry, so we
// validate the combined Characters ≤50% for now.)
export interface CatLimit { minPercent?: number; maxPercent?: number }
export const GRAND_ARMY: Record<Category, CatLimit> = {
  characters: { maxPercent: 50 },
  core: { minPercent: 25 },
  special: { maxPercent: 50 },
  rare: { maxPercent: 25 },
  mercenaries: { maxPercent: 20 },
  allies: { maxPercent: 25 },
};

// The "Army composition rule" axis. Open War uses the Grand Army limits as-is; Grand Melee tightens
// every category to 25% (OWB validation.js). Others fall back to the baseline for this PoC.
export const COMPOSITION_RULES: { id: string; name: string }[] = [
  { id: 'open-war', name: 'Open War' },
  { id: 'combined-arms', name: 'Combined Arms' },
  { id: 'grand-melee', name: 'Grand Melee' },
  { id: 'combined-arms-grand-melee', name: 'Combined Arms + Grand Melee' },
  { id: 'battle-march', name: 'Battle March' },
];

// The slugs whose rulebook text explains each composition (the info eye opens these). The combined
// option shows BOTH rule pages, since its restrictions are the union of the two.
export const COMPOSITION_RULE_SLUGS: Record<string, string[]> = {
  'open-war': ['open-war'],
  'combined-arms': ['combined-arms'],
  'grand-melee': ['grand-melee'],
  'combined-arms-grand-melee': ['combined-arms', 'grand-melee'],
  // The `battle-march` rule page is just a stub; the list-building requirements live in "Mustering".
  'battle-march': ['mustering-a-battle-march'],
};

/** Composities waar de MERCENARIES-grens afwijkt van de gebruikelijke 20%.
 *
 *  Uitgelezen uit de legerlijsten zelf (regel: "Mercenaries — Up to N% of your army's points value
 *  may be spent on…"). De 20% stond hardgecodeerd voor iedereen, en dat klopte voor elf composities
 *  niet — vooral de armies of infamy, die er ruimer in zitten. Alles wat hier niet staat is 20%. */
export const MERCENARY_PERCENT: Record<string, number> = {
  'jade-fleet': 33,
  'renegade-crowns': 33,
  'bretonnian-exiles': 25,
  'nomadic-waaagh': 25,
  'city-state-of-nuln': 25,
  'royal-clan': 25,
  'wolves-of-the-sea': 25,
  'errantry-crusades': 25,
  'heralds-of-darkness': 25,
  'expeditionary-force': 25,
  'troll-horde': 25,
  'knightly-order-panther': 25,
};

/** Percentages per ARMY COMPOSITION die RUIMER zijn dan de Grand Army (28-11-2026), letterlijk uit
 *  OWB's rules.js (public/owb/composition-rules.json). Joost zag het bij de Slayer Host: Core is daar
 *  minimaal 20%, de builder eiste 25% en weigerde dus lijsten die mogen.
 *
 *  ALLEEN DE RUIMERE. De data kent ook STRENGERE waarden (Core minimaal 33% bij tien Armies of Infamy,
 *  Special maximaal 33% bij drie). Die staan hier bewust nog niet: ze zouden lopende campagnelijsten
 *  midden in een Act onindienbaar kunnen maken, en dat is een besluit voor Joost. De test
 *  `option-limits.test.cjs` houdt beide lijsten tegen de data, zodat niets ongemerkt verschuift. */
export const COMPOSITION_PERCENT: Record<string, Partial<Record<Category, CatLimit>>> = {
  'slayer-host': { core: { minPercent: 20 } },
  'errantry-crusades': { rare: { maxPercent: 33 } },
  'bretonnian-exiles': { rare: { maxPercent: 33 } },
  'mortuary-cults': { rare: { maxPercent: 33 } },
  'wolves-of-the-sea': { rare: { maxPercent: 33 } },
  'hordes-of-chaos': { rare: { maxPercent: 33 } },
  'minotaur-blood-herd': { rare: { maxPercent: 33 } },
  'wild-herd': { rare: { maxPercent: 33 } },
  'expeditionary-force': { rare: { maxPercent: 33 } },
  'host-of-talsyn': { rare: { maxPercent: 33 } },
  'the-chracian-warhost': { rare: { maxPercent: 33 } },
  'sea-guard-garrison': { rare: { maxPercent: 33 } },
};

export function limitsFor(_rule: string, composition?: string): Record<Category, CatLimit> {
  // The category percentage limits come from the Grand Army composition list and are the same under
  // every composition rule. The rule-specific restrictions (Grand Melee's 25%-per-single-unit and
  // wizard-level caps, Combined Arms' per-unit counts, Battle March's caps) are applied in validate().
  //
  // Eén uitzondering, en die hangt aan de ARMY COMPOSITION, niet aan de regel: sommige lijsten mogen
  // meer aan huurlingen uitgeven dan de gebruikelijke 20%.
  //
  // En een tweede (28-11-2026): de percentages die een Army of Infamy RUIMER heeft dan de Grand Army,
  // zie `COMPOSITION_PERCENT`.
  const merc = composition ? MERCENARY_PERCENT[composition] : undefined;
  const eigen = composition ? COMPOSITION_PERCENT[composition] : undefined;
  if (merc == null && !eigen) return GRAND_ARMY;
  return { ...GRAND_ARMY, ...(eigen ?? {}), ...(merc != null ? { mercenaries: { maxPercent: merc } } : {}) };
}

/** The renderable options of one group, in the SAME order `entry.opts` indexes them by. Exported so
 *  anything that has to re-key an entry (the promotion re-map) reads the identical list rather than
 *  keeping its own copy of the filter. */
export const groupItems = (unit: OwbUnit, group: keyof OwbUnit): OwbOption[] =>
  (Array.isArray(unit[group]) ? (unit[group] as OwbOption[]) : []).filter((o) => o && o.name_en);

/** The raw stored count for a `stackable` option — 0 when nothing was ever recorded. Prefer
 *  `stackTaken`, which also reads the older lists that have no counts. */
export function stackCount(entry: ListEntry, key: string): number {
  const n = entry.optCounts?.[key];
  return typeof n === 'number' && n > 0 ? Math.floor(n) : 0;
}

/** The most models that may take a `stackable` option: the option's own cap when the data sets one
 *  (Nasty Skulkers, max 3), otherwise the unit's size — "any model in the unit may take one of the
 *  following", so at most every model. `maximum: 0` appears in the data for options that have NO cap,
 *  so it is read as absent rather than as "none allowed". */
export function stackMax(unit: OwbUnit, entry: ListEntry, opt: OwbOption): number {
  const cap = opt.maximum ?? 0;
  // EEN-MODEL-UNIT MET EIGEN MAXIMUM (16-10-2026). Bij een regiment is de cap per model ("any model
  // may take one"), dus nooit meer dan het aantal modellen. Maar op een unit van één model betekent
  // een expliciet maximum iets anders: "May add up to two additional Tomb Guard Crew" (Khemrian
  // Warsphinx, max 2), "Chaos Rewards" (max 3). Daar hield `min(cap, count)` het op 1. Alleen
  // een EXPLICIET maximum telt zo; zonder maximum blijft het het aantal modellen.
  const eenModel = (unit.maximum ?? 1) === 1 && (unit.minimum ?? 1) <= 1;
  if (cap > 0 && eenModel) return cap;
  return cap > 0 ? Math.min(cap, entry.count) : entry.count;
}

/** How many models actually take a `stackable` option, for pricing and for the stepper.
 *
 *  A list saved before counts existed has the option's key in `opts` and no count at all. Read
 *  literally that is zero models, which would silently drop points from a list the player already
 *  had. It is also not what the tick meant: it was the only way to say "this unit has additional
 *  hand weapons", so the whole unit is the honest reading — and the reading that makes those lists
 *  cost what the army list says they cost. The count is capped either way. */
export function stackTaken(unit: OwbUnit, entry: ListEntry, key: string, opt: OwbOption): number {
  const max = stackMax(unit, entry, opt);
  const stored = entry.optCounts?.[key];
  if (typeof stored === 'number') return Math.max(0, Math.min(Math.floor(stored), max));
  // "De hele unit" = hooguit het aantal modellen. Voor een regiment is dat gewoon `max`; voor een
  // één-model-unit met een eigen maximum (zie stackMax) blijft een oud vinkje zonder aantal 1 model,
  // zoals het altijd geprijsd is -- anders zou die lijst ineens het drievoudige kosten.
  return entry.opts.includes(key) ? Math.min(max, Math.max(1, entry.count)) : 0;
}

/** Set how many models take a `stackable` option, clamped to [0, stackMax]. Keeps `opts` in step:
 *  the key is present exactly while the count is above zero, so every existing "is this option on?"
 *  check keeps working without knowing about counts. Returns the new entry (no mutation). */
export function setStackCount(unit: OwbUnit, entry: ListEntry, key: string, opt: OwbOption, n: number): ListEntry {
  const clamped = Math.max(0, Math.min(Math.floor(n), stackMax(unit, entry, opt)));
  const counts = { ...(entry.optCounts ?? {}) };
  if (clamped > 0) counts[key] = clamped;
  else delete counts[key];
  const opts = clamped > 0
    ? (entry.opts.includes(key) ? entry.opts : [...entry.opts, key])
    : entry.opts.filter((k) => k !== key);
  return { ...entry, opts, optCounts: counts };
}

/** Selected options for an entry, as {group, option} pairs. `key` rides along so a caller can look up
 *  a stackable option's count without rebuilding the key it just parsed. */
export function selectedOptions(unit: OwbUnit, entry: ListEntry): { group: keyof OwbUnit; opt: OwbOption; key: string }[] {
  const out: { group: keyof OwbUnit; opt: OwbOption; key: string }[] = [];
  for (const key of entry.opts) {
    const [g, iStr] = key.split('/');
    const list = groupItems(unit, g as keyof OwbUnit);
    let opt = list[Number(iStr)];
    if (opt?.hidden && isRadioGroup(unit, g as keyof OwbUnit)) {
      const effective = Number(radioSelected(unit, entry, g as keyof OwbUnit).split('/')[1]);
      opt = list[effective];
    }
    if (opt?.hidden) continue;
    if (opt) out.push({ group: g as keyof OwbUnit, opt, key });
  }
  return out;
}

/** De opties die de speler op deze entry ZELF heeft gekozen (28-11-2026), op elk niveau, voor de
 *  optie-beperkingen in validate(). Bewust smaller dan "wat staat er aan": een gratis default, vaste
 *  uitrusting en de impliciete keuze van een radio tellen NIET, ook als ze een notitie dragen. Een
 *  0-X-grens gaat over keuzes die je maakt; anders zou elke unit met die default meetellen.
 *  `index` is de index van de optie zelf (bovenste niveau) of van de ouder (sub-optie). */
export function gekozenOpties(unit: OwbUnit, entry: ListEntry): { opt: OwbOption; group: keyof OwbUnit; index: number; sub: boolean }[] {
  const uit: { opt: OwbOption; group: keyof OwbUnit; index: number; sub: boolean }[] = [];
  for (const { key: g } of OPTION_GROUPS) {
    groupItems(unit, g).forEach((opt, i) => {
      if (!opt || opt.hidden || opt.active || opt.alwaysActive) return;
      if (!entry.opts.includes(`${String(g)}/${i}`)) return;
      if (!optionOn(unit, entry, g, i)) return;
      uit.push({ opt, group: g, index: i, sub: false });
    });
  }
  for (const sg of subOptionGroups(unit, entry)) {
    for (const it of sg.items) {
      if (!it.selected || it.opt.active) continue;
      // Een exclusieve set kiest zonder opgeslagen sleutel stilzwijgend de eerste: dat is geen keuze.
      if (sg.exclusive && !entry.opts.includes(it.key)
        && !(sg.group === 'mounts' && entry.opts.includes(legacyMountKey(sg.parentIndex, it.i)))) continue;
      uit.push({ opt: it.opt, group: sg.group, index: sg.parentIndex, sub: true });
    }
  }
  return uit;
}

// ---- Opties die elkaar uitsluiten over groepen heen (`notWith`, 16-10-2026) ---------------------
// Een één-van binnen EEN groep kon al (radio, `exclusive`, `exclusiveGroup`). Skeleton Skirmishers
// hebben het over twee groepen: warbows zitten in de equipment-radio ("Hand weapons, Warbows"), het
// schild is een losse toggle in options. Volgens de spelersmelding is het het een of het ander.

const schoon = (s?: string): string => (s ?? '').replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Staat optie `<group>/<i>` op deze entry AAN? Radio: de gekozen (of default) keuze; toggle: opgeslagen
 *  of vaste uitrusting. */
export function optionOn(unit: OwbUnit, entry: ListEntry, group: keyof OwbUnit, i: number): boolean {
  const opt = groupItems(unit, group)[i];
  if (!opt || opt.hidden) return false;
  if (isRadioGroup(unit, group)) return radioSelected(unit, entry, group) === `${String(group)}/${i}`;
  return isStandardOption(unit, group, opt) || entry.opts.includes(`${String(group)}/${i}`);
}

/** Every option that is ON for this entry, sub-options of active parents included. */
function optionsOn(unit: OwbUnit, entry: ListEntry): OwbOption[] {
  return [
    ...OPTION_GROUPS.flatMap(({ key }) => groupItems(unit, key).filter((_, i) => optionOn(unit, entry, key, i))),
    ...subOptionGroups(unit, entry).flatMap((g) => g.items.filter((it) => it.selected).map((it) => it.opt)),
  ];
}

/** The unit's special-rules line as it stands with the options this entry has taken (`rulesChange`).
 *  A replacing rule takes the place of the rule it replaces; without such an option: the line itself. */
export function effectiveSpecialRules(unit: OwbUnit, entry: ListEntry): string {
  const line = unit.specialRules?.name_en ?? '';
  const changes = optionsOn(unit, entry).flatMap((o) => (o.rulesChange ? [o.rulesChange] : []));
  if (!changes.length) return line;
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  let rules = line.split(/,(?![^()]*\))/).map((r) => r.trim()).filter(Boolean);
  for (const { remove = [], add = [] } of changes) {
    const at = rules.findIndex((r) => remove.some((x) => same(x, r)));
    const nieuw = add.filter((x) => !rules.some((r) => same(r, x)));
    rules = rules.flatMap((r, i) => [...(i === at ? nieuw : []), ...(remove.some((x) => same(x, r)) ? [] : [r])]);
    if (at < 0) rules.push(...nieuw);
  }
  return rules.join(', ');
}

/** Profile rows that belong to an option this entry has NOT taken (`addsProfile`), lower case. */
export function absentProfiles(unit: OwbUnit, entry: ListEntry): Set<string> {
  const all: string[] = [];
  const walk = (options?: OwbOption[]) => { for (const o of options ?? []) { if (o?.addsProfile) all.push(o.addsProfile); walk(o?.options); } };
  for (const { key } of OPTION_GROUPS) walk(groupItems(unit, key));
  if (!all.length) return new Set();
  const taken = new Set(optionsOn(unit, entry).map((o) => o.addsProfile));
  return new Set(all.filter((n) => !taken.has(n)).map((n) => n.toLowerCase()));
}

/** Alle `<group>/<i>`-sleutels van deze unit waarmee optie `key` niet samen mag (beide richtingen). */
export function notWithKeys(unit: OwbUnit, key: string): string[] {
  const [g, iStr] = key.split('/');
  const opt = groupItems(unit, g as keyof OwbUnit)[Number(iStr)];
  if (!opt) return [];
  const eigen = new Set((opt.notWith ?? []).map(schoon));
  const naam = schoon(opt.name_en);
  const uit: string[] = [];
  for (const { key: grp } of OPTION_GROUPS) {
    groupItems(unit, grp).forEach((o, i) => {
      const k = `${String(grp)}/${i}`;
      if (k === key || o.hidden) return;
      if (eigen.has(schoon(o.name_en)) || (o.notWith ?? []).some((n) => schoon(n) === naam)) uit.push(k);
    });
  }
  return uit;
}

/** Een keuze AANZETTEN haalt wat er niet mee mag weg. Een toggle verdwijnt uit `opts`; een radio-
 *  keuze valt terug op de gratis default van die groep (de opgeslagen keuze gaat eruit). Geeft de
 *  nieuwe `opts` terug, muteert niets. */
export function dropNotWith(unit: OwbUnit, opts: string[], key: string): string[] {
  let uit = opts;
  for (const k of notWithKeys(unit, key)) {
    const [g] = k.split('/');
    if (isRadioGroup(unit, g as keyof OwbUnit)) {
      const probe: ListEntry = { uid: '', cat: 'core', unitId: unit.id, count: 1, opts: uit };
      if (radioSelected(unit, probe, g as keyof OwbUnit) === k) uit = uit.filter((x) => !x.startsWith(`${g}/`));
    } else {
      uit = uit.filter((x) => x !== k);
    }
  }
  return uit;
}

/** De paren die op deze entry allebei aan staan terwijl dat niet mag -- voor een oude lijst. */
export function notWithConflicts(unit: OwbUnit, entry: ListEntry): [OwbOption, OwbOption][] {
  const uit: [OwbOption, OwbOption][] = [];
  const gezien = new Set<string>();
  for (const { key: grp } of OPTION_GROUPS) {
    groupItems(unit, grp).forEach((o, i) => {
      const k = `${String(grp)}/${i}`;
      if (!optionOn(unit, entry, grp, i)) return;
      for (const ander of notWithKeys(unit, k)) {
        const [g2, i2] = ander.split('/');
        const paar = [k, ander].sort().join('|');
        if (gezien.has(paar) || !optionOn(unit, entry, g2 as keyof OwbUnit, Number(i2))) continue;
        gezien.add(paar);
        uit.push([o, groupItems(unit, g2 as keyof OwbUnit)[Number(i2)]]);
      }
    });
  }
  return uit;
}

// ---- Detachments (rulebook p. 282-283, 16-10-2026) ----------------------------------------------
// "Regimental Unit": mag vergezeld worden door maximaal TWEE detachments. "Detachment": mag als
// detachment worden opgesteld -- minimaal 5 modellen, maximaal de helft van het aantal modellen van
// zijn regiment (naar beneden afgerond), normale upgrades mogen, maar GEEN command group of command
// models, en hij hoort bij precies één regiment (op de muster list genoteerd). Een unit met beide
// regels is het een of het ander.
//
// Wat wél: de 0-punten-optie "Detachment" (16 units in de catalogus) zet het om. Wat bewust NIET: de
// losse `detachment: true`-entries (Nuln State Troops-detachments, Fanatics, Weapon Teams, de Wood
// Elf-beasts). Die volgen eigen regels (Nuln mag een Sergeant, Fanatics 1-3 ...) en blijven zoals ze
// waren.

/** De sleutel van de "Detachment"-optie van deze unit, of null als hij er geen heeft. */
export function detachmentOptionKey(unit: OwbUnit): string | null {
  for (const { key } of OPTION_GROUPS) {
    const i = groupItems(unit, key).findIndex((o) => !o.hidden && /^detachment$/i.test((o.name_en ?? '').trim()));
    if (i >= 0) return `${String(key)}/${i}`;
  }
  return null;
}

/** Wordt deze entry als detachment opgesteld? */
export function isDetachmentEntry(unit: OwbUnit, entry: ListEntry): boolean {
  const key = detachmentOptionKey(unit);
  return !!key && entry.opts.includes(key);
}

/** Mag deze unit detachments bij zich hebben? */
export function isRegimentalUnit(unit: OwbUnit): boolean {
  return unit.regimentalUnit === true || /(^|,)\s*Regimental Unit\s*(,|$)/i.test(unit.specialRules?.name_en ?? '');
}

/** Het minimum aantal modellen van DEZE entry: 5 (of het datasheet-getal) als detachment. */
export function entryMinimum(unit: OwbUnit, entry: ListEntry): number {
  if (isDetachmentEntry(unit, entry)) return Math.max(1, unit.minDetachmentSize ?? 5);
  return unit.minimum ?? 1;
}

/** Detachment aan of uit. Aan: alle command-keuzes eraf (een detachment heeft geen command). Uit: de
 *  regiment-koppeling eraf en het aantal terug naar minstens het gewone minimum. Muteert niets. */
export function setDetachment(unit: OwbUnit, entry: ListEntry, on: boolean): ListEntry {
  const key = detachmentOptionKey(unit);
  if (!key) return entry;
  if (on) {
    const opts = entry.opts.filter((k) => k !== key && !k.startsWith('command/') && !k.startsWith('subopt/command/'));
    return { ...entry, opts: [...opts, key] };
  }
  const { parentUid: _weg, ...rest } = entry;
  void _weg;
  return { ...rest, opts: entry.opts.filter((k) => k !== key), count: Math.max(entry.count, unit.minimum ?? 1) };
}

type GetUnit = (cat: Category, id: string) => OwbUnit | undefined;

/** De regimenten in deze lijst waar `entry` als detachment bij kan horen. */
export function detachmentParents(entries: ListEntry[], entry: ListEntry, getUnit: GetUnit): ListEntry[] {
  return entries.filter((p) => {
    if (p.uid === entry.uid) return false;
    const u = getUnit(p.cat, p.unitId);
    return !!u && isRegimentalUnit(u) && !isDetachmentEntry(u, p);
  });
}

/** Naam van een entry zoals een speler hem herkent: de eigen naam, anders het datasheet. */
const entryNaam = (e: ListEntry, u: OwbUnit | undefined): string =>
  (e.customName ?? '').trim() || (u?.name_en ?? e.unitId).replace(/\s*\{[^}]*\}/g, '').trim();

export interface DetachmentStatus {
  /** Het regiment, als de koppeling klopt (bestaat, is een regiment, geen detachment zelf). */
  parent: ListEntry | null;
  parentName: string | null;
  /** Wat er niet klopt, in spelerswoorden. Leeg = in orde. NIET blokkerend (zie validate). */
  problems: string[];
}

/** Hoe staat een detachment ervoor? null als `entry` geen detachment is. */
export function detachmentStatus(entries: ListEntry[], entry: ListEntry, getUnit: GetUnit): DetachmentStatus | null {
  const unit = getUnit(entry.cat, entry.unitId);
  if (!unit || !isDetachmentEntry(unit, entry)) return null;
  const problems: string[] = [];
  const pe = entry.parentUid ? entries.find((e) => e.uid === entry.parentUid) : undefined;
  const pu = pe ? getUnit(pe.cat, pe.unitId) : undefined;
  if (!entry.parentUid) problems.push('no regiment assigned');
  else if (!pe || !pu) problems.push('its regiment is no longer in this list');
  else if (!isRegimentalUnit(pu) || isDetachmentEntry(pu, pe)) problems.push(`${entryNaam(pe, pu)} cannot take detachments`);
  const geldig = problems.length === 0 && pe && pu ? pe : null;
  if (geldig && pu) {
    // Maximaal TWEE per regiment; de eerste twee in lijstvolgorde zijn in orde, de rest niet.
    const broers = entries.filter((e) => {
      if (e.parentUid !== geldig.uid) return false;
      const u = getUnit(e.cat, e.unitId);
      return !!u && isDetachmentEntry(u, e);
    });
    if (broers.findIndex((e) => e.uid === entry.uid) >= 2) problems.push(`${entryNaam(geldig, pu)} already has two detachments`);
    const max = Math.floor(geldig.count / 2);
    if (entry.count > max) problems.push(`too large (max ${max}: half of ${entryNaam(geldig, pu)}'s ${geldig.count} models)`);
  }
  return { parent: geldig, parentName: geldig && pu ? entryNaam(geldig, pu) : null, problems };
}

/** Het label dat de roster, de export, het spel en de campagne tonen in plaats van "Detachment":
 *  "Detachment of Spearmen", of "Detachment — no regiment assigned". */
export function detachmentLabel(entries: ListEntry[], entry: ListEntry, getUnit: GetUnit): string | null {
  const st = detachmentStatus(entries, entry, getUnit);
  if (!st) return null;
  const kop = st.parentName ? `Detachment of ${st.parentName}` : 'Detachment';
  const rest = st.problems.filter((p) => !st.parentName || !p.startsWith('no regiment'));
  return rest.length ? `${kop} — ${rest.join('; ')}` : kop;
}

/** Vervang het kale "Detachment"-label in een lijst labels door `label` (of zet hem erachter). */
export function withDetachmentLabel(labels: string[], label: string | null): string[] {
  if (!label) return labels;
  const i = labels.findIndex((l) => /^detachment$/i.test(l.trim()));
  if (i < 0) return [...labels, label];
  return [...labels.slice(0, i), label, ...labels.slice(i + 1)];
}

/** Points for one list entry: base (per model × count) + each selected option (× count if perModel)
 *  + selected sub-options of the current mount + selected magic items (both per-unit, not per-model).
 *  Pass `itemsData` (parsed magic-items.json) to include magic-item points; omit it and they count 0
 *  (keeps the older 2-arg call sites working until the magic-items UI supplies the data). */
export function entryPoints(unit: OwbUnit, entry: ListEntry, itemsData?: MagicItemsData): number {
  let pts = (unit.points ?? 0) * entry.count;
  const gekozen = selectedOptions(unit, entry);
  for (const { opt, key } of gekozen) {
    // A stackable option is priced by HOW MANY models take it; `perModel` by the whole unit; the
    // rest once. Charging a stackable option once was the bug: a 5-strong Wardancer unit taking
    // additional hand weapons paid 1 point, not 5.
    const times = opt.stackable ? stackTaken(unit, entry, key, opt) : opt.perModel ? entry.count : 1;
    pts += (opt.points ?? 0) * times;
  }
  // Een verplichte betaalde radio-default (`paidDefault`, 29-10-2026) die nog niet opgeslagen is: de
  // speler ziet hem aangevinkt, dus hij kost ook wat de lijst zegt. Is er in die groep al iets
  // opgeslagen, dan is dat hierboven al geteld.
  for (const { key: g } of OPTION_GROUPS) {
    const list = groupItems(unit, g);
    if (!list.some((o) => o.paidDefault) || !isRadioGroup(unit, g) || gekozen.some((s) => s.group === g)) continue;
    const opt = list[Number(radioSelected(unit, entry, g).split('/')[1])];
    if (opt?.paidDefault && !opt.hidden) pts += (opt.points ?? 0) * (opt.perModel ? entry.count : 1);
  }
  // Nested sub-options of active parents (mount toggles, wizard levels, …). The free `active`
  // exclusive default is implicit/free; only a non-default exclusive pick (or any on toggle) costs.
  for (const g of subOptionGroups(unit, entry)) {
    for (const it of g.items) {
      if (!it.selected) continue;
      if (g.exclusive && it.opt.active) continue; // free default — don't charge it
      pts += (it.opt.points ?? 0) * (it.opt.perModel ? entry.count : 1);
    }
  }
  // Magic items (only characters can carry them; per-unit, never per-model).
  if (itemsData) pts += magicItemsPoints(unit, entry, itemsData);
  return pts;
}

/** The Wizard level of an entry (0 = not a Wizard), read from its effective loadout — base options,
 *  radio picks/defaults and nested level sub-options (e.g. the "Level 4 Wizard" upgrade). Used by the
 *  Grand Melee wizard restrictions. */
export function wizardLevelOf(unit: OwbUnit, entry: ListEntry): number {
  let lvl = 0;
  const scan = (name?: string) => { const m = name && name.match(/Level\s*(\d)\s*Wizard/i); if (m) lvl = Math.max(lvl, Number(m[1])); };
  for (const b of unitBlocks(unit)) {
    if (b.radio) { const i = Number(radioSelected(unit, entry, b.key).split('/')[1]); scan(b.items.find((it) => it.i === i)?.opt.name_en); }
    else for (const { i, opt } of b.items) if (opt.active || entry.opts.includes(`${String(b.key)}/${i}`)) scan(opt.name_en);
  }
  for (const g of subOptionGroups(unit, entry)) for (const it of g.items) if (it.selected) scan(it.opt.name_en);
  return lvl;
}

export interface CategoryTally { points: number; limit: CatLimit; cap: number | null; floor: number | null; over: boolean; under: boolean }
export interface Validation {
  total: number;
  byCategory: Record<Category, CategoryTally>;
  warnings: string[];
  /**
   * The subset of `warnings` that is about ONE specific entry, carrying that entry's uid.
   *
   * `warnings` is a flat `string[]`, which is fine for a band that lists problems but loses the one
   * thing a ROSTER needs: which unit each problem belongs to. So a list could report "Sorceress over the
   * 25% single-character cap" while the Sorceress' own row showed nothing to look at.
   *
   * Every message here is ALSO in `warnings`, verbatim and in the same order — this adds identity, it
   * does not replace or reword anything, so existing callers and the band's de-duplication are
   * untouched.
   */
  entryWarnings: { uid: string; message: string }[];
  /**
   * MELDINGEN DIE NIET BLOKKEREN (16-10-2026). Per entry, net als `entryWarnings`, maar ze staan
   * NIET in `warnings`. Dat verschil is de reden van dit veld: `warnings` gaat als `fouten` naar de
   * campagne (renderedLists), en de server weigert een lijst met fouten (LIJST_ONGELDIG). Een
   * detachment zonder regiment-koppeling is een nieuw gegeven -- elke detachment die al in een
   * gelockte campagnelijst staat heeft er nog geen -- en zo'n lijst mag halverwege een Act niet ineens
   * onlockbaar worden. Dus: melden, tonen, niet tegenhouden.
   */
  advisories: { uid: string; message: string }[];
}

// Tally points per category and check them against the composition's limits (percent of the points
// target) plus each unit's min/max model count. Pass `itemsData` (parsed magic-items.json) to fold
// magic-item points into the total/category tallies; omit it and they count 0.
/** OWB's `src/utils/rules.js`, gesynchroniseerd naar public/owb/composition-rules.json.
 *
 *  Per compositie en categorie de 0-X-beperkingen in GESTRUCTUREERDE vorm. De catalogus draagt
 *  dezelfde beperkingen als proza ("0-2 war machines chosen from the following list per 1000 points"),
 *  maar daar een parser op bouwen is raden — dit is de bron waar OWB zelf mee valideert. */
export interface CompUnitRule {
  ids: string[];
  min?: number;
  max?: number;
  /** "per N points": max × floor(listPoints / N). */
  points?: number;
  /** Voorwaardelijke velden. Zie `dwingMaxAf` voor waarom die (meestal) overgeslagen worden. */
  requires?: string[];
  requiresGeneral?: boolean;
  requiresType?: unknown;
  requiredByType?: unknown;
  requiresMounted?: unknown;
  requiresOption?: unknown;
  requiresMagicItem?: unknown;
  perUnit?: unknown;
}
export type CompositionRules = Record<string, Partial<Record<string, { units?: CompUnitRule[] }>>>;

/** De naam van een item zonder de boekhoudtekens die de catalogus erin zet ("*", "{renegade}"). */
const schoneItemNaam = (item: { name_en?: string; name?: string }): string =>
  (item.name_en || item.name || '').replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/** The display name behind a stored item id, searched across every list in `magic-items.json` — the
 *  army's own item lists are not in scope here, and an id is unique enough that a wider search cannot
 *  pick the wrong one. Returns undefined when the data is absent, so the caller can fall back. */
function itemNameFor(itemId: string, itemsData?: MagicItemsData): string | undefined {
  if (!itemsData) return undefined;
  for (const arr of Object.values(itemsData)) {
    for (const it of arr ?? []) {
      if (it && it.type && magicItemId(it) === itemId) {
        return (it.name_en || it.name || '').replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
      }
    }
  }
  return undefined;
}

export function validate(
  list: BuilderList,
  getUnit: (cat: Category, id: string) => OwbUnit | undefined,
  itemsData?: MagicItemsData,
  // Campagne-modifiers (Isle of Celedon). Weglaten ⇒ identiek aan de niet-campagne-validatie.
  // `pointsCap` vervangt de puntenbasis (fase-cap i.p.v. de vrij gekozen list.points).
  // `groei` is het groeiplafond per bestaande unit — zie de GROEI-blok hieronder.
  // 02-08: de NAAM-EIS is eruit. Die stamde uit de tijd dat de campagne veteranen op een slug van de
  // unit-naam matchte; sinds de uid-sleutel (towc_unit_sleutel) hangt de identiteit aan `entry.uid`
  // en is een eigen naam puur smaak. Een lijst tegenhouden om iets cosmetisch is dan niet uit te leggen.
  campaignMods?: {
    pointsCap?: number;
    /** Per unit-uid het maximum dat die unit deze Act mag kosten, plus waar dat vandaan komt.
     *  Alleen units die in een eerdere Act zijn ingediend staan erin; nieuwe units kennen geen
     *  plafond (die passen alleen binnen de gewone puntencap). Komt uit de campagne-server. */
    groei?: Record<string, { max: number | null; basis: number; introFase: number; staffel: number; minModellen?: number | null; laatsteFase?: number | null; laatsteKosten?: number | null }>;
    /** Minor adjustments: hoeveel punten je per Act van bestaande units mag afhalen (14-08-2026). */
    krimpCap?: number | null;
    /** REINFORCEMENT DETACHMENT (23-10-2026): de puntengrens van de lijst zelf, als die afwijkt van de
     *  basis waarop de samenstellingsregels gelden (`pointsCap`). Een detachment van 625 punten speelt
     *  onder de regels van 1250: percentages, 0-X per 1000 en Grand Melee op 1250, de som tegen 625. */
    puntenGrens?: number;
  },
  /** De 0-X-beperkingen (composition-rules.json). ACHTERAAN op purpose: elke bestaande positionele
   *  aanroep blijft zo werken, en zonder die data wordt er simpelweg niet op getoetst. */
  compRules?: CompositionRules,
  /** Unit Strength van een unit (`makeUnitStrengthLookup` op de rules-index), voor optie-notities als
   *  "... with a Unit Strength of 10 or less". Weglaten, of null als antwoord (troop type onbekend) ⇒
   *  dat deel wordt niet getoetst. Alleen de builder geeft hem mee; de campagne-route niet. */
  usVoor?: (naam: string, models: number) => number | null,
): Validation {
  const limits = limitsFor(list.rule, list.composition);
  // REINFORCEMENT DETACHMENT (23-10-2026): een versterkingslijst draagt zelf de battle-grootte waarop
  // de samenstellingsregels gelden (`versterking.basis`, bv. 1250); `points` is dan alleen de grens van
  // de som (625). Zo valideert elke aanroeper — builder, leesscherm, de sync naar de campagne — hem
  // vanzelf goed, zonder dat iemand het hoeft te weten.
  const rfBasis = list.versterking && typeof list.versterking.basis === 'number' && list.versterking.basis > 0 ? list.versterking.basis : null;
  const target = campaignMods?.pointsCap ?? rfBasis ?? (list.points || 0);
  const byCategory = {} as Record<Category, CategoryTally>;
  for (const c of CATEGORIES) byCategory[c] = { points: 0, limit: limits[c], cap: null, floor: null, over: false, under: false };

  const warnings: string[] = [];
  /** Records a warning that belongs to ONE entry, into both lists at once. Same string in `warnings`,
   *  so nothing downstream sees a change; the uid is the addition. */
  const entryWarnings: Validation['entryWarnings'] = [];
  const warnEntry = (uid: string, message: string) => {
    warnings.push(message);
    entryWarnings.push({ uid, message });
  };
  let total = 0;
  // A unit's category for limits depends on the chosen army composition (army-of-infamy lists can
  // move it), so tally by its EFFECTIVE category, not the catalogue array it was added from.
  const rows: { e: ListEntry; unit: OwbUnit; p: number; level: number; cat: Category }[] = [];
  // Optelsom voor de minor-adjustments-regel: hoeveel punten er in totaal van bestaande units af gaat.
  let krimpTotaal = 0;
  const krimpUnits: KrimpUnit[] = [];

  const advisories: Validation['advisories'] = [];
  for (const e of list.entries) {
    const unit = getUnit(e.cat, e.unitId);
    if (!unit) continue;
    const p = entryPoints(unit, e, itemsData);
    const effCat = unitCategoryFor(unit, list.composition, e.cat);
    total += p;
    byCategory[effCat].points += p;
    rows.push({ e, unit, p, level: wizardLevelOf(unit, e), cat: effCat });
    // Een detachment heeft een eigen minimum (5), zie entryMinimum.
    const min = entryMinimum(unit, e);
    const max = unit.maximum ?? 0; // 0 = no max
    if (e.count < min) warnEntry(e.uid, `${unit.name_en}: below minimum size (${min})`);
    if (max > 0 && e.count > max) warnEntry(e.uid, `${unit.name_en}: above maximum size (${max})`);
    // DETACHMENT (16-10-2026). Command models zijn een echte fout (het boek verbiedt ze en de editor
    // laat ze bij het aanzetten al vallen); de koppeling aan een regiment en de grootte ten opzichte
    // van dat regiment zijn meldingen die NIET blokkeren -- zie `Validation.advisories`.
    if (isDetachmentEntry(unit, e)) {
      const cmd = selectedOptions(unit, e).filter(({ group }) => group === 'command').map(({ opt }) => opt.name_en);
      if (cmd.length) warnEntry(e.uid, `${unit.name_en}: a detachment cannot include command models (${cmd.join(', ')})`);
      for (const pr of detachmentStatus(list.entries, e, getUnit)?.problems ?? []) {
        advisories.push({ uid: e.uid, message: `${unit.name_en} (detachment): ${pr}` });
      }
    }
    // Opties die niet samen mogen (`notWith`). Een lijst van vóór de regel kan ze allebei hebben; die
    // laadt gewoon en behoudt zijn punten, maar krijgt dit te zien.
    for (const [a, b] of notWithConflicts(unit, e)) {
      warnEntry(e.uid, `${unit.name_en}: ${a.name_en} and ${b.name_en} cannot be combined -- choose one`);
    }
    // Two different reasons, two different messages. A list saved before detachments were filtered out
    // still has the entry, and "not allowed in this army composition" would send you looking in the
    // wrong place — the unit is fine, it just is not something you take on its own.
    // EÉN-VAN (01-10-2026): een lijst van vóór de fix kan er twee hebben (Marieke: Bodkins + Trueflight).
    for (const b of unitBlocks(unit)) {
      if (!b.oneOf) continue;
      const gekozen = b.items.filter(({ i }) => e.opts.includes(`${String(b.key)}/${i}`)).map(({ opt }) => opt.name_en);
      if (gekozen.length > 1) warnEntry(e.uid, `${unit.name_en}: ${gekozen.join(' and ')} -- choose only one ${b.label === 'Choose one' ? 'of these' : `(${b.label.toLowerCase()})`}`);
    }
    if (isStubDetachment(unit)) {
      warnEntry(e.uid, `${unit.name_en}: a detachment, taken as part of its parent regiment rather than as its own entry`);
    } else if (!unitAllowedIn(unit, list.composition)) {
      warnEntry(e.uid, `${unit.name_en}: not allowed in this army composition`);
    }
    // GROEI — een unit die al eerder is ingediend mag maar een beetje duurder worden per Act,
    // gemeten tegen de kosten waarmee 'ie debuteerde (niet tegen de vorige Act). Zo gaan de +250
    // punten per Act naar NIEUWE units in plaats van naar het oppompen van één blok. De server
    // rekent exact hetzelfde na bij het indienen; dit is de versie die je tijdens het bouwen ziet.
    const g = campaignMods?.groei?.[e.uid];
    // `max` is sinds 22-09-2026 null: het groeiplafond per unit is vervallen (Joost: "die 25pts
    // punten limiet wil ik niet meer"). De check blijft staan met een null-test, zodat hij met een
    // regel terug is; de server doet precies hetzelfde via v_max in towc_lijst_diff.
    if (g && g.max != null && p > g.max) {
      warnEntry(e.uid, `${unit.name_en} is ${p} pts; joined in Act ${g.introFase} at ${g.basis}, so the ceiling here is ${g.max} (+${g.staffel} per Act)`);
    }
    // Een item dat bij een ANDERE samenstellingsregel hoort (de twintig uit de Battle March:
    // General's Companion). De kiezer biedt ze niet meer aan, maar een lijst van vóór dat filter kan
    // er eentje dragen, en een geplakte OWB-lijst ook. Melden, niet weghalen: de punten blijven
    // gewoon meetellen, zodat het totaal op het scherm niet stiekem iets anders wordt dan wat er in
    // de lijst staat. Wat ermee gebeurt is aan de speler.
    if (itemsData) {
      // Separate option allowances must also report older/imported over-budget selections.
      if (OPTION_GROUPS.some(({ key }) => groupItems(unit, key).some((o) => o.magicAllowances?.length))) {
        const groups = new Map(magicCategories(unit, Object.keys(itemsData), itemsData, e).map((c) => [c.budgetGroup, c]));
        for (const [group, c] of groups) {
          const spent = magicGroupSpent(unit, e, group, itemsData);
          if (c.maxPoints != null && spent > c.maxPoints) warnEntry(e.uid, `${unit.name_en}: ${c.groupLabel} over its ${c.maxPoints} pt allowance (${spent} pts)`);
        }
      }
      for (const { item, category } of selectedMagicItems(unit, e, itemsData)) {
        // ARMY OF INFAMY (16-10-2026): een item dat bij een andere army composition hoort (Royal Mantle
        // en Blade of Antarhak bij de Nehekharan Royal Hosts), of een keuze die alleen in een item-
        // sectie van een andere compositie past (arcane items op een Grand Army Tomb King). Zelfde
        // aanpak als hieronder: de kiezer biedt het niet meer aan, de punten tellen door, en het wordt
        // hardop gemeld. Zie `itemsForComposition` en `hideForeignOptions`.
        if (item.foreign || category.hidden) {
          warnEntry(e.uid, `${schoneItemNaam(item)}: not available in this army composition`);
        }
        // The item's own printed restriction ("0-1 per army. Hunter only."), quoted as printed.
        if (item.restrict && (!itemFitsModel(item, unit, e) || itemOverArmyLimit(item, list.entries))) {
          warnEntry(e.uid, `${schoneItemNaam(item)}: ${item.restrict.note}`);
        }
        if (itemAllowedInRule(item, list.rule)) continue;
        const regelNaam = COMPOSITION_RULES.find((r) => r.id === item.compositionRule)?.name ?? item.compositionRule;
        warnEntry(e.uid, `${schoneItemNaam(item)}: only available in ${regelNaam}`);
      }
    }
    // KRIMP — MINOR ADJUSTMENTS (14-08-2026, Joost). Hier stond een harde ondergrens: een unit mocht
    // nooit onder haar vorige modellenaantal komen. Dat is vervangen door een BUDGET: per Act mag je
    // tot 50 punten van je bestaande units afhalen en die elders inzetten — herverdeeld over andere
    // bestaande units, of opgeteld bij je 250 nieuwe punten. Per unit is er dus geen grens meer; het
    // gaat om het totaal, en dat tellen we hieronder na de lus op.
    if (g?.laatsteKosten != null && p < g.laatsteKosten) {
      krimpTotaal += g.laatsteKosten - p;
      krimpUnits.push({ uid: e.uid, naam: e.customName?.trim() || unit.name_en, van: g.laatsteKosten, naar: p });
    }
  }

  // "Each Vampiric Power may only be chosen once per army" — the builder blocks a second copy while
  // you pick, but a list built BEFORE that check existed can already hold one, and so can an import.
  // Silently dropping a pick would change someone's army behind their back, so it is flagged instead.
  {
    const perArmy = new Map<string, { uids: string[]; itemId: string }>();
    for (const e of list.entries) {
      const unit = getUnit(e.cat, e.unitId);
      const keys = unit && itemsData ? canonicalMagicOptions(unit, e, itemsData) : e.opts;
      for (const key of keys) {
        const [prefix, categoryId, itemId] = key.split('/');
        if (prefix !== MAGIC_PREFIX || !categoryId || !itemId) continue;
        if (!TYPES_LIMITED_PER_ARMY.has(categoryId)) continue;
        const bucket = perArmy.get(key) ?? { uids: [], itemId };
        bucket.uids.push(e.uid);
        perArmy.set(key, bucket);
      }
    }
    for (const [, { uids, itemId }] of perArmy) {
      if (uids.length < 2) continue;
      const naam = itemNameFor(itemId, itemsData) ?? itemId.replace(/-/g, ' ');
      for (const uid of uids) warnEntry(uid, `${naam}: taken by ${uids.length} models — each may only be chosen once per army`);
    }
  }

  // Vampire Counts DOCX 1.5.3.1 P0063/P0113: at least one Wizard (Master of the Dead).
  if (list.composition === 'vc-renegade-v2' && !rows.some((r) => r.level > 0)) {
    warnings.push('Vampire Counts require at least one Wizard to be Master of the Dead');
  }

  // Het krimp-budget geldt over ALLE bestaande units samen. De server rekent exact hetzelfde na bij
  // het indienen (towc_lijst_diff, foutcode MINOR_ADJUSTMENTS); dit is de versie die je al tijdens
  // het bouwen ziet.
  if (campaignMods?.krimpCap != null && krimpTotaal > campaignMods.krimpCap) {
    warnings.push(
      `Minor adjustments: your existing units are ${krimpTotaal} pts cheaper than in your last submitted list. `
      + `The limit is ${campaignMods.krimpCap} pts per Act, so put ${krimpTotaal - campaignMods.krimpCap} pts back. `
      + krimpUitleg(krimpUnits),
    );
    // Ook op de rij van elke unit zelf, zodat je ziet WAAR de punten weg zijn (Joost, 29-12-2026).
    for (const k of krimpUnits) {
      entryWarnings.push({ uid: k.uid, message: `${k.van - k.naar} pts less than in your last submitted list (${k.van} → ${k.naar})` });
    }
  }

  for (const c of CATEGORIES) {
    const t = byCategory[c];
    if (t.limit.maxPercent != null) {
      t.cap = Math.floor((t.limit.maxPercent / 100) * target);
      // Judged on the exact percentage: a unit of 2.5-point models can land on 312.5 of 1,250 points.
      if (t.points > t.cap && t.points * 100 > t.limit.maxPercent * target) { t.over = true; warnings.push(`${cap(c)} over its ${t.limit.maxPercent}% cap (${t.points}/${t.cap} pts)`); }
    }
    if (t.limit.minPercent != null) {
      t.floor = Math.ceil((t.limit.minPercent / 100) * target);
      if (t.points < t.floor && t.points * 100 < t.limit.minPercent * target) { t.under = true; warnings.push(`${cap(c)} below its ${t.limit.minPercent}% minimum (${t.points}/${t.floor} pts)`); }
    }
  }

  // ---- Composition-rule-specific restrictions (beyond the category % limits above) --------------
  const rule = list.rule;
  const hasGrandMelee = rule === 'grand-melee' || rule === 'combined-arms-grand-melee';
  const hasCombinedArms = rule === 'combined-arms' || rule === 'combined-arms-grand-melee';
  const isBattleMarch = rule === 'battle-march';
  // Battle March mag onder de 1.000 punten precies EEN "0-X per 1.000 points"-keuze hebben. Twee
  // checks tellen daaraan mee -- de tekst-gebaseerde (unitNote) en de gestructureerde
  // (composition-rules) -- dus de teller en de betrokken rijen staan hier, boven allebei.
  // 22-09-2026: hiervoor telde alleen de gestructureerde check, en de tekst-check rekende bij
  // 750 punten domweg 0 toegestaan. Zie Tims Orc Boar Boy Mob.
  let nul_x_gebruikt = 0;
  const nul_x_rijen: typeof rows = [];

  // Grand Melee: a single character or unit may not exceed 25% of the army's points.
  if (hasGrandMelee && target > 0) {
    const cap25 = Math.floor(0.25 * target);
    for (const r of rows) if (r.p > cap25) warnEntry(r.e.uid, `${r.unit.name_en} over the 25% single-unit cap (${r.p}/${cap25} pts)`);
  }

  // Grand Melee: 0-1 Level 3 Wizard per 1,000 pts; 0-1 Level 4 Wizard per 2,000 pts (named characters
  // are exempt, but the catalogue doesn't flag those, so this counts every Wizard of that level).
  if (hasGrandMelee && target > 0) {
    const l3 = rows.filter((r) => r.level === 3).reduce((n, r) => n + r.e.count, 0);
    const l4 = rows.filter((r) => r.level === 4).reduce((n, r) => n + r.e.count, 0);
    const maxL3 = Math.floor(target / 1000);
    const maxL4 = Math.floor(target / 2000);
    if (l3 > maxL3) warnings.push(`Level 3 Wizards: ${l3} taken, ${maxL3} allowed (0-1 per 1,000 pts)`);
    if (l4 > maxL4) warnings.push(`Level 4 Wizards: ${l4} taken, ${maxL4} allowed (0-1 per 2,000 pts)`);
  }

  // Combined Arms: a cap on how many of each unit type you may field (per datasheet) — 0-3 Characters,
  // 0-4 Core, 0-3 Special, 0-2 Rare/Mercenary, +1 per full 1,000 pts above 2,000. (Detachments and
  // named characters are exempt in the rules. Named characters are still counted -- the catalogue
  // flag is not trusted for this yet -- but since 16-10-2026 a detachment entry is skipped.)
  // Een unit die in de legerlijst zelf al een maximum heeft, valt hier helemaal buiten: dat maximum gaat
  // voor, ook als het ruimer is (zie `eigenMaximum`). Olafs Slayer Host met vijf Doomseekers, 29-12-2026.
  // Gaat zo'n unit ook over dat eigen maximum en ziet geen van de checks hieronder dat (de notitie-parser
  // laat veel vormen liggen), dan meldt `boven` het alsnog, met de tekst uit de legerlijst.
  const boven: { naam: string; n: number; max: number; note: string; uids: string[] }[] = [];
  if (hasCombinedArms) {
    // Een `requires`-regel zonder getal in de notitie telt niet: die wordt nergens getoetst (Black Orc Bigboss).
    const gestructureerd = (unit: OwbUnit, cat: Category): boolean => unit.armyComposition?.[list.composition]?.maxUnits != null
      || Object.entries(compRules?.[list.composition] ?? {}).some(([catId, blok]) => (blok?.units ?? [])
        .some((u) => u.max != null && !(u.requires && !u.requiresGeneral) && u.ids?.includes(unit.id) && (catId === cat || u.requiredByType === 'all')));
    const extra = target > 2000 ? Math.floor((target - 2000) / 1000) : 0;
    const baseCap: Partial<Record<Category, number>> = { characters: 3, core: 4, special: 3, rare: 2, mercenaries: 2 };
    const perUnit = new Map<string, { unit: OwbUnit; cat: Category; n: number }>();
    for (const r of rows) {
      if (isDetachmentEntry(r.unit, r.e)) continue;
      const key = `${r.e.cat}/${r.e.unitId}`;
      const cur = perUnit.get(key);
      if (cur) cur.n += 1; else perUnit.set(key, { unit: r.unit, cat: r.cat, n: 1 });
    }
    for (const { unit, cat, n } of perUnit.values()) {
      const base = baseCap[cat];
      if (base == null) continue;
      const capN = base + extra;
      if (n <= capN || gestructureerd(unit, cat)) continue;
      const note = unitNote(unit, list.composition);
      const eigen = eigenMaximum(note, unit.name_en, target);
      if (eigen) {
        if (eigen.bovengrens != null && n > eigen.bovengrens) boven.push({ naam: plainName(unit.name_en), n, max: eigen.bovengrens, note: note!, uids: rows.filter((r) => r.unit.id === unit.id && r.cat === cat && !isDetachmentEntry(r.unit, r.e)).map((r) => r.e.uid) });
        continue;
      }
      warnings.push(`${unit.name_en}: ${n} taken, Combined Arms allows 0-${capN} of this unit`);
    }
  }

  // Battle March (500-750 pts): at least two non-character units, and single-unit point caps.
  if (isBattleMarch) {
    const nonCharUnits = rows.filter((r) => r.cat !== 'characters').length;
    if (nonCharUnits < 2) warnings.push(`Battle March needs at least 2 non-character units (have ${nonCharUnits})`);
    if (target > 0) {
      const capPct: Partial<Record<Category, number>> = { characters: 25, core: 35, special: 30, rare: 25, mercenaries: 25 };
      for (const r of rows) {
        const pct = capPct[r.cat];
        if (pct == null) continue;
        const capPts = Math.floor((pct / 100) * target);
        if (r.p > capPts && r.p * 100 > pct * target) warnEntry(r.e.uid, `${r.unit.name_en} over the ${pct}% single-${r.cat === 'characters' ? 'character' : 'unit'} cap (${r.p}/${capPts} pts)`);
      }
    }
  }

  // Explicit overlay constraints. No fields = no change for ordinary catalogues/compositions.
  // A conditional category is a real picker choice, but is illegal without its required character.
  const placementGroups = new Map<string, { max: number; uids: string[] }>();
  const upgradeGroups = new Map<string, { max: number; uids: Set<string> }>();
  for (const { e, unit } of rows) {
    const placement = unit.armyComposition?.[list.composition];
    if (placement?.requiresUnitIds?.length && !rows.some((r) => placement.requiresUnitIds!.includes(r.unit.id))) {
      warnEntry(e.uid, `${unit.name_en}: ${placement.notes?.name_en ?? 'required character missing'}`);
    }
    if (placement?.requiresGeneralIds?.length && !rows.some((r) => placement.requiresGeneralIds!.includes(r.unit.id)
      && selectedOptions(r.unit, r.e).some(({ opt }) => /^General$/i.test(opt.name_en)))) {
      warnEntry(e.uid, `${unit.name_en}: ${placement.notes?.name_en ?? 'required General missing'}`);
    }
    if (placement?.maxUnits != null) {
      const key = placement.limitGroup ?? `${unit.id}:${placement.category}`;
      const battleMarchChoice = isBattleMarch && placement.perPoints != null;
      if (battleMarchChoice) {
        // Same optional composition-rule exception as the existing OWB/note limits below.
        nul_x_gebruikt += 1;
        nul_x_rijen.push(rows.find((r) => r.e.uid === e.uid)!);
      }
      const multiplier = battleMarchChoice ? Infinity : placement.perUnitIds ? rows.filter((r) => placement.perUnitIds!.includes(r.unit.id)).length
        : placement.perPoints ? (target > 0 ? Math.floor(target / placement.perPoints) : Infinity) : 1;
      const group = placementGroups.get(key) ?? { max: placement.maxUnits * multiplier, uids: [] };
      group.uids.push(e.uid);
      placementGroups.set(key, group);
    }
    for (const key of e.opts) {
      const [g, i] = key.split('/');
      const opt = OPTION_GROUPS.some((x) => x.key === g) ? groupItems(unit, g as keyof OwbUnit)[Number(i)] : undefined;
      if (opt?.hidden && opt.unavailableReason) warnEntry(e.uid, `${unit.name_en}: ${opt.unavailableReason}`);
    }
    const exclusive = new Map<string, string[]>();
    for (const { opt } of selectedOptions(unit, e)) {
      if (opt.exclusiveGroup) {
        const names = exclusive.get(opt.exclusiveGroup) ?? [];
        names.push(opt.name_en);
        exclusive.set(opt.exclusiveGroup, names);
      }
      if (opt.unitLimit && target > 0) {
        const { group: key, max, perPoints } = opt.unitLimit;
        // Zonder perPoints een vaste grens (zie OwbOption.unitLimit); elke bestaande pack zet hem wel.
        const group = upgradeGroups.get(key) ?? { max: perPoints ? max * Math.floor(target / perPoints) : max, uids: new Set<string>() };
        group.uids.add(e.uid);
        upgradeGroups.set(key, group);
      }
    }
    // Een magic-item-toelage met een eigen unit-limiet (`magic.unitLimit`, 29-10-2026): de unit telt
    // mee zodra hij uit die toelage een item heeft gekocht. Zelfde gedeelde teller als hierboven, dus
    // "0-1 unit per 1,000 points may: purchase a magic standard / have Implacable Defence" is één
    // teller en een unit met beide telt één keer. Zonder zo'n toelage in de data gebeurt hier niets.
    if (itemsData && target > 0) {
      let gekocht: Set<string> | null = null;
      for (const { key: g } of OPTION_GROUPS) {
        groupItems(unit, g).forEach((opt, idx) => {
          [opt.magic, ...(opt.magicAllowances ?? [])].forEach((magic, allowanceIndex) => {
            if (!magic?.unitLimit) return;
            gekocht ??= new Set(selectedMagicItems(unit, e, itemsData).map(({ category }) => category.budgetGroup));
            // Dezelfde budgetsleutel als `magicCategories` voor een optie-toelage.
            if (!gekocht.has(`opt:${String(g)}:${idx}${allowanceIndex ? `:${allowanceIndex}` : ''}`)) return;
            const { group: key, max, perPoints } = magic.unitLimit;
            const group = upgradeGroups.get(key) ?? { max: max * Math.floor(target / perPoints), uids: new Set<string>() };
            group.uids.add(e.uid);
            upgradeGroups.set(key, group);
          });
        });
      }
    }
    for (const names of exclusive.values()) if (names.length > 1) {
      warnEntry(e.uid, `${unit.name_en}: choose only one of ${names.join(', ')}`);
    }
  }
  // EEN TELLER VOOR UNIT EN OPTIE. Draagt een plaatsing dezelfde groepsnaam als een optie, dan delen ze de
  // grens: "0-1 Cauldron of Blood (including character mounts) per 1,000 points" (Dark Elves Renegade V2)
  // telt de losse Cauldron en de Cauldron onder een Death Hag samen. Geen ander pack gebruikt dezelfde naam
  // op beide plekken, dus elders verandert er niets.
  const sharedGroups = new Map<string, { max: number; uids: Set<string> }>();
  for (const [key, group] of [...placementGroups, ...upgradeGroups]) {
    const shared = sharedGroups.get(key) ?? { max: group.max, uids: new Set<string>() };
    shared.max = Math.min(shared.max, group.max);
    for (const uid of group.uids) shared.uids.add(uid);
    sharedGroups.set(key, shared);
  }
  for (const group of sharedGroups.values()) {
    const uids = [...group.uids];
    if (uids.length > group.max) for (const uid of uids) {
      warnEntry(uid, `Shared choice limit: ${uids.length} units taken, ${group.max} allowed`);
    }
  }

  // ---- Beperkingen op OPTIE-niveau (28-11-2026) -------------------------------------------------
  // Een optie kan in de catalogus een eigen notitie dragen: Slayers "Ambushers, Skirmishers" -> "0-1
  // unit of Slayers with a Unit Strength of 10 or less", Daemon/Dragon Slayer "Scouts" -> "0-1
  // character per 1000 points", hun "General" -> "Only if Ungrim Ironfist is not in your list". Tot nu
  // toe werd alleen een gestructureerde `unitLimit` (Renegade-packs) getoetst; de tekst niet. Joost
  // zag het bij de Slayer Host. `parseOptionNote` leest alleen de vormen die eenduidig zijn.
  //
  // WIE DEELT EEN TELLER. Zonder unitnaam ("0-1 unit per 1000 points", "0-1 per army") telt elke unit-
  // soort apart, per optie: de ruimste lezing, dus een melding hier is er ook onder elke strengere
  // lezing een. Met unitnamen of een soort ("0-1 Dark Elf Warriors or Repeater Crossbowman per 1000
  // points", "0-1 character per 1000 points") delen alle units die DEZELFDE optie met DEZELFDE notitie
  // dragen een teller -- precies de units die de notitie noemt.
  //
  // UNIT STRENGTH in "... with a Unit Strength of 10 or less": alleen getoetst als de aanroeper
  // `usVoor` meegeeft (de builder, met de rules-index). Zonder, of bij een onbekend troop type, wordt
  // alleen het aantal units geteld. De notitie staat altijd in de editor.
  //
  // BATTLE MARCH: het boek ("Mustering a Battle March", 0-X Per 1,000 Points) noemt uitdrukkelijk ook
  // "an upgrade listed within a unit's options" als die ene toegestane 0-X-keuze. Een optie met "per
  // 1000 points" telt daarom mee in dezelfde Battle March-telling, per unit die hem neemt, in plaats
  // van floor(punten / 1000) = 0.
  //
  // NIET BLOKKEREND (review 28-11-2026). Alles uit dit blok gaat naar `advisories`, niet naar
  // `warnings`: `warnings` gaat als `fouten` naar de campagne en de server weigert zo'n lijst. Dit zijn
  // nieuwe controles op lopende campagnelijsten, en een lijst mag halverwege een Act niet ineens
  // onindienbaar worden (zelfde afweging als de detachment-koppeling, zie `Validation.advisories`).
  // Ook de Battle March-telling: een optie telt mee voor de melding, maar hoogt `nul_x_gebruikt` (dat
  // wel blokkeert) niet op.
  const optieNulX: { uid: string; text: string }[] = [];
  {
    type Teller = { max: number; perPoints: number | null; uids: Set<string>; units: Set<string>; opt: string; text: string };
    const tellers = new Map<string, Teller>();
    const lijstNamen = new Set(rows.map((r) => plainName(r.unit.name_en).toLowerCase()));
    for (const { e, unit } of rows) {
      const perEntry = new Map<string, { max: number; n: number }>();
      for (const { opt, group, index, sub } of gekozenOpties(unit, e)) {
        const note = opt.notes?.name_en?.trim();
        if (!note) continue;
        // Al gestructureerd getoetst (Renegade-packs): geen tweede melding.
        if (opt.unitLimit || opt.magic?.unitLimit || opt.magicAllowances?.some((a) => a.unitLimit)) continue;
        const optNaam = plainName(opt.name_en);
        for (const lim of parseCompNote(note, { optie: true }).limits) {
          if (lim.alleenZonder) {
            if (lim.alleenZonder.some((n) => lijstNamen.has(plainName(n).toLowerCase()))) advisories.push({ uid: e.uid, message: `${unit.name_en}: ${optNaam} (${note})` });
            continue;
          }
          // "... with a Unit Strength of 10 or less": geldt voor DEZE unit, los van de telling.
          if (lim.usMax != null && usVoor) {
            const us = usVoor(unit.bronNaam ?? unit.name_en, e.count);
            if (us != null && us > lim.usMax) advisories.push({ uid: e.uid, message: `${unit.name_en}: ${optNaam} with Unit Strength ${us} (${note})` });
          }
          if (lim.perEntry) {
            const b = perEntry.get(note) ?? { max: lim.max, n: 0 };
            b.n += 1;
            perEntry.set(note, b);
            continue;
          }
          if (lim.aankoop) {
            // Telt pas als er echt iets uit de toelage van DEZE optie gekocht is (zelfde budgetsleutel
            // als `magicCategories`). Zonder item-data valt dat niet te zien: dan geen melding.
            if (sub || !itemsData) continue;
            const gekocht = selectedMagicItems(unit, e, itemsData).some(({ category }) => category.budgetGroup === `opt:${String(group)}:${index}`);
            if (!gekocht) continue;
          }
          const gedeeld = lim.names != null || lim.soort === 'character' || lim.soort === 'war machine';
          const key = lim.dezeOpties ? `${unit.id}|${note}` : gedeeld ? `${optNaam}|${note}` : `${unit.id}|${optNaam}|${note}`;
          const t = tellers.get(key) ?? { max: lim.max, perPoints: lim.perPoints, uids: new Set<string>(), units: new Set<string>(), opt: optNaam, text: note };
          t.uids.add(e.uid);
          t.units.add(plainName(unit.name_en));
          tellers.set(key, t);
        }
      }
      for (const [note, b] of perEntry) {
        if (b.n > b.max) advisories.push({ uid: e.uid, message: `${unit.name_en}: ${b.n} of these options taken, ${b.max} allowed (${note})` });
      }
    }
    for (const t of tellers.values()) {
      if (t.perPoints != null) {
        if (target <= 0 || t.perPoints <= 0) continue;
        if (isBattleMarch) {
          if (t.perPoints === 1000) for (const uid of t.uids) optieNulX.push({ uid, text: t.text });
          continue;
        }
      }
      const allowed = t.perPoints != null ? t.max * Math.floor(target / t.perPoints) : t.max;
      if (t.uids.size <= allowed) continue;
      const message = `${t.opt} (${[...t.units].join(', ')}): ${t.uids.size} units taken, ${allowed} allowed (${t.text})`;
      for (const uid of t.uids) advisories.push({ uid, message });
    }
  }

  // ---- Voorwaardelijke composition-rules: hulpjes (28-11-2026) ---------------------------------
  // OWB's `rules.js` (composition-rules.json) kent `requires`/`perUnit`/`requiresGeneral`/... Die
  // regels werden hier tot vandaag overgeslagen. De semantiek staat in het blok verderop; dit zijn de
  // gedeelde stukken, omdat de notitie-check hieronder moet weten welke units al zo getoetst worden.
  //
  // BEWIJS UIT DE NOTITIE. Een voorwaardelijke regel wordt alleen getoetst als de eigen notitie van de
  // unit in deze compositie hem LETTERLIJK noemt: de melding citeert die tekst, en zonder tekst valt
  // er niets te citeren. Bij `requires` moet de notitie een van de vereiste units bij naam noemen
  // ("0-2 Dragon Slayers per unit of Slayers taken"), bij `requiresGeneral` het woord General, bij een
  // minimum een "1+". Waar OWB meer afleidt dan de tekst zegt (de Orc & Goblin Black Orc-regels, de
  // Heralds "per unit with the same Daemonic Alignment", Waywatchers zonder notitie) blijft het stil.
  const isVersterking = rfBasis != null;
  const compRegels = compRules?.[list.composition] ?? {};
  const naamVanId = (id: string): string | undefined => {
    const u = getUnit('characters', id);
    return u ? plainName(u.name_en) : undefined;
  };
  /** Noemt de notitie deze naam als heel woord ("King" wel in "per King or Thane", niet in "Kingdom")? */
  const noemt = (note: string, naam: string): boolean => {
    const n = note.toLowerCase();
    const z = naam.toLowerCase();
    if (!z) return false;
    for (let i = n.indexOf(z); i >= 0; i = n.indexOf(z, i + 1)) {
      const voor = i === 0 ? '' : n[i - 1];
      const na = n[i + z.length] ?? '';
      if (!/[a-z]/.test(voor) && !/[a-z]/.test(na)) return true;
    }
    return false;
  };
  /** De eerste notitie onder de units van de regel die `test` doorstaat; units in de lijst eerst. */
  const notitieVoor = (ids: string[], test: (note: string) => boolean): string | undefined => {
    const inLijst = ids.filter((id) => rows.some((r) => r.unit.id === id));
    for (const id of [...inLijst, ...ids.filter((x) => !inLijst.includes(x))]) {
      const u = getUnit('characters', id);
      const note = u ? unitNote(u, list.composition) : undefined;
      if (note && test(note)) return note;
    }
    return undefined;
  };
  /** Een overlay-plaatsing (`requiresUnitIds`, `maxUnits`, ...) toetst deze units al: niet dubbel. */
  const plaatsingDekt = (ids: string[]): boolean => ids.some((id) => {
    const p = getUnit('characters', id)?.armyComposition?.[list.composition];
    return !!p && (!!p.requiresUnitIds?.length || !!p.perUnitIds?.length || !!p.requiresGeneralIds?.length || p.maxUnits != null);
  });
  /** De notitie die een `requires`-regel (zonder requiresGeneral) draagt, of undefined. */
  const requiresBewijs = (r: CompUnitRule): string | undefined => {
    if (!r.requires?.length || r.requiresGeneral || !Array.isArray(r.ids) || !r.ids.length) return undefined;
    if (plaatsingDekt(r.ids)) return undefined;
    const namen = r.requires.map(naamVanId).filter((n): n is string => !!n);
    return notitieVoor(r.ids, (note) => namen.some((n) => noemt(note, n)));
  };

  // ---- Restriction notes: het RESTANT dat de gestructureerde regels niet dekken ----------------
  // De hoofdmoot zit in het blok hieronder: OWB's rules.js, 312 max-regels, gestructureerd.
  //
  // Dit blok leest de PROZA-notitie van de catalogus en dekt wat daar niet in staat. Eerlijk gemeten
  // (04-08) is dat wéinig: 26 units hebben een 0-X-notitie zonder gestructureerde regel, en de parser
  // kan er daarvan precies ÉÉN afdwingen — "0-1 Dwarf Cart per 1000 points" bij slayer-host. De rest
  // is voorwaardelijk ("per King or Thane taken", "if your army includes Ungrim Ironfist") of staat in
  // een vorm die de parser niet leest ("0-1 unit of Empire Knights Panther").
  //
  // Het blijft staan omdat één afgedwongen regel meer is dan geen, en omdat de skip hieronder de
  // dubbele melding wegneemt die ontstond toen beide controles langs elkaar heen werkten. Wie hier
  // meer uit wil halen: dat zit in de parser, niet in een tweede bron.
  // ---- Restriction notes ("0-1 per 1000 points") ------------------------------------------------
  // The catalogue's own per-entry restrictions, which the builder showed but never checked. Names in
  // a note are resolved against the units ACTUALLY IN THE LIST: an entry that is not in the list
  // contributes nothing to the count anyway, so there is no reason to scan the whole catalogue — and a
  // name that resolves to nothing simply counts zero, which can only ever LOSE a warning, never invent
  // one.
  {
    const byName = new Map<string, string>();
    for (const r of rows) byName.set(plainName(r.unit.name_en).toLowerCase(), r.unit.id);
    const resolveName = (name: string): string | undefined => {
      const key = plainName(name).toLowerCase();
      const exact = byName.get(key);
      if (exact) return exact;
      // A few notes qualify the name where the catalogue does not ("High Elf Noble" vs "Noble").
      // Allowed only when EXACTLY ONE list unit's name is a whole-word tail of the note's name —
      // otherwise "Black Orc Warboss" would happily bind to "Orc Warboss".
      const tails = [...byName.entries()].filter(([n]) => key.endsWith(` ${n}`));
      return tails.length === 1 ? tails[0][1] : undefined;
    };

    // Units die de gestructureerde regels van DEZE compositie al toetsen — hier overslaan.
    const structGedekt = new Set<string>();
    for (const b of Object.values(compRules?.[list.composition] ?? {})) {
      for (const u of b?.units ?? []) {
        if (u.max == null) continue;
        // Een `requires`-regel telt pas als gedekt sinds hij getoetst wordt (28-11-2026), en dan alleen
        // als zijn notitie hem noemt (`requiresBewijs`); anders blijft de tekst-check van de unit staan.
        if (u.requires && !u.requiresGeneral && (isVersterking || !requiresBewijs(u))) continue;
        for (const id of u.ids ?? []) structGedekt.add(id);
      }
    }

    const seen = new Set<string>();
    for (const r of rows) {
      if (structGedekt.has(r.unit.id)) continue;
      if (r.unit.armyComposition?.[list.composition]?.maxUnits != null) continue;
      for (const lim of parseCompNote(unitNote(r.unit, list.composition)).limits) {
        // A "per N points" limit says nothing without a points target — and floor(0 / 1000) = 0 would
        // otherwise flag every restricted entry in a list that has no target set.
        if (lim.perPoints != null && (target <= 0 || lim.perPoints <= 0)) continue;
        const ids = lim.names
          ? [...new Set(lim.names.map(resolveName).filter((id): id is string => !!id))]
          : [r.unit.id];
        if (ids.length === 0) continue;
        // BATTLE MARCH (22-09-2026): onder de 1.000 punten mag je in deze samenstelling juist WEL een
        // "0-X per 1.000 points"-keuze hebben, precies een. De gestructureerde check hieronder wist dat
        // al; deze tekst-gebaseerde check niet, en rekende bij 750 punten floor(750/1000) = 0 toegestaan.
        // Tim liep daarop vast met "Orc Boar Boy Mob: 0 allowed". Per-punten-limieten tellen hier
        // daarom mee in dezelfde Battle March-telling als de gestructureerde regels, en de gewone
        // vlakke maxima (zonder "per N points") blijven gewoon gelden.
        if (isBattleMarch && lim.perPoints != null) {
          nul_x_gebruikt += 1;
          nul_x_rijen.push(...rows.filter((x) => ids.includes(x.unit.id)));
          continue;
        }
        const allowed = lim.perPoints != null ? lim.max * Math.floor(target / lim.perPoints) : lim.max;
        // Entries that share one slot carry the SAME note (all three Orc bosses say "0-1 Black Orc
        // Warboss, Orc Warboss or Orc Weirdnob per 1000 points"), so the rule is checked once.
        // Overlapping but DIFFERENT rules are all reported: a Dreadlord and a Supreme Sorceress in a
        // 500-point list each break something of their own, and hiding either would be hiding a
        // problem the player still has to fix.
        const key = `${[...ids].sort().join('|')}@${allowed}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const involved = rows.filter((x) => ids.includes(x.unit.id));
        // TELT UNITS, NIET MODELLEN (22-09-2026). Hier stond `reduce((n, x) => n + x.e.count, 0)`,
        // en `count` is het aantal MODELLEN in een regiment. Voor een character maakt dat niets uit
        // (count 1), maar Tims twee River Troll Mobs van elk 2 modellen werden geteld als VIER, en
        // "0-1 Orc Boar Boy Mob per 1000 points" leest een mob van 5 modellen als vijf keuzes. Een
        // 0-X-beperking gaat over het aantal KEUZES dat je maakt, niet over de grootte ervan.
        const taken = involved.length;
        if (taken <= allowed) continue;
        const names = [...new Set(involved.map((x) => plainName(x.unit.name_en)))];
        const label = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0];
        const message = `${label}: ${taken} taken, ${allowed} allowed (${lim.text})`;
        // Recorded once in `warnings` but attached to EVERY entry in the shared slot: the rule is
        // about the group, so each row lights up while the band still says it once.
        warnings.push(message);
        for (const x of involved) entryWarnings.push({ uid: x.e.uid, message });
      }
    }
  }

  // ---- 0-X beperkingen ("0-1 Duke", "0-2 war machines per 1000 points") -------------------------
  // Uit OWB's eigen `rules.js`, met exact hun semantiek (src/utils/validation.js):
  //   • max = points ? floor(listPoints / points) * max : max
  //   • deze GEWONE check wordt overgeslagen als de regel `requires` heeft zonder `requiresGeneral`,
  //     net als in OWB -- maar OWB toetst die regels wel, in een eigen tak. Sinds 28-11-2026 gebeurt
  //     dat hier ook: zie "Voorwaardelijke composition-rules" hieronder.
  //   • BATTLE MARCH: daar vervalt de per-punten-max helemaal, want die lijst mag onder de 1.000
  //     punten juist één zo'n optie hebben. In plaats daarvan mag je er maar ÉÉN in je hele lijst.
  if (compRules && target > 0) {
    const comp = compRules[list.composition];
    for (const [, blok] of Object.entries(comp ?? {})) {
      for (const r of blok?.units ?? []) {
        if (r.max == null || !Array.isArray(r.ids) || !r.ids.length) continue;
        if (r.requires && !r.requiresGeneral) continue;
        const inLijst = rows.filter((x) => r.ids.includes(x.e.unitId));
        if (!inLijst.length) continue;
        const max = r.points ? Math.floor(target / r.points) * r.max : r.max;
        if (isBattleMarch && r.points) { nul_x_gebruikt += 1; nul_x_rijen.push(...inLijst); continue; }
        if (inLijst.length > max) {
          const namen = [...new Set(inLijst.map((x) => x.unit.name_en))].join(', ');
          const perPt = r.points ? ` (0-${r.max} per ${r.points} pts)` : '';
          warnings.push(`${namen}: ${inLijst.length} taken, ${max} allowed${perPt}`);
          for (const x of inLijst) warnEntry(x.e.uid, `Over the 0-${r.max} limit${perPt}`);
        }
      }
    }
  }
  // ---- Voorwaardelijke composition-rules (28-11-2026) -------------------------------------------
  // De oude opmerking hierboven ("de check wordt OVERGESLAGEN als de regel `requires` heeft zonder
  // `requiresGeneral` -- dat spiegelt OWB") klopte niet: OWB's validation.js slaat alleen de GEWONE
  // min/max-check over voor zulke regels en toetst ze in een eigen tak ("Requires other unit"). Hier
  // dezelfde semantiek, regel voor regel naar validation.js (nthiebes/old-world-builder):
  //   • tellen: de units van de regel in DEZE categorie (bij requiredByType "all": characters, core,
  //     special en rare); min en max schalen met floor(punten / points) als `points` er staat;
  //   • minimum (geen requires, of requiresGeneral): minder dan min -> melding;
  //   • requiresGeneral: staat een van de units in de lijst, dan moet de General een van `requires`
  //     zijn, en is die General `requiresOption.unit`, dan moet hij die optie hebben;
  //   • requires zonder requiresGeneral: perUnit met max -> hooguit max per vereiste unit; perUnit
  //     zonder max -> hooguit vereist + min (en minstens min); zonder perUnit -> niet zonder een
  //     vereiste unit, en hooguit max (niet onder Battle March met `points`);
  //   • requiresMagicItem: een General moet dat item dragen.
  // Afwijkingen, allemaal naar MINDER meldingen: vereiste units tellen in elke categorie (OWB alleen in
  // `requiresType`); alles alleen met een notitie die het noemt (zie "BEWIJS UIT DE NOTITIE"); niets
  // bij een REINFORCEMENT DETACHMENT, want de General en de vereiste units staan dan in het hoofdleger;
  // requiresMounted en een requiresOption buiten de General zijn niet getoetst, omdat geen enkele
  // notitie ze noemt.
  if (compRules && !isVersterking) {
    // Ook een VASTE General telt (Settra, Miao Ying: `alwaysActive`, nooit in `opts` opgeslagen).
    const generaals = rows.filter((r) => groupItems(r.unit, 'command')
      .some((o, i) => /^General$/i.test(plainName(o.name_en)) && optionOn(r.unit, r.e, 'command', i)));
    const optieAan = (r: (typeof rows)[number], slug: string): boolean | null => {
      let bestaat = false;
      for (const { key: g } of OPTION_GROUPS) {
        const items = groupItems(r.unit, g);
        for (let i = 0; i < items.length; i++) {
          if (items[i].hidden || plainName(items[i].name_en).toLowerCase().replace(/ /g, '-') !== slug) continue;
          bestaat = true;
          if (optionOn(r.unit, r.e, g, i)) return true;
        }
      }
      return bestaat ? false : null;   // null: de catalogus kent die optie niet -> niet te beoordelen
    };
    const ALLE: Category[] = ['characters', 'core', 'special', 'rare'];
    const gezien = new Set<string>();
    for (const [catId, blok] of Object.entries(compRegels)) {
      for (const r of blok?.units ?? []) {
        if (!Array.isArray(r.ids) || !r.ids.length) continue;
        const sleutel = JSON.stringify({ ...r, cat: r.requiredByType === 'all' ? 'all' : catId });
        if (gezien.has(sleutel)) continue;
        gezien.add(sleutel);
        if (plaatsingDekt(r.ids)) continue;
        const inCat = rows.filter((x) => r.ids.includes(x.unit.id) && (r.requiredByType === 'all' ? ALLE.includes(x.cat) : x.cat === catId));
        const n = inCat.length;
        const namen = [...new Set((inCat.length ? inCat.map((x) => plainName(x.unit.name_en)) : r.ids.map((id) => naamVanId(id) ?? id)))].join(', ');
        const melding = (tekst: string) => {
          if (inCat.length) for (const x of inCat) warnEntry(x.e.uid, tekst);
          else warnings.push(tekst);
        };
        const schaal = r.points ? (target > 0 ? Math.floor(target / r.points) : null) : 1;
        const min = r.min != null && schaal != null ? schaal * r.min : undefined;
        const max = r.max != null && schaal != null ? schaal * r.max : undefined;

        // Voor een MINIMUM tellen de units in elke categorie: meer meetellen kan alleen een melding
        // schelen, nooit een valse opleveren (mocht onze categorie ooit van die van OWB afwijken).
        const nAlle = rows.filter((x) => r.ids.includes(x.unit.id)).length;

        // Minimum. Zonder requires, of met requiresGeneral (precies OWB's voorwaarde).
        if ((!r.requires || r.requiresGeneral) && min != null && min > 0 && nAlle < min) {
          const note = notitieVoor(r.ids, (t) => /\d\+/.test(t));
          if (note) warnings.push(`${namen}: ${nAlle} taken, at least ${min} required (${note})`);
        }

        // requiresGeneral (+ requiresOption op die General).
        if (r.requiresGeneral && r.requires?.length && n > 0) {
          const note = notitieVoor(r.ids, (t) => /\bgeneral\b/i.test(t));
          if (note) {
            const passend = generaals.find((g) => r.requires!.includes(g.unit.id));
            if (!passend) melding(`${namen}: ${note}`);
            const ro = r.requiresOption as { id?: string; unit?: string } | undefined;
            if (passend && ro?.id && ro.unit && passend.unit.id === ro.unit) {
              const met = generaals.filter((g) => g.unit.id === ro.unit).map((g) => optieAan(g, ro.id!));
              if (!met.includes(true) && !met.includes(null)) melding(`${namen}: ${note}`);
            }
          }
        }

        // requires zonder requiresGeneral: "0-2 Dragon Slayers per unit of Slayers taken".
        if (r.requires?.length && !r.requiresGeneral) {
          const note = requiresBewijs(r);
          if (note) {
            const vereist = rows.filter((x) => r.requires!.includes(x.unit.id)).length;
            if (!max && r.perUnit && min != null && nAlle < min) {
              warnings.push(`${namen}: ${nAlle} taken, at least ${min} required (${note})`);
            }
            if (max && r.perUnit && n > vereist * max) {
              melding(`${namen}: ${n} taken, ${vereist * max} allowed (${note})`);
            } else if (!max && r.perUnit && min != null && n > vereist + min) {
              melding(`${namen}: ${n} taken, ${vereist + min} allowed (${note})`);
            } else if (!r.perUnit && vereist === 0 && n > 0) {
              melding(`${namen}: ${note}`);
            }
            if (!r.perUnit && max != null && n > max && !(isBattleMarch && r.points)) {
              melding(`${namen}: ${n} taken, ${max} allowed (${note})`);
            }
            if (isBattleMarch && r.points === 1000 && (r.max ?? 0) > 0 && n > 0) {
              nul_x_gebruikt += 1;
              nul_x_rijen.push(...inCat);
            }
          }
        }

        // requiresMagicItem: "If your General has the Chracian Hunter Elven Honour, ...".
        if (typeof r.requiresMagicItem === 'string' && n > 0 && itemsData) {
          const item = r.requiresMagicItem;
          const note = notitieVoor(r.ids, (t) => /\bgeneral\b/i.test(t) && noemt(t, item.replace(/-/g, ' ')));
          if (note) {
            const heeft = generaals.some((g) => selectedMagicItems(g.unit, g.e, itemsData)
              .some(({ item: it }) => schoneItemNaam(it).replace(/ /g, '-').toLowerCase() === item));
            if (!heeft) melding(`${namen}: ${note}`);
          }
        }
      }
    }
  }

  // De Battle March-telling afronden, BUITEN het compRules-blok: ook zonder composition-rules kan de
  // tekst-check twee per-punten-keuzes hebben geteld. Joost 22-09-2026: "ik wil ook dat als je zo'n
  // melding krijgt dat er dan ook een melding komt bij de unit waar het mis gaat." Tim kreeg "teveel
  // 0-1 choices" als losse regel bovenaan en kon nergens zien welke unit het was.
  // Optie-upgrades met "per 1000 points" (zie de optie-notities hierboven): samen met de overige
  // 0-X-keuzes meer dan een -> melden bij de unit, niet blokkeren.
  if (isBattleMarch && optieNulX.length && nul_x_gebruikt + optieNulX.length > 1) {
    for (const x of optieNulX) advisories.push({ uid: x.uid, message: `One of your "0-X per 1,000 points" options — Battle March allows only one (${x.text})` });
  }
  if (isBattleMarch && nul_x_gebruikt > 1) {
    const namen = [...new Set(nul_x_rijen.map((x) => x.unit.name_en))];
    const message = `Battle March allows a single "0-X per 1,000 points" option — you have ${nul_x_gebruikt}: ${namen.join(', ')}`;
    warnings.push(message);
    for (const x of nul_x_rijen) warnEntry(x.e.uid, `One of your "0-X per 1,000 points" options — Battle March allows only one`);
  }

  // Combined Arms-units boven hun eigen maximum die geen enkele check hierboven al meldde.
  for (const b of boven) {
    if (entryWarnings.some((w) => b.uids.includes(w.uid) && /taken, \d+ allowed|Over the 0-/.test(w.message))) continue;
    const message = `${b.naam}: ${b.n} taken, ${b.max} allowed (${b.note})`;
    warnings.push(message);
    for (const uid of b.uids) entryWarnings.push({ uid, message });
  }

  const grens = campaignMods?.puntenGrens ?? (rfBasis != null ? (list.points || 0) : target);
  // Een versterking komt BIJ een leger dat al een General en een Battle Standard Bearer heeft, en een
  // leger heeft er van elk maar één. Melden, niet blokkeren: wie wat meeneemt is aan tafel te regelen.
  if (rfBasis != null) {
    for (const r of rows) {
      for (const { opt } of selectedOptions(r.unit, r.e)) {
        const n = (opt.name_en || '').replace(/\{[^}]*\}/g, '').trim();
        if (/^general$/i.test(n)) advisories.push({ uid: r.e.uid, message: `${r.unit.name_en}: a reinforcement joins an army that already has its General` });
        else if (/^battle standard bearer$/i.test(n)) advisories.push({ uid: r.e.uid, message: `${r.unit.name_en}: a reinforcement joins an army that already has its Battle Standard Bearer` });
      }
    }
  }
  if (total > grens) warnings.push(`Over the points limit by ${total - grens}`);

  return { total, byCategory, warnings, entryWarnings, advisories };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ============================================================================================
// Magic items (Feature 2) — DATA SHAPE + PURE ENGINE
// ============================================================================================
// The catalogue lives in public/owb/magic-items.json: one object keyed by item-list id
// ("general", "dark-elves", "gifts-of-khaine", "forbidden-poisons", …), each value an array of
// MagicItem. An army's metadata (the-old-world.json) lists which item-lists it may use in its
// `items` array; a UNIT's `items[]` sections then filter those by item `type` and cap each
// section with `maxPoints`. We keep this engine PURE: the UI fetches the JSON and passes the
// parsed data in (mirroring how `army`/`statsFor` are passed in) — we never fetch here.

/** One magic item as stored in magic-items.json. `name` is OWB's stable slug-ish id; `type` is the
 *  category (weapon/armor/talisman/enchanted-item/arcane-item/banner/gift-of-khaine/…). */
export interface MagicItem {
  name_en: string; name?: string; points?: number; type: string;
  onePerArmy?: boolean; stackable?: boolean; maximum?: number;
  /** De samenstellingsregel waar dit item bij HOORT — of undefined als het overal mag.
   *
   *  Op dit moment staat er precies één waarde in de catalogus: 'battle-march', op de twintig items
   *  uit de Battle March: General's Companion. Die twintig zijn langs twee kanten nagelopen en ze
   *  komen allebei op dezelfde twintig uit: elk item met dit veld heeft "Battle March: General's
   *  Companion" als bron in `magic-item-text.json`, en elk item met die bron heeft dit veld. */
  compositionRule?: string;
  /** De ARMY COMPOSITION(s) waar dit item bij hoort -- OWB's tag, een id of een lijst ("Royal Mantle":
   *  nehekharan-royal-hosts). Afwezig = in elke compositie. Gelezen door `itemsForComposition`. */
  armyComposition?: string | string[];
  /** Gezet door `itemsForComposition`: dit item hoort bij een ANDERE compositie dan die van de lijst.
   *  Het blijft in de data zodat een opgeslagen keuze zijn punten houdt, maar de kiezer biedt het niet
   *  aan en `validate()` meldt het. */
  foreign?: boolean;
  /** WHO may take this item, where the pack prints it with the item itself (25-12-2026, Ogre Kingdoms Renegade
   *  V1.5.3.2.1, Big Names): "0-1 per army. Hunter only." / "Models whose troop type is 'infantry' only.".
   *  `note` is the printed sentence. The picker leaves the item out for a model it does not fit; validate()
   *  reports an existing choice with the note. */
  restrict?: { unitIds?: string[]; notMounted?: boolean; maxPerArmy?: number; note: string };
  /** "Common" = a MULTI-TAKEABLE item: one that more than one model may carry (OWB prints these with
   *  a '*'; in the data they carry `stackable: true`). Any number of common items may be taken in a
   *  category, alongside one unique (one-per-army) item. NOT "from the general list" — most general
   *  items (e.g. Lore Familiar, Ogre Blade) are unique, not common. Set by itemPool. */
  common?: boolean;
}
/** Parsed magic-items.json: list-id → items. (Other locale name_* fields are ignored here.) */
export type MagicItemsData = Record<string, MagicItem[]>;

// Default per-character magic-item budget when neither the data nor the caller supplies one.
// TOW's real allowance is the unit's section `maxPoints` (present in the catalogue) — prefer that;
// this constant is only the last-resort fallback the UI/list can override.
export const DEFAULT_MAGIC_BUDGET = 50;

const MAGIC_PREFIX = 'magic';
// Stable id for an item within its category: prefer OWB's `name` slug, else slugify name_en.
const slug = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const magicItemId = (item: MagicItem): string => slug(item.name || item.name_en);
/** Dezelfde slug, maar vanaf een KALE ITEMNAAM.
 *
 *  De print-engine werkt op het spelmodel (`Army`), en daar is van een magic item alleen de NAAM
 *  overgebleven (`ArmyUnit.magicItems[].name` = `item.name_en`). Om de tekst in
 *  `magic-item-text.json` terug te vinden heeft hij dezelfde sleutel nodig als `magicItemId`, dus
 *  wordt hier exact dezelfde slugify hergebruikt in plaats van een tweede na te bouwen die stilletjes
 *  uit de pas kan lopen. LET OP: OWB draagt soms een eigen `name` naast `name_en`; voor die paar
 *  items wijkt deze sleutel af en valt de aanroeper terug op de special rules van het item zelf. */
export const magicItemIdFromName = (name: string): string => slug(name);
const magicKey = (categoryId: string, itemId: string) => `${MAGIC_PREFIX}/${categoryId}/${itemId}`;

/** Only characters carry magic items (keep it simple, per the spec). */
export function isCharacter(cat: Category): boolean { return cat === 'characters'; }

// Friendly labels per magic-item `type`, so the list mirrors the rulebook's categories
// (Magic Weapons / Magic Armour / Talismans / …). Unknown types fall back to a title-cased slug.
const MAGIC_TYPE_LABEL: Record<string, string> = {
  weapon: 'Magic Weapons', armor: 'Magic Armour', 'armor-mages': 'Magic Armour',
  talisman: 'Talismans', 'enchanted-item': 'Enchanted Items', 'arcane-item': 'Arcane Items',
  banner: 'Magic Standards', 'gift-of-khaine': 'Gifts of Khaine', 'forbidden-poison': 'Forbidden Poisons',
  'weapon-runes': 'Weapon Runes', 'armor-runes': 'Armour Runes', 'talismanic-runes': 'Talismanic Runes',
  'banner-runes': 'Standard Runes', 'engineering-runes': 'Engineering Runes',
  'ranged-weapon-runes': 'Ranged Weapon Runes', 'runic-tattoos': 'Runic Tattoos',
};
const magicTypeLabel = (type: string): string =>
  MAGIC_TYPE_LABEL[type] ?? type.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// A magic-item category the UI renders as one collapsible group. A unit's "Magic Items" section is
// split into one category PER item type (Magic Weapons, Magic Armour, …) so the player may take one
// of each within the SHARED section budget (`budgetGroup`); a Rune section stays a single multi-pick
// category; and a Standard-bearer's magic-standard allowance becomes its own option-gated category.
export interface MagicCategory {
  id: string;            // stable id used in the `magic/<id>/<itemId>` key (the item type, usually)
  label: string;         // this group's heading, e.g. "Magic Weapons" / "Runes"
  groupLabel: string;    // the parent section's name (e.g. "Magic Items") — groups share one budget
  budgetGroup: string;   // categories sharing this id pool into one points budget
  types: string[];       // item `type`s this category accepts
  maxPoints: number | null; // the shared budget for this category's `budgetGroup`
  maxItems: number;      // how many items this category may hold (Infinity = points-limited multi-pick; Dwarf Runes = 3; a BSB banner = 1)
  /** WHICH uniqueness rule caps this category once `maxItems` is Infinity — two different rules from
   *  two different pages, so two values rather than one "unique" flag.
   *
   *  'per-category' — Limitations & Uniqueness (rulebook p. 337): "only one of each magic item can be
   *    included in your army. In addition, a model can only purchase one magic item from each
   *    category." That second sentence is the one that bites here: one unique item per category per
   *    model, with any number of 'extremely common' ones alongside it.
   *
   *  'per-army' — no per-model limit at all; the only restriction is that the army may not take the
   *    same entry twice. Vampiric Powers work this way. */
  uniqueness: 'per-category' | 'per-army' | 'per-item-type';
  items: MagicItem[];    // the items selectable in this category
  /** Uit een item-sectie van een ANDERE compositie (`OwbItemSection.hidden`). Zo'n categorie komt
   *  achteraan, zodat een opgeslagen keuze eerst in de echte sectie wordt gevonden; ze bestaat alleen
   *  nog om een oude keuze te beprijzen en te kunnen verwijderen (zie `magicCategoriesForPicker`). */
  hidden?: boolean;
}

/** Item types the p. 337 per-category limit does NOT govern, because they are not magic items and
 *  carry their own rule instead.
 *
 *  Vampiric Powers are the case in hand. Their rule (Vampire Counts p. 23) reads in full: "To
 *  represent their varying attributes, some models may be given Vampiric Powers. A Vampiric Power
 *  does not affect a model's mount (should it have one). Each Vampiric Power may only be chosen once
 *  per army." That is ONE restriction, and it is army-wide — nothing there limits how many Powers a
 *  single Vampire may take, so the section's points allowance (100 for a Vampire Count, 75 for a
 *  Strigoi Ghoul King, 50 for a Vampire Thrall) is the only ceiling on one model. */
const TYPES_LIMITED_PER_ARMY = new Set(['vampiric-power']);

// Flatten every item-list this army may use into a single pool (army.items → magic-items.json).
// `armyItemLists` is the army metadata's `items` array (e.g. ["general","dark-elves",…]).
// "Common" is decided PER ITEM, not per list: an item is common when it is multi-takeable — i.e. more
// than one model may carry it (OWB marks these with a '*'; the data flags them `stackable: true`).
// Unique items (one per army / one per category) are NOT common, even when they sit in the universal
// "general" list (e.g. Lore Familiar, Ogre Blade, Wand of Jet are all one-per-army, not common).
//
// ONTHOUDEN (25-12-2026): deze voorraad werd per unit, per lijst en per schermverversing opnieuw gekopieerd,
// en dat was driekwart van de opstarttijd. De items-data wordt nooit ter plekke gewijzigd (elke overlay levert
// een nieuw object), dus per object en legerselectie is de uitkomst altijd dezelfde.
const poolCache = new WeakMap<MagicItemsData, Map<string, MagicItem[]>>();
function itemPool(armyItemLists: string[], itemsData: MagicItemsData): MagicItem[] {
  let perSelectie = poolCache.get(itemsData);
  if (!perSelectie) { perSelectie = new Map(); poolCache.set(itemsData, perSelectie); }
  const sleutel = armyItemLists.join('|');
  const bekend = perSelectie.get(sleutel);
  if (bekend) return bekend;
  const pool: MagicItem[] = [];
  perSelectie.set(sleutel, pool);
  for (const listId of armyItemLists) {
    for (const it of (itemsData[listId] ?? [])) if (it && it.type) pool.push({ ...it, common: !!it.stackable });
  }
  return pool;
}

/** The magic-item categories available to a unit, ready to render as collapsible groups.
 *  - Each `unit.items[]` section that allows several types is split into one category per type
 *    (Magic Weapons / Armour / Talismans / …), all sharing the section's points budget so the player
 *    may take one of each up to the total. A section with a per-section item cap (Dwarf Runes) stays
 *    a single multi-pick category.
 *  - Plus any option-unlocked allowance (e.g. a chosen Standard bearer's magic standard) — included
 *    only when `entry` is given AND that option is currently active. */
export function magicCategories(unit: OwbUnit, armyItemLists: string[], itemsData: MagicItemsData, entry?: ListEntry): MagicCategory[] {
  const pool = itemPool(armyItemLists, itemsData);
  const out: MagicCategory[] = [];
  // Secties van een andere compositie (16-10-2026). Een Tomb King draagt er twee -- een voor de Grand
  // Army en een voor de Nehekharan Royal Hosts (met arcane items) -- en een Beastmen-character zelfs
  // vier. Allebei tonen gaf twee "Magic Items"-budgetten: dubbel budget. Hun categorieën gaan nu naar
  // het EINDE, gemarkeerd `hidden`; `si` blijft de echte index, dus het budget heet nog `sec:<si>`.
  const verborgen: MagicCategory[] = [];
  const markeer = (doel: MagicCategory[], vanaf: number, sec: OwbItemSection) => {
    if (!sec?.hidden) return;
    for (let k = vanaf; k < doel.length; k += 1) {
      doel[k] = { ...doel[k], hidden: true, groupLabel: `${doel[k].groupLabel} (not in this army composition)` };
    }
  };
  const sections = Array.isArray(unit.items) ? unit.items : [];
  sections.forEach((sec, si) => {
    const doel = sec?.hidden ? verborgen : out;
    const startAt = doel.length;
    const types = Array.isArray(sec.types) ? sec.types : [];
    // OWB encodes "no points limit" as maxPoints 0 — e.g. the Ogre "Big Name" section: a character
    // may take a single Big Name of ANY value, with no shared points pool. Treat 0 as unlimited
    // (Infinity), NOT a 0-point budget that shows "0/0" and disables every item. Mirrors the
    // option-unlocked (magic-standard) branch below, which already does this.
    const rawMaxPoints = typeof sec.maxPoints === 'number' ? sec.maxPoints : null;
    const maxPoints = rawMaxPoints === 0 ? Infinity : rawMaxPoints;
    const group = `sec:${si}`;
    const capped = typeof sec.maxItemsPerCategory === 'number' && sec.maxItemsPerCategory > 0;
    if (capped) {
      // Runes etc. — one category, multi-pick up to the section cap, items across all its types.
      const items = pool.filter((it) => types.includes(it.type));
      if (items.length) doel.push({ id: types[0] ?? slug(sec.name_en), label: sec.name_en, groupLabel: sec.name_en, budgetGroup: group, types, maxPoints, maxItems: sec.maxItemsPerCategory!, uniqueness: 'per-category', items });
      markeer(doel, startAt, sec);
      return;
    }
    // Normal magic items — one category per type, sharing the section's points budget. Each category
    // is a multi-pick (maxItems Infinity): you may take more than one item of the SAME type, limited
    // only by the shared points allowance — the OWB data only caps a section by points, not "one of
    // each type", so we don't either.
    for (const type of types) {
      const items = pool.filter((it) => it.type === type);
      if (!items.length) continue;
      // A "Big Name" is a pick-ONE titled upgrade (a character may take a single Big Name), so render
      // it single-select (radio). Normal magic-item types stay multi-pick (one unique + any commons),
      // limited only by the shared points budget — see magicWouldExceed.
      const maxItems = type === 'big-name' ? 1 : Infinity;
      const uniqueness = TYPES_LIMITED_PER_ARMY.has(type) ? 'per-army' as const : 'per-category' as const;
      doel.push({ id: type, label: magicTypeLabel(type), groupLabel: sec.name_en, budgetGroup: group, types: [type], maxPoints, maxItems, uniqueness, items });
    }
    markeer(doel, startAt, sec);
  });
  // Option-unlocked allowances (magic standards from a Standard bearer, …) — active options only.
  if (entry) {
    // The army's "magic standard" item type(s) — usually "banner", but Dwarfs inscribe runes on the
    // standard ("banner-runes"/Standard Runes). Used to fill in a Battle Standard Bearer's allowance
    // for army books whose BSB option is missing the explicit `magic` field in the data.
    const bannerTypes = [...new Set(pool.map((it) => it.type).filter((t) => /banner/i.test(t)))];
    for (const { key: g } of OPTION_GROUPS) {
      groupItems(unit, g).forEach((opt, idx) => {
        // Use the option's declared magic allowance; otherwise, a Battle Standard Bearer (a CHARACTER
        // upgrade — the only model that may carry a magic standard) always gets one, even when the
        // catalogue omits the field. Plain unit "Standard bearer"s without a field are NOT granted one.
        let magic = opt.magic;
        if ((!magic || !magic.types?.length) && /battle standard bearer/i.test(opt.name_en || '') && bannerTypes.length) {
          magic = { types: bannerTypes, maxPoints: 0 }; // 0 = no points limit
        }
        if (!parentActive(unit, entry, g, opt, idx)) return;
        [magic, ...(opt.magicAllowances ?? [])].forEach((magic, allowanceIndex) => {
          if (!magic || !Array.isArray(magic.types) || !magic.types.length) return;
          const items = pool.filter((it) => magic.types.includes(it.type));
          if (!items.length) return;
          // OWB's maxPoints 0 means unlimited, not a zero-point budget.
          const mp = magic.maxPoints;
          const cap = magic.maxItemsPerCategory;
          const budgetGroup = `opt:${String(g)}:${idx}${allowanceIndex ? `:${allowanceIndex}` : ''}`;
          if (magic.multipleItems) {
            // Preserve the existing first-type category id for saved champion item selections.
            const powers = magic.types.length === 1 && TYPES_LIMITED_PER_ARMY.has(magic.types[0]);
            const label = powers ? magicTypeLabel(magic.types[0]) : 'Magic Items';
            out.push({ id: magic.types[0], label, groupLabel: label, budgetGroup, types: magic.types, maxPoints: typeof mp === 'number' && mp > 0 ? mp : Infinity, maxItems: Infinity, uniqueness: powers ? 'per-army' : 'per-item-type', items });
            return;
          }
          out.push({ id: magic.types[0], label: magicTypeLabel(magic.types[0]), groupLabel: magicTypeLabel(magic.types[0]), budgetGroup, types: magic.types, maxPoints: typeof mp === 'number' && mp > 0 ? mp : Infinity, maxItems: typeof cap === 'number' && cap > 0 ? cap : 1, uniqueness: 'per-category', items });
        });
      });
    }
  }
  return [...out, ...verborgen];
}

// Internal: every magic-item key stored on the entry, parsed into {categoryId, itemId}.
function parsedMagicKeys(entry: ListEntry): { categoryId: string; itemId: string; key: string }[] {
  const out: { categoryId: string; itemId: string; key: string }[] = [];
  for (const key of entry.opts) {
    if (!key.startsWith(`${MAGIC_PREFIX}/`)) continue;
    const [, categoryId, itemId] = key.split('/');
    if (categoryId && itemId) out.push({ categoryId, itemId, key });
  }
  return out;
}

/** Resolve the entry's selected magic items against the data: {category section, item, key}.
 *  Only resolves keys whose category + item still exist for this unit (stale/foreign keys ignored). */
export function selectedMagicItems(unit: OwbUnit, entry: ListEntry, itemsData: MagicItemsData, armyItemLists?: string[]):
  { category: MagicCategory; item: MagicItem; key: string }[] {
  // We can resolve items from the raw pool even without armyItemLists by scanning all lists, but
  // prefer the army-scoped categories when provided for correct labels/budgets.
  const cats = magicCategories(unit, armyItemLists ?? Object.keys(itemsData), itemsData, entry);
  if (cats.length === 0) return [];
  const out: { category: MagicCategory; item: MagicItem; key: string }[] = [];
  for (const { categoryId, itemId, key } of parsedMagicKeys(entry)) {
    // Prefer the category named in the key; else ANY category holding the item — so keys written
    // before the per-type split (stored under a section's first type) still resolve by item id.
    const category =
      cats.find((c) => c.id === categoryId && c.items.some((it) => magicItemId(it) === itemId)) ??
      cats.find((c) => c.items.some((it) => magicItemId(it) === itemId));
    if (!category) continue;
    const item = category.items.find((it) => magicItemId(it) === itemId)!;
    out.push({ category, item, key });
  }
  return out;
}

/** Preserve all picks, mapping only known historical mixed-category keys to their current section. */
export function canonicalMagicOptions(unit: OwbUnit, entry: ListEntry, itemsData: MagicItemsData, armyItemLists?: string[]): string[] {
  const known = new Map(selectedMagicItems(unit, entry, itemsData, armyItemLists)
    .map(({ key, category, item }) => [key, magicKey(category.id, magicItemId(item))]));
  return entry.opts.map((key) => known.get(key) ?? key);
}

/** Points spent within a category's shared budget group — all per-type categories of one section
 *  (Magic Weapons + Armour + Talismans …) pool into a single allowance. */
export function magicGroupSpent(unit: OwbUnit, entry: ListEntry, budgetGroup: string, itemsData: MagicItemsData, armyItemLists?: string[]): number {
  return selectedMagicItems(unit, entry, itemsData, armyItemLists)
    .filter(({ category }) => category.budgetGroup === budgetGroup)
    .reduce((n, { item }) => n + (item.points ?? 0), 0);
}

/** Total points spent on magic items by this entry (per-unit, never per-model). */
export function magicItemsPoints(unit: OwbUnit, entry: ListEntry, itemsData: MagicItemsData, armyItemLists?: string[]): number {
  return selectedMagicItems(unit, entry, itemsData, armyItemLists).reduce((n, { item }) => n + (item.points ?? 0), 0);
}

/** Points spent within a single category (for that category's budget meter). */
export function magicSpent(unit: OwbUnit, entry: ListEntry, categoryId: string, itemsData: MagicItemsData, armyItemLists?: string[]): number {
  return selectedMagicItems(unit, entry, itemsData, armyItemLists)
    .filter(({ category }) => category.id === categoryId)
    .reduce((n, { item }) => n + (item.points ?? 0), 0);
}

/** The currently-selected item key in a category, or undefined (the FIRST pick in the category). */
export function selectedMagicItem(entry: ListEntry, categoryId: string): string | undefined {
  return parsedMagicKeys(entry).find((p) => p.categoryId === categoryId)?.key;
}

/** Every magic-item key stored on the entry in this category (multi-select aware, e.g. Dwarf Runes). */
export function selectedMagicKeys(entry: ListEntry, categoryId: string): string[] {
  return entry.opts.filter((k) => k.startsWith(`${MAGIC_PREFIX}/${categoryId}/`));
}

/** Pure toggle for a magic item. With `maxItems <= 1` (the default) the category is single-select:
 *  picking an item replaces any previous pick in that same category; picking the already-selected
 *  item clears it. With `maxItems > 1` (e.g. Dwarf Runes, up to 3) it is an additive toggle of THIS
 *  specific key only — present → removed, absent → appended — leaving the category's other picks
 *  untouched. Returns the new opts array (no mutation, mirroring the radio/toggle helpers). */
export function toggleMagicItem(entry: ListEntry, categoryId: string, item: MagicItem, maxItems = 1): string[] {
  const key = magicKey(categoryId, magicItemId(item));
  if (maxItems > 1) {
    return entry.opts.includes(key) ? entry.opts.filter((k) => k !== key) : [...entry.opts, key];
  }
  const already = selectedMagicItem(entry, categoryId);
  // Single-select: drop any existing pick in this category, then add the new one unless it was selected.
  const rest = entry.opts.filter((k) => !k.startsWith(`${MAGIC_PREFIX}/${categoryId}/`));
  return already === key ? rest : [...rest, key];
}

/** Hoort dit item thuis in een lijst met deze samenstellingsregel?
 *
 *  Items zonder `compositionRule` mogen overal — dat is verreweg het gewone geval. */
export const itemAllowedInRule = (item: MagicItem, rule: string | undefined): boolean =>
  !item.compositionRule || item.compositionRule === (rule || '');

/** De categorieën zoals de KIEZER ze moet tonen, met de items eruit die deze lijst niet mag hebben.
 *
 *  BEWUST NIET IN `magicCategories` ZELF. Die pool is ook wat `selectedMagicItems` gebruikt om een
 *  opgeslagen keuze terug te vinden en te beprijzen. Zou een item daar verdwijnen, dan zou een
 *  bestaande lijst met zo'n item stilletjes goedkoper worden en zou de speler nooit te horen krijgen
 *  dat er iets aan mankeert — precies de soort stille afwijking die dit project al eerder duur is
 *  komen te staan. De rekenkant blijft dus compleet; alleen het KIEZEN is beperkt, en `validate()`
 *  zegt het hardop als een lijst er toch eentje draagt.
 *
 *  Een item dat dit model AL draagt blijft staan, ook als het niet mag: anders zie je de regel niet
 *  meer waarmee je hem zou kunnen uitzetten. */
export function magicCategoriesInRule(cats: MagicCategory[], entry: ListEntry, rule?: string): MagicCategory[] {
  return cats
    .map((c) => ({
      ...c,
      items: c.items.filter((it) => itemAllowedInRule(it, rule) || entry.opts.includes(magicKey(c.id, magicItemId(it)))),
    }))
    .filter((c) => c.items.length > 0);
}

/** De categorieën zoals de KIEZER ze toont: `magicCategoriesInRule`, plus de compositie-regel
 *  (16-10-2026).
 *
 *  - Een item van een andere compositie (`foreign`) wordt niet aangeboden, behalve als dit model hem
 *    al draagt -- dan blijft de rij staan zodat je hem kunt uitzetten.
 *  - Een categorie uit een verborgen sectie (`hidden`) verdwijnt, behalve de keuzes die ALLEEN daar
 *    terechtkomen (een arcane item op een Grand Army Tomb King). Een keuze die ook in een zichtbare
 *    categorie past, staat daar al; hem twee keer tonen zou suggereren dat hij twee keer telt.
 *
 *  Net als bij `magicCategoriesInRule` blijft de REKENKANT (`magicCategories`) compleet. */
export function magicCategoriesForPicker(cats: MagicCategory[], entry: ListEntry, rule?: string, unit?: OwbUnit): MagicCategory[] {
  const zichtbaar = cats.filter((c) => !c.hidden);
  const gekozen = (c: MagicCategory, it: MagicItem) => entry.opts.includes(magicKey(c.id, magicItemId(it)));
  return magicCategoriesInRule(cats, entry, rule)
    .map((c) => {
      if (!c.hidden) return { ...c, items: c.items.filter((it) => (!it.foreign && itemFitsModel(it, unit, entry)) || gekozen(c, it)) };
      return {
        ...c,
        items: c.items.filter((it) => {
          if (!entry.opts.some((k) => k.startsWith(`${MAGIC_PREFIX}/`) && k.split('/')[2] === magicItemId(it))) return false;
          return !zichtbaar.some((v) => v.items.some((vi) => magicItemId(vi) === magicItemId(it)));
        }),
      };
    })
    .filter((c) => c.items.length > 0);
}

/** Does this item's printed restriction (`MagicItem.restrict`) allow it on this model? */
function itemFitsModel(item: MagicItem, unit: OwbUnit | undefined, entry: ListEntry): boolean {
  const r = item.restrict;
  if (!r) return true;
  if (r.unitIds && !r.unitIds.includes(entry.unitId)) return false;
  const mount = unit && r.notMounted ? unit.mounts?.[selectedMountIndex(unit, entry)] : undefined;
  return !mount || /^on foot$/i.test(mount.name_en);
}

/** "0-1 per army" on the item itself: do more entries hold it than that? */
function itemOverArmyLimit(item: MagicItem, entries: ListEntry[]): boolean {
  const max = item.restrict?.maxPerArmy;
  if (max == null) return false;
  const id = magicItemId(item);
  return entries.filter((e) => e.opts.some((k) => k.startsWith(`${MAGIC_PREFIX}/`) && k.split('/')[2] === id)).length > max;
}

/** Does ANOTHER entry in this army already hold this exact pick? For the categories whose only
 *  restriction is army-wide ("Each Vampiric Power may only be chosen once per army").
 *
 *  It compares stored option keys and nothing else — no catalogue lookup, so it cannot disagree with
 *  what is actually on the other model. `entryUid` is the entry being edited and is skipped, because
 *  a model re-picking its own choice is a deselect, not a second copy.
 *
 *  Note this is the SAME sentence that p. 337 applies to ordinary magic items ("only one of each
 *  magic item can be included in your army"), which the builder does not yet check across entries.
 *  That is a separate, wider change; this one stays on the categories that have no other limit at
 *  all, where skipping it would mean no limit whatsoever. */
export function magicItemTakenElsewhere(entries: ListEntry[], entryUid: string, categoryId: string, itemId: string): boolean {
  const key = magicKey(categoryId, itemId);
  return entries.some((e) => e.uid !== entryUid && e.opts.some((k) => k === key
    || (TYPES_LIMITED_PER_ARMY.has(categoryId) && k.startsWith(`${MAGIC_PREFIX}/`) && k.split('/')[2] === itemId)));
}

/** Would picking `item` in `categoryId` exceed the category's allowance? (For disabling options in
 *  the UI.) Returns true when adding the item would blow EITHER the points budget OR the per-category
 *  item-count cap (`maxItems`). Budget precedence: explicit `budget` arg → the category's data
 *  `maxPoints` → DEFAULT_MAGIC_BUDGET. Re-picking an already-selected item is never "over" (it's a
 *  no-op / deselect). For single-item categories `maxItems` is 1, matching the prior single-select. */
export function magicWouldExceed(
  unit: OwbUnit, entry: ListEntry, categoryId: string, item: MagicItem, itemsData: MagicItemsData,
  opts?: { budget?: number; armyItemLists?: string[]; entries?: ListEntry[] },
): boolean {
  const armyItemLists = opts?.armyItemLists;
  const cats = magicCategories(unit, armyItemLists ?? Object.keys(itemsData), itemsData, entry);
  const category = cats.find((c) => c.id === categoryId);
  const budget = opts?.budget ?? category?.maxPoints ?? DEFAULT_MAGIC_BUDGET;
  const maxItems = category?.maxItems ?? 1;
  const key = magicKey(categoryId, magicItemId(item));
  const selected = selectedMagicKeys({ ...entry, opts: canonicalMagicOptions(unit, entry, itemsData, armyItemLists) }, categoryId);
  if (selected.includes(key)) return false; // re-pick = deselect (always allowed)
  // "0-1 per army" printed with the item: taken on another model means not here.
  if (item.restrict?.maxPerArmy === 1 && opts?.entries && magicItemTakenElsewhere(opts.entries, entry.uid, categoryId, magicItemId(item))) return true;
  // Per-category limit. Runes/banners use a plain count cap (finite maxItems). The normal magic-item
  // categories (maxItems Infinity) allow only ONE unique (one-per-army) item — but ANY number of
  // common (multi-takeable) items alongside it. So a fresh unique item is blocked once a unique item
  // is already chosen; common items are limited only by the shared points budget below.
  if (isFinite(maxItems)) {
    if (selected.length >= maxItems) return true;
  } else if (category?.uniqueness === 'per-army') {
    // No per-model limit — a Vampire may take as many Powers as the allowance pays for. The one
    // restriction is army-wide, and it can only be checked when the caller hands over the other
    // entries; without them we do not invent a limit that the book does not have.
    if (opts?.entries && magicItemTakenElsewhere(opts.entries, entry.uid, categoryId, magicItemId(item))) return true;
  } else if (!item.common) {
    const hasArmyItem = selected.some((k) => {
      const id = k.split('/')[2];
      const it = category?.items.find((x) => magicItemId(x) === id);
      return !!it && !it.common && (category?.uniqueness !== 'per-item-type' || it.type === item.type);
    });
    if (hasArmyItem) return true;
  }
  // Points budget is SHARED across the category's budget group (all per-type categories of a section).
  const spent = category ? magicGroupSpent(unit, entry, category.budgetGroup, itemsData, armyItemLists) : 0;
  return spent + (item.points ?? 0) > budget;
}
