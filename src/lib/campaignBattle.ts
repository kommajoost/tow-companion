import { supabase } from './supabase';
import type { GameWeer } from '../types';
import { buildTestBattle, isTestBattleCode } from './testBattle';
import { buildScenarioTestBattle, isScenarioTestCode } from './scenarioTest';
import { parseWrath } from './wrathTriggers';
import { parseVersterking, type BattleVersterking } from './versterking';
import { tafelBattleVoorCode } from './tafelRegister';
import { leesBoeking, type DuelBoeking } from './act5Duel';

// Client-laag voor de campagne-BATTLE-brug ("De Grensvorsten", zelfde Supabase-project). Waar
// campaign.ts de speler-identiteit/lijstbouw-context levert, opent deze module een concrete
// campagne-battle in OWC's `tow_games`-speelmodus: opzoeken op de sync-code, en na afloop de
// gemelde uitslag terugpushen als voorstel. Server-RPC's zijn anon-executable en gated op de
// onraadbare code (net als campaign.ts en de list-sync). Defensieve parsing volgt hetzelfde
// patroon als campaign.ts — vertrouw geen enkel veld van de wire.

// ---- Defensieve parsing -------------------------------------------------------------------------

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Eén kant van de battle (aanvaller of verdediger) — een campagne-speler. */
export interface BattleSide {
  /** Campagne-speler-id (NIET host/guest) — hierop matchen we de gekoppelde OWC-speler. */
  id: string;
  naam: string;
  factie: string;
  kleur: string;
  /** Door de campagne bestuurde AI-general. Die drukt nooit op Start en keurt nooit een rapport goed,
   *  dus er valt niets te wachten: de server stempelt zo'n kant automatisch mee (30-07). */
  ai: boolean;
  /** 25-12-2026 (Act 5): is deze general een raider? De server stuurt dit nog niet mee (dan undefined en
   *  zoekt het duel het zelf op, zie `raiderStand`); stuurt hij `rol` of `raider`, dan gaat dat voor. */
  raider?: boolean;
}

/** Samenvatting van een gekozen campagne-lijst (alleen namen/punten — GEEN stats). Alleen gevuld
 *  als beide kanten gelockt zijn. We gebruiken de `naam` om een eigen builder-lijst te auto-matchen;
 *  het volledige leger komt uit de speler z'n eigen Companion-lijsten, niet hieruit. */
export interface BattleLijstSamenvatting {
  naam: string;
  punten: number;
  leger: string;
  /** Sinds 30-07 volledige unit-regels: aantal, categorie, punten en de gekozen opties, uitgerekend
   *  door OWC zelf en via de campagne doorgegeven. Battles van vóór die datum leverden kale namen;
   *  die worden hier naar `{ naam }` opgetild, met punten/opties leeg. */
  units: BattleLijstUnit[];
}

/** Eén unit-regel in een campagne-lijst. `punten` is null als de campagne het (nog) niet weet — dan
 *  tonen we een streepje in plaats van een verzonnen getal. */
export interface BattleLijstUnit {
  uid: string | null;
  unitId: string | null;
  naam: string;
  /** Catalogusnaam; null bij een oude battle die alleen namen bewaarde. */
  datasheet: string | null;
  cat: string | null;
  modellen: number;
  punten: number | null;
  opties: string[];
}

/** Wie heeft er al op Start (en op Eindigen) gedrukt. De battle loopt pas als BEIDE kanten gestart
 *  zijn, en is pas afgelopen als beide 'klaar' staan — anders kon één speler het potje alleen
 *  beginnen en zelfs afsluiten (Joost 30-07). Optioneel: een oudere server stuurt het niet mee. */
export interface BattleHanden {
  startAanv: string | null;
  startVerd: string | null;
  klaarAanv: string | null;
  klaarVerd: string | null;
  beideGestart: boolean;
  beideKlaar: boolean;
}

/** Eén veteraan-unit (campagne-progressie) voor een battle-kant. De server voegt dit toe aan
 *  `towc_battle_by_code` zodra beide legers gelockt zijn, gekeyd op `unitId` (= de builder-uid van
 *  de lijst-entry, met terugval op de oude naam-slug/het type-id — één gedeelde afleiding, zie
 *  `campaignUnitId` in owbBuilder.ts, en `ArmyUnit.campaignId` in builderToArmy.ts). Zo kan OWC de
 *  campagne-XP/abilities/scars op de juiste unit in het geladen leger tonen. */
export interface VetUnit {
  unitId: string;
  naam: string;
  cat: string | null;
  xp: number;
  /** Gewonnen veteran-abilities: `t` = engine-type (zie ABILITY_LABEL), `keuze` = evt. sub-keuze
   *  (bv. 'ws'/'bs' bij Weapon Master), anders null. */
  abilities: { t: string; keuze: string | null }[];
  /** Aantal battle-scars (Battlefield Losses) op deze unit. */
  littekens: number;
}

/** Eén actieve gebouw-perk (campagne-progressie) voor een battle-kant. `label`+`effect` zijn
 *  server-side al leesbaar gemaakt; we tonen ze read-only. */
export interface Perk {
  perk: string;
  label: string;
  effect: string;
}

/** Veteraan-units per kant. Alleen gevuld als `beideGelockt`. */
export interface BattleVeteranen {
  aanvaller: VetUnit[];
  verdediger: VetUnit[];
}

/** Actieve gebouw-perks per kant. Alleen gevuld als `beideGelockt`. */
export interface BattlePerks {
  aanvaller: Perk[];
  verdediger: Perk[];
}

/** Eén gevonden magic item (campagne-progressie) dat de speler aan zijn leger hangt (sinds 16-08
 *  hoogstens twee per kant). De server maakt naam/effect al leesbaar; we tonen ze read-only.
 *  `soort` === 'consumable' → single use (één keer bruikbaar per battle). */
export interface FoundItem {
  naam: string;
  punten: number;
  effect: string;
  soort: string;
}

/** Aangehangen magic items per kant: slot 1 en slot 2 (sinds 16-08 twee per kant, kolommen
 *  aanv_item2/verd_item2). Lege slots vallen weg, dus 0, 1 of 2 items. Alleen gevuld als
 *  `beideGelockt`. Een oudere server stuurt alleen slot 1 mee; dan is er hoogstens één. */
export interface BattleItems {
  aanvaller: FoundItem[];
  verdediger: FoundItem[];
}

/** Een campagne-battle zoals opgehaald via de sync-code. */
export interface CampaignBattle {
  ok: true;
  id: number;
  code: string;
  status: string;
  type: string;
  hex: string;
  /** Ruwe BattleSheet uit de campagne (scenario/tafel/terrein). Vorm verschilt van OWC's lokale
   *  `tow:battle`, dus we tonen 'm alleen informatief (scenario-naam) en dwingen niks af. */
  scenario: Record<string, unknown> | null;
  beideGelockt: boolean;
  aanvaller: BattleSide;
  verdediger: BattleSide;
  /** Alleen gevuld als `beideGelockt`. */
  aanvLijst: BattleLijstSamenvatting | null;
  verdLijst: BattleLijstSamenvatting | null;
  /** Veteraan-progressie per kant — alleen gevuld als `beideGelockt`. Optioneel: oude servers
   *  sturen het niet mee → undefined (de UI toont dan niks). */
  veteranen?: BattleVeteranen;
  /** Actieve gebouw-perks per kant — alleen gevuld als `beideGelockt`. Optioneel (zie boven). */
  perks?: BattlePerks;
  /** Act-nummer en de punten-cap van die Act. De cap bepaalt welke legergrootte-kolom van de officiële
   *  Tournament-Points-tabel geldt. Optioneel: oudere servers sturen het niet mee. */
  fase?: number;
  cap?: number;
  /** Aangehangen found magic items per kant (tot 2) — alleen gevuld als `beideGelockt`. Optioneel
   *  (oude servers sturen het niet mee → undefined). */
  items?: BattleItems;
  /** Start-/klaar-stand van beide kanten. Optioneel (oude server → undefined; dan geen poort). */
  handen?: BattleHanden;
  /** Loopt de WAR PHASE van deze Act al? Een battle wordt in de War phase gespeeld, niet terwijl er nog
   *  generals marcheren — de server weigert een start met NOG_REALM_PHASE. Optioneel: een oudere server
   *  stuurt het niet mee (undefined) en dan houden we de knop open, want dan is er ook geen poort. */
  warFase?: boolean;
  /** Ruwe act_status uit de campagne ('initiatief' | 'beurten' | 'battles' | 'afronding'). */
  actStatus?: string | null;
  /** 21-08-2026: speelt deze battle onder de BATTLE MARCH-regels? De server zet dit op true voor de
   *  Battle March-Acts (1-2). Bepaalt in OWC de game-lengte (5 rounds) en de VP-schaal (General 50,
   *  BSB/standaard 25). Optioneel: een oudere server stuurt het niet mee → undefined, en dan blijft
   *  het gewone Warhammer Battles-formaat gelden. */
  battleMarch?: boolean;
  /** 21-08-2026: het Disruptive Weather van deze Act — één worp voor het hele eiland, dus elke battle
   *  van die avond speelt onder dezelfde hemel. Naam + effect komen kant-en-klaar van de server
   *  (`towc_weer_get`); we bouwen de D6-tabel hier niet na. null vanaf Act 3 (geen weer) of als de
   *  worp nog niet gedaan is; undefined bij een oudere server. */
  weer?: GameWeer | null;
  /** 05-10-2026: de leesbare NAAM van het gebouw op de hex van deze battle ('Scouting Outpost',
   *  'Trading Outpost', 'Undeveloped plot', …), of null als er niets staat. Komt kant-en-klaar van de
   *  server — het ruwe id in `scenario.gebouw` tonen we bewust niet. undefined bij een oudere server. */
  hexGebouw?: string | null;
  /** 05-10-2026: modifiers op de roll-off voor de EERSTE BEURT, per kant, met hun bron (War Hall,
   *  Watchtower, Scouting Outpost, Raider's Den). Zelfde poort als `perks`: null tot beide legers
   *  gelockt zijn. undefined bij een oudere server. */
  rollOff?: { aanvaller: RollOffBron[]; verdediger: RollOffBron[] } | null;
  /** 23-10-2026: de WRATH TRIGGERS van deze battle, door de campagne gegooid bij het begin van de War
   *  phase (twee verschillende D6, in worp-volgorde). null = (nog) geen worp; undefined bij een oudere
   *  server. Of de Wrath geldt (Act 3+, geen Battle March) zegt `wrathGeldt`, niet dit veld. */
  wrath?: number[] | null;
  /** 23-10-2026: REINFORCEMENT DETACHMENT. Aan een teamtafel van twee tegen drie mag elke speler aan de
   *  kleine kant een versterking van de helft van de cap toevoegen (lib/versterking.ts). Per kant het
   *  aantal punten per speler, of null. CONTRACT met de campagne (nog niet op de server):
   *  `versterking: number` (+ optioneel `versterkingKant`), of `{ aanvaller, verdediger }` — zie
   *  `parseVersterking`. undefined = geen teamtafel of een oudere server: dan geen versterking. */
  versterking?: BattleVersterking;
}

/** Eén bron van een roll-off-modifier voor de eerste beurt, bv. `{ bron: 'ranger-outpost',
 *  label: 'Scouting Outpost', waarde: 1 }`. `label` is server-side al leesbaar gemaakt. */
export interface RollOffBron {
  bron: string;
  label: string;
  waarde: number;
}

// ---- Battle-soort ----------------------------------------------------------------------------
// De campagne stempelt elke battle met een `type`. Tot 08-08-2026 gooide dit scherm dat veld weg, wat
// prima ging zolang élke battle over een hex ging — maar de CHALLENGE doet dat niet, en dan is "waar
// vecht ik hier eigenlijk voor" geen detail meer. Alleen labelen en uitleggen: de VP-telling en het
// resultaat-rapport blijven voor elk type identiek, want de campagne beslist wat een uitslag oplevert.

/** Battle-soort → leesbaar label. Onbekende soorten geven null; het scherm laat de regel dan weg
 *  in plaats van een verzonnen naam te tonen. */
export const BATTLE_TYPE_LABEL: Record<string, string> = {
  attack: 'Conquest',
  raid: 'Raid',
  claim: 'Claim duel',
  calling: 'The Calling',
  challenge: 'Challenge',
  // 23-10-2026: CALL TO ARMS. Een general zonder tegenstander roept op; een general van de andere
  // alliantie meldt zich als Champion. Aanvaller = de oproeper, verdediger = de Champion.
  call: 'Call to Arms',
};

/** Eén regel over wat er in dit type battle op het spel staat. Alleen gevuld waar de soort iets
 *  uitlegt dat je niet aan de rest van het scherm kunt aflezen — vandaag is dat de challenge, de enige
 *  soort waarbij er niets op de kaart verandert. */
export const BATTLE_TYPE_NOTE: Record<string, string> = {
  challenge:
    'A challenge: no territory is at stake. What rides on it is the wager the two of you agreed in the campaign: the gold you both put up and any magic item each side staked. Challenge: +1 Fame only on a Crushing Victory, XP and scars count as normal.',
  call:
    'A Call to Arms: the attacker called for a battle and a general of the other alliance answered as their Champion. For the caller it is a normal battle: Fame, raid gold from the bank, no land or items. The Champion plays under challenge rules: +1 Fame only on a Crushing Victory, and the Champion loses nothing.',
};

/** CALL TO ARMS (23-10-2026): de regel van de Champion (de verdediger), voor bij zijn naam in de
 *  briefing en de uitslag. Alleen tekst: wat het oplevert rekent de server. */
export const CHAMPION_REGEL = 'Champion: +1 Fame only on a Crushing Victory, loses nothing';
/** Is deze kant de Champion van een Call to Arms? */
export const isChampion = (type: string | null | undefined, kant: 'aanvaller' | 'verdediger'): boolean =>
  type === 'call' && kant === 'verdediger';
/** Het rol-label van een kant: "Attacker"/"Defender", bij een Call to Arms "Caller"/"Champion". */
// 25-10-2026 (Joost): claim-battle zonder aanvaller/verdediger. Beide kanten heten dan 'Claimant'.
export const kantLabel = (type: string | null | undefined, kant: 'aanvaller' | 'verdediger'): string =>
  type === 'claim' ? 'Claimant'
    : type === 'call' ? (kant === 'aanvaller' ? 'Caller' : 'Champion') : kant === 'aanvaller' ? 'Attacker' : 'Defender';

// ---- Claim-battle: geen aanvaller, geen verdediger (25-10-2026) ---------------------------------------
// 25-10-2026 (Joost): claim-battle zonder aanvaller/verdediger. Twee spelers claimden dezelfde vrije hex;
// wie in de data `aanvaller` en wie `verdediger` heet is GELOOT en betekent niets. Dus: in beeld geen
// Attacker/Defender maar "Joost vs Mario", beide rollen 'Claimant'; perks voor BEIDE kanten alleen de
// aanvalskant (Battle-gebouwen wel, Defense-gebouwen niet, Warhost blijft); geen verdedigersbonussen.
// Spiegel van de server (20261025b_claim_battle_symmetrisch.sql) en van site/src/data/inzet.ts. De
// data-velden en alles wat naar de server gaat blijven ongewijzigd: dit is weergave + client-validatie.

/** Is dit een claim-battle (geloot aanvaller/verdediger)? */
export const isClaim = (type: string | null | undefined): boolean => type === 'claim';

/**
 * Een spelerstekst zonder aanvaller/verdediger. Bij een claim-battle wordt "the attacker", "the
 * defender's", "Defender" enz. de naam van de speler op die (gelote) kant; bij elk ander type komt de
 * tekst ongewijzigd terug. Zonder naam blijft het woord staan (liever een rol dan een gat).
 * Niet voor LETTERLIJKE regeltekst (tow.whfb.app): die blijft zoals hij is.
 */
export function zonderRollen(
  tekst: string,
  battle: Pick<CampaignBattle, 'type' | 'aanvaller' | 'verdediger'> | null | undefined,
): string {
  if (!tekst || !battle || !isClaim(battle.type)) return tekst;
  return tekst.replace(/\b(?:the\s+)?(attacker|defender)(['’]s)?\b/gi, (m, rol: string, bezit: string | undefined) => {
    const naam = (rol.toLowerCase() === 'attacker' ? battle.aanvaller : battle.verdediger).naam;
    return naam ? `${naam}${bezit ?? ''}` : m;
  });
}

/** De Defense-gebouwen (towc_gebouw_def categorie 'defense', params.kant 'verdediger'): hun perk is een
 *  verdedigersbonus en geldt bij een claim-battle voor geen van beide kanten. */
const DEFENSE_PERKS = new Set(['watchtower', 'palisade-works', 'signal-tower', 'marksmen-range', 'groundworks']);

/** Is deze perk (gebouw-id) een Defense-perk? */
export const isDefensePerk = (perk: string): boolean => DEFENSE_PERKS.has(perk);

/** De actieve perks van één kant zoals ze aan tafel gelden. Bij een claim-battle vallen de Defense-perks
 *  weg (de server laat ze daar ook niet meer kiezen; dit vangt een battle die ze al had). */
// 25-10-2026 (Joost): claim-battle zonder aanvaller/verdediger
export function perksVoorKant(battle: CampaignBattle | null | undefined, kant: 'aanvaller' | 'verdediger'): Perk[] {
  const perks = battle?.perks?.[kant] ?? [];
  return isClaim(battle?.type) ? perks.filter((p) => !isDefensePerk(p.perk)) : perks;
}

/** De roll-off-modifiers voor de eerste beurt van één kant. Bij een claim-battle: geen Watchtower (een
 *  Defense-perk), en de War Hall (+3) geldt voor BEIDE kanten als die speler hem koos. De server bouwt
 *  de War Hall alleen bij de aanvaller op, dus bij de verdediger vullen we hem hier aan. */
// 25-10-2026 (Joost): claim-battle zonder aanvaller/verdediger
export function rollOffVoorKant(battle: CampaignBattle | null | undefined, kant: 'aanvaller' | 'verdediger'): RollOffBron[] {
  const bronnen = battle?.rollOff?.[kant] ?? [];
  if (!battle || !isClaim(battle.type)) return bronnen;
  const zonder = bronnen.filter((r) => !isDefensePerk(r.bron));
  const warHall = perksVoorKant(battle, kant).find((p) => p.perk === 'war-hall');
  if (warHall && !zonder.some((r) => r.bron === 'war-hall')) {
    return [{ bron: 'war-hall', label: warHall.label || 'War Hall', waarde: 3 }, ...zonder];
  }
  return zonder;
}

/** Label van een battle-soort, of null als de campagne iets stuurt dat we niet kennen. */
export const battleTypeLabel = (type: string): string | null => BATTLE_TYPE_LABEL[type] ?? null;
/** Uitleg-regel bij een battle-soort, of null als de soort geen uitleg nodig heeft. */
export const battleTypeNote = (type: string): string | null => BATTLE_TYPE_NOTE[type] ?? null;

function parseSide(raw: unknown): BattleSide {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const raider = typeof s.raider === 'boolean' ? s.raider : typeof s.rol === 'string' ? s.rol === 'raider' : undefined;
  return { id: str(s.id), naam: str(s.naam), factie: str(s.factie), kleur: str(s.kleur), ai: s.ai === true, ...(raider === undefined ? {} : { raider }) };
}

/** Eén unit-regel, tolerant voor beide formaten: een kale naam-string (oude battles) of het volledige
 *  object. Ontbrekende punten blijven null — nooit 0, want 0 pts is een bewering. */
function parseLijstUnit(raw: unknown): BattleLijstUnit {
  if (typeof raw === 'string') {
    return { uid: null, unitId: null, naam: raw, datasheet: null, cat: null, modellen: 1, punten: null, opties: [] };
  }
  const u = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    uid: typeof u.uid === 'string' ? u.uid : null,
    unitId: typeof u.unitId === 'string' ? u.unitId : null,
    naam: str(u.naam),
    datasheet: typeof u.datasheet === 'string' && u.datasheet ? u.datasheet : null,
    cat: typeof u.cat === 'string' ? u.cat : null,
    modellen: Math.max(1, num(u.modellen) || 1),
    punten: typeof u.punten === 'number' ? u.punten : null,
    opties: arr(u.opties).filter((o): o is string => typeof o === 'string'),
  };
}

export function parseLijst(raw: unknown): BattleLijstSamenvatting | null {
  if (!raw || typeof raw !== 'object') return null;
  const l = raw as Record<string, unknown>;
  return {
    naam: str(l.naam),
    punten: num(l.punten),
    leger: str(l.leger),
    units: arr(l.units).map(parseLijstUnit).filter((u) => !!u.naam),
  };
}

/** Het weer van de Act: null als er geen weer geldt (vanaf Act 3, of nog niet gerold) én als de
 *  server iets stuurt zonder naam — een weer-effect zonder naam is niets om aan tafel te tonen. */
export function parseWeer(raw: unknown): GameWeer | null {
  if (!raw || typeof raw !== 'object') return null;
  const w = raw as Record<string, unknown>;
  const naam = str(w.naam);
  if (!naam) return null;
  return { worp: num(w.worp), naam, effect: str(w.effect) };
}

/** Undefined als het veld ontbreekt (oude server). */
function parseHanden(raw: unknown): BattleHanden | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const h = raw as Record<string, unknown>;
  const ts = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
  return {
    startAanv: ts(h.startAanv), startVerd: ts(h.startVerd),
    klaarAanv: ts(h.klaarAanv), klaarVerd: ts(h.klaarVerd),
    beideGestart: h.beideGestart === true,
    beideKlaar: h.beideKlaar === true,
  };
}

function parseAbility(raw: unknown): { t: string; keuze: string | null } {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { t: str(a.t), keuze: typeof a.keuze === 'string' ? a.keuze : null };
}

export function parseVetUnit(raw: unknown): VetUnit {
  const u = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    unitId: str(u.unitId),
    naam: str(u.naam),
    cat: typeof u.cat === 'string' ? u.cat : null,
    xp: num(u.xp),
    abilities: arr(u.abilities).map(parseAbility).filter((a) => a.t),
    littekens: num(u.littekens),
  };
}

/** Undefined als het veld ontbreekt (oude server) — anders per kant een defensief geparste lijst. */
function parseVeteranen(raw: unknown): BattleVeteranen | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  return { aanvaller: arr(v.aanvaller).map(parseVetUnit), verdediger: arr(v.verdediger).map(parseVetUnit) };
}

export function parsePerk(raw: unknown): Perk {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { perk: str(p.perk), label: str(p.label), effect: str(p.effect) };
}

/** Undefined als het veld ontbreekt (oude server) — anders per kant een defensief geparste lijst. */
function parsePerks(raw: unknown): BattlePerks | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  return { aanvaller: arr(p.aanvaller).map(parsePerk), verdediger: arr(p.verdediger).map(parsePerk) };
}

/** Null als er geen item hangt — anders een defensief geparst item. */
export function parseItem(raw: unknown): FoundItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const i = raw as Record<string, unknown>;
  const naam = str(i.naam);
  if (!naam) return null;
  return { naam, punten: num(i.punten), effect: str(i.effect), soort: str(i.soort) };
}

export function parseRollOffBron(raw: unknown): RollOffBron | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const label = str(r.label);
  // Een modifier zonder getal of zonder naam is niets om aan tafel op te tellen.
  if (!label || typeof r.waarde !== 'number' || !Number.isFinite(r.waarde)) return null;
  return { bron: str(r.bron), label, waarde: r.waarde };
}

/** Undefined als het veld ontbreekt (oude server), null als de server null stuurt (nog niet beide
 *  gelockt) — anders per kant de defensief geparste bronnen. */
function parseRollOff(d: Record<string, unknown>): CampaignBattle['rollOff'] {
  if (!('rollOff' in d)) return undefined;
  const raw = d.rollOff;
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kant = (v: unknown) => arr(v).map(parseRollOffBron).filter((x): x is RollOffBron => !!x);
  return { aanvaller: kant(r.aanvaller), verdediger: kant(r.verdediger) };
}

/** Undefined als het veld ontbreekt (oude server) — anders per kant de gevulde slots (1 en 2).
 *  Slot 2 heet op de wire `aanvaller2`/`verdediger2` (04-10-2026); een oudere server stuurt het niet. */
function parseItems(raw: unknown): BattleItems | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const i = raw as Record<string, unknown>;
  const kant = (a: unknown, b: unknown): FoundItem[] =>
    [parseItem(a), parseItem(b)].filter((x): x is FoundItem => !!x);
  return { aanvaller: kant(i.aanvaller, i.aanvaller2), verdediger: kant(i.verdediger, i.verdediger2) };
}

function parseBattle(data: unknown): CampaignBattle {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (d.ok !== true) throw new Error(str(d.fout, 'CAMPAGNE_BATTLE_FOUT'));
  return {
    ok: true,
    id: num(d.id),
    // FASE + CAP (21-08-2026): stonden wel in de interface en kwamen wel uit towc_battle_by_code, maar
    // werden hier niet overgenomen. Gevolg: CampaignResultReporter bewaakt met `if (!battle || !cap)`,
    // dus `cap` was altijd undefined -> de officiele CV/RV/MV-tabel (towc_vp_resultaat) werd NOOIT
    // bereikt en de kroniek kreeg altijd fase null. Zonder deze twee regels is de campagne-uitslag stuk.
    fase: typeof d.fase === 'number' ? d.fase : undefined,
    cap: typeof d.cap === 'number' ? d.cap : undefined,
    code: str(d.code),
    status: str(d.status),
    type: str(d.type),
    hex: str(d.hex),
    scenario: d.scenario && typeof d.scenario === 'object' ? (d.scenario as Record<string, unknown>) : null,
    beideGelockt: d.beideGelockt === true,
    aanvaller: parseSide(d.aanvaller),
    verdediger: parseSide(d.verdediger),
    aanvLijst: parseLijst(d.aanvLijst),
    verdLijst: parseLijst(d.verdLijst),
    veteranen: parseVeteranen(d.veteranen),
    perks: parsePerks(d.perks),
    items: parseItems(d.items),
    handen: parseHanden(d.handen),
    warFase: typeof d.warFase === 'boolean' ? d.warFase : undefined,
    actStatus: typeof d.actStatus === 'string' ? d.actStatus : null,
    battleMarch: typeof d.battleMarch === 'boolean' ? d.battleMarch : undefined,
    weer: 'weer' in d ? parseWeer(d.weer) : undefined,
    hexGebouw: 'hexGebouw' in d ? (typeof d.hexGebouw === 'string' && d.hexGebouw.trim() ? d.hexGebouw.trim() : null) : undefined,
    rollOff: parseRollOff(d),
    wrath: 'wrath' in d ? parseWrath(d.wrath) : undefined,
    versterking: parseVersterking(d),
  };
}

/**
 * Het weer dat voor DEZE battle geldt, of null als er geen weer is.
 *
 * Twee bronnen, in deze volgorde: het TOP-LEVEL `weer`-veld (21-08-2026, één worp per Act voor het
 * hele eiland — de autoriteit), en anders het weer dat de campagne in de battle-sheet meebakte
 * (v3-sheets, 17-08). Die tweede blijft nodig voor battles/servers van vóór het losse veld; ontbreken
 * ze beide, dan is er geen weer en tonen we er niets over.
 */
export function weerVanBattle(battle: CampaignBattle | null | undefined): GameWeer | null {
  if (!battle) return null;
  if (battle.weer !== undefined) return battle.weer;
  const sheet = battle.scenario as Record<string, unknown> | null;
  return parseWeer(sheet?.weer);
}

/** Trim + upper-case de sync-code voor de wire (codes zijn hoofdletter-ongevoelig ingevoerd, net
 *  als OWC's eigen game-codes). */
export const cleanBattleCode = (code: string): string => (code || '').trim().toUpperCase();

// ---- RPC-aanroepen ------------------------------------------------------------------------------

/** Zoek een campagne-battle op via de sync-code (die de campagne genereert zodra beide legers
 *  gelockt zijn). Gooit 'ONBEKENDE_CODE' als er geen battle met die code is. De lijst-samenvattingen
 *  (`aanvLijst`/`verdLijst`) zijn alleen gevuld als beide kanten gelockt zijn. */
export async function battleByCode(code: string): Promise<CampaignBattle> {
  // De TESTBATTLE komt niet van de server maar uit localStorage. Hier onderscheppen en niet in het
  // scherm, zodat alles erachter — het battle-paneel, de objectives-teller, de veteranen-weergave,
  // de reporter — op dezelfde code draait als bij een echte battle. Een testpad met een eigen route
  // test niet wat je wilde testen (Joost, 30-08).
  if (isTestBattleCode(code)) {
    const nep = buildTestBattle();
    if (!nep) throw new Error('TESTBATTLE_ONVOLLEDIG');
    return nep;
  }
  // DE SCENARIO-TEST (22-10-2026, alleen testbuild): de sheet komt uit de URL-hash en leeft in
  // localStorage. Zelfde reden als hierboven: alles erachter draait op de echte code.
  if (isScenarioTestCode(code)) {
    const nep = buildScenarioTestBattle();
    if (!nep) throw new Error('SCENARIOTEST_ONVOLLEDIG');
    return nep;
  }
  // ACT 4-TAFEL (blok E, 24-11-2026): de tafelcode is de code van de EERSTE battle van de tafel, maar
  // `towc_battle_by_code` zou daar één tegen één van maken. Zit dit toestel aan die tafel, dan geven we
  // de tafel als één battle terug (Wardens = aanvaller, Unchained = verdediger), zodat de objectives,
  // de reminders, de Wrath en de officiele uitslag (tafelCap) op de hele tafel rekenen.
  const tafel = tafelBattleVoorCode(code);
  if (tafel) return tafel;
  const { data, error } = await supabase.rpc('towc_battle_by_code', { p_code: cleanBattleCode(code) });
  if (error) throw error;
  return parseBattle(data);
}

/** Zet (of haal) je eigen Start-/Eindigen-stempel op deze battle. De battle begint pas als BEIDE
 *  kanten 'start' gezet hebben; 'klaar' weigert server-side zolang er niet gestart is. Geeft de
 *  verse stand van beide kanten terug. */
export async function battleHandZet(
  code: string,
  kant: 'aanvaller' | 'verdediger',
  soort: 'start' | 'klaar' = 'start',
  aan = true,
): Promise<BattleHanden | undefined> {
  const { data, error } = await supabase.rpc('towc_battle_hand_zet', {
    p_code: cleanBattleCode(code), p_kant: kant, p_soort: soort, p_aan: aan,
  });
  if (error) throw error;
  return parseHanden(data);
}

/** De uitslag zoals OWC 'm terugmeldt aan de campagne. Winnaar + VP-keys zijn CAMPAGNE-speler-ids
 *  (niet host/guest). De campagne slaat dit op als VOORSTEL; de grensmaster keurt het pas daarna goed
 *  en boekt dan de beloningen — dat is niet OWC's zorg. */
export interface BattleResultaat {
  /** Campagne-speler-id van de winnaar, of null bij gelijkspel. */
  winnaar: string | null;
  /** VP per kant, gekeyd op campagne-speler-id. */
  vp: Record<string, number>;
  /** Per-unit verliezen/kills (vrije vorm — we sturen wat de tracker weet). */
  kills: unknown[];
  /** Vrije notities of null. */
  notities: string | null;
  /** 01-08: battle-quest gehaald, per kant. Battle-quests zijn TAFEL-feiten ("vang de standaard",
   *  "versla hun generaal") die de campagne-app nooit zelf kan zien, dus vinken de twee spelers ze
   *  hier samen af. De campagne-RPC roept per `true` towc_spel_quest_voltooi aan; false = geen actie. */
  questAanv?: boolean;
  questVerd?: boolean;
  /** 04-10-2026: het AANTAL bij een getrapte quest (Captured Colours, Calming of the Winds). Zonder
   *  dit veld rekent de server met 1, en dan weigerde hij Captured Colours (minstens 2) en betaalde
   *  hij Calming altijd de laagste trede. Alleen meegestuurd bij een quest met `tiers`. */
  questAanvAantal?: number;
  questVerdAantal?: number;
  /** ACT 5-DUEL (25-12-2026), zie lib/act5Duel.ts. `artefactControleur` moet AANWEZIG zijn als er een
   *  artefact op tafel ligt (null = niemand), en `raiders` noemt elke raider in het duel, ook met 0. */
  artefactControleur?: string | null;
  raiders?: Record<string, { beurten: number }>;
  /** Campagne-relevante per-unit feiten voor de MELDENDE speler z'n EIGEN leger — voedt de
   *  veteraan-XP + battle-scar-triggers van "De Grensvorsten". De campagne-RPC mag dit voorlopig
   *  negeren; het gaat mee in dezelfde jsonb-payload. Optioneel (oude clients sturen het niet). */
  veteraan?: {
    /** Campagne-unit-id (matcht towc_spel_unit.unit_id) — dezelfde sleutel als `VetUnit.unitId`,
     *  afgeleid via `campaignUnitId` (owbBuilder.ts) en gedragen door `ArmyUnit.campaignId`. */
    unitId: string;
    /** Unit-naam (custom-naam of type) — informatief voor de campagne/grensmaster. */
    naam?: string;
    /** Unit overleefde met ≥50% start-Unit-Strength én is niet vluchtend/removed bij einde spel. */
    overleefd_50: boolean;
    /** Aantal kills + trofeeën door deze unit (0 als niet bijgehouden). */
    kills: number;
    /** XP die niet uit overleven of kills komt. Vandaag één bron: de General van het leger dat
     *  WON krijgt +1 (Seasoned Commanders, p.25: "In addition, an army's General earns 1XP if
     *  their army won the game"). Apart veld en niet stiekem opgeteld bij `kills`, want dan zou de
     *  campagne een kill zien die niemand gemaakt heeft. */
    bonusXp?: number;
    /** Battle-scar-trigger: unit onder 25% start-US, of removed, of vluchtend bij einde spel. */
    scar_trigger: boolean;
    // ---- Toelichting bij de XP (04-09-2026) ----------------------------------------------------
    // Tot nu stuurde OWC alleen de KALE som mee: overleefd, hoeveel kills, wel/geen scar. De
    // campagne kon daardoor in het battle-rapport niet tonen WIE wat deed en WAAROM een unit XP
    // krijgt. Deze vijf velden zijn puur toelichting — de campagne rekent nog steeds met
    // overleefd_50/kills/bonusXp — en zijn allemaal optioneel, zodat een oudere OWC-client die ze
    // niet stuurt precies zo blijft werken als voorheen.
    /** Troop type van de unit zoals de rules-index hem kent ("Heavy Infantry", "War Machine", ...);
     *  null als onbekend. Verklaart waarom een unit geen XP verdient (alleen infanterie/cavalerie). */
    troopType?: string | null;
    /** Character (categorie characters)? Characters volgen Seasoned Commanders i.p.v. de unit-regel. */
    character?: boolean;
    /** Draagt de General-optie? De General van het winnende leger krijgt +1 bonus-XP. */
    general?: boolean;
    /** Per kill: in welke beurt, welke vijandelijke unit (campagne-unit-id van de vijand) en zijn
     *  naam. Alleen kills waarbij aan tafel een slachtoffer is aangewezen staan erin — een kale
     *  teller zonder gekozen doel levert geen regel, terwijl `kills` het aantal wél houdt. */
    killDetails?: { turn: number | null; unitId: string; naam: string | null }[];
    /** Leesbare opbouw van de XP, exact wat de reporter zelf toont ("+1 survived",
     *  "+1 destroyed Doomseeker", "+1 General, army won", "no XP — ..."). Eén bron: dit is dezelfde
     *  array die in OWC onder de unit staat, dus de campagne kan niet iets anders vertellen. */
    redenen?: string[];
    /** 03-09-2026: verliezen in WONDEN (de tracker telt Unit Strength = modellen x wonden per model),
     *  met de start-sterkte erbij, zodat de campagne "lost 4 of 4 wounds" kan zeggen i.p.v. "4 of 1". */
    verloren?: number;
    sterkte?: number;
    /** Van tafel (removed) of alle sterkte weg. */
    dood?: boolean;
    /** Vluchtend bij het einde. */
    gevlucht?: boolean;
  }[];
}

/** De zeven officiële uitkomsten (Tournament Points), altijd vanuit de AANVALLER gezien. */
export type ToernooiResultaat = 'CD' | 'RD' | 'MD' | 'D' | 'MV' | 'RV' | 'CV';

export const RESULTAAT_NAAM: Record<ToernooiResultaat, string> = {
  CD: 'Crushing Defeat', RD: 'Resounding Defeat', MD: 'Marginal Defeat', D: 'Draw',
  MV: 'Marginal Victory', RV: 'Resounding Victory', CV: 'Crushing Victory',
};
export const TP_VAN_RESULTAAT: Record<ToernooiResultaat, number> = {
  CD: 0, RD: 1, MD: 2, D: 3, MV: 4, RV: 5, CV: 6,
};
/** De uitkomst gespiegeld naar de andere kant (winnaar ↔ verliezer). */
export const SPIEGEL: Record<ToernooiResultaat, ToernooiResultaat> = {
  CV: 'CD', RV: 'RD', MV: 'MD', D: 'D', MD: 'MV', RD: 'RV', CD: 'CV',
};

/**
 * Vraag de SERVER om de officiële uitslag bij dit VP-verschil. Bewust géén eigen kopie van de
 * VP-tabel hier: die staat al in de campagne-DB (`towc_vp_resultaat`) én in de campagne-frontend.
 * Een derde kopie zou onvermijdelijk uit de pas gaan lopen.
 * `cap` = de punten-cap van de Act (bepaalt de legergrootte-kolom); komt mee met `battleByCode`.
 */
export async function officieleUitslag(
  vpAanvaller: number,
  vpVerdediger: number,
  cap: number,
): Promise<ToernooiResultaat | null> {
  // 23-10-2026: TERUGTREKKEN is uit de campagne (niemand deed het ooit). `p_terugtrokken` gaat dus
  // niet meer mee; de server had er een default null voor, dus dit werkt ook tegen een oudere DB.
  const { data, error } = await supabase.rpc('towc_vp_resultaat', {
    p_vp_aanv: Math.max(0, Math.round(vpAanvaller)),
    p_vp_verd: Math.max(0, Math.round(vpVerdediger)),
    p_cap: cap,
  });
  if (error || typeof data !== 'string') return null;
  return data as ToernooiResultaat;
}

/** Meld de uitslag van een campagne-battle terug (als voorstel). Gated op de sync-code. */
/** Eén trede van een getrapte quest, precies zoals `towc_quest_def.tiers` hem heeft: vanaf `min`
 *  (standaarden, Fated dispels) betaalt de quest `fame` en `goud`. `vp` is de officiële VP-waarde. */
export interface QuestTrede {
  min: number;
  fame: number;
  goud: number;
  vp: number | null;
}

/** De actieve BATTLE-quest van één kant, met de tekst uit de campagne-catalogus. */
export interface BattleQuest {
  speler: string;
  questId: string;
  naam: string;
  opdracht: string;
  fame: number;
  goud: number;
  /** Getrapte quest (04-10-2026): de tredes, oplopend op `min`. null = een gewone quest (vinkje).
   *  Een oudere server stuurt ze niet mee; dan blijft het een vinkje. */
  tiers: QuestTrede[] | null;
}

/** De trede die bij `aantal` hoort (de hoogste die gehaald is), of null als zelfs de laagste niet. */
export function questTrede(q: BattleQuest, aantal: number): QuestTrede | null {
  if (!q.tiers) return null;
  let beste: QuestTrede | null = null;
  for (const t of q.tiers) if (t.min <= aantal) beste = t;
  return beste;
}

function parseTiers(v: unknown): QuestTrede[] | null {
  const lijst = arr(v)
    .map((raw) => {
      const t = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return { min: num(t.min, NaN), fame: num(t.fame), goud: num(t.goud), vp: typeof t.vp === 'number' ? t.vp : null };
    })
    .filter((t) => Number.isFinite(t.min))
    .sort((a, b) => a.min - b.min);
  return lijst.length ? lijst : null;
}

/** Beide kanten hun openstaande battle-quest voor deze Act (null = geen, of een realm-quest die
 *  server-side geverifieerd wordt en dus niet aan tafel afgevinkt hoort te worden). */
export interface BattleQuests {
  aanvaller: BattleQuest | null;
  verdediger: BattleQuest | null;
}

function parseQuest(v: unknown): BattleQuest | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  if (typeof d.questId !== 'string' || !d.questId) return null;
  return {
    speler: str(d.speler),
    questId: d.questId,
    naam: str(d.naam, d.questId),
    opdracht: str(d.opdracht),
    fame: num(d.fame),
    goud: num(d.goud),
    tiers: parseTiers(d.tiers),
  };
}

/** Haal de battle-quests van beide kanten op. Onbekende code / geen campagne-battle → beide null. */
export async function battleQuests(code: string): Promise<BattleQuests> {
  const { data, error } = await supabase.rpc('towc_battle_quests', { p_code: cleanBattleCode(code) });
  if (error) throw error;
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (d.ok !== true) return { aanvaller: null, verdediger: null };
  return { aanvaller: parseQuest(d.aanvaller), verdediger: parseQuest(d.verdediger) };
}

/** De twee goedkeuringen van een battle-rapport, zoals ze op de gedeelde tracker staan. */
export interface RapportAkkoord {
  sig: string;
  host?: boolean;
  guest?: boolean;
}

/**
 * Zet MIJN goedkeuring op het rapport, botsvrij.
 *
 * Waarom niet gewoon via setTracker: die schrijft de HELE tracker en de laatste schrijver wint. Een
 * client die even weg was, schreef zo de goedkeuring van de ander eroverheen -- precies wat Joost en
 * Ferry op 11-09-2026 overkwam. De RPC raakt alleen `tracker->report` aan, leest de huidige stand in
 * dezelfde transactie en houdt de goedkeuring van de ander vast zolang die op DEZELFDE cijfers sloeg.
 *
 * Geeft de nieuwe stand terug, of null als de server niets zinnigs teruggaf (dan blijft het scherm
 * staan op wat de realtime-sync straks binnenhaalt).
 */
export async function setReportApproval(
  code: string,
  sig: string,
  seat: 'host' | 'guest',
  akkoord: boolean,
): Promise<RapportAkkoord | null> {
  const { data, error } = await supabase.rpc('tow_game_report_akkoord', {
    p_code: cleanBattleCode(code),
    p_sig: sig,
    p_seat: seat,
    p_akkoord: akkoord,
  });
  if (error) throw error;
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (d.ok === false) throw new Error(str(d.fout, 'RAPPORT_AKKOORD_FOUT'));
  const r = d.report as Record<string, unknown> | undefined;
  if (!r || typeof r.sig !== 'string') return null;
  return { sig: r.sig, host: r.host === true || undefined, guest: r.guest === true || undefined };
}

// ---- Wat de campagne van het rapport maakte (04-10-2026) ----------------------------------------
// Tot nu toe gaf towc_battle_resultaat alleen {ok, verwerkt} terug en toonde de Companion de Fame zelf:
// de kale Tournament-Points-trede ("Fame 4-2"). Maar de campagne telt er de Balancing Modifier, de
// Council-modifier, geverfd (+1), de verdedigingsbonus en meer bij, en bij een challenge is het iets
// heel anders (+1 alleen bij een Crushing). En een geweigerde quest werd stil weggevangen. Nu geeft de
// server het echte Fame-blok terug (`resultaat.fame`, vastgelegd sinds 29-09) en per quest de uitkomst.

/** De Fame zoals de campagne hem boekte, per kant, met de onderdelen. Bij een challenge zijn alleen
 *  `aanv`/`verd` gevuld (`challenge: true`). */
export interface FameBlok {
  challenge: boolean;
  aanv: number;
  verd: number;
  modAanv: number;
  modVerd: number;
  councilAanv: number;
  councilVerd: number;
  geverfdAanv: boolean;
  geverfdVerd: boolean;
  verdedigingsBonus: boolean;
  proxy: number;
  highwayman: number;
}

/** Wat er van één gemelde battle-quest werd. `fout` is de reden van de server bij een weigering. */
export interface QuestUitkomst {
  kant: 'aanvaller' | 'verdediger';
  questId: string | null;
  naam: string | null;
  ok: boolean;
  fout: string | null;
  aantal: number;
  min: number | null;
  fame: number | null;
  goud: number | null;
}

/** Wat de campagne van het rapport maakte. Bij een oudere server (zonder deze velden) zijn `fame`
 *  null en `quests` leeg, en tonen we niets wat we niet weten. */
export interface RapportUitkomst {
  verwerkt: boolean;
  type: string | null;
  res: ToernooiResultaat | null;
  fame: FameBlok | null;
  quests: QuestUitkomst[];
  /** De zin van de campagne over deze uitslag (25-12-2026); alleen een duel toont hem. */
  gevolg?: string | null;
}

const RESULTATEN: ToernooiResultaat[] = ['CD', 'RD', 'MD', 'D', 'MV', 'RV', 'CV'];

function parseFame(v: unknown): FameBlok | null {
  if (!v || typeof v !== 'object') return null;
  const f = v as Record<string, unknown>;
  if (typeof f.aanv !== 'number' || typeof f.verd !== 'number') return null;
  return {
    challenge: f.challenge === true,
    aanv: f.aanv, verd: f.verd,
    modAanv: num(f.modAanv), modVerd: num(f.modVerd),
    councilAanv: num(f.councilAanv), councilVerd: num(f.councilVerd),
    geverfdAanv: f.geverfdAanv === true, geverfdVerd: f.geverfdVerd === true,
    verdedigingsBonus: f.verdedigingsBonus === true,
    proxy: num(f.proxy), highwayman: num(f.highwayman),
  };
}

function parseQuestUitkomst(v: unknown): QuestUitkomst | null {
  if (!v || typeof v !== 'object') return null;
  const q = v as Record<string, unknown>;
  if (q.kant !== 'aanvaller' && q.kant !== 'verdediger') return null;
  return {
    kant: q.kant,
    questId: typeof q.questId === 'string' ? q.questId : null,
    naam: typeof q.naam === 'string' ? q.naam : null,
    ok: q.ok === true,
    fout: typeof q.fout === 'string' ? q.fout : null,
    aantal: num(q.aantal, 1),
    min: typeof q.min === 'number' ? q.min : null,
    fame: typeof q.fame === 'number' ? q.fame : null,
    goud: typeof q.goud === 'number' ? q.goud : null,
  };
}

/** Eén Engelse zin over een quest die de campagne NIET voltooide. */
export function questFoutTekst(q: QuestUitkomst): string {
  const wie = q.naam ? ` (${q.naam})` : '';
  if (q.fout === 'GEEN_ACTIEVE_QUEST') return `Quest not completed${wie}: the campaign found no open quest for this Act.`;
  if (q.min !== null && q.aantal < q.min) {
    return `Quest not completed${wie}: needs at least ${q.min} (you reported ${q.aantal}).`;
  }
  return `Quest not completed${wie}: the campaign refused it${q.fout ? ` (${q.fout})` : ''}.`;
}

/** De opbouw van de Fame van één kant ("TP 5 · Council +1 · painted +1 · defender +1"). De server
 *  klemt trede + modifiers op minimaal 0, dus de delen tellen niet altijd exact op tot het totaal. */
export function fameOpbouw(f: FameBlok, kant: 'aanv' | 'verd', res: ToernooiResultaat | null, type: string | null = null): string {
  // CALL TO ARMS (23-10-2026): de Champion speelt onder challenge-regels, de oproeper niet. Het getal
  // komt van de server; dit is alleen het waarom.
  if (type === 'call' && kant === 'verd') return f[kant] > 0 ? 'Champion, Crushing Victory' : 'Champion: Fame only on a Crushing Victory';
  if (f.challenge) return f[kant] > 0 ? 'Crushing Victory in a challenge' : 'a challenge pays Fame only on a Crushing Victory';
  const teken = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  const delen: string[] = [];
  if (res) delen.push(`TP ${TP_VAN_RESULTAAT[kant === 'aanv' ? res : SPIEGEL[res]]}`);
  const mod = kant === 'aanv' ? f.modAanv : f.modVerd;
  if (mod) delen.push(`Balancing Modifier ${teken(mod)}`);
  const council = kant === 'aanv' ? f.councilAanv : f.councilVerd;
  if (council) delen.push(`Council ${teken(council)}`);
  if (kant === 'aanv' ? f.geverfdAanv : f.geverfdVerd) delen.push('painted +1');
  // 25-10-2026 (Joost): claim-battle zonder aanvaller/verdediger -- geen verdedigersbonus.
  if (kant === 'verd' && f.verdedigingsBonus && type !== 'claim') delen.push('defender +1');
  if (kant === 'verd' && f.proxy) delen.push(`stand-in +${f.proxy}`);
  return delen.join(' · ');
}

export async function reportBattleResult(code: string, resultaat: BattleResultaat): Promise<RapportUitkomst> {
  const { data, error } = await supabase.rpc('towc_battle_resultaat', {
    p_code: cleanBattleCode(code),
    p_resultaat: resultaat,
  });
  if (error) throw error;
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  // De RPC hoeft geen {ok:true} terug te geven, maar als hij een fout-veld zet, respecteer dat.
  if (d.ok === false) throw new Error(str(d.fout, 'CAMPAGNE_BATTLE_FOUT'));
  const res = typeof d.res === 'string' && (RESULTATEN as string[]).includes(d.res) ? (d.res as ToernooiResultaat) : null;
  return {
    verwerkt: d.verwerkt === true,
    type: typeof d.type === 'string' ? d.type : null,
    res,
    fame: parseFame(d.fame),
    quests: arr(d.quests).map(parseQuestUitkomst).filter((q): q is QuestUitkomst => !!q),
    gevolg: typeof d.gevolg === 'string' && d.gevolg.trim() ? d.gevolg.trim() : null,
  };
}

// ── ACT 5-DUEL (25-12-2026): twee leesvragen aan de campagne ──────────────────────────────────────

/** Is deze general een raider? `towc_battle_by_code` zegt dat (nog) niet. null = niet te achterhalen. */
export async function raiderStand(speler: string): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.rpc('towc_raider_stand', { p_speler: speler });
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    return error || d.ok !== true || typeof d.rol !== 'string' ? null : d.rol === 'raider';
  } catch {
    return null;
  }
}

/** Wat de campagne van een duel boekte. `towc_battle_resultaat` geeft alleen de Fame en een zin terug; goud,
 *  items, artefact en rite staan in het rapport dat de ledger toont. null = (nog) niet geboekt of onleesbaar. */
export async function haalDuelBoeking(code: string, fase: number): Promise<{ boeking: DuelBoeking; gevolg: string | null } | null> {
  const { data, error } = await supabase.rpc('towc_battle_ledger', { p_fase: fase });
  if (error) throw error;
  const rij = arr((data as Record<string, unknown> | null)?.battles)
    .map((b) => (b && typeof b === 'object' ? b : {}) as Record<string, unknown>)
    .find((b) => str(b.code).toUpperCase() === cleanBattleCode(code));
  const boeking = leesBoeking(rij?.resultaat);
  return boeking ? { boeking, gevolg: typeof rij?.gevolg === 'string' ? rij.gevolg : null } : null;
}

/** Samenvatting van één speelklare campagne-battle (beide legers gelockt → code aanwezig). Voor de
 *  OWC-ingang: zo hoef je geen deep-link/code te plakken — je klaarstaande battles verschijnen vanzelf. */
export interface CampaignBattleSummary {
  id: number;
  code: string;
  status: string;
  scenarioNaam: string | null;
  aanvaller: BattleSide;
  verdediger: BattleSide;
}

/** Haal de speelklare campagne-battles van een speler op (via z'n campagne-speler-id uit de koppeling).
 *  Alleen battles waar beide legers gelockt zijn (er is een code) en die nog niet beslecht zijn. */
export async function myCampaignBattles(speler: string): Promise<CampaignBattleSummary[]> {
  const { data, error } = await supabase.rpc('towc_battles_voor_speler', { p_speler: speler });
  if (error) throw error;
  return arr(data).map((raw) => {
    const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
      id: num(d.id),
      code: str(d.code),
      status: str(d.status),
      scenarioNaam: typeof d.scenarioNaam === 'string' ? d.scenarioNaam : null,
      aanvaller: parseSide(d.aanvaller),
      verdediger: parseSide(d.verdediger),
    };
  });
}

// ---- Veteraan-ability labels (geport uit "De Grensvorsten") --------------------------------------
// De campagne (site/src/pages/Spel.tsx, ~r46-60) mapt de engine-ability-`t` op de officiële TOW-naam
// + effect-tekst. We porten diezelfde tekst hier zodat OWC's veteraan-chips exact tonen wat De
// Grensvorsten toont. Onbekende types vallen terug op het ruwe `t` (label) / leeg (effect).
export const ABILITY_LABEL: Record<string, string> = {
  grizzled: 'Grizzled Veteran',
  experienced: 'Experienced Warriors',
  weapon_master: 'Weapon Master',
  fighting_formation: 'Fighting Formation',
  spoils: 'The Spoils of War',
};
export const ABILITY_EFFECT: Record<string, string> = {
  grizzled: '+1 Leadership (to a max of 10).',
  experienced: 'Once per game, re-roll To Hit rolls of a natural 1. Rolled again → a second re-roll.',
  weapon_master: '+1 Weapon Skill or Ballistic Skill, your choice (max 10).',
  fighting_formation: '+1 to the maximum rank bonus (max +4).',
  spoils: '+1 Armour Piercing on one weapon (max −5).',
};
/** Leesbaar ability-label ('weapon_master' → 'Weapon Master'); valt terug op het ruwe type. */
export const abilityLabel = (t: string): string => ABILITY_LABEL[t] ?? t;
/** Effect-tekst van een ability-type (leeg bij onbekend) — geschikt als tooltip/title. */
export const abilityEffect = (t: string): string => ABILITY_EFFECT[t] ?? '';
/** Scar-badge-tekst: 1 → 'scar', N → 'N scars' (zelfde bewoording als De Grensvorsten). */
export const scarLabel = (n: number): string => (n === 1 ? 'scar' : `${n} scars`);

// ---- De chronicler (towc_kroniek) ---------------------------------------------------------------
// Elk leger neemt zijn eigen kroniekschrijver mee naar Celedon. Die schrijft op drie momenten: vóór
// het uitvaren (campagne-app), elke Act in de You-hub (campagne-app), en hier — na een battle, bij
// het invullen van de uitslag.
//
// Het stuk is PERSOONLIJK: het hangt aan de ingelogde speler, niet aan de battle. Beide kanten
// kunnen dus hun eigen verslag van hetzelfde gevecht schrijven. Dat staat los van het gedeelde
// "Notes"-veld in de uitslag, dat de campagne-app bij de battle zelf bewaart.
//
// De server leest auth.uid() en zoekt het speler-id op (eerst de voorbereiding, dan het speler-slot),
// dus we hoeven hier geen id mee te sturen. Eén stuk per battle — opnieuw opslaan werkt bij, lege
// tekst trekt het in.

export interface KroniekStuk {
  id: number;
  soort: 'voorbereiding' | 'act' | 'battle';
  fase: number | null;
  battle: number | null;
  tekst: string;
  bijgewerkt: string;
}

/** Alles wat deze speler al schreef. Leeg bij niet-ingelogd of geen verbinding. */
export async function kroniekMijn(): Promise<KroniekStuk[]> {
  const { data, error } = await supabase.rpc('towc_kroniek_mijn');
  if (error || !data) return [];
  return data as KroniekStuk[];
}

// ---- Battle-foto's (24-08-2026) -------------------------------------------------------------------
// Max 3 foto's per uploader per battle -- "de beste, meest karakteristieke of epische momenten" --
// als voer voor de chronicles. De beelden staan op de publieke bucket `towc-fotos`; de koppeling
// battle<->foto zit achter dezelfde code-gated RPC's als de rest van de battle-brug.

export interface BattleFoto { speler: string; url: string }

function parseFotos(data: unknown): BattleFoto[] {
  const d = data as { fotos?: unknown } | null;
  return arr(d?.fotos)
    .map((f) => { const o = (f ?? {}) as Record<string, unknown>; return { speler: str(o.speler), url: str(o.url) }; })
    .filter((f) => f.url !== '');
}

/** Alle foto's die al aan deze battle hangen (beide kanten). */
export async function battleFotos(code: string): Promise<BattleFoto[]> {
  const { data, error } = await supabase.rpc('towc_battle_fotos_van', { p_code: cleanBattleCode(code) });
  if (error) throw new Error(error.message);
  return parseFotos(data);
}

/** Vervang MIJN foto-set op deze battle (max 3). Geeft de volledige lijst van de battle terug. */
export async function battleFotosZet(code: string, speler: string, urls: string[]): Promise<BattleFoto[]> {
  const { data, error } = await supabase.rpc('towc_battle_fotos_zet', {
    p_code: cleanBattleCode(code), p_speler: speler, p_urls: urls,
  });
  if (error) throw new Error(error.message);
  return parseFotos(data);
}

/** Telefoonfoto (3-8 MB) -> webp van max 1600 px (~200-500 kB). De bucket weigert >6 MB en de
 *  Battle Log laadt straks een hele Act aan foto's tegelijk, dus verkleinen is geen luxe. */
async function verkleinFoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const f = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * f));
  canvas.height = Math.max(1, Math.round(bmp.height * f));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read the photo.');
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.82));
  // Geen webp-encoder (oudere Safari): dan jpeg -- de bucket accepteert beide.
  if (blob) return blob;
  const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  if (!jpeg) throw new Error('Could not encode the photo.');
  return jpeg;
}

/** Upload een foto naar de bucket en geef de publieke URL terug. Unieke bestandsnaam -- nooit een
 *  beeld over dezelfde URL heen vervangen (de cache-les van de kaart-overlays). */
export async function battleFotoUpload(battleId: number, speler: string, file: File): Promise<string> {
  const blob = await verkleinFoto(file);
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'webp';
  const pad = `battle-${battleId}/${speler}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const { error } = await supabase.storage.from('towc-fotos')
    .upload(pad, blob, { contentType: blob.type, cacheControl: '31536000' });
  if (error) throw new Error(error.message);
  return supabase.storage.from('towc-fotos').getPublicUrl(pad).data.publicUrl;
}

/** Best-effort: het bestand van een verwijderde foto ook van de bucket halen. Mislukt dit stil, dan
 *  blijft er hooguit een wees-bestand staan -- de battle-koppeling is dan al weg. */
export async function battleFotoWis(url: string): Promise<void> {
  const i = url.indexOf('/towc-fotos/');
  if (i < 0) return;
  try { await supabase.storage.from('towc-fotos').remove([url.slice(i + '/towc-fotos/'.length)]); } catch { /* wees-bestand */ }
}

/** Schrijf of werk het kroniekstuk van één battle bij. Lege tekst wist het. */
export async function kroniekBattleZet(tekst: string, fase: number | null, battle: number): Promise<void> {
  const { data, error } = await supabase.rpc('towc_kroniek_zet', {
    p_soort: 'battle', p_tekst: tekst, p_fase: fase, p_battle: battle,
  });
  if (error) throw new Error(error.message);
  const d = data as { ok?: boolean; fout?: string } | null;
  if (d && d.ok === false) throw new Error(d.fout ?? 'KRONIEK_MISLUKT');
}
