// Shape of the data produced by scripts/scrape.mjs (public/rules.json).

// Type-only import: VpBonus komt uit de VP-engine, die op zijn beurt `import type`-only uit dit
// bestand leest. Beide zijden zijn puur type-only, dus deze cyclus verdwijnt bij compile (geen
// runtime-import) en is veilig.
import type { VpBonus } from './lib/victoryPoints';

/** A Contentful rich-text node (paragraph, heading, list, table, text, link, ...). */
import type { BattleSheet } from './lib/battleSheet';

export interface RichNode {
  nodeType: string;
  value?: string;
  marks?: { type: string }[];
  data?: {
    uri?: string;
    target?: {
      sys?: { id?: string };
      fields?: { slug?: string; name?: string };
      /** Contentful content-type id of the target, e.g. "ruleType" or "chart". */
      kind?: string | null;
    };
  };
  content?: RichNode[];
}

export interface Rule {
  slug: string;
  name: string;
  order: number | null;
  pageReference: number | null;
  /** The top-level section this rule belongs to (null for sections themselves). */
  parentSlug: string | null;
  body: RichNode | null;
  /** Plain-text version of the body, used for search. */
  bodyIndex: string;
  /** For sections: the ordered, flat list of sub-rule slugs. */
  childSlugs: string[];
  prevSlug: string | null;
  nextSlug: string | null;
  /** The wiki's "Cross-Reference Links": every rule that links to this one. Broad — for Musicians it
   *  also holds Grail Reliquae, which merely mentions the word. */
  crossRefSlugs: string[];
  /** The wiki's own curated "Related:" list (Contentful `relatedLinks`), in the wiki's order. This is
   *  the short list that explains the rule; `crossRefSlugs` is everything that mentions it. Optional:
   *  overlay rules, spells and older data bundles do not carry it. */
  relatedSlugs?: string[];
  /** De wiki's eigen "Last update" (Contentful sys.updatedAt) — waarmee te zien is wat een errata
   *  geraakt heeft. Optioneel: oudere data-bundels hebben 'm niet. */
  updatedAt?: string | null;
  /** Uit welk boek de regel komt ("Rulebook", "Ravening Hordes", "Arcane Journal: …"). Alleen op
   *  regels die onder een sectie hangen — de wiki draagt dit op de sectiepagina, niet op de regel. */
  association?: string[];
  ruleType?: string | null;
  /** Slugs referenced by inline links inside the body. */
  refSlugs: string[];
}

/** One phase of a player turn; its steps are walked through during a game. */
export interface Phase {
  slug: string;
  name: string;
  stepSlugs: string[];
}

export interface NavSection {
  slug: string;
  name: string;
  order: number | null;
  childSlugs: string[];
}

/** One spell within a Lore of Magic. `slug` is the `spell-<x>` rule key in `rules`. */
export interface LoreSpell {
  slug: string;
  name: string;
  /** 1–6 for numbered spells, null for the signature spell. */
  number: number | null;
  signature: boolean;
}

/** A Lore of Magic and its ordered list of spells. */
export interface Lore {
  slug: string;
  name: string;
  /** Accent colour from the wiki's magicLore entry (e.g. "#6d007a"), or null. */
  color: string | null;
  spells: LoreSpell[];
}

/** Eén item van de wiki's Errata- of FAQ-pagina.
 *
 *  De wiki verwerkt een errata OOK in de regeltekst zelf, dus dit is niet de operatieve regel maar de
 *  verantwoording: wát er veranderde ("Add 'Furious Charge' to the list of special rules"), en bij de
 *  FAQ de uitspraken die nergens in een regeltekst landen. */
export interface ErrataItem {
  slug: string;
  /** Bij errata "Page 96 - Bestigor Herds"; bij de FAQ de vraag, afgeleid uit de slug. */
  name: string;
  body: RichNode | null;
  bodyIndex: string;
  /** Het boek waar het item over gaat, als de wiki dat meegeeft. */
  source: string | null;
  updatedAt: string | null;
  refSlugs: string[];
}

export interface RulesData {
  source: string;
  scrapedAt: string;
  rules: Record<string, Rule>;
  /** GW-errata zoals de wiki ze lijst (optioneel — afwezig in oudere data-bundels). */
  errata?: ErrataItem[];
  /** De officiële Q&A. */
  faq?: ErrataItem[];
  turn: { phases: Phase[]; magicSlug: string | null };
  nav: NavSection[];
  /** Magic lores keyed by slug (optional — absent in older data bundles). */
  lores?: Record<string, Lore>;
  /** Lore slugs in display order (full lores first, then supplementary). */
  loreList?: string[];
}

// ---- Companion structure (public/companion.json) ----
// The curated turn structure shown in Play: 4 phases × 4 sub-phases, each with tabs.
// "Quick" tabs are hand-written; "Rules" tabs render verbatim wiki bodies via `rule` blocks.
export interface CompanionBlock {
  type: 'steps' | 'dice' | 'prose' | 'callouts' | 'reactions' | 'defs' | 'note' | 'rule' | 'chart' | 'detail';
  // steps: ordered action prompts
  items?: unknown;
  // dice helper
  m?: number;
  d?: number[];
  total?: string;
  note?: string;
  // note / fallback text
  text?: string;
  // rule: verbatim rule resolved from rules.json
  slug?: string;
}

export interface CompanionTab {
  id: string;
  label: string;
  blocks: CompanionBlock[];
}

export interface CompanionSub {
  name: string;
  intro: string;
  tabs: CompanionTab[];
}

export interface CompanionPhase {
  id: string;
  num: string; // 'I'..'IV'
  name: string;
  glyph: string;
  flavour: string;
  next?: string; // label shown on the final "Advance" (e.g. 'Shooting Phase')
  subs: CompanionSub[];
}

export interface CompanionData {
  round?: string;
  phases: CompanionPhase[];
}

// ---- Game mode: parsed army lists (Old World Builder export) ----

/** A single stat profile line, e.g. [Dark Steed] M(9) WS(3) … Ld(-). */
export interface UnitProfile {
  label: string;
  /** Ordered stat cells, e.g. [{k:'M',v:'9'}, {k:'WS',v:'3'}, …]. */
  stats: { k: string; v: string; modified?: boolean; base?: string; source?: string }[];
  /** De eigen regels van DIT model, als het er eigen heeft. Een unit is vaak meer dan één model —
   *  een ruiter en zijn Cold One, een strijdwagen met crew en twee Dark Steeds — en die extra
   *  modellen hebben eigen special rules en een eigen troop type. Alleen gevuld voor rijen waarvoor
   *  de bron dat echt levert; een champion die de regels van de unit deelt blijft leeg, zodat het
   *  scherm geen oogje toont dat een lege lade opentrekt. */
  info?: { specialRules?: string[]; troopType?: string; details?: string[] };
}

export interface ArmyUnit {
  id: string; // stable within an army (index-based)
  /** Campagne-koppeling (De Grensvorsten): matcht towc_spel_unit.unit_id = de builder-uid van de
   *  lijst-entry (terugval: oude naam-slug, dan het type-id) — afgeleid via de gedeelde helper
   *  `campaignUnitId` (owbBuilder.ts), exact zoals de campagne-sync het doet, zodat de veteraan-XP
   *  op de juiste campagne-unit landt en een hernoeming de koppeling niet breekt. */
  campaignId?: string;
  /** Campagne-veteraan-info (De Grensvorsten), aangebracht bij het openen van een campagne-battle: de
   *  unit z'n campagne-XP, gewonnen veteran-abilities + battle-scars. Rijdt via `tow_games` mee naar
   *  beide spelers, zodat de UnitCard ze read-only toont. Optioneel: alleen aanwezig voor gematchte
   *  veteraan-units. `xp` is optioneel omdat een leger dat vóór 20-08-2026 gestempeld werd het veld
   *  niet heeft — dan tonen we geen XP in plaats van 0 te beweren. */
  veteraan?: { xp?: number; abilities: { t: string; keuze: string | null }[]; littekens: number };
  /** De naam die op het scherm hoort: de eigen naam van de speler als die er is, anders het
   *  datasheet. Blijft de sleutel voor alles wat op naam matcht (statlines van een geplakte lijst). */
  name: string;
  /** De CATALOGUSNAAM ("Dark Elf Warriors"), ook als `name` een campagne-eigennaam draagt. Alleen
   *  gezet door de lijstbouwer, die de catalogus kent — een geplakte OWB-lijst heeft 'm niet.
   *  Overal waar een unit getoond wordt is DIT de primaire regel en is `name` de secundaire: bij een
   *  leger vol eigennamen ("Dreth's Thunder") zie je anders nergens meer WAT er op tafel staat. */
  datasheet?: string;
  /** De OWB-naam met tag ("Mortar {empire}"): de sleutel voor de statline. Alleen opzoeken, nooit tonen. */
  statNaam?: string;
  count: number | null; // leading multiplier (e.g. 15 Warriors), null for single models
  points: number | null;
  category: string; // e.g. "Core Units"
  /** Troop type, e.g. "Regular Infantry", "Monstrous Cavalry" (from rules-index troopType). */
  troopType?: string;
  options: string[]; // the "- …" lines
  specialRules: string[]; // verbatim labels from "Special Rules: …"
  profiles: UnitProfile[];
  /** Wizard only: lore slugs the player has added for spell selection. */
  lores?: string[];
  /** Wizard only: selected spell rule-keys (`spell-<x>`) rolled at game start. */
  spells?: string[];
  /** Magic weapons chosen in the builder. They carry special rules rather than a profile table, so
   *  they aren't found by resolving `options` to weapon profiles — they're surfaced here so the
   *  loadout weapon picker can offer them (using the wielder's base profile + these special rules). */
  magicWeapons?: { name: string; kind: 'melee' | 'ranged'; specialRules: string[]; flavour?: string }[];
  /** Every chosen magic item (weapons, armour, talismans, enchanted/arcane items, runes, banners),
   *  with its flavour + special rules — so the unit card can show each as a tappable term (like the
   *  unit's special rules) that opens the item's info, since magic items have no rule page. */
  magicItems?: { name: string; specialRules: string[]; flavour?: string }[];
  /** A chosen mount (Dark Pegasus, Black Dragon, …) with its own stat profile + special rules + its
   *  own troop type — the game surfaces it as a tappable chip so the player can see the mount's full
   *  info. */
  mounts?: { name: string; profiles: UnitProfile[]; specialRules: string[]; troopType?: string; details?: string[] }[];
  /** REINFORCEMENT DETACHMENT (23-10-2026, lib/versterking.ts): deze unit komt uit de versterking die
   *  alleen voor deze battle bij het leger staat. Telt mee voor de VP en de kills aan tafel, maar is
   *  geen campagne-unit: geen campaignId, geen XP, geen scars, niet in het veteranen-rapport. */
  versterking?: boolean;
}

export interface Army {
  name: string;
  points: number | null;
  system: string; // line 2, part 1
  faction: string; // line 2, part 2
  composition: string; // line 2, rest
  /** Stable composition-overlay id (for example `de-renegade-v2`).
   *  Kept beside the display label so a saved/remote game can restore the pack's rule text. */
  overlayId?: string;
  units: ArmyUnit[];
  raw: string; // original pasted text
  /** REINFORCEMENT DETACHMENT (23-10-2026): staat er een versterking bij dit leger, dan wat het is.
   *  `max` = de puntengrens van deze battle (helft van de cap), null als die niet bekend is (vrij potje).
   *  De units zelf staan gewoon in `units`, gemerkt met `versterking: true`. */
  versterking?: { naam: string; punten: number | null; max: number | null };
}

/** Per-unit battle state, keyed `<seat>:<unitId>` (seat = host/guest, or me/opp solo). */
export interface UnitTrack {
  lost: number; // wounds/casualties taken
  fleeing: boolean;
  /** Unit vernietigd of van tafel gevlucht (volledig verwijderd) → 100% VP voor de vijand.
   *  Optioneel: oude trackers hebben dit veld niet; de VP-engine verdraagt het ontbreken. */
  weg?: boolean;
  /** Aantal vijandelijke units vernietigd + buitgemaakte trofeeën door deze unit. Voedt de
   *  campagne-XP van "De Grensvorsten" (veteraan-berekening). Optioneel: oude trackers missen dit
   *  veld → behandeld als 0. */
  kills?: number;
  /** WAT die kills waren (Joost 21-08-2026): per kill welke vijandelijke unit het was en in welke
   *  beurt. Index-gelijk aan de teller: `kills` blijft het aantal, dit is de toelichting. Allebei de
   *  velden zijn optioneel, want de teller mag vooruitlopen op het invullen — je tikt aan tafel eerst
   *  het aantal en vult daarna in wie het was. Oude trackers hebben dit veld niet. */
  killDetails?: KillDetail[];
}

/** Eén kill: welke vijandelijke unit (id uit het leger van de tegenstander) en in welke game-round. */
export interface KillDetail {
  unit?: string;
  turn?: number;
}

/** Het Disruptive Weather van deze battle (Battle March, General's Companion p. 39). De campagne rolt
 *  het ÉÉN keer per Act voor het hele eiland, dus elke battle van die avond speelt onder dezelfde
 *  hemel. Naam + effect komen kant-en-klaar van de server (`towc_weer_get`); we bouwen de tabel hier
 *  niet na. Zie `GameTracker.weer`. */
export interface GameWeer {
  worp: number;
  naam: string;
  effect: string;
}

/** De vier stoelen van een solo-2v2-potje (Joost 28-10-2026). `host`/`guest` zijn dezelfde stoelen als
 *  in 1v1; `host2` (bondgenoot) en `guest2` (tweede tegenstander) komen er alleen in teamspel bij.
 *  Tracker-sleutels blijven `<stoel>:<unitId>`. */
export type TeamStoel = 'host' | 'host2' | 'guest' | 'guest2';

/** Shared battle-tracking state for a game (round, VP per side, per-unit casualties). */
export interface GameTracker {
  round: number; // 1–6, of 1–5 bij Battle March (zie `battleMarch`)
  /** Victory points keyed by seat (host/guest, or me/opp in solo). */
  vp: Record<string, number>;
  /** Per-unit state keyed `<seat>:<unitId>`. */
  units: Record<string, UnitTrack>;
  /** Handmatige VP-bonussen per kant (General/BSB down, buitgemaakte standaards, scenario-VP).
   *  Optioneel + back-compat: oude trackers hebben dit niet; berekenVictory valt terug op {}.
   *  2 VS 2 (Joost 28-10-2026): in een solo-teampotje heeft elke speler zijn eigen bonus, dus ook
   *  `host2` en `guest2`. De team-objectives (ObjectivesTracker) blijven op `host` (team A) en `guest`
   *  (team B) staan, zodat ze per team maar één keer tellen. Een 1v1-tracker gebruikt alleen host/guest. */
  bonus?: Partial<Record<TeamStoel, VpBonus>>;
  /** 2 VS 2 (Joost 28-10-2026): alleen in een SOLO-potje. '2v2' = vier spelers in twee teams:
   *  team A = `host` (jij) + `host2` (bondgenoot), team B = `guest` + `guest2`. Ontbreekt = gewoon 1v1,
   *  dus elke tracker van vóór vandaag (en elk online- of campagnepotje) blijft precies zoals hij was. */
  teams?: '2v2';
  /** 2 VS 2: optionele korte namen per stoel. Leeg of ontbrekend = het standaardlabel uit lib/teams.ts
   *  ("You", "Ally", "Opponent 1", "Opponent 2"). */
  spelers?: Partial<Record<TeamStoel, string>>;
  /** Campagne-rapport: beide spelers moeten de uitslag goedkeuren vóór er iemand mag indienen.
   *  `sig` is de vingerafdruk van de cijfers waarvóór de goedkeuringen gelden — verandert er daarna
   *  nog iets (VP-bonus, casualty), dan wijkt de sig af en vervallen beide goedkeuringen vanzelf.
   *  Leeft in de tracker, dus 'ie lift mee op de bestaande realtime-sync van de game-rij. */
  report?: { sig: string; host?: boolean; guest?: boolean };
  /** 01-08: battle-quest gehaald, per seat. Staat op de tracker zodat het realtime meesynct met de
   *  andere speler en meeloopt in de report-`sig` (verandert een vinkje, dan vervallen beide
   *  goedkeuringen — zelfde regel als voor de VP's). */
  quests?: { host?: boolean; guest?: boolean };
  /** 04-10: het AANTAL bij een getrapte quest (Captured Colours: veroverde standaarden, Calming of the
   *  Winds: Fated dispels), per seat. Alleen gezet bij een quest met tredes; de campagne betaalt de
   *  hoogste trede die dit aantal haalt. Zelfde reden als `quests` om op de tracker te staan. */
  questAantal?: { host?: number; guest?: number };
  // 23-10-2026: hier stond `withdrew` (welk leger zich terugtrok). Terugtrekken is uit de campagne.
  // Een oude tracker in tow_games of localStorage kan de sleutel nog dragen; niets leest hem meer.
  /** 21-08: speelt dit potje onder de BATTLE MARCH-regels? Battle March is het kleine-spel-format van
   *  The Old World (General's Companion p. 27) en wijkt op twee punten af die de app moet weten:
   *  het duurt VIJF rounds i.p.v. zes, en de VP-schaal is halveerd (General 50, BSB 25, standaard 25).
   *  In de campagne zijn dat Act 1-2; de server zegt het via `towc_battle_by_code.battleMarch` en
   *  `openCampaignBattle` stempelt het hier. Buiten de campagne zet je het zelf aan bij het opzetten.
   *  Staat op de TRACKER omdat `tow_games` geen kolom voor game-instellingen heeft — zo synct het
   *  realtime naar beide spelers en zien ze gegarandeerd dezelfde regels. Ontbreekt het veld (oude
   *  game), dan is het false: gewone Warhammer Battles. */
  battleMarch?: boolean;
  /** 21-08: het Disruptive Weather van deze battle, of null als er geen weer geldt (vanaf Act 3, of
   *  een potje buiten de campagne). Staat op de tracker om dezelfde reden als `battleMarch`: het is
   *  gedeelde, hele-game-lange informatie die beide spelers aan tafel moeten kunnen teruglezen. */
  weer?: GameWeer | null;
  /** 13-09: DE GEDEELDE BATTLE SHEET van een potje buiten de campagne — formaat, scenario, tafel,
   *  terrein, secondaries en weer. Staat hier om dezelfde reden als `battleMarch` en `weer`: het is
   *  informatie die BEIDE spelers moeten zien, en de tracker is het enige veld van `tow_games` dat
   *  realtime meesynct. Zie lib/battleSheet.ts. Ontbreekt hij, dan is dit een potje van vóór de
   *  wizard (of een campagne-battle, die zijn sheet van de server krijgt). */
  sheet?: BattleSheet;
  /** 13-09: is het potje daadwerkelijk BEGONNEN? Tussen "code aangemaakt" en "we spelen" zit nu een
   *  lobby waarin de host de sheet nog bijstelt en beide spelers hun leger kiezen; de host drukt op
   *  Start en dan gaat dit op true, waarna beide kanten in de game landen.
   *
   *  ONTBREEKT = GESTART. Elke game van vóór vandaag heeft dit veld niet, en die mensen horen niet
   *  ineens in een lobby te belanden voor een potje dat al loopt. Alleen wat de wizard aanmaakt
   *  begint expliciet op `false`. */
  gestart?: boolean;
  /** ACT 4-TAFEL (blok E, 24-11-2026): de tempometer van de tafel (lib/tempo.ts, `TempoStand`). Alleen
   *  via een compare-and-set op `rev` geschreven (tow_game_tracker_patch), nooit als deel van de hele
   *  tracker. Ontbreekt = geen tempometer (elk ander potje). */
  tempo?: unknown;
  /** ACT 4-TAFEL: de eindvragen (plein aan het eind, artefact, raiders), zodat alle vier de telefoons ze zien. */
  tafelEinde?: { plein?: 'A' | 'B' | null; artefact?: string | null; raiders?: Record<string, boolean> };
  /** ACT 5-DUEL (25-12-2026): de antwoorden die alleen een duel vraagt (lib/act5Duel.ts). Ontbreekt bij elk
   *  ander potje. */
  duel?: import('./lib/act5Duel').DuelStand;
}

/** A shared game row (mirrors the tow_games table). */
export interface GameRow {
  code: string;
  host_name: string | null;
  host_army: Army | null;
  guest_name: string | null;
  guest_army: Army | null;
  tracker: GameTracker | null;
  /** ACT 4-TAFEL (blok E, 24-11-2026): de twee extra stoelen van een gedeelde 2-tegen-2-battle, en wie
   *  waar zit. Alleen gevuld bij een tafel; een 1-tegen-1-rij heeft ze niet (of null). Optioneel, zodat
   *  een database zonder deze kolommen (de campagne vóór de migratie) gewoon blijft werken. */
  host2_name?: string | null;
  host2_army?: Army | null;
  guest2_name?: string | null;
  guest2_army?: Army | null;
  stoelen?: unknown;
}

/** Lightweight game summary for the join lobby (no army payloads). */
export interface GameSummary {
  code: string;
  host_name: string | null;
  guest_name: string | null;
  created_at: string;
}
