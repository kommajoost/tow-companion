import { unitToonRegel } from '../../lib/unitNaam';
import { TOW, towFont, engraved } from '../../design/tow';
import { useGame } from '../../game';
import { useBackClose } from '../../lib/backStack';
import { useExit } from '../../lib/motion';
import { unitTotalStrength } from '../../lib/armyRules';
import { CampaignResultReporter } from './CampaignResultReporter';
import { VpPanel } from './VpPanel';
import { useCampagneUitslag } from './useCampagneUitslag';
import { isScenarioTestCode } from '../../lib/scenarioTest';
import { ScenarioTestRapport } from './ScenarioTestRapport';
import { TafelEinde } from './TafelEinde';
import type { Army, GameTracker, TeamStoel } from '../../types';
import type { TeamVpResultaat, VpResultaat } from '../../lib/victoryPoints';
import { stoelenVan, TEAM_NAAM, type Team } from '../../lib/teams';

/** 2 VS 2 (Joost 28-10-2026): wat het eindscherm extra nodig heeft voor een teampotje. `res` is dezelfde
 *  uitslag als de gewone `res`-prop (host = team A, guest = team B), plus de uitsplitsing per speler. */
export interface TeamEinde {
  res: TeamVpResultaat;
  spelers: { stoel: TeamStoel; naam: string; army: Army | null }[];
  /** Act 4-tafel (24-11-2026): "Wardens"/"Unchained" in plaats van "Team A"/"Team B". */
  teamNamen?: Record<Team, string>;
}

const eb = engraved as React.CSSProperties;
const display = towFont.display;
const serif = towFont.serif;

// Menselijke labels voor de uitslag (Engels UI, net als VpPanel).
const UITSLAG_LABEL: Record<'draw' | 'victory' | 'crushing', string> = {
  draw: 'Draw',
  victory: 'Victory',
  crushing: 'Crushing Victory',
};

// Het einde-battle-overzicht. Full-screen modal over de live battle: dimmed scrim + gecentreerde,
// scrollbare kaart. Leest ALLEEN (VP-uitslag uit `res`, casualties uit de tracker) — muteert de
// tracker nooit. Sluiten keert terug naar de live battle. De legers komen als props binnen (al
// naar absolute host/guest-posities opgelost door de parent), dus we her-mappen niets.
export function EndBattleOverview({
  res,
  hostName,
  guestName,
  hostArmy,
  guestArmy,
  onClose,
  team,
}: {
  res: VpResultaat;
  hostName: string;
  guestName: string;
  hostArmy: Army | null;
  guestArmy: Army | null;
  onClose: () => void;
  /** 2v2 (28-10-2026): aanwezig = teampotje. hostName/guestName zijn dan de teamnamen. */
  team?: TeamEinde;
}) {
  // Alleen `tracker` nodig voor de per-unit casualty-uitlezing; de modal muteert 'm niet.
  const { tracker, code, seat } = useGame();
  // De scenario-test (22-10-2026) meldt niets: het rapport praat met de server, en deze battle bestaat daar niet.
  const scenarioTest = isScenarioTestCode(code);

  // Hardware Back / Escape-nav sluit de modal (parent unmount 'm bij close, dus altijd active).
  useBackClose(true, onClose);
  // Scrim tap and Close animate out; hardware Back closes directly (useBackClose above).
  const { close, exitProps } = useExit(onClose);

  // DE HEADLINE VOLGT DE CAMPAGNE-TABEL bij een campagne-battle (21-08-2026). Hier stond de kale
  // rulebook-uitslag, en die is schaalloos: op een Battle March-tafel van 500 punten riep hij
  // "Crushing Victory" bij 150 tegen 50, terwijl de campagne dezelfde battle als Draw afrekende. Twee
  // verdicts op een scherm. Los potje = geen campagne-battle = de rulebook-regel blijft, want dan is
  // die juist. Zie useCampagneUitslag.
  const camp = useCampagneUitslag(res);
  // 2v2: per team de namen van beide spelers, voor onder de teamnaam ("You & Ally").
  const ledenVan = (t: Team) => stoelenVan(t).map((st) => team?.spelers.find((p) => p.stoel === st)?.naam ?? st).join(' & ');
  const winnaarKant = camp ? camp.winnaar : res.winnaar;
  const winnerName = winnaarKant === 'host' ? hostName : winnaarKant === 'guest' ? guestName : null;
  const uitslagLabel = camp ? camp.label : UITSLAG_LABEL[res.uitslag];
  // Headline-kleur spiegelt de reporter: zwaarste trede = goldBright, andere winst = goldDeep, draw = muted.
  const headlineColor = (camp ? camp.zwaar : res.uitslag === 'crushing')
    ? TOW.goldBright
    : winnaarKant ? TOW.goldDeep : TOW.muted;

  const card: React.CSSProperties = {
    width: '100%',
    maxWidth: 560,
    margin: 'auto',
    background: TOW.panel,
    border: `1px solid ${TOW.lineStrong}`,
    borderRadius: 16,
    padding: '22px 22px 20px',
    boxSizing: 'border-box',
  };

  return (
    <div
      className="m-backdrop"
      {...exitProps}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        background: 'rgba(0,0,0,0.6)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: 16,
        overflowY: 'auto',
      }}
    >
      <div className="m-dialog" {...exitProps} style={card}>
        {/* 1 — Header: eyebrow + uitslag-headline + marge */}
        <div style={{ ...eb, fontSize: 9, color: TOW.goldDeep, marginBottom: 6 }}>Battle ended</div>
        <div style={{ fontFamily: display, fontWeight: 700, fontSize: 24, lineHeight: 1.1, color: headlineColor }}>
          {winnerName ? `${winnerName} — ${uitslagLabel}` : 'Draw'}
        </div>
        {team && (
          <div style={{ fontFamily: serif, fontStyle: 'italic', fontSize: 13, color: TOW.parchDim, marginTop: 3 }}>
            {winnaarKant === 'guest' ? ledenVan('B') : winnaarKant === 'host' ? ledenVan('A') : `${ledenVan('A')} vs ${ledenVan('B')}`}
          </div>
        )}
        {res.verschil > 0 && (
          <div style={{ fontFamily: serif, fontSize: 13.5, color: TOW.parchDim, marginTop: 3 }}>
            +{res.verschil} VP
            {camp && ` · ${camp.cap} pt bracket · Tournament Points ${camp.tpHost}-${camp.tpGuest}`}
          </div>
        )}

        {/* 2 — Prominente VP-stand: twee grote score-blokken (ScoreCell-look uit VpPanel) */}
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 8, marginTop: 16 }}>
          <ScoreCell name={team ? `${hostName} · ${ledenVan('A')}` : hostName} vp={res.hostVp} leads={res.winnaar === 'host'} />
          <ScoreCell name={team ? `${guestName} · ${ledenVan('B')}` : guestName} vp={res.guestVp} leads={res.winnaar === 'guest'} />
        </div>

        {/* 2a — 2v2: wat elke speler bijdroeg (28-10-2026) */}
        {team && <PerSpeler team={team} />}

        {/* 2b — Bonussen & objectives + regel-referentie (verhuisd uit de losse banner; telt mee in de VP hierboven) */}
        <div style={{ marginTop: 14 }}>
          <VpPanel res={res} hostName={hostName} guestName={guestName} hideOutcome stoelen={team?.spelers.map((p) => ({ zijde: p.stoel, naam: p.naam }))} />
        </div>

        {/* 3 — Casualty-samenvatting per kant (host, dan guest); in 2v2 per speler */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
          {team ? team.spelers.map((p) => (
            <CasualtySide key={p.stoel} seat={p.stoel} name={p.naam} army={p.army} tracker={tracker} />
          )) : (<>
            <CasualtySide seat="host" name={hostName} army={hostArmy} tracker={tracker} />
            <CasualtySide seat="guest" name={guestName} army={guestArmy} tracker={tracker} />
          </>)}
        </div>

        {/* 4 — Footer: campagne-rapportage (zelf-detecterend; null bij ad-hoc) + Close. Een 2v2-potje is
            altijd solo en nooit een campagne-battle, dus daar geen rapport. */}
        <div style={{ marginTop: 16 }}>
          {team ? (
            // ACT 4-TAFEL (blok E, 24-11-2026): een gedeelde 2-tegen-2-battle meldt wel, via contract 2.
            seat === 'tafel' ? (
              <TafelEinde res={res} legers={{ host: null, host2: null, guest: null, guest2: null, ...Object.fromEntries(team.spelers.map((p) => [p.stoel, p.army])) }} />
            ) : null
          ) : scenarioTest ? (
            // 23-10-2026: het rapport als VOORBEELD (wat er gemeld zou worden), zonder het te versturen.
            <ScenarioTestRapport res={res} camp={camp} hostName={hostName} guestName={guestName} hostArmy={hostArmy} guestArmy={guestArmy} />
          ) : (
            <CampaignResultReporter embedded />
          )}
        </div>
        <button
          onClick={close}
          style={{
            width: '100%',
            marginTop: 12,
            border: `1px solid ${TOW.lineStrong}`,
            borderRadius: 11,
            background: 'transparent',
            color: TOW.muted,
            cursor: 'pointer',
            padding: '11px 16px',
            fontFamily: display,
            fontWeight: 600,
            fontSize: 14,
          }}
        >
          Back to battle
        </button>
      </div>
    </div>
  );
}

// Groot score-blok — kopieert de visuele taal van VpPanel's ScoreCell (dot + naam op één rij,
// daaronder het grote getal; leider gemarkeerd in goldDeep).
function ScoreCell({ name, vp, leads }: { name: string; vp: number; leads: boolean }) {
  return (
    <div style={{ flex: 1, minWidth: 0, padding: '12px 14px', borderRadius: 9, background: TOW.cardLt, border: `1px solid ${leads ? TOW.goldDeep : TOW.line}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
        <span style={{ width: 6, height: 6, borderRadius: 99, background: leads ? TOW.goldDeep : TOW.muted, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontFamily: serif, fontSize: 12, color: leads ? TOW.ink : TOW.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
      </div>
      <div style={{ fontFamily: display, fontWeight: 700, fontSize: 30, color: leads ? TOW.goldDeep : TOW.ink, lineHeight: 1 }}>{vp}</div>
    </div>
  );
}

// Casualty-blok voor één kant. Toont per unit met verliezen één regel (naam + lost/total + tags),
// plus een tally. Leest tracker.units[`${seat}:${unit.id}`]; leeg/null leger → "No losses".
function CasualtySide({
  seat,
  name,
  army,
  tracker,
}: {
  /** host/guest, of in 2v2 ook host2/guest2 (28-10-2026). */
  seat: TeamStoel;
  name: string;
  army: Army | null;
  tracker: GameTracker;
}) {
  const units = army?.units ?? [];
  // Alleen units mét verliezen (gesneuveld, vluchtend, of van tafel).
  const shown = units.filter((u) => {
    const t = tracker.units[`${seat}:${u.id}`];
    return !!t && (t.lost > 0 || t.fleeing || !!t.weg);
  });
  const n = shown.length;

  const tag: React.CSSProperties = { ...eb, fontSize: 7, color: TOW.muted, border: `1px solid ${TOW.line}`, borderRadius: 6, padding: '2px 6px', flexShrink: 0 };
  const destroyedTag: React.CSSProperties = { ...tag, color: TOW.blood, borderColor: TOW.blood };

  return (
    <div style={{ border: `1px solid ${TOW.line}`, borderRadius: 10, padding: '10px 12px', background: 'rgba(0,0,0,0.02)' }}>
      <div style={{ ...eb, fontSize: 8, color: TOW.muted, marginBottom: n > 0 ? 7 : 4, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{name} losses</div>

      {n === 0 ? (
        <div style={{ fontFamily: serif, fontSize: 12.5, color: TOW.muted }}>No losses</div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {shown.map((u) => {
              const t = tracker.units[`${seat}:${u.id}`]!;
              const total = unitTotalStrength(u);
              return (
                <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span style={{ flex: 1, minWidth: 0, fontFamily: serif, fontSize: 13, color: TOW.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{unitToonRegel(u)}</span>
                  <span style={{ fontFamily: serif, fontSize: 12, color: TOW.parchDim, whiteSpace: 'nowrap' }}>{t.lost}/{total} lost</span>
                  {/* Een versterking (23-10-2026) telt mee voor de VP, maar is geen campagne-unit. */}
                  {u.versterking && <span style={tag} title="Reinforcement detachment: this battle only, no XP or scars">Reinforcement</span>}
                  {t.fleeing && <span style={tag}>Fleeing</span>}
                  {t.weg && <span style={destroyedTag}>Destroyed</span>}
                </div>
              );
            })}
          </div>
          <div style={{ fontFamily: serif, fontSize: 11.5, color: TOW.muted, marginTop: 8 }}>{n} unit{n === 1 ? '' : 's'} with losses</div>
        </>
      )}
    </div>
  );
}

/** 2 VS 2 (Joost 28-10-2026): per speler wat hij aan zijn team bijdroeg. "Scored" = zijn eigen bonussen
 *  (General/BSB/standaards/anything else); de team-objectives staan apart op de teamregel. "Gave up" = de
 *  Dead-or-Fled-VP die het vijandelijke team op zijn leger scoorde. Team-VP = wat de vijanden opgaven +
 *  wat de eigen spelers scoorden + de objectives. */
function PerSpeler({ team }: { team: TeamEinde }) {
  const r = team.res;
  const cel: React.CSSProperties = { fontFamily: serif, fontSize: 12.5, color: TOW.parchDim, textAlign: 'right', whiteSpace: 'nowrap' };
  const kop: React.CSSProperties = { ...eb, fontSize: 7, color: TOW.muted, textAlign: 'right' };
  return (
    <div data-testid="einde-per-speler" style={{ marginTop: 14, border: `1px solid ${TOW.line}`, borderRadius: 10, padding: '10px 12px', background: 'rgba(0,0,0,0.02)' }}>
      <div style={{ ...eb, fontSize: 8, color: TOW.muted, marginBottom: 8 }}>Per player</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', columnGap: 14, rowGap: 5, alignItems: 'baseline' }}>
        <span />
        <span style={kop}>Scored</span>
        <span style={kop}>Gave up</span>
        {(['A', 'B'] as const).map((t) => {
          const obj = r.spelers[t === 'A' ? 'host' : 'guest'].objectives;
          const sc = t === 'A' ? r.scenarioA : r.scenarioB;
          return [
            <span key={`${t}-kop`} style={{ gridColumn: '1 / -1', ...eb, fontSize: 7.5, color: TOW.goldDeep, marginTop: t === 'B' ? 6 : 0 }}>
              {team.teamNamen?.[t] ?? TEAM_NAAM[t]} · {t === 'A' ? r.hostVp : r.guestVp} VP
            </span>,
            ...stoelenVan(t).flatMap((st) => {
              const p = team.spelers.find((x) => x.stoel === st);
              const v = r.spelers[st];
              return [
                <span key={`${st}-n`} style={{ minWidth: 0, fontFamily: serif, fontSize: 13, color: TOW.ink, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{p?.naam ?? st}{p && !p.army ? ' (no army)' : ''}</span>,
                <span key={`${st}-s`} style={cel}>+{v.bonus}</span>,
                <span key={`${st}-g`} style={cel}>{v.afgestaan}</span>,
              ];
            }),
            ...(obj + sc > 0 ? [
              <span key={`${t}-o`} style={{ fontFamily: serif, fontStyle: 'italic', fontSize: 12.5, color: TOW.parchDim }}>Team objectives</span>,
              <span key={`${t}-ov`} style={cel}>+{obj + sc}</span>,
              <span key={`${t}-og`} />,
            ] : []),
          ];
        })}
      </div>
      <div style={{ fontFamily: serif, fontStyle: 'italic', fontSize: 11, color: TOW.muted, marginTop: 8, lineHeight: 1.35 }}>
        Team VP = what both enemy players gave up (dead or fled) + what both team players scored + team objectives.
      </div>
    </div>
  );
}
