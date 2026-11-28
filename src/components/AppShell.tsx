import { useCallback, useEffect, useRef, useState } from 'react';
import { IS_TEST_DB, supabase, TOW_GAMES } from '../lib/supabase';
import { bewaarMijnStoel, bewaarTafelTest, tafelTestCode, tafelTestUitUrl } from '../lib/tafel';
import { koppelViaCodeTestOnly } from '../lib/campaign';
import { usePersistentState, setPersisted, getPersisted } from '../store';
import { TOW } from '../design/tow';
import { useAuth } from '../lib/auth';
import { HomeCover } from './HomeCover';
import { CompanionView } from './companion/CompanionView';
import { BrowseMode } from './BrowseMode';
import { GameMode } from './game/GameMode';
import { ListBuilder } from './game/ListBuilder';
import { SettingsMode } from './SettingsMode';
import { NavRail } from './NavRail';
import { CeledonTour } from './CeledonTour';
import { CeledonLoginDialog } from './CeledonLoginDialog';
import { TestAccountSwitcher } from './TestAccountSwitcher';
import { TowIcon, type IconId } from '../design/icons';
import { useBackClose } from '../lib/backStack';
import { TEST_TOOLS_KEY } from '../lib/testBattle';
import { SCENARIO_TEST_CODE, bewaarScenarioTest, isScenarioTestCode, payloadUitHash } from '../lib/scenarioTest';
import { wrathSleutel } from '../lib/wrathTriggers';
import { gedeeldeCodeUitUrl } from '../lib/listShare';
import { tegenLijstUitUrl } from '../lib/tegenLijst';
import { TacticsPage } from './tactics/TacticsPage';
import { isBeheerder } from '../lib/admin';
import { withViewTransition } from '../lib/motion';

type Tab = 'browse' | 'game' | 'army' | 'settings';
type Screen = 'home' | 'app';

// MIGRATIE (Joost, 12-09): de Turns-tab is weg — de companion is een modus bovenop de Rulebook
// geworden. Bij iedereen die de app al gebruikte staat `tow:tab` nog op 'play' opgeslagen, en dat
// is nu een dode waarde: zonder deze omzetting matcht geen enkele tak in `content` en land je op
// een leeg scherm. Draait op module-niveau, dus VÓÓR de eerste usePersistentState('tow:tab') de
// waarde uit localStorage in de store leest.
function migreerDodeTurnsTab() {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem('tow:tab') === '"play"') setPersisted('tow:tab', 'browse');
  } catch { /* storage geblokkeerd: de fallback 'browse' vangt het alsnog op */ }
}
migreerDodeTurnsTab();

// One back-stack registrant per visited tab in the in-memory tab history, so a hardware Back
// returns to the previously-viewed tab (one level at a time) instead of leaving the app. Uses the
// SAME central LIFO stack as the overlay layers, so any open modal/sheet/builder (registered later)
// always handles Back first; only once those are closed do these tab entries take a press.
function TabBackLayer({ onBack }: { onBack: () => void }) {
  useBackClose(true, onBack);
  return null;
}

// De turn-companion als volledige laag over de Rulebook-inhoud (Joost, 12-09). Eigen component,
// zodat `useBackClose` pas registreert als de modus daadwerkelijk open is en hij bij het sluiten
// zijn history-entry netjes opruimt — dezelfde vorm als ExportSheet/BattleSetup. Hij wordt NA de
// tab-lagen gemount en staat dus bovenop de LIFO-stack: één Back sluit eerst de modus.
// `onCloseTap` is the in-app back button (animated as a 'pop'); hardware Back keeps the plain onClose.
function TurnsLayer({ onClose, onCloseTap }: { onClose: () => void; onCloseTap: () => void }) {
  useBackClose(true, onClose);
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 30 }}>
      <CompanionView onClose={onCloseTap} />
    </div>
  );
}

// De tactiekdatabank als volledige pagina over de app heen (22-11-2026). Nog geen hoofdtab: open via
// de rij in Settings of via `?tactics`. Eigen component, zodat `useBackClose` alleen registreert
// zolang hij open is: Back brengt je terug naar waar je vandaan kwam.
function TacticsLayer({ onClose }: { onClose: () => void }) {
  useBackClose(true, onClose);
  return <TacticsPage onClose={onClose} />;
}

const TABS: { id: Tab; label: string; icon: IconId }[] = [
  { id: 'browse', label: 'Rulebook', icon: 'rulebook' },
  { id: 'game', label: 'Game', icon: 'game' },
  { id: 'army', label: 'Army', icon: 'army' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

// Wide (laptop/large tablet) → a slim global icon rail on the left instead of the bottom
// tab bar, which on the Turns screen yields the design's three-column layout. Phone keeps
// the bottom bar. 800px keeps the content pane ≥ ~720px (the companion's own wide breakpoint).
function useWide(threshold = 800) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= threshold);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= threshold);
    window.addEventListener('resize', on);
    on();
    return () => window.removeEventListener('resize', on);
  }, [threshold]);
  return wide;
}

export function AppShell() {
  const [screen, setScreen] = usePersistentState<Screen>('tow:screen', 'home');
  const [tab, setTab] = usePersistentState<Tab>('tow:tab', 'browse');
  // De turn-companion is een MODUS, geen tab: hij leeft alleen deze sessie (niet persistent), want
  // de companion onthoudt zijn fase zelf al in `tow:c:phase`/`tow:c:sub`. Opnieuw openen zet je dus
  // terug op precies dezelfde sub-fase.
  const [turnsOpen, setTurnsOpen] = useState(false);
  const [tacticsOpen, setTacticsOpen] = useState(false);
  const { session, loading: authLoading } = useAuth();
  const [celedonEntry, setCeledonEntry] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).has('celedon');
  });
  const celedonTourStarted = useRef(false);
  const wide = useWide();

  // Deep-link: /?koppel=<code> — ALLEEN op een testbuild (26-08-2026). Zet de campagne-context uit
  // een koppelcode in de cache, zodat de battle-brug weet welke kant je speelt. Op de echte app
  // gebeurt dat door in te loggen; daar is deze parameter dood (koppelViaCodeTestOnly weigert).
  // Moet VOOR de ?battle=-hook staan in leesorde, maar de battle-panel leest de cache pas bij het
  // renderen, dus de volgorde van de effecten zelf maakt niet uit.
  useEffect(() => {
    if (typeof window === 'undefined' || !IS_TEST_DB) return;
    const url = new URL(window.location.href);
    const code = (url.searchParams.get('koppel') || '').trim().toUpperCase();
    if (!code) return;
    void koppelViaCodeTestOnly(code).finally(() => {
      url.searchParams.delete('koppel');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      // De battle-brug leest de cache synchroon bij het renderen, dus één nudge is nodig zodra de
      // context binnen is. setScreen zet 'app' toch al; dit dwingt een re-render af.
      setScreen('app');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?battle=<code> opens a campaign battle (mirrors the campaign app's ?campaign=<code>).
  // Deep-link: /?testtools=1 zet het testgereedschap AAN op dit apparaat, /?testtools=0 weer uit.
  // Daarmee staat de testbattle alleen op het scherm van wie hem zelf heeft aangezet, in plaats van
  // bij elke speler in de campagne. Zelfde vorm als ?battle= hieronder: lezen, opslaan, opruimen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const raw = new URLSearchParams(window.location.search).get('testtools');
    if (raw === null) return;
    setPersisted(TEST_TOOLS_KEY, raw !== '0' && raw.toLowerCase() !== 'false');
    const url = new URL(window.location.href);
    url.searchParams.delete('testtools');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?scenariotest=1#sheet=<base64url> — DE SCENARIO-TEST (22-10-2026), ALLEEN op een
  // testbuild. Zet de sheet uit de hash in localStorage en opent hem als lokale campagne-battle (zie
  // lib/scenarioTest.ts): niets gaat naar de server. Een nieuwe sheet is een nieuw potje: een lopend
  // scenario-test-potje en de aangevinkte Wrath Triggers worden gewist. De hash gaat daarna uit de
  // adresbalk (herladen houdt het potje); een NIEUWE hash in dezelfde tab laadt de pagina opnieuw,
  // zodat ook de gecachete battle ververst.
  useEffect(() => {
    if (typeof window === 'undefined' || !IS_TEST_DB) return;
    const laad = (): boolean => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('scenariotest')) return false;
      const p = payloadUitHash(url.hash);
      if (!p) return false;
      const lopend = getPersisted<{ seat?: string; code?: string | null } | null>('tow:game', null);
      if (lopend && isScenarioTestCode(lopend.code ?? null)) {
        setPersisted('tow:game', null);
        setPersisted('tow:solo-mine', null);
        setPersisted('tow:solo-opp', null);
        setPersisted('tow:solo-tracker', { round: 1, vp: {}, units: {} });
      }
      bewaarScenarioTest(p);
      setPersisted(wrathSleutel(SCENARIO_TEST_CODE), []);
      setPersisted('tow:campaign-battle', SCENARIO_TEST_CODE);
      setScreen('app');
      setTab('game');
      window.history.replaceState(null, '', `${url.pathname}${url.search}`);
      return true;
    };
    laad();
    const opHash = () => { if (laad()) window.location.reload(); };
    window.addEventListener('hashchange', opHash);
    return () => window.removeEventListener('hashchange', opHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?tafeltest=1#tafel=<base64url> — DE TAFELTEST (Act 4, blok E, 24-11-2026), ALLEEN op een
  // testbuild. Een Act 4-tafel met vier stoelen zonder echte campagnetafel: het contract-1-object uit de hash
  // (zonder hash het ingebouwde voorbeeld; `&variant=shrine|geen` voor het artefact op de shrine of geen
  // artefact). De tafel draait op een eigen tow_games-rij op de TESTdatabase (code TAFELT...), zodat vier
  // tabbladen samen spelen; elk tabblad is een eigen speler (lib/tafel.ts, sessionStorage). `&reset=1`
  // maakt die rij weer leeg. Er gaat NIETS naar de campagne-uitslag (TafelEinde toont het object alleen).
  useEffect(() => {
    if (typeof window === 'undefined' || !IS_TEST_DB) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('tafeltest')) return;
    const info = tafelTestUitUrl(url.hash, url.searchParams.get('variant'));
    if (!info) return;
    const code = tafelTestCode(info);
    const klaar = () => {
      bewaarTafelTest(info);
      setPersisted('tow:campaign-battle', code);
      setScreen('app');
      setTab('game');
      window.history.replaceState(null, '', url.pathname);
    };
    if (url.searchParams.get('reset') === '1') {
      bewaarMijnStoel(code, null);
      setPersisted('tow:game', null);
      void supabase.from(TOW_GAMES)
        .update({ tracker: { round: 1, vp: {}, units: {}, teams: '2v2' }, stoelen: null, host_name: null, host_army: null, host2_name: null, host2_army: null, guest_name: null, guest_army: null, guest2_name: null, guest2_army: null })
        .eq('code', code)
        .then(klaar, klaar);
    } else {
      klaar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stash the code for the Game tab's campaign-battle flow, jump straight into the app on the Game
  // tab, then strip the query so a reload doesn't re-trigger it. Runs once at mount; flows WITHOUT
  // ?battle= are untouched (the effect no-ops), so existing behaviour is unchanged.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const raw = new URLSearchParams(window.location.search).get('battle');
    const code = (raw || '').trim().toUpperCase();
    if (!code) return;
    setPersisted('tow:campaign-battle', code);
    setScreen('app');
    setTab('game');
    // Alleen de battle-parameter weghalen: ?koppel= wordt door de hook hierboven zelf opgeruimd, en
    // die kan nog aan het werk zijn. window.location.pathname zou hem stilletjes wissen.
    const url = new URL(window.location.href);
    url.searchParams.delete('battle');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?army=1 — "Open Companion" vanaf de Army-hub van de campagne. Alleen ROUTEREN naar
  // de lijstbouwer, zonder de rondleiding: die knop is voor een speler die elke Act z'n lijst komt
  // bijwerken, en die moet niet telkens de 35-staps tour krijgen. Zonder param herstelde OWC gewoon
  // je laatste tab — voor wie ooit een campagne-battle opende was dat de Game-tab met een dode code,
  // en dan landde je op "Could not load this battle" i.p.v. op je leger (Joost 02-08).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.get('army')) return;
    setScreen('app');
    setTab('army');
    url.searchParams.delete('army');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?lijst=<code> — iemand stuurde je een gedeelde army list (Joost, 12-09).
  //
  // Hier wordt alleen geROUTEERD naar de Army-tab; de lijst zelf haalt `ListBuilder` op. Dat zijn
  // dus twee lezers van dezelfde parameter, en wie het eerst kijkt haalt hem uit de adresbalk —
  // vandaar dat beide kanten `listShare` gebruiken en niet zelf `searchParams.get('lijst')`: die
  // module onthoudt wat hij vond, zodat de volgorde van de effecten niet uitmaakt. Deze kant leest
  // alleen; de lijstbouwer VERBRUIKT de code (`neemGedeeldeCode`).
  useEffect(() => {
    if (!gedeeldeCodeUitUrl()) return;
    setScreen('app');
    setTab('army');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?tegenlijst=<battle-id> — de knop "View in Companion" bij het leger van je
  // tegenstander op het battle-overzicht van de campagne (Joost, 31-10-2026). Precies dezelfde vorm
  // als ?lijst= hierboven: hier alleen ROUTEREN naar de Army-tab; ListBuilder haalt het leger op en
  // VERBRUIKT de parameter (`neemTegenLijst`). Beide kanten lezen via lib/tegenLijst, zodat de
  // volgorde van de effecten niet uitmaakt.
  useEffect(() => {
    if (!tegenLijstUitUrl()) return;
    setScreen('app');
    setTab('army');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?tactics — opent de tactiekdatabank direct. Lezen, openen, parameter opruimen, zodat
  // herladen hem niet opnieuw opent. De app eronder blijft op je laatste tab staan.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('tactics')) return;
    setScreen('app');
    setTacticsOpen(true);
    url.searchParams.delete('tactics');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link: /?celedon=1 — arriving from the campaign app's "Open Old World Companion" button.
  // Land straight on Army, then wait for OWC's own auth session. Signed out players see the account
  // dialog first; signed in players go straight into the guided Army-list tour.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.get('celedon')) return;
    setPersisted('tow:celedon-tour', 'waiting-login');
    setScreen('app');
    setTab('army');
    url.searchParams.delete('celedon');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every explicit hand-off from Preparation starts the Army-list tutorial, even when this device
  // completed it before. A successful login updates the auth store and follows this same path.
  useEffect(() => {
    if (!celedonEntry || authLoading || !session || celedonTourStarted.current) return;
    celedonTourStarted.current = true;
    setPersisted('tow:celedon-tour', 'pending');
    setCeledonEntry(false);
  }, [authLoading, celedonEntry, session]);

  const cancelCeledonEntry = useCallback(() => {
    setPersisted('tow:celedon-tour', 'done');
    setCeledonEntry(false);
  }, []);

  // In-memory history of tabs visited this session (oldest → newest-but-one). Switching to a new
  // tab pushes the one we're leaving; a hardware Back pops it and restores it. Not persisted — on a
  // fresh load there's nowhere "back" to go, so Back from the entry tab exits the app (correct).
  const [tabHistory, setTabHistory] = useState<Tab[]>([]);

  // Switch tabs while remembering where we came from (so Back can return there). No-op for the
  // current tab so re-tapping the active tab doesn't grow history.
  const navTab = useCallback((t: Tab) => {
    setTab((cur) => {
      if (t === cur) return cur;
      setTabHistory((h) => [...h, cur]);
      return t;
    });
    // Een andere tab kiezen SLUIT de turns-modus (Joost, 12-09). Hij hoort bij de Rulebook-tab, en
    // een modus die onzichtbaar open blijft staan achter een andere tab kost je later een extra
    // Back-druk om iets weg te klikken dat je niet ziet. Je verliest er niets mee: de companion
    // bewaart zijn fase, dus opnieuw openen landt op dezelfde sub-fase.
    setTurnsOpen(false);
  }, [setTab]);

  // Back: drop the most recent history entry and return to it. Each TabBackLayer below maps to one
  // entry, so one Back press restores exactly one level.
  const goBackTab = useCallback(() => {
    setTabHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setTab(prev);
      return h.slice(0, -1);
    });
  }, [setTab]);

  // The ceremonial cover is the entry point; it has no navigation. Leaving to / returning from the
  // cover resets tab history — the shell unmounts its content, so there's no "back" across it.
  // `turns` opent de companion-modus meteen mee. Alle setState's zitten in één event-handler, dus
  // React verwerkt ze in één render: je ziet de Rulebook er niet eerst even doorheen flitsen.
  // Cover <-> app cross-fades (view transition). Only these taps; the deep-link effects above keep
  // calling setScreen directly.
  const enterApp = (t: Tab, turns = false) => withViewTransition(() => { setTabHistory([]); setTab(t); setTurnsOpen(turns); setScreen('app'); }, 'fade');
  const goHome = () => withViewTransition(() => setScreen('home'), 'fade');
  if (screen === 'home') {
    return (
      <HomeCover
        // "Begin a Battle" blijft de hoofdingang naar de companion: Rulebook-tab MET de modus open.
        onBegin={() => enterApp('browse', true)}
        onArmy={() => enterApp('army')}
        onRulebook={() => enterApp('browse')}
      />
    );
  }

  // One Back-trap per remembered tab, so Back walks back through visited tabs one at a time before
  // it's allowed to leave the app. Rendered alongside the content in both layouts.
  const tabBackLayers = tabHistory.map((_, i) => <TabBackLayer key={i} onBack={goBackTab} />);
  const tacticsLayer = tacticsOpen ? <TacticsLayer onClose={() => setTacticsOpen(false)} /> : null;

  // A tapped tab (bottom bar / rail) cross-fades the page; the chrome itself is kept out of the
  // transition (m-vt-chrome). Hardware Back (goBackTab) stays instant. Re-tapping the current tab with
  // nothing to close changes nothing, so it skips the transition (which would block taps for 180 ms).
  const pickTab = (t: Tab) => {
    if (t === tab && !turnsOpen) return;
    withViewTransition(() => navTab(t), 'tab');
  };

  // TESTBUILD-MARKERING (26-08-2026): een bundel die op de TESTdatabase praat mag er nooit uitzien
  // als de echte app -- dan rapporteer je een potje in de verkeerde wereld. Op een productiebundel
  // is IS_TEST_DB false en rendert dit niets. 22-10-2026: groter en oranje-rood, "TEST environment"
  // (de test-deploy oldworldcompanion-test). Blijft een hoek-label zonder kliks, zodat het niets afdekt.
  const testMerk = IS_TEST_DB ? (
    <div
      role="note"
      aria-label="TEST environment"
      data-testid="test-env-banner"
      style={{
        position: 'fixed', top: 0, left: 0, zIndex: 9999, pointerEvents: 'none',
        background: 'linear-gradient(90deg, #b91c1c, #ea580c)', color: '#fff', font: '800 11px/1 system-ui, sans-serif',
        letterSpacing: '.1em', padding: '5px 10px', borderBottomRightRadius: 8, boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
        textTransform: 'uppercase',
      }}
    >
      TEST environment
    </div>
  ) : null;

  const content = (
    <main className="relative min-h-0 flex-1 overflow-hidden">
      {tab === 'game' ? (
        <GameMode />
      ) : tab === 'army' ? (
        <ListBuilder />
      ) : tab === 'settings' ? (
        <SettingsMode onTactics={isBeheerder(session?.user?.id) ? () => setTacticsOpen(true) : undefined} />
      ) : (
        <>
          <div className="h-full pt-safe">
            <BrowseMode onTurns={() => withViewTransition(() => setTurnsOpen(true), 'push')} />
          </div>
          {/* De companion legt zich OVER de Rulebook heen, binnen dit <main> — de tabbalk (telefoon)
              en de NavRail (breed) blijven dus gewoon bereikbaar, precies zoals toen Turns nog een
              eigen tab was. De Rulebook eronder blijft gemount, dus na sluiten sta je nog op
              dezelfde sectie/zoekopdracht. */}
          {turnsOpen && (
            <TurnsLayer
              onClose={() => setTurnsOpen(false)}
              onCloseTap={() => withViewTransition(() => setTurnsOpen(false), 'pop')}
            />
          )}
        </>
      )}
    </main>
  );

  // ── Wide: global icon rail + content pane (no bottom bar) ──
  if (wide) {
    return (
      <div className="flex h-full" style={{ flexDirection: 'row' }}>
        {testMerk}
        {tabBackLayers}
        <NavRail tab={tab} onTab={pickTab} onHome={goHome} />
        {content}
        {tacticsLayer}
        <CeledonTour />
        <CeledonLoginDialog
          open={celedonEntry && !authLoading && !session}
          onCancel={cancelCeledonEntry}
        />
      </div>
    );
  }

  // ── Phone: content + bottom tab bar ──
  return (
    <div className="flex h-full flex-col">
      {testMerk}
      {tabBackLayers}
      {content}
      {/* m-vt-chrome: the bar stays put while the page cross-fades. Only one of nav / NavRail is ever
          rendered (wide vs phone branch), so the name is unique. */}
      <nav
        className="tow-leather m-vt-chrome flex items-stretch pb-safe"
        style={{ borderTop: `1px solid ${TOW.lineStrong}` }}
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => pickTab(t.id)}
              data-tour={`tab-${t.id}`}
              className="flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px]"
              style={{ color: active ? TOW.goldDeep : TOW.muted, fontFamily: 'var(--font-display)' }}
            >
              {/* currentColor (the icon default): the icon follows the button's colour, which eases
                  through the global button transition, so icon and label change colour together. */}
              <TowIcon id={t.icon} size={22} />
              {t.label}
            </button>
          );
        })}
        {/* Testaccount-switcher: alleen zichtbaar zodra er testaccounts geconfigureerd zijn. */}
        <TestAccountSwitcher placement="tabbar" />
      </nav>
      {tacticsLayer}
      <CeledonTour />
      <CeledonLoginDialog
        open={celedonEntry && !authLoading && !session}
        onCancel={cancelCeledonEntry}
      />
    </div>
  );
}
