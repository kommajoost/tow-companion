/**
 * ACT 5-DUELS IN HET SCENARIO LAB (25-12-2026), alleen in de testbuild (`/?lab=1`).
 *
 * Elke keuze is een heel duel zoals de campagne het stuurt: het blad van de server, wie voor welke
 * alliantie vecht, wie raider is, en of de legers en keuzes al zichtbaar zijn. De bladen staan in
 * public/scenario-lab/act5-duels.json: de vier vaste scenario's komen letterlijk uit `towc_act5_blad` en
 * The Square uit `towc_act5_scenario` op de testdatabase. Niets hiervan gaat naar de campagne.
 */
import type { ScenarioTestPayload } from './scenarioTest';
import type { Alliantie } from './act5Duel';
import { LAB_ROLL_OFF, MOCK_LEGERS } from './scenarioLab';

export interface DuelLabKeuze {
  id: string;
  naam: string;
  uitleg: string;
  blad: string;
  /** Voor welke alliantie de aanvaller vecht; de verdediger is van de andere. */
  aanvaller: Alliantie;
  raiders?: ('aanvaller' | 'verdediger')[];
  voorWarPhase?: boolean;
  keuzesDicht?: boolean;
}

export const DUEL_LAB: DuelLabKeuze[] = [
  { id: 'square', naam: 'The Square', uitleg: 'No artefact. The Wardens attack.', blad: 'square', aanvaller: 'stoppen' },
  { id: 'square-artefact', naam: 'The Square, artefact', uitleg: 'The defender holds The Bound Crown. The Wardens attack.', blad: 'square-artefact', aanvaller: 'stoppen' },
  { id: 'square-unchained', naam: 'The Square, Unchained attack', uitleg: 'The defender is a Warden and holds The Bound Crown.', blad: 'square-artefact', aanvaller: 'bevrijden' },
  { id: 'square-raider', naam: 'The Square, raider', uitleg: 'The attacker is a raider. The defender holds The Bound Crown.', blad: 'square-artefact', aanvaller: 'bevrijden', raiders: ['aanvaller'] },
  { id: 'plunder', naam: 'Plunder', uitleg: 'The Unchained attack.', blad: 'ad-loot-cart', aanvaller: 'bevrijden' },
  { id: 'forge', naam: 'The Forge', uitleg: 'The defender is a raider.', blad: 'ad-special-feature', aanvaller: 'stoppen', raiders: ['verdediger'] },
  { id: 'breakthrough', naam: 'Breakthrough', uitleg: 'The Wardens attack.', blad: 'ad-breakthrough', aanvaller: 'stoppen' },
  { id: 'strategic', naam: 'Strategic Locations', uitleg: 'Two raiders. The Unchained attack.', blad: 'ad-strategic', aanvaller: 'bevrijden', raiders: ['aanvaller', 'verdediger'] },
  { id: 'voor-war-phase', naam: 'Before the War phase', uitleg: 'The Square, with both armies still hidden.', blad: 'square-artefact', aanvaller: 'stoppen', voorWarPhase: true },
  { id: 'keuzes-dicht', naam: 'Choices not confirmed', uitleg: 'The Square, armies shown, perks and items still hidden.', blad: 'square-artefact', aanvaller: 'stoppen', keuzesDicht: true },
];

const ander = (k: Alliantie): Alliantie => (k === 'stoppen' ? 'bevrijden' : 'stoppen');

export function duelLabPayload(k: DuelLabKeuze, bladen: Record<string, Record<string, unknown>>): ScenarioTestPayload | null {
  const blad = bladen[k.blad];
  if (!blad) return null;
  const [a, v] = MOCK_LEGERS;
  const verdKant = ander(k.aanvaller);
  const plein = k.blad.startsWith('square');
  const a4 = (blad.act4 ?? {}) as Record<string, unknown>;
  const art = a4.artefact as Record<string, unknown> | null;
  const van = (kant: Alliantie) => (k.aanvaller === kant ? ['scen-a'] : ['scen-b']);
  return {
    sheet: {
      ...blad,
      act4: { ...a4, artefact: art ? { ...art, houder: 'scen-b', kant: verdKant } : null, tafelCode: 'SCENTEST', rapporteur: 'scen-a', wardens: van('stoppen'), unchained: van('bevrijden') },
      act5: {
        plek: `${String(a4.district ?? '')}/${plein ? 'plein' : 'ander'}`, soort: plein ? 'plein' : 'ander', plekNaam: plein ? 'The Square' : 'The Phoenix Gate',
        verdediger: 'scen-b', aanvaller: 'scen-a', verdKant, aanvKant: k.aanvaller, duel: 1,
      },
    },
    fase: 5,
    cap: 1500,
    aanvaller: { naam: a.naam, factie: a.lijst.army, kleur: a.kleur },
    verdediger: { naam: v.naam, factie: v.lijst.army, kleur: v.kleur },
    rollOff: k.voorWarPhase || k.keuzesDicht ? null : LAB_ROLL_OFF,
    geladen: new Date().toISOString(),
    legers: { aanvaller: a.id, verdediger: v.id },
    versterking: null,
    duel: { raiders: k.raiders ?? [], voorWarPhase: k.voorWarPhase === true, keuzesDicht: k.keuzesDicht === true },
  };
}
