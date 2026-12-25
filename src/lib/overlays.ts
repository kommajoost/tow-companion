// Composition OVERLAYS — a community pack applied as a patch on top of the OWB catalogue.
//
// The Renegade Legacy Pack (squarebased.com) rebalances the Legacy factions. Rather than shipping a
// second catalogue per faction, each pack is a small overlay keyed by COMPOSITION id, merged onto the
// base army when that composition is chosen. Two reasons: a pack update stays a regenerated diff
// instead of a hand-merge, and the change remains inspectable — every patched value keeps `_was`, so
// "why is this 180 and not 230" is answerable from the data.
//
// PURE: nothing here fetches, and nothing mutates its inputs. The caller owns loading and caching.
//
// V2 SCOPE covers points, unit sizes, options, complete statlines, troop types, weapon profiles,
// special-rule prose, magic items, lore spells, composition placement and pack-introduced units.
// `scripts/import-renegade-reference.mjs` retains the Docs hierarchy and coloured segments losslessly;
// `scripts/compile-renegade-v2.mjs` maps only fields with an unambiguous semantic owner. Clauses the
// builder cannot enforce mechanically remain structured as composition rules, profile notes or pack
// notes rather than being discarded or guessed.

// NIET ALLEEN RENEGADE (19-12-2026). Hetzelfde mechanisme draagt sindsdien ook een OFFICIELE Army of
// Infamy die Old World Builder al kent maar onze bevroren snapshot (public/owb/) nog niet: Barrow
// Kingdoms (Arcane Journal: The River of Bones). Een volledige `npm run sync-owb` is verboden (die brak
// de Renegade-lijsten), dus komt zo'n compositie als overlay binnen. Wat een Renegade-pack is, beslist
// `isRenegadePack` op het id, niet "er is een overlay".

import type { Lore, RichNode, Rule } from '../types';
import { CATEGORIES, magicItemId, type Category, type CompositionRules, type MagicItem, type MagicItemsData, type OwbArmy, type OwbOption, type OwbUnit } from './owbBuilder';
import { statSleutels } from './statSleutel';
import { renegadeEdition } from './armies';

/** Where a pack came from, so the UI can credit it and link out. */
export interface OverlaySource {
  name: string;
  author: string;
  url: string;
  official: boolean;
  terms: string;
}

/** One repriced option on a unit.
 *
 *  Keyed by NAME, not by the `<group>/<index>` key the engine stores in `entry.opts`. Indices shift
 *  whenever `npm run sync-owb` regenerates the catalogue, and a shifted index would silently reprice a
 *  DIFFERENT option; a name that no longer exists simply fails to apply, which is the safe direction. */
export interface OverlayOptionPatch {
  /** The option group it lives in — `equipment` | `armor` | `options` | `command` | `mounts`. */
  group: string;
  action?: 'patch' | 'upsert' | 'remove';
  name_en: string;
  points?: number;
  renameTo?: string;
  perModel?: boolean;
  option?: OwbOption;
  _was?: number;
}

/** A single patched unit. Only the fields present are replaced; `_was`/`_changed` are provenance and
 *  are never merged into the unit itself. */
export interface OverlayUnitPatch {
  points?: number;
  minimum?: number;
  maximum?: number;
  specialRules?: string;
  replace?: Partial<Pick<OwbUnit,
    'command' | 'equipment' | 'armor' | 'mounts' | 'items' | 'lores' | 'spellCount'
  >>;
  _was?: number;
  _changed?: string[];
  /** Targeted option mutations — command upgrades, weapons, armour, mounts, special-rule buys. */
  options?: OverlayOptionPatch[];
}

export interface OverlayStatRow {
  Name: string;
  M: string;
  WS: string;
  BS: string;
  S: string;
  T: string;
  W: string;
  I: string;
  A: string;
  Ld: string;
}

export interface OverlayProfilePatch {
  stats?: OverlayStatRow[];
  /** Explicit complete table, e.g. a renamed champion whose old row must not survive. */
  replaceStats?: boolean;
  troopType?: string;
  baseSize?: string;
  armourValue?: string;
  equipment?: string[];
  /** Per `equipment`-regel de wapens en pantsers die aantikbaar zijn (zelfde vorm als MountProfileText). */
  equipmentLinks?: { text: string; rule: string }[][];
  /** Welk model welk wapen draagt, in dezelfde vorm als unit-details.json. Wint daar voor dit pack van
   *  (unitDetails.detailsMetPack) en stuurt de loadout en de rekenkern. */
  equipmentPerModel?: { model: string | null; line: string }[];
  specialRules?: string[];
  notes?: string[];
}

export interface OverlayCompositionUnit {
  allowed?: boolean;
  category?: Category;
  notes?: string;
  requiresUnitIds?: string[];
  maxUnits?: number;
  limitGroup?: string;
  perPoints?: number;
  perUnitIds?: string[];
  requiresGeneralIds?: string[];
  /** Same unit id can be offered in two source categories, each with its own conditions. */
  byCategory?: Partial<Record<Category, Omit<OverlayCompositionUnit, 'byCategory'>>>;
}

export interface OverlayComposition {
  includeOnly?: boolean;
  units?: Record<string, OverlayCompositionUnit>;
  /** Verbatim marked composition clauses grouped by their document heading. The current validator
   *  can enforce category placement; conditional/shared caps remain visible here instead of being
   *  flattened into an unsafe guess. */
  sourceRules?: Record<string, string[]>;
  /** Huurlingen die de pack zelf noemt, in dezelfde vorm als `the-old-world.json` ze per compositie
   *  geeft ({ army, units }). Nodig omdat dat bestand door sync-owb wordt overschreven en alleen de
   *  OWB-composities kent: Vampire Counts Renegade V2 bood daardoor geen "Free Company Militia and
   *  Empire Archers" aan, de Legacy-compositie wel (29-10-2026). */
  mercenaries?: { army: string; units: string[] }[];
  /** De 0-X- en 1+-beperkingen van deze compositie in de vorm van OWB's `rules.js` (= het blok dat
   *  public/owb/composition-rules.json per compositie heeft). Nodig voor een compositie die OWB kent
   *  maar onze bevroren snapshot nog niet (Barrow Kingdoms, 19-12-2026): validate() toetst min/max dan
   *  met precies de code die de andere composities toetst. `compRulesFor` legt hem erbij. Bewust niet
   *  via `units[id].maxUnits`: een plaatsing met maxUnits schakelt de gestructureerde regels voor die
   *  ids uit (`plaatsingDekt`), en dan viel de "1+ High Priest or Mortuary Priest" weg zodra de High
   *  Priest ook in "0-1 Tomb King or High Priest" zat. */
  compositionRules?: CompositionRules[string];
}

/** One special rule as the pack words it. `body` is paragraphs, in order. */
export interface OverlayRule {
  name_en: string;
  /** De inhoud van de regelpagina, op volgorde.
   *
   *  Een kale string is een alinea. Dat volstond zolang een regel proza was, maar een LORE is dat
   *  niet: die bestaat uit spreuken, en elke spreuk heeft een naam, een blokje Type / Casting Value
   *  / Range en dan pas het effect. Als platte alinea's achter elkaar werd dat een muur waarin je
   *  de spreuken niet meer uit elkaar houdt (Joost, 17-08, Lore of Naggaroth). Het rulebook zelf zet
   *  die velden in een tabel; deze vorm kan dat ook.
   *
   *  `tables` hierónder blijft bestaan voor het andere geval — tabellen die vóór de tekst horen,
   *  zoals een wapenprofiel. Deze inline vorm is voor tabellen die ergens MIDDENIN staan. */
  body: (string | { kop: string } | { tabel: { headers: string[]; rows: string[][] } } | { lijst: string[] })[];
  /** De rich text ZOALS DE WIKI HEM HEEFT (Contentful `body`, links slank gemaakt zoals scrape.mjs).
   *  Alleen bij een officiele bron (Barrow Kingdoms): dan toont het regelblad de links en de cursief
   *  van tow.whfb.app, en is `body` de platte tekst ervan (zoekindex, test). Een Renegade-regel heeft
   *  hem niet; die wordt uit `body` opgebouwd. */
  richBody?: RichNode;
  /** Bronpagina van deze ene regel (tow.whfb.app); anders geldt `source.url` van de overlay. */
  url?: string;
  /** Alleen voor een officiele bron: waar de regel op tow.whfb.app hangt, op welke pagina van welk
   *  boek, en wanneer de wiki hem bijwerkte. Een pack-regel laat ze weg (zie applyOverlayRules). */
  parentSlug?: string;
  pageReference?: number | null;
  association?: string[];
  updatedAt?: string | null;
  /** Tabellen die bij deze regel horen, als tabel bewaard in plaats van platgeslagen tot tekst.
   *
   *  Nodig omdat de bron ze wél als tabel zet maar een blok-tekst er één regel van maakt: de
   *  Darkforged Weapon zei "roll on the table below" met de D3-tabel als APARTE regelpagina, en het
   *  wapenprofiel van Naptha Bombs las als "| R | S | AP | Special Rules Naptha Bomb | 9" | 3 | -1 |
   *  …" (Joost, 17-08). `weaponProfile` hieronder kon er maar één rij; dit veld draagt er zoveel als
   *  de bron heeft, inclusief resultaattabellen (D3/D6). */
  tables?: { headers: string[]; rows: string[][] }[];
  /** Optional weapon-profile row. When present the generated rich text contains a real table, so
   *  combat calculations consume the Renegade values instead of only displaying prose. */
  weaponProfile?: { range: string; strength: string; ap: string; specialRules: string };
  /** The `rules.json` slug this REPLACES while the pack is active, or null when the pack introduces a
   *  rule the app has never had. Replacing in place is what stops the app showing two contradictory
   *  versions of the same rule name. */
  overrides: string | null;
}

export interface CompositionOverlay {
  /** The composition id this overlay belongs to, e.g. `ok-renegade-v2`. */
  id: string;
  label: string;
  /** Slug of the catalogue it patches, e.g. `ogre-kingdoms`. */
  baseArmy: string;
  packVersion: string | null;
  source: OverlaySource;
  /** Marked pack-wide clauses that do not belong to a unit, item, rule, spell or composition slot. */
  notes?: string[];
  status: 'draft' | 'stable';
  /** What the overlay is allowed to touch. Present so a future overlay can widen it explicitly rather
   *  than by accident. */
  scope: 'points-only' | 'points-and-rules';
  units: Record<string, OverlayUnitPatch>;
  /** Entries introduced by the pack and therefore absent from the synced OWB catalogue. */
  addedUnits?: Partial<Record<Category, OwbUnit[]>>;
  /** Existing OWB Renegade composition whose availability, categories and notes V2 inherits.
   *
   *  Set this even when no UNIT in the catalogue carries an `armyComposition` map: individual OPTIONS
   *  carry the tag too, and an option tagged for a composition we do not inherit is hidden. Vampire
   *  Counts has exactly that shape — nothing at unit level, but the vampires' "Full plate armour" is
   *  tagged `vc-renegade` — so leaving this out silently dropped a legal armour choice. */
  inheritsComposition?: string;
  composition?: OverlayComposition;
  /** Complete unit, mount or weapon statlines, keyed by normalized English lookup name. */
  profiles?: Record<string, OverlayProfilePatch>;
  magicItems: Record<string, MagicItem[]>;
  /** V2 wording for magic items and faction upgrades, keyed by the same stable item slug as
   *  `magic-item-text.json`. Kept beside the price patch so the eye/details view cannot show the
   *  old rule text for an item that the overlay has changed. */
  magicItemText?: Record<string, {
    description?: string;
    body?: string;
    /** Het wapenprofiel van het item in dezelfde vorm als magic-item-text.json. Zonder dit veld blijft het
     *  profiel van de basistekst staan, ook als het pack een andere Strength of regel geeft. */
    profiel?: { naam: string; range: string; strength: string; ap: string; specialRules: string }[];
  }>;
  /** Special-rule prose, keyed by the pack's own slug. Absent on a points-only overlay. */
  rules?: Record<string, OverlayRule>;
  /** Lore spell-list additions/replacements introduced by the pack. Spell rules themselves live in
   *  `rules`; this makes those rules selectable in the builder's lore picker. */
  lores?: Record<string, { name?: string; spells: Lore['spells'] }>;
}

/** The overlays that exist, as compositionId → file under `public/renegade/`. A composition without an
 *  entry here is simply an ordinary OWB composition; nothing breaks. */
export const OVERLAY_FILES: Record<string, string> = {
  'ok-renegade-v2': 'ok-renegade-v2.json',
  'ok-renegade-v2-2026-12': 'ok-renegade-v2-2026-12.json',
  'de-renegade-v2': 'de-renegade-v2.json',
  // De december-2026-versie (V1.5.3.2.1) NAAST V2, als eigen keuze: bestaande lijsten houden hun versie en punten.
  'de-renegade-v2-2026-12': 'de-renegade-v2-2026-12.json',
  'sk-renegade-v2': 'sk-renegade-v2.json',
  'cd-renegade-v2': 'cd-renegade-v2.json',
  'doc-renegade-v2': 'doc-renegade-v2.json',
  'lm-renegade-v2': 'lm-renegade-v2.json',
  'vc-renegade-v2': 'vc-renegade-v2.json',
  // Officiele Army of Infamy (Arcane Journal: The River of Bones), geen Renegade-pack. Zelfde id als in
  // Old World Builder, zodat OWB- en New Recruit-lijsten met deze compositie op elkaar aansluiten.
  'barrow-kingdoms': 'tk-barrow-kingdoms.json',
};

/** Is deze overlay een Renegade Legacy Pack (community)? Alleen dan horen "Renegade V2"-labels,
 *  -slugs en -teksten erbij; een officiele Army of Infamy als Barrow Kingdoms is gewoon een compositie. */
export const isRenegadePack = (id?: string | null): boolean => !!id && renegadeEdition(id) !== null;

export const hasOverlay = (composition: string): boolean => composition in OVERLAY_FILES;

/** Which overlay compositions an army offers, derived from the overlay ids themselves.
 *
 *  Registered in CODE, never in `public/owb/the-old-world.json`: that file is REGENERATED by
 *  `npm run sync-owb` from upstream Old World Builder, so a composition added there would vanish at the
 *  next data refresh — and vanish quietly, taking the pack out of the picker with it. Overlays are ours,
 *  so their registration lives with them. */
export function overlayCompsFor(armySlug: string, base: CompositionOverlay['baseArmy'][] = []): string[] {
  void base;
  return Object.keys(OVERLAY_FILES).filter((id) => OVERLAY_BASE_ARMY[id] === armySlug);
}

/** overlay id → the army it patches. Kept beside OVERLAY_FILES so adding a pack is one line in each. */
export const OVERLAY_BASE_ARMY: Record<string, string> = {
  'ok-renegade-v2': 'ogre-kingdoms',
  'ok-renegade-v2-2026-12': 'ogre-kingdoms',
  'de-renegade-v2': 'dark-elves',
  'de-renegade-v2-2026-12': 'dark-elves',
  'sk-renegade-v2': 'skaven',
  'cd-renegade-v2': 'chaos-dwarfs',
  'doc-renegade-v2': 'daemons-of-chaos',
  'lm-renegade-v2': 'lizardmen',
  'vc-renegade-v2': 'vampire-counts',
  'barrow-kingdoms': 'tomb-kings-of-khemri',
};

/** Backwards-compatible recovery for armies saved before `Army.overlayId` existed, and for pasted
 *  OWB exports. Their composition contains the display label ("Renegade V2") rather than our stable
 *  overlay id, so combine it with the faction name to find the matching registered pack.
 *
 *  Een officiele compositie-overlay (Barrow Kingdoms) heeft geen "Renegade V2" in zijn label; die
 *  wordt herkend aan zijn eigen naam binnen hetzelfde leger: "Barrow Kingdoms" (onze compName, OWB)
 *  of "Barrow Kingdom" (New Recruit, enkelvoud). Vandaar het meervoud-s-loze vergelijken. */
export function inferOverlayId(composition?: string, faction?: string): string | undefined {
  if (composition && hasOverlay(composition)) return composition;
  const normalise = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const factionKey = normalise(faction ?? '');
  const vanLeger = Object.entries(OVERLAY_BASE_ARMY).filter(([, armySlug]) => normalise(armySlug) === factionKey).map(([id]) => id);
  if (/\brenegade\s+v2\b/i.test(composition ?? '')) {
    // "Renegade V2 (Dec 2026)" is de latere versie, "Renegade V2" zonder maand altijd de eerste.
    const packs = vanLeger.filter(isRenegadePack);
    const tekst = normalise(composition ?? '');
    return packs.find((id) => { const e = renegadeEdition(id); return !!e && tekst.includes(normalise(e)); })
      ?? packs.find((id) => renegadeEdition(id) === '');
  }
  const zonderMeervoud = (value: string) => normalise(value).replace(/\b(\w+?)s\b/g, '$1');
  const compKey = zonderMeervoud(composition ?? '');
  if (!compKey) return undefined;
  return vanLeger.find((id) => !isRenegadePack(id) && zonderMeervoud(id) === compKey);
}

/** De regels-tabel voor validate() met de 0-X/1+-beperkingen van een overlay-compositie erbij
 *  (`composition.compositionRules`). Zonder overlay of zonder dat blok: de tabel ongewijzigd, ook als
 *  hij nog niet geladen is (null blijft null). Is de overlay er wel en de tabel nog niet, dan alleen
 *  de overlay-regels: beter de beperkingen van deze compositie dan geen. Puur, muteert niets. */
export function compRulesFor(compRules: CompositionRules | null | undefined, overlay?: CompositionOverlay | null): CompositionRules | undefined {
  const eigen = overlay?.composition?.compositionRules;
  if (!overlay || !eigen) return compRules ?? undefined;
  return { ...(compRules ?? {}), [overlay.id]: eigen };
}

/** Shallow structural check. An overlay arrives over the network and may be stale or half-written; a
 *  bad file must degrade to "no overlay", never to a broken catalogue. */
export function isOverlay(v: unknown): v is CompositionOverlay {
  const o = v as Partial<CompositionOverlay> | null;
  return !!o && typeof o.id === 'string' && typeof o.baseArmy === 'string'
    && !!o.units && typeof o.units === 'object';
}

/**
 * Apply an overlay's unit patches to a catalogue. Returns a NEW army; the input is untouched.
 *
 * Every unit in the result also gains `armyComposition[overlay.id] = { category }`, because the
 * existing engine decides availability and placement from that map (`unitAllowedIn`,
 * `unitCategoryFor`). Without it, choosing the overlay composition would hide every unit that already
 * carries an `armyComposition` map — the composition would look empty rather than patched.
 */
/** Does an option's `armyComposition` tag cover `composition`? The tag is a single id OR a list of
 *  them — 61 of the 183 tagged options in the catalogue use the list form. */
const tagCovers = (tag: string | string[] | Record<string, unknown> | undefined, composition?: string): boolean => {
  if (!composition) return false;
  return Array.isArray(tag) ? tag.includes(composition) : tag === composition;
};

/**
 * Hide the option variants that belong to a DIFFERENT army composition.
 *
 * OWB carries several versions of the same option side by side, each tagged with the composition it
 * belongs to: the Gor Herd has three "Ambushers", one for the Grand Army and two for the Wild Herd.
 * Only the matching one may be offered — Joost saw all three stacked in a Grand Army list (11-08).
 *
 * This used to live inside `applyOverlay`, which meant it ran ONLY for the Renegade compositions and
 * left every ordinary army showing all variants. Worse, it compared with `===`, so an option tagged
 * with a LIST of compositions matched nothing and was hidden even in the composition it belongs to.
 *
 * Hidden rather than removed: a saved list addresses options by array index, so dropping one would
 * shift every later option of that unit and silently rewrite someone's list.
 */
export function hideForeignOptions(unit: OwbUnit, composition: string, inherits?: string): OwbUnit {
  const next: OwbUnit = { ...unit };
  for (const group of ['command', 'equipment', 'armor', 'options', 'mounts'] as const) {
    const list = next[group];
    if (!Array.isArray(list)) continue;
    const mark = (options: OwbOption[]): OwbOption[] => options.map((option) => {
      const sub = Array.isArray(option.options) ? { options: mark(option.options) } : {};
      if (option.armyComposition === undefined) return { ...option, ...sub };
      const visible = tagCovers(option.armyComposition, composition) || tagCovers(option.armyComposition, inherits);
      return { ...option, ...sub, hidden: !visible };
    });
    next[group] = mark(list);
  }
  // Item-SECTIES dragen dezelfde tag (16-10-2026). Een Tomb King heeft er twee: Grand Army (100 pt)
  // en Nehekharan Royal Hosts (100 pt, met arcane items); Beastmen-characters vier (Magic Items en
  // Chaos Mutations, elk per compositie). Allebei tonen gaf een dubbel budget. Verborgen in plaats
  // van weggehaald: het budget heet `sec:<index>`, dus de index moet blijven staan.
  // Alleen een string- of lijst-tag is lidmaatschap. De Dwarfs zetten hier een OBJECT neer
  // ({ "royal-clan": { maxPoints: 150 } }) -- een afwijkend budget per compositie, geen verbod -- en
  // dat blijft dus zichtbaar.
  if (Array.isArray(next.items)) {
    next.items = next.items.map((sec) => {
      const tag = sec?.armyComposition;
      if (tag === undefined || (typeof tag !== 'string' && !Array.isArray(tag))) return sec;
      const visible = tagCovers(tag, composition) || tagCovers(tag, inherits);
      return { ...sec, hidden: !visible };
    });
  }
  return next;
}

/**
 * De magic items zoals ze gelden voor EEN compositie (16-10-2026). Het tegenstuk van `catalogueFor`
 * voor de item-pool; elke plek die een lijst prijst of toont, haalt de items hier doorheen.
 *
 * OWB tagt items net als opties met hun compositie: "Royal Mantle" en "Blade of Antarhak" horen bij
 * de Nehekharan Royal Hosts, "Staff of Aeons" bij de Mortuary Cults. Tot vandaag keek niets naar die
 * tag, dus kreeg een Grand Army Tomb King ze gewoon aangeboden. Twee gevallen:
 *
 *  1. DUBBELE VARIANTEN. Sommige items staan twee keer in dezelfde lijst, één per compositie, met
 *     dezelfde id maar een andere prijs (Ogres: Dragonhide Banner 45 in de Grand Army, 75 bij
 *     Renegade; Lizardmen: Sun Standard of Chotec 40 / 65). Een opgeslagen keuze slaat alleen de id
 *     op, en de engine pakte de EERSTE variant -- welke dat was hing af van de volgorde in het
 *     bestand. Nu valt de variant van een andere compositie weg als er een passende naast staat. Dat
 *     verandert de punten van lijsten die zo'n item dragen, bewust: ze kostten het verkeerde bedrag.
 *  2. EEN ITEM ZONDER PASSENDE VARIANT blijft staan, met `foreign: true`. Een oude lijst houdt zo zijn
 *     punten; de kiezer biedt hem niet aan (`magicCategoriesForPicker`) en `validate()` meldt hem.
 *
 * `inherits` telt mee zoals bij opties: een Renegade V2-pack erft de tags van de oude Renegade-
 * compositie (`ok-renegade-v2` -> `ok-renegade`). Muteert niets.
 */
export function itemsForComposition(
  items: MagicItemsData,
  composition: string,
  overlay?: CompositionOverlay | null,
): MagicItemsData {
  const inherits = overlay?.inheritsComposition;
  const dekt = (it: MagicItem) => it.armyComposition === undefined
    || tagCovers(it.armyComposition, composition) || tagCovers(it.armyComposition, inherits);
  const out: MagicItemsData = { ...items };
  for (const [listId, arr] of Object.entries(items)) {
    if (!Array.isArray(arr)) continue;
    const passend = new Set(arr.filter((it) => it && dekt(it)).map(magicItemId));
    // A variant tagged for THIS composition itself wins from one that only fits through `inherits`
    // (25-12-2026): the December pack reprices Dragonhide Banner, and the inherited Renegade one stays beside it.
    const eigen = new Set(arr.filter((it) => it && tagCovers(it.armyComposition, composition)).map(magicItemId));
    out[listId] = arr.flatMap((it): MagicItem[] => {
      if (it && eigen.has(magicItemId(it)) && !tagCovers(it.armyComposition, composition) && it.armyComposition !== undefined) return [];
      if (!it || dekt(it)) return [it];
      if (passend.has(magicItemId(it))) return [];          // (1) de variant van een andere compositie
      return [{ ...it, foreign: true }];           // (2) geen alternatief: houden, markeren
    });
  }
  return out;
}

/** Overlay + compositie in één: wat elke aanroeper van `applyOverlayItems` eigenlijk wil. */
export function itemsFor(
  items: MagicItemsData,
  composition: string,
  overlay?: CompositionOverlay | null,
): MagicItemsData {
  return onthoud(itemsCache, items, overlay, composition,
    () => itemsForComposition(overlay ? applyOverlayItems(items, overlay) : items, composition, overlay));
}

/** ONTHOUDEN (25-12-2026). Het lijstenoverzicht en de sync vroegen dit per lijst en per schermverversing
 *  opnieuw, terwijl er per compositie maar een antwoord is. De sleutels zijn de bronobjecten zelf: andere
 *  data of een andere overlay is een ander object en dus een nieuwe berekening. De uitkomst wordt gedeeld;
 *  wijzig hem nooit ter plekke, maar maak een kopie. */
type PerOverlay<T> = WeakMap<object, WeakMap<object, Map<string, T>>>;
const GEEN_OVERLAY = {};
const itemsCache: PerOverlay<MagicItemsData> = new WeakMap();
const catalogusCache: PerOverlay<OwbArmy> = new WeakMap();
function onthoud<T>(cache: PerOverlay<T>, bron: object, overlay: CompositionOverlay | null | undefined, composition: string, reken: () => T): T {
  let perOverlay = cache.get(bron);
  if (!perOverlay) { perOverlay = new WeakMap(); cache.set(bron, perOverlay); }
  const o = overlay ?? GEEN_OVERLAY;
  let perCompositie = perOverlay.get(o);
  if (!perCompositie) { perCompositie = new Map(); perOverlay.set(o, perCompositie); }
  let uit = perCompositie.get(composition);
  if (uit === undefined) { uit = reken(); perCompositie.set(composition, uit); }
  return uit;
}

/** The catalogue as it stands for ONE chosen composition: the pack's patches when there is an
 *  overlay, and in every case only the options that belong to that composition. Everything that
 *  builds a list goes through here, so an ordinary army gets the same treatment as a Renegade one. */
/** De catalogus voert boekhouding in de NAAM: "{renegade}" markeert een pack-variant, "{mount}" een
 *  rijdier-versie, "{vampire counts}" de herkomst. Nuttig bij het synchroniseren, ruis op het scherm —
 *  een speler leest "Leadbelchers", niet "Leadbelchers {renegade}" (Joost, 17-08).
 *
 *  Alleen de WEERGAVE verandert. Bewaarde lijsten verwijzen naar `unit.id`, en elke opzoeking op naam
 *  (statlines, troop types, regelpagina's, magic-item-teksten) normaliseert de tag toch al weg — dus
 *  er kan niets door verschuiven. Het gebeurt hier, in de ene funnel waar elke lijst doorheen gaat,
 *  zodat roster, picker, inspector, export en validatiemeldingen dezelfde naam tonen. */
const TAG = /\s*\{[^}]*\}/g;
const striptag = (naam: unknown): string => String(naam ?? '').replace(TAG, '').trim();
/** ALLEEN DE UNITNAAM. Opties houden hun tag, en dat is geen inconsistentie maar een correctie:
 *  `keepLoadout` (builderToArmy) leest juist die tag om andermans wapenvariant van een GEDEELDE unit
 *  weg te filteren — de Gigantic Spawn of Chaos staat in Beastmen en in Warriors of Chaos en draagt
 *  "Slashing talons {warriors of chaos}". Toen ik hier ook de opties strafte werd dat filter stil
 *  inert en lekte die variant de Beastmen-loadout in.
 *
 *  Opties hebben het hier ook niet nodig: elke plek die ze TOONT maakt ze zelf al schoon —
 *  cleanLabel in UnitOptions, de inline replace in UnitCard, clean in listExport. De unitnaam was de
 *  enige die ongefilterd op het scherm kwam, en dat was precies de klacht. */
const zonderTag = (unit: OwbUnit): OwbUnit => ({ ...unit, bronNaam: unit.bronNaam ?? unit.name_en, name_en: striptag(unit.name_en) });

export function catalogueFor(
  base: OwbArmy,
  composition: string,
  overlay?: CompositionOverlay | null,
): OwbArmy {
  return onthoud(catalogusCache, base, overlay, composition, () => rekenCatalogus(base, composition, overlay));
}

function rekenCatalogus(base: OwbArmy, composition: string, overlay?: CompositionOverlay | null): OwbArmy {
  const gepatcht = overlay ? applyOverlay(base, overlay) : null;
  const out = { ...(gepatcht ?? base) } as OwbArmy & Record<string, unknown>;
  for (const [cat, arr] of Object.entries(out as Record<string, unknown>)) {
    if (!Array.isArray(arr)) continue;
    out[cat] = (arr as OwbUnit[]).map((unit) => zonderTag(gepatcht ? unit : hideForeignOptions(unit, composition)));
  }
  return out as OwbArmy;
}

export function applyOverlay(base: OwbArmy, overlay: CompositionOverlay): OwbArmy {
  const out = { ...base } as OwbArmy & Record<string, unknown>;
  for (const [cat, arr] of Object.entries(base as Record<string, unknown>)) {
    if (!Array.isArray(arr)) continue;
    out[cat] = (arr as OwbUnit[]).map((u): OwbUnit | null => {
      const patch = overlay.units[u.id];
      const baseComp = u.armyComposition ?? {};
      const placement = overlay.composition?.units?.[u.id];
      const explicit = placement?.byCategory?.[cat as Category] ?? placement;
      const inherited = overlay.inheritsComposition ? baseComp[overlay.inheritsComposition] : undefined;
      const mappedCatalogue = Object.keys(baseComp).length > 0;
      const allowed = explicit?.allowed !== false
        && (explicit != null
          || inherited != null
          || (!overlay.composition?.includeOnly && (!overlay.inheritsComposition || !mappedCatalogue)));
      const comp = { ...baseComp };
      if (allowed) {
        comp[overlay.id] = {
          category: explicit?.category ?? inherited?.category ?? cat as Category,
          notes: explicit?.notes != null ? { name_en: explicit.notes } : inherited?.notes,
          ...(explicit?.requiresUnitIds ? { requiresUnitIds: explicit.requiresUnitIds } : {}),
          ...(explicit?.maxUnits != null ? { maxUnits: explicit.maxUnits } : {}),
          ...(explicit?.limitGroup ? { limitGroup: explicit.limitGroup } : {}),
          ...(explicit?.perPoints ? { perPoints: explicit.perPoints } : {}),
          ...(explicit?.perUnitIds ? { perUnitIds: explicit.perUnitIds } : {}),
          ...(explicit?.requiresGeneralIds ? { requiresGeneralIds: explicit.requiresGeneralIds } : {}),
        };
      } else if (mappedCatalogue) {
        delete comp[overlay.id];
      } else {
        // A unit WITHOUT an armyComposition map is "available everywhere" by convention, so deleting
        // our key from it excludes nothing — the only way to honour `allowed: false` is to drop the
        // unit from this composition's catalogue. Safe here: applyOverlay builds the catalogue for
        // one chosen composition, and units are addressed by id, never by array index. First needed
        // for Daemons: the pack folds the four "Chaos Furies of <god>" entries into one priced unit
        // with mark options, but the unmapped originals kept riding along beside it.
        return null;
      }
      // Only real fields are copied over; `_was`/`_changed` stay out of the unit.
      const next: OwbUnit = hideForeignOptions({ ...u, armyComposition: comp }, overlay.id, overlay.inheritsComposition);
      if (!patch) return next;
      if (typeof patch.points === 'number') next.points = patch.points;
      if (typeof patch.minimum === 'number') next.minimum = patch.minimum;
      if (typeof patch.maximum === 'number') next.maximum = patch.maximum;
      if (typeof patch.specialRules === 'string') {
        next.specialRules = { ...(u.specialRules ?? {}), name_en: patch.specialRules };
      }
      if (patch.replace) {
        for (const [field, value] of Object.entries(patch.replace)) {
          (next as OwbUnit & Record<string, unknown>)[field] = structuredClone(value);
        }
      }
      if (patch.options?.length) applyOptionPatches(next, patch.options);
      return next;
    }).filter((u): u is OwbUnit => u != null);
  }
  for (const [category, added] of Object.entries(overlay.addedUnits ?? {})) {
    if (!Array.isArray(added) || !(CATEGORIES as readonly string[]).includes(category)) continue;
    const cat = category as Category;
    const existing = out[cat] ?? [];
    const ids = new Set(existing.map((unit) => unit.id));
    out[cat] = [
      ...existing,
      ...added.filter((unit) => !ids.has(unit.id)).map((unit) => ({
        ...structuredClone(unit),
        armyComposition: {
          ...(unit.armyComposition ?? {}),
          [overlay.id]: unit.armyComposition?.[overlay.id] ?? { category: cat },
        },
      })),
    ];
  }
  return out as OwbArmy;
}

const normOpt = (s: string): string =>
  String(s).toLowerCase().replace(/\{[^}]*\}/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Reprice options on a unit, in place on the already-copied `unit`.
 *
 * Matches on the option's NAME within its group, one level of nesting included (a mount's sub-options,
 * a Wizard's levels). Arrays are rebuilt rather than mutated, because the caller only shallow-copied the
 * unit — writing into `unit.command[0]` would reach through into the base catalogue and reprice the
 * option for every composition, including the ones this overlay does not apply to.
 */
function applyOptionPatches(unit: OwbUnit, patches: OverlayOptionPatch[]): void {
  const byGroup = new Map<string, OverlayOptionPatch[]>();
  for (const p of patches) {
    if (!p.group || !p.name_en) continue;
    if (!byGroup.has(p.group)) byGroup.set(p.group, []);
    byGroup.get(p.group)!.push(p);
  }
  const u = unit as OwbUnit & Record<string, unknown>;
  for (const [group, wanted] of byGroup) {
    let list = Array.isArray(u[group]) ? structuredClone(u[group] as OwbOption[]) : [];
    for (const p of wanted) {
      const target = normOpt(p.name_en);
      let found = false;
      const mutate = (items: OwbOption[]): OwbOption[] => items.flatMap((opt) => {
        if (normOpt(opt.name_en) === target) {
          found = true;
          if (p.action === 'remove') return [];
          return [{
            ...opt,
            ...(p.option ?? {}),
            ...(typeof p.points === 'number' ? { points: p.points } : {}),
            ...(typeof p.perModel === 'boolean' ? { perModel: p.perModel } : {}),
            ...(p.renameTo ? { name_en: p.renameTo } : {}),
          }];
        }
        return [{ ...opt, ...(opt.options ? { options: mutate(opt.options) } : {}) }];
      });
      list = mutate(list);
      if (!found && p.action === 'upsert') {
        list.push({
          name_en: p.renameTo ?? p.option?.name_en ?? p.name_en,
          ...(p.option ?? {}),
          ...(typeof p.points === 'number' ? { points: p.points } : {}),
          ...(typeof p.perModel === 'boolean' ? { perModel: p.perModel } : {}),
        });
      }
    }
    u[group] = list;
  }
}

/** Resolve an OWB statline by name and replace it when the active pack supplies a complete table. */
export function overlayStatsFor(
  index: Record<string, { stats?: OverlayStatRow[] }>,
  name: string,
  overlay?: CompositionOverlay | null,
  /** Het leger ("Empire of Man"): kiest bij een kale naam ("Mortar", uit een oude game) de juiste
   *  getagde datasheet ("mortar empire"). */
  factie?: string,
): OverlayStatRow[] {
  const key = normOpt(name);
  const words = key.split(' ');
  const singular = /s$/.test(words.at(-1) ?? '')
    ? [...words.slice(0, -1), (words.at(-1) ?? '').replace(/s$/, '')].join(' ')
    : key;
  const patch = overlay?.profiles?.[key] ?? overlay?.profiles?.[singular];
  // 04-10-2026: de sleutel komt uit statSleutels (gedeelde datasheets met een tag, ridderorden,
  // andere namen). Zonder dat vond het spel bij o.a. de Empire-Mortar geen statline (Joost).
  const sleutel = statSleutels(name, index, factie).find((k) => index[k]?.stats?.length);
  const basis = (sleutel ? index[sleutel]?.stats : undefined)
    ?? index[indexSleutel(index, name)]?.stats ?? [];
  return mergeStatRows(patch?.replaceStats ? [] : basis, patch?.stats);
}

/** Overlay-statregels OVER de basis leggen i.p.v. de basis te vervangen (15-08-2026).
 *
 *  Twee dingen gingen hier mis, samen goed voor 81 verdwenen profielregels over de zeven packs:
 *
 *  1. LEGE ARRAY WON. Veel overlay-profielen zetten alleen een `troopType` en dragen `stats: []`.
 *     Een lege array is truthy, dus die won van de basis en de unit hield HELEMAAL geen statline
 *     over — Tyrant, Bloodthirster, Witch Elves en tientallen andere stonden zonder cijfers.
 *  2. GEDEELTELIJKE ARRAY WISTE DE REST. De Dark Elves-pack herschrijft van Repeater Crossbowmen
 *     alleen de gewone schutter; de Lordling-regel eronder viel weg, en juist die champion-regel
 *     is waar je naar kijkt (Joost 15-08-2026).
 *
 *  Regel nu: een overlay-rij vervangt de basis-rij met DEZELFDE naam, rijen die de overlay niet
 *  noemt blijven staan, en een naam die de basis niet kent komt erachteraan. Een pack dat een rij
 *  echt wil laten VERVALLEN kan dat hiermee niet — bewust: een regel te veel tonen is hooguit
 *  verwarrend, een champion stilletjes verbergen is fout, en dat laatste was precies de klacht. */
function mergeStatRows<T extends { Name: string }>(basis: T[], patch?: T[]): T[] {
  if (!patch?.length) return basis;
  if (!basis.length) return patch;
  const sleutel = (s: string) => normOpt(s || '');
  const perNaam = new Map(patch.map((r) => [sleutel(r.Name), r]));
  const uit = basis.map((r) => perNaam.get(sleutel(r.Name)) ?? r);
  const gezien = new Set(basis.map((r) => sleutel(r.Name)));
  for (const r of patch) if (!gezien.has(sleutel(r.Name))) uit.push(r);
  return uit;
}

/** De statline-index en de overlay-profielen sleutelen NIET hetzelfde.
 *
 *  `rules-index.json` draagt OWB's eigen `normalizeRuleName`: die haalt haakjes, accolades en een
 *  "3x"-voorvoegsel weg maar LAAT leestekens staan — "K'daai Fireborn" blijft `k'daai fireborn`,
 *  "Sorcerer-Prophet" blijft `sorcerer-prophet`. De compiler sleutelt met `norm`, die elk niet-
 *  alfanumeriek teken door een spatie vervangt: `k daai fireborn`, `sorcerer prophet`.
 *
 *  Die twee vormen matchten nooit, dus schreef de overlay zijn statline onder een sleutel waar geen
 *  enkel scherm naar keek. Stil: geen fout, geen lege tabel — gewoon de oude cijfers. K'daai Fireborn
 *  bleef daardoor op W2 staan terwijl de Doc W3 zegt (Joost, 17-08). Elke unit met een apostrof of
 *  koppelteken in de naam had hetzelfde.
 *
 *  Vandaar: match op de leestekenvrije vorm, maar schrijf terug op de sleutel die de index zelf
 *  gebruikt, zodat de lezer hem vindt. Kent de index de naam niet, dan is het een nieuwe unit en
 *  blijft de eigen vorm staan. */
function indexSleutel(index: Record<string, unknown> | null | undefined, naam: string): string {
  const vorm = normOpt(naam);
  // `index ?? {}` is geen slordigheid maar het hart van een bug: applyOverlayMountText raakte zijn
  // index vóór deze koppeling nooit aan, dus een nog-niet-geladen mount-tekst was ongevaarlijk. Met
  // Object.keys(undefined) werd datzelfde geval een onafgevangen TypeError, en zonder error boundary
  // betekende dat: inhoud een halve seconde in beeld, dan een zwarte pagina zonder melding.
  for (const key of Object.keys(index ?? {})) if (normOpt(key) === vorm) return key;
  return vorm;
}

export function applyOverlayStatIndex<T extends { stats?: OverlayStatRow[]; troopType?: string }>(
  index: Record<string, T>,
  overlay?: CompositionOverlay | null,
): Record<string, T> {
  if (!overlay?.profiles || !Object.keys(overlay.profiles).length) return index;
  const out = { ...index };
  for (const [name, patch] of Object.entries(overlay.profiles)) {
    const key = indexSleutel(index, name);
    // Zelfde samenvoeg-regel als overlayStatsFor: nooit de basis-regels wissen met een lege of
    // gedeeltelijke overlay-array. Deze twee moeten hetzelfde antwoord geven, anders toont het ene
    // scherm een champion-regel die het andere niet heeft.
    const samen = mergeStatRows(patch.replaceStats ? [] : index[key]?.stats ?? [], patch.stats);
    out[key] = {
      ...(index[key] ?? {}),
      ...(samen.length ? { stats: samen } : {}),
      ...(patch.troopType ? { troopType: patch.troopType } : {}),
    } as T;
  }
  return out;
}

/**
 * Apply an overlay's magic-item changes. Returns NEW items data; the input is untouched.
 *
 * An entry either REPRICES a base item (matched on `name`) or adds a new one. Matching on `name` rather
 * than on display text because `name` is the id the engine stores in `entry.opts` as
 * `magic/<catId>/<itemId>` — repricing by display name would create a second, unreachable item and the
 * player's existing pick would silently keep the old price.
 */
export function applyOverlayItems(items: MagicItemsData, overlay: CompositionOverlay): MagicItemsData {
  const lists = overlay.magicItems;
  if (!lists || Object.keys(lists).length === 0) return items;
  const out: MagicItemsData = { ...items };
  for (const [listId, patches] of Object.entries(lists)) {
    const existing = Array.isArray(items[listId]) ? items[listId] : [];
    const byName = new Map(existing.map((it, i) => [String(it.name), i]));
    const merged = [...existing];
    for (const p of patches) {
      const at = byName.get(String(p.name));
      // Strip provenance so it never reaches the item the UI renders or the engine prices.
      const clean = { ...p } as MagicItem & { _was?: number };
      delete clean._was;
      if (at != null) merged[at] = { ...merged[at], ...clean };
      else merged.push(clean);
    }
    out[listId] = merged;
  }
  return out;
}

export function applyOverlayMagicText<T extends Record<string, { description?: string; body?: string }>>(
  text: T,
  overlay?: CompositionOverlay | null,
): T {
  if (!overlay?.magicItemText || !Object.keys(overlay.magicItemText).length) return text;
  // PER SLEUTEL SAMENVOEGEN, niet vervangen (15-08-2026). Een overlay herschrijft de WOORDEN van een
  // item (description/body); het wapenprofiel (`profiel` — Range/Strength/AP) staat daar niet in en
  // ging bij een harde vervanging verloren, precies voor de items die de overlay aanraakt. Een
  // overlay die het profiel wél wil wijzigen zet 'm gewoon zelf en wint alsnog.
  const uit: Record<string, unknown> = { ...text };
  for (const [slug, patch] of Object.entries(overlay.magicItemText)) {
    uit[slug] = { ...(text[slug] ?? {}), ...patch };
  }
  return uit as T;
}

export interface MountProfileText {
  specialRules?: string[];
  troopType?: string;
  baseSize?: string;
  armourValue?: string;
  equipment?: string[];
  /** Per `equipment`-regel de woorden die op de wiki een link zijn, met de regel erachter
   *  ("cavalry spears" → Cavalry Spear). Uit mount-details.json, of uit de overlay als die ze meegeeft. */
  equipmentLinks?: { text: string; rule: string }[][];
  notes?: string[];
}

export function applyOverlayMountText<T extends Record<string, MountProfileText>>(
  text: T,
  overlay?: CompositionOverlay | null,
): T & Record<string, MountProfileText> {
  if (!overlay?.profiles) return text;
  const additions = Object.fromEntries(Object.entries(overlay.profiles)
    .filter(([, profile]) => profile.specialRules?.length || profile.troopType || profile.baseSize
      || profile.armourValue || profile.equipment?.length || profile.notes?.length)
    // Zelfde sleutelval als bij de statlines: `mount-text.json` draagt OWB's eigen sleutelvorm met
    // leestekens, de overlay die zonder. Zonder deze koppeling verdween de equipment-regel van elke
    // unit met een apostrof of koppelteken — K'daai Fireborn kreeg zijn "heavy armour" nooit te zien.
    .map(([name, profile]) => [indexSleutel(text, name), {
      specialRules: profile.specialRules,
      troopType: profile.troopType,
      baseSize: profile.baseSize,
      armourValue: profile.armourValue,
      equipment: profile.equipment,
      // Niet die van de wiki: links horen bij hun eigen regel. Zonder eigen links blijft dit leeg.
      equipmentLinks: profile.equipmentLinks,
      notes: profile.notes,
    }]));
  return (Object.keys(additions).length ? { ...text, ...additions } : text) as T & Record<string, MountProfileText>;
}

/** Plain paragraphs as the Contentful-shaped rich text the rule sheet already renders. */
const richText = (paras: OverlayRule['body']): Rule['body'] => ({
  nodeType: 'document',
  content: paras.map((p) => {
    if (typeof p !== 'string' && 'tabel' in p) return richTable(p.tabel.headers, p.tabel.rows);
    // Een opsomming blijft een opsomming (19-12-2026, Barrow Kingdoms: "0-2 units of Skeleton
    // Chariots may be upgraded ..."), in de vorm die de wiki zelf gebruikt.
    if (typeof p !== 'string' && 'lijst' in p) return {
      nodeType: 'unordered-list',
      data: {},
      content: p.lijst.map((item) => ({
        nodeType: 'list-item',
        data: {},
        content: [{ nodeType: 'paragraph', data: {}, content: [{ nodeType: 'text', value: item, marks: [], data: {} }] }],
      })),
    };
    if (typeof p !== 'string' && 'kop' in p) return {
      nodeType: 'heading-3',
      data: {},
      content: [{ nodeType: 'text', value: p.kop, marks: [], data: {} }],
    };
    return {
      nodeType: 'paragraph',
      content: [{ nodeType: 'text', value: p as string, marks: [] }],
    };
  }),
});

const tableCell = (value: string, header = false) => ({
  nodeType: header ? 'table-header-cell' : 'table-cell',
  data: {},
  content: [{
    nodeType: 'paragraph',
    data: {},
    content: [{ nodeType: 'text', value, marks: header ? [{ type: 'bold' }] : [], data: {} }],
  }],
});

const richTable = (headers: string[], rows: string[][]) => ({
  nodeType: 'table',
  data: {},
  content: [
    ...(headers.length ? [{
      nodeType: 'table-row',
      data: {},
      content: headers.map((value) => tableCell(value, true)),
    }] : []),
    ...rows.map((row) => ({
      nodeType: 'table-row',
      data: {},
      content: row.map((value) => tableCell(value)),
    })),
  ],
});

const richRuleBody = (rule: OverlayRule, paras: OverlayRule['body']): Rule['body'] => {
  const body = richText(paras);
  if (!body) return body;
  // Tabellen vóór de tekst: bij een wapen is het profiel het eerste dat je wil zien, en bij een
  // "roll on the table below" staat de tabel al in de zin aangekondigd.
  if (rule.tables?.length) {
    body.content = [...rule.tables.map((t) => richTable(t.headers, t.rows)), ...(body.content ?? [])];
  }
  if (!rule.weaponProfile) return body;
  body.content = [{
    nodeType: 'table',
    data: {},
    content: [
      {
        nodeType: 'table-row',
        data: {},
        content: ['R', 'S', 'AP', 'Special Rules'].map((value) => tableCell(value, true)),
      },
      {
        nodeType: 'table-row',
        data: {},
        content: [
          rule.weaponProfile.range,
          rule.weaponProfile.strength,
          rule.weaponProfile.ap,
          rule.weaponProfile.specialRules,
        ].map((value) => tableCell(value)),
      },
    ],
  }, ...(body.content ?? [])];
  return body;
};

/**
 * Fold an overlay's special rules into the app's rules, returning a NEW record; the input is untouched.
 *
 * An OVERRIDING rule takes the base rule's slug AND its name. Keeping the base name matters more than it
 * looks: `buildRuleIndex` maps a rule's NAME to its slug, and that index is how a unit's "Aquatic" label
 * finds its rule. Renaming it "Aquatic (Renegade V2)" would leave nothing in the index answering to
 * "Aquatic", so every unit carrying the label would silently stop resolving.
 *
 * A NEW rule gets its own `-renegade-v2` slug — no base entry is displaced — and resolves by name as
 * usual, because no base rule answers to that name.
 *
 * Een OFFICIELE overlay (Barrow Kingdoms, 19-12-2026) houdt de slug van tow.whfb.app zelf
 * ("vassals-of-the-great-land"): het is geen pack-variant van iets, het is de regel. Die tekst komt
 * letterlijk als rich text mee (`richBody`), met pagina en boek; de herkomstregel eronder zegt uit welk
 * Arcane Journal hij komt in plaats van "community pack".
 */
export function overlayRuleSlug(overlay: Pick<CompositionOverlay, 'id'>, key: string, rule: Pick<OverlayRule, 'overrides'>): string {
  return rule.overrides ?? (isRenegadePack(overlay.id) ? `${key}-renegade-v2` : key);
}

const tekstVan = (n: RichNode | null | undefined): string[] => {
  if (!n || typeof n !== 'object') return [];
  return n.nodeType === 'text' ? [n.value ?? ''] : (n.content ?? []).flatMap(tekstVan);
};
const linkSlugs = (n: RichNode | null | undefined, uit = new Set<string>()): Set<string> => {
  const slug = n?.data?.target?.fields?.slug;
  if (slug) uit.add(slug);
  for (const c of n?.content ?? []) linkSlugs(c, uit);
  return uit;
};

export function applyOverlayRules(rules: Record<string, Rule>, overlay: CompositionOverlay): Record<string, Rule> {
  const packed = overlay.rules;
  if (!packed || Object.keys(packed).length === 0) return rules;
  const out = { ...rules };
  const officieel = overlay.source?.official === true;
  for (const [slug, r] of Object.entries(packed)) {
    const base = r.overrides ? rules[r.overrides] : undefined;
    const targetSlug = overlayRuleSlug(overlay, slug, r);
    // The reader has to be able to tell which wording they are looking at — the pack's version of a
    // rule can be materially different from the one in the book.
    const herkomst = officieel
      ? `— ${overlay.source.name} (${overlay.source.author}), verbatim from tow.whfb.app. Active with the ${overlay.label} army composition.`
      : `— ${overlay.label}, ${overlay.source.name} (${overlay.source.author}). ${base ? 'Replaces the standard rule' : 'New rule'} for this army composition.`;
    const paras = [...r.body, herkomst];
    // Officieel en letterlijk: de rich text van de wiki zelf, met de herkomstregel als laatste alinea.
    const body = r.richBody
      ? { ...r.richBody, content: [...(r.richBody.content ?? []), richText([herkomst])!.content![0]] } as Rule['body']
      : richRuleBody(r, paras);
    out[targetSlug] = {
      slug: targetSlug,
      name: base?.name ?? r.name_en,
      order: base?.order ?? null,
      // NOT inherited from the base rule: this is the pack's wording, and citing the rulebook page it
      // replaced would send the reader to a page that says something else. Een officiele regel draagt
      // zijn EIGEN pagina en boek (Arcane Journal: The River of Bones, p. 36/37).
      pageReference: officieel ? r.pageReference ?? null : null,
      parentSlug: (officieel ? r.parentSlug : undefined) ?? base?.parentSlug ?? 'special-rules',
      ...(officieel && r.association?.length ? { association: r.association } : {}),
      ...(officieel && r.updatedAt ? { updatedAt: r.updatedAt } : {}),
      body,
      // De zoekindex moet ALLE tekst dragen, ook die uit koppen en tabelcellen — een spreuk is
      // anders niet meer op naam te vinden zodra hij netjes is opgemaakt.
      bodyIndex: r.body.map((deel) => (typeof deel === 'string' ? deel
        : 'kop' in deel ? deel.kop
          : 'lijst' in deel ? deel.lijst.join(' ')
            : [...deel.tabel.headers, ...deel.tabel.rows.flat()].join(' '))).join(' '),
      childSlugs: [],
      prevSlug: null,
      nextSlug: null,
      crossRefSlugs: [],
      // No inline links are reconstructed from plain prose, so nothing is claimed here. De rich text
      // van de wiki heeft ze wel: die links tellen dan gewoon mee.
      refSlugs: r.richBody ? [...linkSlugs(r.richBody)] : [],
    };
  }
  return out;
}

/** Alle tekst van een rich-text-body achter elkaar — voor de test die de overlay naast tow.whfb.app
 *  legt (letterlijk dezelfde woorden, ongeacht opmaak). */
export const richPlainText = (n: RichNode | null | undefined): string => tekstVan(n).join('');

export function applyOverlayLores(lores: Record<string, Lore>, overlay?: CompositionOverlay | null): Record<string, Lore> {
  if (!overlay?.lores || !Object.keys(overlay.lores).length) return lores;
  const out = { ...lores };
  for (const [loreSlug, patch] of Object.entries(overlay.lores)) {
    const base = lores[loreSlug];
    if (!base) continue;
    const spells = [...base.spells];
    for (const spell of patch.spells) {
      const at = spells.findIndex((candidate) => candidate.slug === spell.slug
        || candidate.name.toLowerCase() === spell.name.toLowerCase());
      if (at >= 0) spells[at] = spell;
      else spells.push(spell);
    }
    out[loreSlug] = { ...base, ...(patch.name ? { name: patch.name } : {}), spells };
  }
  return out;
}

/** De huurlingen-bronnen voor een compositie (29-10-2026). Eerst wat de OWB-metadata voor DEZE
 *  compositie zegt -- elke gewone en Legacy-compositie blijft dus precies zoals hij was. Alleen als die
 *  niets heeft, en de overlay van dit leger ze zelf noemt (`composition.mercenaries`), die. */
export function mercenarySources<T extends { army: string; units: string[] }>(
  perComposition: Record<string, T[]> | undefined,
  armySlug: string,
  composition: string,
  overlay?: CompositionOverlay | null,
): { army: string; units: string[] }[] {
  const eigen = perComposition?.[composition];
  if (eigen) return eigen;
  if (!overlay || overlay.id !== composition || overlay.baseArmy !== armySlug) return [];
  return overlay.composition?.mercenaries ?? [];
}

/** The provenance of a patched unit's points, for a "why is this different" affordance. */
export function unitPointsProvenance(overlay: CompositionOverlay, unitId: string): { was: number; now: number } | null {
  const p = overlay.units[unitId];
  if (!p || typeof p.points !== 'number' || typeof p._was !== 'number') return null;
  return { was: p._was, now: p.points };
}

/** public/mount-details.json (scripts/sync-mount-details.mjs): armour value, base size, equipment
 *  per model and the special rules WITH their per-model note, verbatim from tow.whfb.app. */
export interface MountDetailsFile {
  mounts?: Record<string, MountProfileText>;
}

/**
 * Leg mount-details over mount-text (22-11-2026, Joost over een Cold One Chariot als mount: "ik mis
 * toch wel wat info zoals armour save en de equipment van crew en Cold Ones"). mount-text.json in
 * public/owb/ houdt alleen regelnamen bij en blijft onaangeroerd; dit bestand vult per sleutel aan.
 * Volgorde: mount-text < mount-details < Renegade-overlay (die wordt daarna nog over het resultaat
 * gelegd), zodat een Renegade-profiel altijd wint.
 */
export function mergeMountDetails<T extends Record<string, MountProfileText>>(
  text: T,
  details?: MountDetailsFile | null,
): T {
  const extra = details?.mounts;
  if (!extra || !Object.keys(extra).length) return text;
  const out: Record<string, MountProfileText> = { ...text };
  for (const [k, d] of Object.entries(extra)) out[k] = { ...out[k], ...d };
  return out as T;
}

/** public/extra-items.json (scripts/sync-new-recruit-items.mjs): magic items that New Recruit has and
 *  the OWB catalogue does not, in the SAME shape as owb/magic-items.json (list-id -> items), each with
 *  `bron: "New Recruit"`, `publicatie` and `toegevoegd`. See docs/items/new-recruit-diff.md. */
export type ExtraItemsFile = Record<string, (MagicItem & { bron?: string; publicatie?: string | null; toegevoegd?: string })[]>;

/**
 * Leg de New Recruit-items over de OWB-catalogus (24-11-2026, The Briar-bow: wel in New Recruit, niet
 * bij ons). Puur AANVULLEND: een item dat de catalogus al kent (zelfde `magicItemId`, in welke lijst
 * dan ook) wordt overgeslagen, zodat een latere OWB-sync altijd wint en er nooit twee versies naast
 * elkaar staan. Volgorde: OWB < extra-items < Renegade-overlay (`itemsFor` legt die er daarna nog
 * overheen, en `applyOverlayItems` matcht op `name`), dus een Renegade-pack wint ook hier.
 */
export function mergeExtraItems(items: MagicItemsData, extra?: ExtraItemsFile | null): MagicItemsData {
  if (!items || !extra || typeof extra !== 'object' || !Object.keys(extra).length) return items;
  const bekend = new Set<string>();
  for (const arr of Object.values(items)) if (Array.isArray(arr)) for (const it of arr) if (it) bekend.add(magicItemId(it));
  const out: MagicItemsData = { ...items };
  for (const [listId, arr] of Object.entries(extra)) {
    if (!Array.isArray(arr)) continue;
    const nieuw = arr.filter((it) => it && it.type && it.name_en && !bekend.has(magicItemId(it)));
    if (!nieuw.length) continue;
    out[listId] = [...(Array.isArray(items[listId]) ? items[listId] : []), ...nieuw];
  }
  return out;
}

/** De regeltekst bij extra-items.json (public/extra-item-text.json), zelfde vorm en sleutel als
 *  owb/magic-item-text.json. Alleen sleutels die de OWB-tekst nog NIET heeft komen erbij; de
 *  Renegade-tekst (`applyOverlayMagicText`) gaat er daarna nog overheen. */
export function mergeExtraMagicText<T extends Record<string, unknown>>(text: T, extra?: Record<string, unknown> | null): T {
  if (!text || !extra || typeof extra !== 'object' || !Object.keys(extra).length) return text;
  const out: Record<string, unknown> = { ...text };
  for (const [k, v] of Object.entries(extra)) if (!(k in out) && v && typeof v === 'object') out[k] = v;
  return out as T;
}
