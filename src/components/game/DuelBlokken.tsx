import { useEffect, useMemo, useState } from 'react';
import { TOW, towFont, engraved } from '../../design/tow';
import { useGame } from '../../game';
import { raiderStand, type CampaignBattle } from '../../lib/campaignBattle';
import { scenarioBonusVan } from '../../lib/campaignScenario';
import { ARTEFACT_REGELS, SOORT, tabelVoorArtefact } from '../../lib/artefactTabellen';
import {
  ALLIANTIE_NAAM, POST_ARTEFACT, RAIDER_GOUD, RAIDER_MAX_BEURTEN, RAIDER_OBJECTIVE, RAIDER_PER_BEURT, artefactVraag, raiderControle,
  boekingZinnen, controleurVan, duelRapport, duelVan, metControleur, raiderGoud, raiderRollen,
  type Duel, type DuelBoeking, type DuelRapport,
} from '../../lib/act5Duel';

/**
 * HET DUEL VAN ACT 5 (25-12-2026) - de schermstukken die alleen een duel heeft. Waarom en wat staat in
 * lib/act5Duel.ts. Elk stuk geeft niets terug als de battle geen duel is, dus Act 1-4 en vrije potjes
 * zien hier niets van.
 */

const eb = engraved as React.CSSProperties;
const display = towFont.display;
const serif = towFont.serif;

const klein: React.CSSProperties = { fontFamily: serif, fontSize: 12.5, color: TOW.parchDim, lineHeight: 1.45 };
const keuze = (aan: boolean): React.CSSProperties => ({
  minWidth: 0, padding: '9px 8px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${aan ? TOW.goldDeep : TOW.lineStrong}`,
  background: aan ? 'rgba(184,134,47,0.18)' : 'transparent', color: TOW.ink, fontFamily: display, fontWeight: 700, fontSize: 13,
});

const rolCache = new Map<string, Promise<boolean | null>>();
const haalRol = (id: string): Promise<boolean | null> => {
  let p = rolCache.get(id);
  if (!p) {
    p = raiderStand(id);
    rolCache.set(id, p);
    // Een mislukte vraag niet vasthouden: de volgende keer mag het opnieuw.
    void p.then((r) => { if (r === null) rolCache.delete(id); });
  }
  return p;
};

export interface DuelSpel {
  duel: Duel;
  rollen: Record<string, boolean | null>;
  /** Is de rol van elke general opgezocht? Tot dan nog geen handmatige vraag tonen. */
  rolKlaar: boolean;
  metPost: boolean;
  extra: DuelRapport;
  ontbreekt: string[];
}

/** Alles wat een duel op dit moment weet: de vaste gegevens, wie raider is, en de antwoorden op de tracker.
 *  null bij elke andere battle. */
export function useDuel(battle: CampaignBattle | null): DuelSpel | null {
  const { tracker } = useGame();
  const duel = useMemo(() => duelVan(battle), [battle]);
  const [opgehaald, setOpgehaald] = useState<Record<string, boolean | null>>({});
  const a = battle?.aanvaller;
  const v = battle?.verdediger;
  useEffect(() => {
    if (!duel || !a || !v) return;
    let leeft = true;
    for (const s of [a, v]) {
      if (typeof s.raider === 'boolean' || !s.id) continue;
      void haalRol(s.id).then((r) => { if (leeft) setOpgehaald((o) => ({ ...o, [s.id]: r })); });
    }
    return () => { leeft = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel, a?.id, v?.id]);
  return useMemo(() => {
    if (!battle || !duel) return null;
    const rollen = raiderRollen(battle, opgehaald, tracker.duel);
    const metPost = !!scenarioBonusVan(battle.scenario)?.posten.some((p) => p.id === POST_ARTEFACT);
    const rolKlaar = tracker.duel?.vraagRol === true
      || [battle.aanvaller, battle.verdediger].every((s) => typeof s.raider === 'boolean' || s.id in opgehaald);
    return { duel, rollen, rolKlaar, metPost, ...duelRapport(battle, duel, tracker, rollen, metPost) };
  }, [battle, duel, opgehaald, tracker]);
}

// ── De briefing ─────────────────────────────────────────────────────────────────────────────────

/** De D6-tabel van het artefact op dit bord, met de regels. Letterlijk de tekst van de briefing. */
export function ArtefactTabelBlok({ duel, open = false }: { duel: Duel; open?: boolean }) {
  const tabel = tabelVoorArtefact(duel.artefact);
  if (!duel.artefact || !tabel) return null;
  return (
    <details open={open} data-testid="duel-artefact-tabel" style={{ border: `1px solid ${TOW.blood}`, borderRadius: 9, padding: '7px 10px', background: 'rgba(160,40,30,0.06)' }}>
      <summary style={{ cursor: 'pointer', fontFamily: display, fontWeight: 700, fontSize: 13, color: TOW.ink }}>
        {duel.artefact.naam} <span style={{ fontFamily: serif, fontWeight: 400, fontSize: 12, color: TOW.muted }}>· aura {duel.artefact.aura}″ · D6 table</span>
      </summary>
      <table style={{ width: '100%', marginTop: 6, borderCollapse: 'collapse', fontFamily: serif, fontSize: 12.5, color: TOW.parch }}>
        <tbody>
          {tabel.rijen.map(([soort, naam, effect], i) => (
            <tr key={naam} style={{ borderTop: `1px solid ${TOW.line}`, verticalAlign: 'top' }}>
              <td style={{ width: 22, fontFamily: display, fontWeight: 700, padding: '3px 0' }}>{i + 1}</td>
              <td style={{ padding: '3px 0' }}>
                <span style={{ fontFamily: display, fontWeight: 700, fontSize: 10.5, color: soort === 'god' ? '#3f7a3a' : soort === 'wrath' ? TOW.blood : '#7a4a8a', marginRight: 6 }}>{SOORT[soort]}</span>
                <strong>{naam}</strong> {effect}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18, ...klein, fontSize: 12 }}>
        {ARTEFACT_REGELS.map((r) => <li key={r}>{r}</li>)}
      </ul>
    </details>
  );
}

/** Wie voor welke alliantie vecht. Beide allianties kunnen aanvallen, dus dit komt altijd uit de battle. */
export function DuelKanten({ battle }: { battle: CampaignBattle }) {
  const duel = duelVan(battle);
  if (!duel || !duel.aanvKant || !duel.verdKant) return null;
  return (
    <div data-testid="duel-kanten" style={{ ...klein, fontSize: 13, color: TOW.parch, marginTop: 9, borderLeft: `3px solid ${TOW.goldDeep}`, padding: '2px 0 2px 9px' }}>
      {battle.aanvaller.naam} attacks for the {ALLIANTIE_NAAM[duel.aanvKant]}, {battle.verdediger.naam} defends for the {ALLIANTIE_NAAM[duel.verdKant]}.
    </div>
  );
}

// ── De vragen ───────────────────────────────────────────────────────────────────────────────────

const objectiveZin = (duel: Duel): string | null => {
  const t = RAIDER_OBJECTIVE[duel.scenario];
  return t ? `Here an objective is ${t}. ${raiderControle(duel.scenario)}` : null;
};

/** In hoeveel eigen beurten had deze raider een objective? Aantikken, ook 0: niets ingevuld is geen antwoord. */
function RaiderBeurten({ duel, id, naam, editable = true, inSpel = false }: { duel: Duel; id: string; naam: string; editable?: boolean; inSpel?: boolean }) {
  const { tracker, setTracker } = useGame();
  const n = tracker.duel?.raiders?.[id];
  const zet = (w: number) => setTracker({ ...tracker, duel: { ...(tracker.duel ?? {}), raiders: { ...(tracker.duel?.raiders ?? {}), [id]: w } } });
  const uitleg = objectiveZin(duel);
  return (
    <div data-testid={`duel-raider-${id}`}>
      <div style={{ fontFamily: display, fontWeight: 600, fontSize: 13.5, color: TOW.ink }}>{naam} (raider): own turns with an objective in hand</div>
      <div style={{ ...klein, fontSize: 12, color: TOW.muted, margin: '1px 0 6px' }}>
        Count each of the raider's own turns in which they control an objective at the end of the turn. {uitleg ? `${uitleg} ` : ''}
        {RAIDER_GOUD} gold for the battle, plus {RAIDER_PER_BEURT} per turn, up to {RAIDER_PER_BEURT * RAIDER_MAX_BEURTEN}.
      </div>
      <div role="group" aria-label={`Own turns of ${naam} with an objective`} style={{ display: 'flex', gap: 5 }}>
        {[0, 1, 2, 3, 4, 5, 6].map((w) => (
          <button key={w} type="button" disabled={!editable} aria-pressed={n === w} data-testid={`duel-raider-${id}-${w}`} onClick={() => zet(w)} style={{ ...keuze(n === w), flex: '1 1 0', padding: '9px 0' }}>{w}</button>
        ))}
      </div>
      <div style={{ ...klein, fontSize: 12, color: n !== undefined ? TOW.gold : inSpel ? TOW.muted : TOW.blood, marginTop: 4 }}>
        {n === undefined ? (inSpel ? 'Nothing counted yet.' : 'Not answered yet. Tap 0 if there was none.') : `${raiderGoud(n)} gold for ${naam}.`}
      </div>
    </div>
  );
}

/** De twee vragen van een duel in het rapport: wie controleert het artefact, en de beurten van elke raider. */
export function DuelVragen({ battle, spel }: { battle: CampaignBattle; spel: DuelSpel }) {
  const { tracker, setTracker } = useGame();
  const { duel, rollen, rolKlaar, metPost, ontbreekt } = spel;
  const vraagArt = artefactVraag(duel, tracker.duel);
  const wie = controleurVan(battle, tracker, metPost);
  const beide = [battle.aanvaller, battle.verdediger];
  const raiders = beide.filter((s) => rollen[s.id] === true);
  const onbekend = rolKlaar ? beide.filter((s) => rollen[s.id] === null || typeof tracker.duel?.rol?.[s.id] === 'boolean') : [];
  if (!vraagArt && !raiders.length && !onbekend.length) return null;
  const zetWie = (w: string | null) => setTracker(metControleur(battle, tracker, w, metPost));
  const zetRol = (id: string, r: boolean) => setTracker({ ...tracker, duel: { ...(tracker.duel ?? {}), rol: { ...(tracker.duel?.rol ?? {}), [id]: r } } });
  return (
    <div data-testid="duel-vragen" style={{ border: `1px solid ${ontbreekt.length ? TOW.blood : TOW.goldDeep}`, borderRadius: 10, padding: '10px 12px', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 13 }}>
      <div style={{ ...eb, fontSize: 8, color: ontbreekt.length ? TOW.blood : TOW.goldDeep }}>End of the duel: required</div>
      {vraagArt && (
        <div>
          <div style={{ fontFamily: display, fontWeight: 600, fontSize: 13.5, color: TOW.ink }}>Who controls {duel.artefact?.naam ?? 'the artefact'} at the end of the battle?</div>
          <div style={{ ...klein, fontSize: 12, color: TOW.muted, margin: '1px 0 6px' }}>
            Controlled like an objective. {metPost ? 'The controller scores 200 VP and takes it; your answer sets those VP.' : 'The controller takes it.'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {beide.map((s) => (
              <button key={s.id} type="button" data-testid={`duel-artefact-${s.id}`} aria-pressed={wie === s.id} onClick={() => zetWie(s.id)} style={{ ...keuze(wie === s.id), flex: '1 1 30%', overflowWrap: 'anywhere' }}>{s.naam}</button>
            ))}
            <button type="button" data-testid="duel-artefact-niemand" aria-pressed={wie === null} onClick={() => zetWie(null)} style={{ ...keuze(wie === null), flex: '1 1 30%' }}>Nobody</button>
          </div>
        </div>
      )}
      {onbekend.map((s) => (
        <div key={`rol-${s.id}`}>
          <div style={{ fontFamily: display, fontWeight: 600, fontSize: 13.5, color: TOW.ink, marginBottom: 5 }}>Is {s.naam} a raider?</div>
          <div style={{ display: 'flex', gap: 6 }}>
            {([[true, 'Raider'], [false, 'Settler']] as const).map(([r, t]) => (
              <button key={t} type="button" data-testid={`duel-rol-${s.id}-${r ? 'raider' : 'settler'}`} aria-pressed={rollen[s.id] === r} onClick={() => zetRol(s.id, r)} style={{ ...keuze(rollen[s.id] === r), flex: '1 1 0' }}>{t}</button>
            ))}
          </div>
        </div>
      ))}
      {raiders.map((s) => <RaiderBeurten key={s.id} duel={duel} id={s.id} naam={s.naam} />)}
      {ontbreekt.length > 0 && rolKlaar && (
        <div data-testid="duel-ontbreekt" style={{ ...klein, color: TOW.blood }}>Still needed: {ontbreekt.join('; ')}.</div>
      )}
    </div>
  );
}

/** Tijdens het potje: de teller van de raider aan deze kant, en de tabel van het artefact. */
export function DuelInSpel({ battle, zijde, editable, metArtefact = true }: {
  battle: CampaignBattle | null; zijde: 'host' | 'guest'; editable: boolean; metArtefact?: boolean;
}) {
  const spel = useDuel(battle);
  if (!battle || !spel) return null;
  const s = zijde === 'host' ? battle.aanvaller : battle.verdediger;
  const raider = spel.rollen[s.id] === true;
  const art = metArtefact && !!spel.duel.artefact;
  if (!raider && !art) return null;
  return (
    <div data-testid={`duel-in-spel-${zijde}`} style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '0 0 10px' }}>
      {art && <ArtefactTabelBlok duel={spel.duel} />}
      {raider && (
        <div style={{ border: `1px solid ${TOW.line}`, borderRadius: 9, padding: '8px 10px', background: TOW.panel2 }}>
          <RaiderBeurten duel={spel.duel} id={s.id} naam={s.naam} editable={editable} inSpel />
        </div>
      )}
    </div>
  );
}

// ── Wat de campagne boekte ──────────────────────────────────────────────────────────────────────

export function DuelBoekingBlok({ battle, boeking, gevolg, voorbeeld = false }: {
  battle: CampaignBattle; boeking: DuelBoeking | null; gevolg: string | null; voorbeeld?: boolean;
}) {
  const duel = duelVan(battle);
  if (!duel) return null;
  // Alleen de zin van de campagne (de boeking was niet te lezen): die toont het hele resultaat al.
  if (!boeking) {
    return gevolg ? <div data-testid="duel-boeking" style={{ ...klein, fontSize: 13, color: TOW.ink, marginTop: 6 }}>{gevolg}</div> : null;
  }
  const z = boekingZinnen(battle, duel, boeking, gevolg);
  return (
    <div data-testid="duel-boeking" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 7 }}>
      {z.rite && <div style={{ fontFamily: display, fontWeight: 700, fontSize: 16, color: TOW.goldDeep }}>{z.rite}</div>}
      {z.generals.map((g) => (
        <div key={g.id} style={{ fontFamily: serif, fontSize: 13, color: TOW.ink, lineHeight: 1.45 }}><strong>{g.naam}</strong>: {g.regels.join(', ')}.</div>
      ))}
      {z.artefact && <div style={{ fontFamily: serif, fontSize: 13, color: TOW.ink }}>{z.artefact}</div>}
      <div style={{ fontFamily: serif, fontSize: 13, color: TOW.parchDim }}>{z.district}</div>
      {voorbeeld && <div style={{ ...klein, fontStyle: 'italic', color: TOW.muted }}>Example for this test. In a real duel the campaign fills this in, including the Fame.</div>}
    </div>
  );
}
