import { entryPoints, findUnit, unitCategoryFor, type BuilderList, type ListEntry, type MagicItemsData, type OwbArmy, type OwbUnit, type Category } from './owbBuilder';
import { deriveList, rosterWhisper } from './builderDerived';
import { itemsFor, catalogueFor, hasOverlay, mergeExtraItems, OVERLAY_FILES, type CompositionOverlay, type ExtraItemsFile } from './overlays';
import { makeUnitStrengthLookup, makeTroopTypeLookup, TROOP_TYPE_NAMES } from './troopTypes';

/* ── Uitgerekende lijst-opsplitsing voor de campagne (30-07-2026) ───────────────────────────────
   De campagne-app (Isle of Celedon) kan geen punten of optie-labels berekenen: de catalogus met
   unit-kosten en wargear-opties leeft HIER. Zonder die opsplitsing bleef er in de campagne alleen
   een lijstnaam met kale unit-namen over — waardoor het leger van je tegenstander niet te laden was
   en geen van beide apps een volledige lijst kon tonen.

   Daarom rekent OWC bij elke lijst-sync per entry punten + opties uit en stuurt dat mee als
   `p_rendered` (kolom tow_lists.rendered). Bewust NIET in de lijst-objecten zelf: die worden weer
   teruggelezen in de lokale state en met een snapshot vergeleken, dus afgeleide data daarin zou
   tussen devices heen en weer blijven pushen.

   Eén bron van waarheid: `entryPoints` en `optionSummary` — exact wat de builder zelf op het scherm
   zet. Niets wordt hier nagerekend of benaderd. Lukt een catalogus niet, dan blijft `punten` weg
   (null) in plaats van een gok. */

const SEP = ' · '; // hetzelfde scheidingsteken als optionSummary gebruikt

/** "Monstrous Infantry" -> "MI". De lookup levert de volle naam; de campagne bewaart de code. */
function codeVoorTroopType(naam: string | undefined): string | undefined {
  if (!naam) return undefined;
  for (const [code, volle] of Object.entries(TROOP_TYPE_NAMES)) if (volle === naam) return code;
  return naam; // al een code, of iets onbekends: ongewijzigd doorgeven
}

/** Eén unit-regel zoals de campagne 'm toont. `punten` mag null zijn: onbekend is beter dan verzonnen. */
export interface RenderedEntry {
  uid: string;
  unitId: string;
  naam: string;
  /** De BASIS-categorie: de catalogus-array waar de unit uit komt, en de sleutel waarmee de builder
   *  hem opzoekt. Zegt wát voor entry dit is (een character blijft een character), NIET in welk
   *  slot hij deze lijst bezet. */
  cat: string;
  /** De EFFECTIEVE categorie onder de compositie van deze lijst — het slot dat de unit hier echt
   *  bezet. Composities kunnen een unit verplaatsen (Renegade V2 zet de Corpse Cart in Core en de
   *  Varghulf in Special), en dan zijn dit en `cat` verschillend. De campagne toonde tot 12-08-2026
   *  alleen `cat` en zette zo'n unit dus in het verkeerde vak (Ferry). Groeiplafonds blijven wél op
   *  `cat` lopen: characters +50, de rest +25 — een character dat een Rare-slot vult is nog steeds
   *  een character. */
  catEff: string;
  count: number;
  punten: number | null;
  opties: string[];
  /** De CATALOGUSNAAM ("Dark Elf Warriors"). `naam` kan de eigen campagne-naam dragen; overal waar
   *  een unit getoond wordt is het datasheet de hoofdregel en de eigen naam de extra regel. */
  datasheet: string | null;
  /** Unit Strength van de hele unit (models × US per model uit de Troop Type Table). De campagne
   *  gebruikt dit voor Fresh Blood, dat officieel op US gaat en niet op modellen — 3 ruiters erbij is
   *  al US 6. `null` = niet te bepalen (onbekend troop type, of een "As Starting Wounds"-type zonder
   *  bruikbare statline); de campagne valt dan terug op het aantal modellen. */
  us: number | null;
  /** De TROOP TYPE-code uit de rules-index ("RI", "MI", "HCh", "WM", ...), 02-09-2026. De campagne
   *  beslist hierop of een unit veteraan-XP en battle scars kan krijgen: alleen infanterie en
   *  cavalerie (incl. hun monstrous-subtypes, swarms en war beasts) plus karakters. Chariots,
   *  monsters en war machines niet. `null` = niet in de index (bv. een Renegade-unit). */
  troopType: string | null;
}
export interface RenderedList {
  id: string;
  naam: string;
  punten: number | null;
  entries: RenderedEntry[];
  /** De VOLLEDIGE validatie-uitslag van deze app (`deriveList().warnings`) — samenstellingsregels,
   *  unit-maxima, categorie-percentages, magic-item-budget, Battle March-minima, alles. De campagne
   *  kan die regels niet zelf nalopen (de catalogus zit hier), en zonder deze lijst kon je daar een
   *  ongeldige lijst indienen terwijl OWC 'm afkeurde (Joost 31-07). Leeg = niets te melden.
   *  `null` = niet te bepalen (catalogus/overlay ontbrak) — dan blokkeert de campagne NIET op iets
   *  wat we niet weten. */
  fouten: string[] | null;
  /** De app-versie die deze opsplitsing uitrekende (22-09-2026). `fouten` is een uitspraak van de
   *  VALIDATOR van dat moment; verandert die (een regel erbij, een bug eruit), dan is wat in de cloud
   *  staat verouderd tot iemand opnieuw pusht -- en de sync pushte alleen als de lijsten zelf
   *  veranderden. Tim zat zo een dag vast op een afkeuring die de app al niet meer gaf. De sync
   *  vergelijkt dit stempel met zijn eigen versie en pusht één keer opnieuw als het afwijkt. */
  versie: string;
  /** REINFORCEMENT DETACHMENT (23-10-2026): gezet als dit een versterkingslijst is — een lijst die alleen
   *  voor één battle bij een leger komt (lib/versterking.ts), nooit een campagnelijst. `basis` = de
   *  battle-grootte waarop zijn regels gelden; `punten` hierboven is de som, de grens is de helft van
   *  `basis`. Ontbreekt bij elke gewone lijst. */
  versterking?: { basis: number };
}

/** Minimale vorm van een opgeslagen lijst die we hier nodig hebben. */
/** De campagneserver leest punten als HEEL getal (`::int`); "52.5" geeft daar een fout (Gnoblar Fighters kosten
 *  2.5 per model, Ogre Kingdoms Renegade V1.5.3.2.1). Naar boven, zodat 1000.5 nooit binnen een grens van 1000
 *  lijkt te passen. Alleen voor wat naar de server gaat: de app zelf rekent en toont exact. */
export const serverPunten = (n: number): number => Math.ceil(n);

type SavedLike = BuilderList & { id?: string; name?: string; army?: string; computedPoints?: number };

const BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
/** Build-constante uit vite.config; buiten Vite (tests) bestaat hij niet. */
export const APP_VERSIE: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

// Catalogus-cache per army-slug. De sync pusht gedebounced maar wel váák; opnieuw fetchen per push
// zou onnodig netwerkverkeer zijn voor data die binnen een sessie niet verandert.
const armyCache: Record<string, OwbArmy | null> = {};
let itemsByArmy: Record<string, string[]> | null = null;
/** Het hele magic-items-bestand, een keer opgehaald (24-08-2026). Zelfde bron als de builder. */
let alleItems: Record<string, unknown> | null = null;
const itemsCache: Record<string, MagicItemsData | null> = {};

async function haalArmy(slug: string): Promise<OwbArmy | null> {
  if (slug in armyCache) return armyCache[slug];
  try {
    const r = await fetch(`${BASE}owb/${slug}.json`);
    armyCache[slug] = r.ok ? ((await r.json()) as OwbArmy) : null;
  } catch {
    armyCache[slug] = null;
  }
  return armyCache[slug];
}

/** Magic-items-data. Zonder deze data blijven item-punten en item-labels buiten de opsplitsing die
 *  naar de campagne gaat -- en dat gebeurde tot 24-08-2026 ALTIJD.
 *
 *  DE BUG. Deze functie las het manifest (the-old-world.json -> armies[].items = ['general',
 *  'wood-elf-realms', ...]) en fetchte die namen als LOSSE BESTANDEN: `owb/general`, zonder .json en
 *  zonder dat die bestanden bestaan. Elke fetch faalde, dus itemsCache werd null, dus optionSummary
 *  en entryPoints kregen geen itemsData mee. Gevolg in de campagne: Pieters Waystalker toonde alleen
 *  "General" terwijl er `magic/weapon/sword-of-sorrow` in zijn lijst stond, en zijn punten lagen 30
 *  te laag. Elk magic item van elke speler viel zo weg.
 *
 *  DE FIX. Precies doen wat de builder, de picker en GameSetup doen: EEN bestand,
 *  `owb/magic-items.json`, met per leger-sleutel de itemlijst. Daar zit `general` ook in, dus de
 *  sleutels uit het manifest zijn alleen nog de SELECTIE van welke groepen dit leger mag gebruiken. */
async function haalItems(slug: string): Promise<MagicItemsData | null> {
  if (slug in itemsCache) return itemsCache[slug];
  try {
    if (!alleItems) {
      const r = await fetch(`${BASE}owb/magic-items.json`);
      const basis = r.ok ? ((await r.json()) as MagicItemsData) : {};
      // + de New Recruit-items die OWB niet heeft (24-11-2026); geen bestand = niets erbij.
      const extra = await fetch(`${BASE}extra-items.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      alleItems = mergeExtraItems(basis, extra as ExtraItemsFile | null) as Record<string, unknown>;
    }
    if (!itemsByArmy) {
      const r = await fetch(`${BASE}owb/the-old-world.json`);
      const m = r.ok ? await r.json() : null;
      itemsByArmy = {};
      for (const a of (m?.armies ?? [])) itemsByArmy[a.id] = Array.isArray(a.items) ? a.items : [];
    }
    // Zonder manifest-regel valt hij terug op 'general': de universele items gelden voor iedereen,
    // en een leger zonder eigen boek hoort niet ineens ZONDER magic items te renderen.
    const groepen = itemsByArmy[slug]?.length ? itemsByArmy[slug] : ['general'];
    const samen: MagicItemsData = { ...(alleItems as MagicItemsData) };
    // De picker geeft het hele bestand door; wij ook -- maar we zetten de voor dit leger geldige
    // groepen samen in `items`, zodat een consument die alleen dat veld leest hetzelfde ziet.
    (samen as { items?: unknown[] }).items = groepen.flatMap((g) => {
      const deel = (alleItems as Record<string, unknown>)[g];
      return Array.isArray(deel) ? deel : [];
    });
    itemsCache[slug] = samen;
  } catch {
    itemsCache[slug] = null;
  }
  return itemsCache[slug];
}

// Overlay-cache per composition-slug (zelfde patroon als de catalogus-cache).
const overlayCache: Record<string, CompositionOverlay | null> = {};
async function haalOverlay(comp: string): Promise<CompositionOverlay | null> {
  if (comp in overlayCache) return overlayCache[comp];
  try {
    const bestand = OVERLAY_FILES[comp as keyof typeof OVERLAY_FILES];
    if (!bestand) { overlayCache[comp] = null; return null; }
    const r = await fetch(`${BASE}renegade/${bestand}`);
    overlayCache[comp] = r.ok ? ((await r.json()) as CompositionOverlay) : null;
  } catch {
    overlayCache[comp] = null;
  }
  return overlayCache[comp];
}

/** Splits de compacte optie-samenvatting terug in losse labels (de campagne toont ze als chips). */
const labels = (s: string): string[] => (s || '').split(SEP).map((x) => x.trim()).filter(Boolean);

// De rules-index (public/owb/rules-index.json) draagt per unit-naam het troop type en de statline —
// samen goed voor de Unit Strength. Eén fetch per sessie, net als de catalogus-cache hierboven.
type RuleIdx = Record<string, { troopType?: string; stats?: { W?: string }[] }>;
let ruleIdxCache: RuleIdx | null | undefined;
async function haalRuleIndex(): Promise<RuleIdx | null> {
  if (ruleIdxCache !== undefined) return ruleIdxCache;
  try {
    const r = await fetch(`${BASE}owb/rules-index.json`);
    ruleIdxCache = r.ok ? ((await r.json()) as RuleIdx) : null;
  } catch {
    ruleIdxCache = null;
  }
  return ruleIdxCache;
}

/** Reken één lijst uit. Onbekende unit (catalogus mist 'm) → wel de regel, geen punten. */
function renderEen(
  list: SavedLike,
  army: OwbArmy | null,
  itemsData: MagicItemsData | null,
  usVoor: (naam: string, models: number) => number | null,
  troopVoor: (naam: string) => string | undefined,
): RenderedList {
  // Validatie via deriveList: `warnings` is volgens de eigen documentatie de AUTORITATIEVE, complete
  // set — precies wat de builder in z'n "N to fix"-paneel zet. Zonder catalogus valt er niets te
  // valideren; dan null (niet: leeg, want dat zou "alles in orde" beweren).
  let fouten: string[] | null = null;
  if (army) {
    try {
      fouten = deriveList(list as BuilderList, army, itemsData ?? undefined).warnings.slice(0, 20);
    } catch {
      fouten = null;
    }
  }
  // ZOEK OVER ALLE CATEGORIEEN, niet alleen in `e.cat` (21-09-2026).
  //
  // Dit was een echte bug. De `cat` van een entry is waar de unit in de LIJST staat; de catalogus
  // ordent hem op zijn EIGEN basiscategorie, en die twee hoeven niet gelijk te zijn -- een compositie
  // mag een unit verplaatsen, en een tweede exemplaar kan in een andere sectie belanden. Vonden we
  // hem niet, dan bleven `punten`, `datasheet` en `us` op null staan; de campagne-app liet dan het
  // ruwe id met streepjes zien ("river-troll-mob") en telde die punten niet mee.
  //
  // Gevonden bij Tim (c8): twee keer River Troll Mob, de ene als `core` en de andere als `special`,
  // terwijl orc-and-goblin-tribes.json hem alleen onder `core` kent. De eerste rekende netjes uit,
  // de tweede werd een lege regel en zijn 101 punten verdwenen -- zijn lijst las 399 van de 500.
  // Joost zag het aan de kleine letters en de streepjes: "Misschien dat het hier ergens mis gaat."
  //
  // Eerst de eigen categorie (verreweg het gewone geval, en het goedkoopst), daarna pas de rest.
  // `unitCategoryFor` hieronder bepaalt vervolgens ALSNOG de effectieve sectie, dus de weergave klopt
  // ook als de basiscategorie een andere is dan waar hij in de lijst staat.
  // Sinds 22-09-2026 de gedeelde findUnit: dezelfde zoekregel als de builder zelf, zodat de
  // campagne en de roster nooit meer een verschillend aantal units zien.
  const getUnit = (cat: Category, id: string): OwbUnit | undefined => findUnit(army, cat, id);
  const entries: RenderedEntry[] = (list.entries ?? []).map((e: ListEntry) => {
    const unit = getUnit(e.cat, e.unitId);
    const count = Math.max(1, e.count || 1);
    return {
      uid: e.uid,
      unitId: e.unitId,
      naam: (e.customName || unit?.name_en || e.unitId || 'Unit').trim(),
      cat: e.cat,
      // Zelfde bron als de builder zelf gebruikt om de secties te tellen (deriveList): de compositie
      // mag een unit verplaatsen. Zonder catalogus valt er niets te bepalen → dan de basis.
      catEff: unit ? unitCategoryFor(unit, list.composition, e.cat) : e.cat,
      count,
      punten: unit ? serverPunten(entryPoints(unit, e, itemsData ?? undefined)) : null,
      // Met "Detachment of <regiment>" (16-10-2026): de muster list noemt het regiment.
      opties: unit ? labels(rosterWhisper(unit, e, itemsData ?? undefined, list.entries ?? [], getUnit)) : [],
      datasheet: unit?.name_en ?? null,
      // Op de CATALOGUS-naam, niet op de custom naam: "The Bleeding Hand" staat niet in de
      // rules-index, "Witch Elves" wel.
      us: unit ? usVoor(unit.name_en, count) : null,
      // Zelfde bron als de US: de rules-index op catalogusnaam. makeTroopTypeLookup geeft de VOLLE
      // naam terug ("Monstrous Infantry"); de campagne wil de code, dus terugvertalen.
      troopType: unit ? (codeVoorTroopType(troopVoor(unit.name_en)) ?? null) : null,
    };
  });
  const bekend = entries.every((x) => x.punten != null);
  // De som uit de EXACTE punten, pas daarna afgerond; anders telt elke halve unit apart naar boven.
  const som = () => (list.entries ?? []).reduce((s, e) => { const u = getUnit(e.cat, e.unitId); return s + (u ? entryPoints(u, e, itemsData ?? undefined) : 0); }, 0);
  return {
    id: String(list.id ?? ''),
    naam: (list.name ?? '').trim(),
    punten: bekend ? serverPunten(som()) : (list.computedPoints ?? null),
    entries,
    fouten,
    versie: APP_VERSIE,
    ...(list.versterking?.basis ? { versterking: { basis: list.versterking.basis } } : {}),
  };
}

/**
 * Reken de opsplitsing uit voor ÁLLE lijsten met een id.
 *
 * Eerst deden we alleen lijsten met de campagne-vlag — dat leek zuinig, maar de campagne leest ook
 * lijsten die die vlag niet hebben: de AI-dummy (gekozen op naam via towc_config.ai_dummy_lijst) en
 * lijsten uit de voorbereidingsfase. Die bleven dan zonder punten en opties in de app staan. De
 * kosten zijn laag: per army-slug één catalogus-fetch, gecached voor de hele sessie.
 */
export async function renderLists(lists: unknown[]): Promise<RenderedList[]> {
  const kandidaten = (Array.isArray(lists) ? lists : []).filter((l): l is SavedLike => {
    const x = l as { id?: unknown } | null;
    return !!x && typeof x === 'object' && !!x.id;
  });
  if (!kandidaten.length) return [];
  const slugs = Array.from(new Set(kandidaten.map((l) => l.army).filter((s): s is string => !!s)));
  const paren = await Promise.all(slugs.map(async (s) => [s, await haalArmy(s), await haalItems(s)] as const));
  const perSlug = new Map(paren.map(([s, a, i]) => [s, { a, i }]));
  // Composition-overlays (Renegade e.d.) veranderen de catalogus ÉN de item-pool. Zonder overlay zou
  // de validatie tegen de verkeerde regels lopen — en dan liever geen uitspraak dan een verkeerde.
  const comps = Array.from(new Set(kandidaten.map((l) => l.composition).filter((c): c is string => !!c && hasOverlay(c))));
  const overlays = new Map<string, CompositionOverlay | null>(
    await Promise.all(comps.map(async (c) => [c, await haalOverlay(c)] as const)),
  );
  const ruleIdx = await haalRuleIndex();
  const usVoor = makeUnitStrengthLookup(ruleIdx);
  const troopVoor = makeTroopTypeLookup(ruleIdx);
  return kandidaten.map((l) => {
    const bron = perSlug.get(l.army ?? '') ?? { a: null, i: null };
    const nodig = !!l.composition && hasOverlay(l.composition);
    const ov = nodig ? overlays.get(l.composition) ?? null : null;
    // Overlay nodig maar niet geladen → geen catalogus doorgeven, dan blijft `fouten` null (onbekend).
    if (nodig && !ov) return renderEen(l, null, null, usVoor, troopVoor);
    const cat = bron.a ? catalogueFor(bron.a, l.composition, ov) : bron.a;
    // itemsFor (16-10-2026): overlay EN de compositie-tag van de items, zoals de builder zelf.
    const items = bron.i ? itemsFor(bron.i, l.composition, ov) : bron.i;
    return renderEen(l, cat, items, usVoor, troopVoor);
  });
}
