/**
 * HET DUEL VAN ACT 5 (25-12-2026): de pure helft: herkennen, vragen, melden en teruglezen.
 *
 * Act 5 is acht keer 1 tegen 1 in de stad: vier op The Square (scenario 'act5-the-square') en vier op een
 * plek met een vast scenario (Plunder, The Forge, Breakthrough, Strategic Locations). Een duel is een
 * gewone 1-tegen-1-campagnebattle (type 'calling', geen teamtafel); het loopt door de gewone briefing, het
 * gewone potje en het gewone rapport. Dit bestand draagt alleen wat er in een duel BIJ komt:
 *   - welke alliantie aanvalt en verdedigt (beide kan: niets neemt aan dat de Wardens aanvallen),
 *   - twee extra velden in het rapport: `artefactControleur` en `raiders`,
 *   - de foutcodes van `towc_act5_duel_uitslag` in spelerstaal,
 *   - wat de campagne boekte (`resultaat.tafel`), leesbaar gemaakt.
 *
 * Server: supabase/migrations/20261225e_act5_battles.sql en 20261225g_act5_uitslag.sql (campagne-repo).
 * Zonder import van React of Supabase, zodat scripts/tests/act5-duel.test.cjs dit bestand los kan draaien.
 */

export type Alliantie = 'stoppen' | 'bevrijden';
export const ALLIANTIE_NAAM: Record<Alliantie, string> = { stoppen: 'Wardens', bevrijden: 'Unchained' };

export const SQUARE_SCENARIO = 'act5-the-square';
export const POST_ARTEFACT = 'ks-artefact';

/** Soldij van een raider in een duel, gelijk aan towc_act5_beloning() op de server. */
export const RAIDER_GOUD = 12;
export const RAIDER_PER_BEURT = 2;
export const RAIDER_MAX_BEURTEN = 5;
export const raiderGoud = (beurten: number): number =>
  RAIDER_GOUD + RAIDER_PER_BEURT * Math.min(RAIDER_MAX_BEURTEN, Math.max(0, Math.floor(beurten)));

/**
 * WAT TELT OP DEZE PLEK ALS OBJECTIVE VOOR DE RAIDER? (akkoord Joost 26-12-2026) Dezelfde tabel staat in de
 * campagnesite (site/src/data/duel.ts). De tekst verschijnt onder de raider-vraag, in het potje en in het
 * rapport. The Phoenix Gate heeft sinds 27-12-2026 een eigen marker: supplies.
 */
export const RAIDER_OBJECTIVE: Record<string, string> = {
  'act5-the-square': 'the square',
  'ad-loot-cart': 'one of the two storage buildings',
  'ad-special-feature': 'the Forge',
  'ad-breakthrough': 'the supplies',
  'ad-strategic': 'one of the three markers',
};

/** Wanneer heeft de raider hem in handen? (Joost 27-12-2026) Zelfde tekst als site/src/data/duel.ts. */
export const raiderControle = (scenario: string): string =>
  scenario === 'act5-the-square'
    ? 'You control it with the most Unit Strength on the square.'
    : scenario === 'ad-breakthrough'
      ? 'You control them like any objective marker: the closest Core unit with Unit Strength 10+ within 6″ that is not fleeing; at equal distance, the higher Unit Strength.'
      : 'You control it with the closest unit within 6″ that is not fleeing; at equal distance, the higher Unit Strength.';

export const VERBORGEN_TEKST = 'Hidden until the War phase.';

// ── Lezen ───────────────────────────────────────────────────────────────────────────────────────

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const alliantie = (v: unknown): Alliantie | null => (v === 'stoppen' || v === 'bevrijden' ? v : null);

export interface DuelArtefact {
  id: string;
  naam: string;
  /** Campagne-id van wie het nu draagt, of null (het ligt op de shrine). */
  houder: string | null;
  opShrine: boolean;
  aura: number;
}

export interface Duel {
  scenario: string;
  /** Een van de vier duels op een plein? */
  plein: boolean;
  plekNaam: string;
  district: string;
  aanvKant: Alliantie | null;
  verdKant: Alliantie | null;
  artefact: DuelArtefact | null;
}

/** Wat dit bestand van een battle nodig heeft (CampaignBattle past erop). */
export interface DuelBattle {
  type: string;
  fase?: number;
  scenario: Record<string, unknown> | null;
  beideGelockt?: boolean;
  warFase?: boolean;
  perks?: unknown;
  aanvaller: { id: string; naam: string; raider?: boolean };
  verdediger: { id: string; naam: string; raider?: boolean };
}

/** Het duel achter een battle, of null als het er geen is (elke andere battle: Act 1-4, vrij potje, claim ...). */
export function duelVan(battle: DuelBattle | null | undefined): Duel | null {
  if (!battle || battle.type !== 'calling') return null;
  const sheet = obj(battle.scenario);
  const a5 = obj(sheet.act5);
  if (!Object.keys(a5).length && battle.fase !== 5) return null;
  const a4 = obj(sheet.act4);
  const art = obj(a4.artefact);
  const marker = obj((Array.isArray(obj(sheet.secLayout).artefacten) ? (obj(sheet.secLayout).artefacten as unknown[]) : [])[0]);
  const scenario = str(sheet.scenario);
  return {
    scenario,
    plein: scenario === SQUARE_SCENARIO || a5.soort === 'plein',
    plekNaam: str(a5.plekNaam) || str(sheet.scenarioNaam),
    district: str(a4.districtNaam),
    aanvKant: alliantie(a5.aanvKant),
    verdKant: alliantie(a5.verdKant),
    artefact: str(art.id) || str(art.naam)
      ? { id: str(art.id), naam: str(art.naam) || str(art.id), houder: str(art.houder) || null, opShrine: art.opShrine === true, aura: num(marker.aura) ?? 9 }
      : null,
  };
}

/** Mist het leger van een kant omdat de campagne het nog verbergt (Act 5, tot de War phase)? */
export const legerVerborgen = (battle: DuelBattle, lijst: unknown): boolean =>
  !!duelVan(battle) && !lijst && battle.warFase === false;

/** Beide legers staan vast, maar perks en items nog niet: die toont de server pas als beide generals ze
 *  bevestigd hebben. */
export const keuzesVerborgen = (battle: DuelBattle): boolean =>
  !!duelVan(battle) && battle.beideGelockt === true && !battle.perks;

// ── De antwoorden op de tracker ─────────────────────────────────────────────────────────────────

/** `tracker.duel`: de antwoorden die alleen een duel vraagt. Gedeeld, dus beide telefoons zien ze. */
export interface DuelStand {
  /** Wie controleert het artefact aan het eind: een campagne-id, null = niemand, afwezig = nog niet beantwoord. */
  artefact?: string | null;
  /** Per raider: in hoeveel eigen beurten er een objective in handen was. */
  raiders?: Record<string, number>;
  /** Met de hand gezegd wie raider is, voor als de campagne het niet liet weten. */
  rol?: Record<string, boolean>;
  /** De campagne weigerde een rapport zonder deze gegevens (of zei juist dat er geen artefact ligt). */
  vraagRol?: boolean;
  vraagArtefact?: boolean;
  geenArtefact?: boolean;
  /** Het rapport is geboekt; ook de andere telefoon toont dan wat de campagne boekte. */
  geboekt?: boolean;
}

type Posten = Record<string, number | undefined> | undefined;
export interface TrackerDeel {
  bonus?: { host?: { scenario?: Posten }; guest?: { scenario?: Posten } };
  duel?: DuelStand;
}

/** Moet er een controleur gemeld worden? */
export const artefactVraag = (duel: Duel, stand: DuelStand | undefined): boolean =>
  !stand?.geenArtefact && (!!duel.artefact || stand?.vraagArtefact === true);

/**
 * Wie controleert het artefact? De scenario-post `ks-artefact` (200 VP) is leidend, want die telt in de VP:
 * staat hij bij de aanvaller of de verdediger, dan is dat de controleur. Staat hij nergens, dan is alleen een
 * uitgesproken "Nobody" een antwoord. undefined = nog niet beantwoord.
 * `metPost` = de sheet kent die post. Zonder post geldt het losse antwoord.
 */
export function controleurVan(battle: DuelBattle, tracker: TrackerDeel, metPost: boolean): string | null | undefined {
  const los = tracker.duel?.artefact;
  if (!metPost) return los;
  if ((tracker.bonus?.host?.scenario?.[POST_ARTEFACT] ?? 0) > 0) return battle.aanvaller.id;
  if ((tracker.bonus?.guest?.scenario?.[POST_ARTEFACT] ?? 0) > 0) return battle.verdediger.id;
  return los === null ? null : undefined;
}

/** De tracker met dit antwoord erin; de 200 VP gaan mee naar die kant (en weg bij de ander). */
export function metControleur<T extends TrackerDeel>(battle: DuelBattle, tracker: T, wie: string | null, metPost: boolean): T {
  const uit: T = { ...tracker, duel: { ...(tracker.duel ?? {}), artefact: wie } };
  if (!metPost) return uit;
  const kant = (seat: 'host' | 'guest', id: string) => ({
    ...(tracker.bonus?.[seat] ?? {}),
    scenario: { ...(tracker.bonus?.[seat]?.scenario ?? {}), [POST_ARTEFACT]: wie === id ? 1 : 0 },
  });
  uit.bonus = { ...(tracker.bonus ?? {}), host: kant('host', battle.aanvaller.id), guest: kant('guest', battle.verdediger.id) };
  return uit;
}

/** Per general: raider (true), settler (false) of onbekend (null). `opgehaald` is wat de campagne zei. */
export function raiderRollen(battle: DuelBattle, opgehaald: Record<string, boolean | null>, stand: DuelStand | undefined): Record<string, boolean | null> {
  const uit: Record<string, boolean | null> = {};
  for (const s of [battle.aanvaller, battle.verdediger]) {
    const zelf = stand?.rol?.[s.id];
    const server = s.raider ?? opgehaald[s.id] ?? null;
    uit[s.id] = typeof zelf === 'boolean' ? zelf : stand?.vraagRol ? null : server;
  }
  return uit;
}

export interface DuelRapport { artefactControleur?: string | null; raiders: Record<string, { beurten: number }> }

/** Wat het rapport van een duel extra meestuurt, en wat er nog ontbreekt. Zonder `ontbreekt` mag het weg. */
export function duelRapport(
  battle: DuelBattle, duel: Duel, tracker: TrackerDeel, rollen: Record<string, boolean | null>, metPost: boolean,
): { extra: DuelRapport; ontbreekt: string[] } {
  const ontbreekt: string[] = [];
  const extra: DuelRapport = { raiders: {} };
  if (artefactVraag(duel, tracker.duel)) {
    const wie = controleurVan(battle, tracker, metPost);
    if (wie === undefined) ontbreekt.push('who controls the artefact at the end');
    else extra.artefactControleur = wie;
  }
  for (const s of [battle.aanvaller, battle.verdediger]) {
    const rol = rollen[s.id];
    if (rol === null) { ontbreekt.push(`whether ${s.naam || 'this general'} is a raider`); continue; }
    if (!rol) continue;
    const n = tracker.duel?.raiders?.[s.id];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) ontbreekt.push(`the turns of ${s.naam || 'the raider'} with an objective`);
    else extra.raiders[s.id] = { beurten: n };
  }
  return { extra, ontbreekt };
}

// ── Foutcodes ───────────────────────────────────────────────────────────────────────────────────

const FOUTEN: Record<string, string> = {
  ARTEFACT_MELDING: 'There is an artefact on this table. Say below who controls it at the end of the battle, or choose Nobody, then report again.',
  RAIDER_MELDING: 'The campaign needs the turns of every raider in this duel, also when it is 0. Fill them in below, then report again.',
  ONGELDIGE_RAIDER: 'The campaign does not know this general as a raider. Correct below who is a raider, then report again.',
  ONGELDIGE_CONTROLEUR: 'Only one of the two generals in this duel can control the artefact. Choose again below, then report again.',
  GEEN_ARTEFACT: 'The campaign has no artefact on this table. The question is gone; check the Victory Points and report again.',
  GEEN_RAPPORTEUR: 'The campaign has no reporter for this duel, so it cannot be recorded. Ask the campaign master.',
  AL_VERWERKT: 'This duel is already recorded in the campaign.',
  GEEN_KANTEN: 'The campaign cannot tell which alliance each general fights for, so nothing is recorded. Ask the campaign master.',
  GEEN_DUEL: 'The campaign does not know this battle as an Act 5 duel, so nothing is recorded. Ask the campaign master.',
};

/** De foutcode van een duel in een melding, of null. */
export const duelFoutCode = (msg: string): string | null =>
  Object.keys(FOUTEN).find((c) => new RegExp(`\\b${c}\\b`).test(msg)) ?? null;
export const duelFoutTekst = (msg: string): string | null => {
  const c = duelFoutCode(msg);
  return c ? FOUTEN[c] : null;
};

/** Wat een weigering aan de vragen verandert, zodat je het meteen kunt herstellen. null = niets. */
export function standNaFout(code: string | null, stand: DuelStand | undefined): DuelStand | null {
  const s = stand ?? {};
  if (code === 'ARTEFACT_MELDING') return { ...s, vraagArtefact: true, geenArtefact: undefined };
  if (code === 'GEEN_ARTEFACT') return { ...s, geenArtefact: true, vraagArtefact: undefined, artefact: undefined };
  if (code === 'RAIDER_MELDING' || code === 'ONGELDIGE_RAIDER') return { ...s, vraagRol: true, rol: undefined };
  return null;
}

// ── Wat de campagne boekte ──────────────────────────────────────────────────────────────────────

export interface DuelGeneral {
  fame: number | null;
  goud: number | null;
  itemKeuze: boolean;
  items: string[];
  raider: boolean;
  beurten: number | null;
}
export interface DuelBoeking {
  ritueel: number;
  ritueelKant: Alliantie | null;
  artefactNaar: string | null;
  controleur: string | null;
  generals: Record<string, DuelGeneral>;
}

/** `towc_spel_battle.resultaat` van een geboekt duel. null = nog niet geboekt, of geen duel. */
export function leesBoeking(resultaat: unknown): DuelBoeking | null {
  const t = obj(obj(resultaat).tafel);
  if (t.duel !== true) return null;
  const generals: Record<string, DuelGeneral> = {};
  for (const [id, raw] of Object.entries(obj(t.boeking))) {
    const g = obj(raw);
    generals[id] = {
      fame: num(g.fame), goud: num(g.goud), itemKeuze: g.itemKeuze === true,
      items: (Array.isArray(g.items) ? g.items : []).filter((x): x is string => typeof x === 'string' && !!x),
      raider: g.raider === true, beurten: num(g.beurten),
    };
  }
  return {
    ritueel: num(t.ritueel) ?? 0, ritueelKant: alliantie(t.ritueelKant),
    artefactNaar: str(t.artefactNaar) || null, controleur: str(t.controleur) || null, generals,
  };
}

const metThe = (naam: string): string => naam.replace(/^The /, 'the ');

/** De boeking als zinnen voor het eindscherm. `gevolg` is de tekst van de campagne zelf. */
export function boekingZinnen(battle: DuelBattle, duel: Duel, b: DuelBoeking, gevolg: string | null): {
  rite: string | null; district: string; artefact: string | null; generals: { id: string; naam: string; regels: string[] }[];
} {
  const naamVan = (id: string | null): string =>
    (id === battle.aanvaller.id ? battle.aanvaller.naam : id === battle.verdediger.id ? battle.verdediger.naam : id) || 'the holder';
  // Het district wisselt in Act 5 nooit van alliantie. Wie het houdt weet alleen de campagne.
  const houdt = /The (Wardens|Unchained) keep ([^.]+)\./.exec(gevolg ?? '');
  const a = duel.artefact;
  let artefact: string | null = null;
  if (a) {
    artefact = b.artefactNaar
      ? `${naamVan(b.artefactNaar)} ${b.artefactNaar === a.houder ? 'keeps' : 'takes'} ${metThe(a.naam)}.`
      : `${a.naam} stays in ${metThe(duel.district || 'the district')}.`;
    if (b.controleur && b.controleur !== b.artefactNaar) artefact += ` ${naamVan(b.controleur)} controlled it, but already carries an artefact.`;
  }
  return {
    rite: b.ritueel > 0 && b.ritueelKant ? `+${b.ritueel} to the rite for the ${ALLIANTIE_NAAM[b.ritueelKant]}` : null,
    district: houdt ? `The ${houdt[1]} keep ${houdt[2]}. Districts do not change hands.` : 'Districts do not change hands.',
    artefact,
    generals: [battle.aanvaller, battle.verdediger].filter((s) => b.generals[s.id]).map((s) => {
      const g = b.generals[s.id];
      const regels: string[] = [];
      if (g.fame !== null) regels.push(`${g.fame >= 0 ? '+' : ''}${g.fame} Fame`);
      if (g.goud !== null) {
        regels.push(`+${g.goud} gold${g.raider && g.beurten !== null
          ? ` (raider: ${RAIDER_GOUD}, plus ${g.beurten * RAIDER_PER_BEURT} for ${g.beurten} ${g.beurten === 1 ? 'turn' : 'turns'} with an objective)` : ''}`);
      }
      if (g.itemKeuze) regels.push('one of three magic items: choose it in the campaign app');
      if (g.items.length) regels.push(`magic item: ${g.items.join(', ')}`);
      return { id: s.id, naam: s.naam, regels };
    }),
  };
}

/** De rite volgens towc_act5_beloning(), alleen voor het VOORBEELD van de testmodus. `res` is de trede van
 *  de aanvaller (CV .. CD, D). Een echt duel toont wat de campagne boekte. */
export function voorbeeldBoeking(
  battle: DuelBattle, duel: Duel, res: string | null, extra: DuelRapport,
): DuelBoeking | null {
  if (!res) return null;
  const aanvWint = ['CV', 'RV', 'MV'].includes(res);
  const verdWint = ['CD', 'RD', 'MD'].includes(res);
  const general = (id: string, wint: boolean): DuelGeneral => {
    const r = extra.raiders[id];
    if (r) return { fame: null, goud: raiderGoud(r.beurten), itemKeuze: false, items: [], raider: true, beurten: Math.min(RAIDER_MAX_BEURTEN, r.beurten) };
    return { fame: null, goud: wint ? 20 : 5, itemKeuze: wint, items: wint ? [] : ['a random one'], raider: false, beurten: null };
  };
  const c = extra.artefactControleur ?? null;
  return {
    ritueel: res === 'CV' || res === 'CD' ? 2 : 1,
    ritueelKant: aanvWint ? duel.aanvKant : duel.verdKant,
    artefactNaar: c ?? duel.artefact?.houder ?? null,
    controleur: c,
    generals: {
      [battle.aanvaller.id]: general(battle.aanvaller.id, aanvWint),
      [battle.verdediger.id]: general(battle.verdediger.id, verdWint),
    },
  };
}
