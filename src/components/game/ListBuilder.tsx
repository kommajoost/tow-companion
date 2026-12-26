import { useEffect, useMemo, useRef, useState } from 'react';
import { usePersistentState } from '../../store';
import { TOW, towFont, engraved } from '../../design/tow';
import { findUnit, validate, type OwbArmy, type OwbUnit, type BuilderList, type MagicItemsData, type CompositionRules } from '../../lib/owbBuilder';
import { compName } from '../../lib/armies';
import { troopTypeName } from '../../lib/troopTypes';
import { BuilderFlow } from '../builder/BuilderFlow';
import { NewListSetup, type NewListValues } from './NewListSetup';
import { fmt } from '../builder/primitives';
import { CeledonPanel } from './CeledonPanel';
import { LockedListView } from './LockedListView';
import { TegenLegerKaarten } from './TegenLegerKaarten';
import { codeUitInvoer, neemGedeeldeCode, openGedeeldeLijst, type GedeeldeLijst } from '../../lib/listShare';
import { isTegenLijst, neemTegenLijst, onthoudTotInlog, openTegenLijst, TegenFout, vergeetWachtendeTegenLijst, wachtendeTegenLijst } from '../../lib/tegenLijst';
import { useAuth } from '../../lib/auth';
import { herstelUnitId } from '../../lib/legacyUnitIds';
import { ListSettings } from './ListSettings';
import { useCampagnes, staatOpSlot, isCampagneLijst, hoortBijCampagneOud, zetEersteCampagneLijst, verversCampagnes } from '../../lib/campaign';
import { useListSync } from '../../listSync';
import { setPersisted } from '../../store';
import { COMPOSITION_RULES } from '../../lib/owbBuilder';
import { useBackClose } from '../../lib/backStack';
import { useData } from '../../data';
import { getRuleIndex, resolveOptionSlug, resolveRuleSlug, splitCompoundLabel } from '../../lib/armyRules';
import { useUI } from '../../state';
import { mergeMountDetails, mergeExtraItems, mergeExtraMagicText, itemsFor, catalogueFor, compRulesFor, applyOverlayMagicText, applyOverlayMountText, applyOverlayStatIndex, hasOverlay, isOverlay, mercenarySources, overlayCompsFor, overlayStatsFor, OVERLAY_FILES, type CompositionOverlay, type MountProfileText } from '../../lib/overlays';
import { InfoSheet, type InfoSheetData } from './InfoSheet';
import type { MagicText } from '../../lib/builderToArmy';
import { magicItemRules } from '../../lib/builderToArmy';
import { extraMountSleutels } from '../../lib/statSleutel';
import { serverPunten } from '../../lib/renderedLists';
import { helftVan, isVersterkingLijst, maakVersterkingLijst, versterkingBasis } from '../../lib/versterking';
import { useAanraakSlepen } from './useAanraakSlepen';
import type { LijstWissel } from '../../lib/kopVegen';

const BASE = import.meta.env.BASE_URL;
const eb = engraved as React.CSSProperties;
const goldGrad = `linear-gradient(180deg, ${TOW.goldBright} 0%, ${TOW.gold} 55%, ${TOW.goldDeep} 100%)`;

/** "12 Sep" — kort genoeg voor een bandje. Een lege of onleesbare stempel levert '' op, en dan laat
 *  de aanroeper die helft van de zin gewoon weg in plaats van "Invalid Date" te tonen. */
const kortDatum = (iso: string): string => {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// Multi-army list builder. This file owns the army registry (index.json), each army's composition +
// item-list metadata (the-old-world.json), an on-demand per-army catalogue cache, and the "My lists"
// collection (saved locally). The open list is edited in <BuilderFlow> (src/components/builder/);
// each list carries its own army.
const FALLBACK_ARMY = 'dark-elves';

interface SavedList extends BuilderList {
  id: string; name: string; army: string; createdAt: number; updatedAt: number; groupId?: string | null;
  // OUDE campagnevelden (t/m 03-10-2026). Sinds 04-10 schrijft de Companion ze niet meer: welke lijst
  // de campagnelijst is, bepaalt de server-wijzer (isCampagneLijst in lib/campaign.ts). Ze blijven in
  // het type omdat oude lijsten ze nog dragen; ze worden alleen nog gelezen (terugval op een server
  // zonder wijzers, en het voorstel voor de eerste wijzer hieronder) en bij een kopie weggehaald.
  campaign?: boolean; campaignSpeler?: string; campaignNaam?: string; campaignFase?: number;
  campaignKey?: string;
  /** Campagne: de BEREKENDE puntensom van deze lijst (incl. magic items). `points` is alleen het
   *  DOEL (de fase-cap waarop de lijst is aangemaakt); de campagne heeft de echte som nodig om te
   *  toetsen of de lijst binnen 500 + 250×(Act−1) blijft. Alleen gezet voor campagne-lijsten, en
   *  alleen als de som betrouwbaar te berekenen is (zie het effect in ListBuilder). */
  computedPoints?: number;
}
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

// OWB's normalizeRuleName (rules index is keyed by this) + a final-word singular fallback.
interface StatRow { Name: string; M: string; WS: string; BS: string; S: string; T: string; W: string; I: string; A: string; Ld: string }
let statIndexCache: Record<string, { stats?: StatRow[]; troopType?: string }> | null = null;
type MountText = Record<string, MountProfileText>;
const normMountTag = (s: string) => (s || '').toLowerCase().replace(/ *\([^)]*\) */g, '')
  .replace(/[{}[\]*]/g, '').replace(/^[0-9]+x /g, '').replace(/\s+/g, ' ').trim();
const normMountProfile = (s: string) => (s || '').toLowerCase().replace(/\{[^}]*\}/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// Per-army metadata from the-old-world.json: which compositions it offers + which magic-item lists.
/** Eén huurlingen-bron: units die je uit `army` mag inhuren. */
interface MercBron { army: string; units: string[] }
interface ArmyMeta {
  comps: string[];
  items: string[];
  /** Welke huurlingen deze army per COMPOSITIE mag inhuren — OWB's eigen veld uit
   *  the-old-world.json, dat we tot 04-08 wegggooiden bij het inlezen. De units zelf staan gewoon in
   *  de catalogus van hun eigen leger; dit is puur een verwijzing. Vandaar dat een Dark Elves-speler
   *  geen Badlands Ogre Bulls kon toevoegen terwijl de regels dat wel toestaan. */
  mercenaries: Record<string, MercBron[]>;
}

export function ListBuilder() {
  // De oude builder (BuilderWorkspace, achter de vlag `tow:builder-v2`) is op 04-10-2026 verwijderd:
  // hij miste het krimp-budget en toonde campagneregels die niet meer gelden. BuilderFlow is de enige
  // builder; de oude vlag-sleutel ruimt main.tsx bij het opstarten op.
  const { rules, lores, setRuleOverlay } = useData();
  const { openRule } = useUI();
  const ruleIdx = useMemo(() => getRuleIndex(rules ?? {}), [rules]);

  const [armies, setArmies] = useState<{ slug: string; name: string }[]>([]);
  const [metaByArmy, setMetaByArmy] = useState<Record<string, ArmyMeta>>({});
  const [catalogues, setCatalogues] = useState<Record<string, OwbArmy>>({}); // slug → catalogue (on demand)
  const [itemsData, setItemsData] = useState<MagicItemsData | null>(null);
  /** De 0-X-beperkingen per compositie (OWB's rules.js, gesynchroniseerd). Null tot geladen: dan
   *  wordt er simpelweg nog niet op getoetst in plaats van ten onrechte te waarschuwen. */
  const [compRules, setCompRules] = useState<CompositionRules | null>(null);
  const [statIdx, setStatIdx] = useState<Record<string, { stats?: StatRow[]; troopType?: string }> | null>(statIndexCache);
  const [baseMountText, setBaseMountText] = useState<MountText>({});
  // Magic-item flavour + rules text, keyed by item slug. The rule SCRAPE has no page for magic items at
  // all, so this file is the only source for what an item does — without it the eye on every magic item
  // and banner has nothing to open.
  const [baseMagicText, setBaseMagicText] = useState<MagicText>({});
  const [mountInfo, setMountInfo] = useState<InfoSheetData | null>(null);
  const [lists, setLists] = usePersistentState<SavedList[]>('tow:lists', []);
  const [groups, setGroups] = usePersistentState<{ id: string; name: string }[]>('tow:list-groups', []);
  const [activeId, setActiveId] = usePersistentState<string | null>('tow:builder-active', null);

  // ── EEN GEDEELDE LIJST BEKIJKEN ────────────────────────────────────────────────────────────────
  // "alleen bekijken, niet aanpassen" (Joost, 12-09). Daarom staat dit ALLEEN in het geheugen: geen
  // usePersistentState, niets in `tow:lists`, niets in welke andere opgeslagen gebruikersdata dan
  // ook. Wie de app herlaadt is de gedeelde lijst kwijt en opent hem opnieuw met de code — precies
  // goed, want het is de lijst van iemand anders en hij hoort niet stilletjes in jouw kast te
  // belanden.
  //
  // Hij opent HIER en niet in een eigen schermpje omdat dit bestand de catalogus, de
  // compositie-overlays en de magic-item-data bezit. Een gedeelde Renegade V2-lijst moet bij de
  // ontvanger op exact dezelfde punten uitkomen als bij de eigenaar, en dat lukt alleen als hij door
  // dezelfde molen gaat als een eigen lijst.
  const [gedeeld, setGedeeld] = useState<GedeeldeLijst | null>(null);
  const [gedeeldLaden, setGedeeldLaden] = useState(false);
  const [gedeeldFout, setGedeeldFout] = useState<string | null>(null);
  /** Dezelfde fout, maar van een DEEP-LINK. Die verdient een eigen scherm: de inline melding hangt
   *  onder de "My lists"-kop, en wie een dode deel-link opent terwijl hij zelf een lijst openstaan
   *  heeft, ziet gewoon zijn builder en zou nooit te weten komen dat er iets mis ging (gemeten in de
   *  browser, 12-09). */
  const [gedeeldLinkFout, setGedeeldLinkFout] = useState<string | null>(null);
  const [codeVeld, setCodeVeld] = useState<string | null>(null); // null = het invoerveldje staat dicht

  // ── HET LEGER VAN JE TEGENSTANDER (31-10-2026) ───────────────────────────────────────────────
  // Binnengekomen via `?tegenlijst=<battle-id>` vanaf het battle-overzicht van de campagne. Hij
  // landt in DEZELFDE `gedeeld`-state als een gedeelde lijst (een `TegenLijst` is een `GedeeldeLijst`
  // met de markering `tegen`), zodat catalogus, overlay en terugknop vanzelf meedoen; alleen de band
  // bovenaan en het label van de foutmelding kijken naar het verschil. Net als een gedeelde lijst
  // staat hij alleen in het geheugen: het is het leger van een ander en hoort niet in `tow:lists`.
  /** Het battle-id waarvan het leger nog opgehaald moet worden. Blijft staan zolang de speler niet
   *  ingelogd is, zodat een sessie die later binnenkomt hem alsnog ophaalt. */
  const [tegenVraag, setTegenVraag] = useState<number | null>(null);
  /** Kwam de deep-link-fout van een tegenstanderslink? Dan zegt het label erboven dat ook. */
  const [linkFoutTegen, setLinkFoutTegen] = useState(false);
  const { session, loading: authLoading } = useAuth();

  const [setupOpen, setSetupOpen] = useState(false);
  /** Open het instellingen-blad van de open lijst (naam + army composition). */
  const [instellingenOpen, setInstellingenOpen] = useState(false);
  // Naar welke kant er net geveegd is: de nieuwe lijst schuift van die kant binnen. Kort daarna weer 0,
  // anders speelt het binnenschuiven opnieuw elke keer dat je van een unit terugkomt op de roster.
  const [veegRichting, setVeegRichting] = useState<1 | -1 | 0>(0);
  useEffect(() => {
    if (!veegRichting) return;
    const t = setTimeout(() => setVeegRichting(0), 400);
    return () => clearTimeout(t);
  }, [veegRichting, activeId]);
  // De campagne(s) van het ingelogde account — bepaalt de band bovenaan en of een lijst op slot staat.
  const { actief: campagne } = useCampagnes();
  const sync = useListSync();
  const [dragOver, setDragOver] = useState<string | null>(null); // section id being hovered (group id, or '__ungrouped__')
  const [dragOverCard, setDragOverCard] = useState<{ id: string; before: boolean } | null>(null); // card hovered during a reorder drag (+ which edge)
  const [collapsed, setCollapsed] = usePersistentState<string[]>('tow:list-groups-collapsed', []); // collapsed section ids
  type Ordening = 'groups' | 'faction' | 'points';
  // Hoe het overzicht is ingedeeld. Mappen zijn de standaard en de enige met slepen; factie en
  // punten zijn afgeleid uit de lijsten zelf en veranderen niets aan de mappen eronder.
  const [ordening, setOrdening] = usePersistentState<Ordening>('tow:list-organise', 'groups');
  const toggleCollapse = (id: string) => setCollapsed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  // In-app Back: each navigable layer owns one history entry (deepest registers last → handled first).
  useBackClose(!!activeId, () => setActiveId(null)); // open builder → back to My lists
  useBackClose(setupOpen, () => setSetupOpen(false)); // new-list dialog
  useBackClose(!!gedeeld, () => setGedeeld(null)); // gedeelde lijst → terug naar My lists
  useBackClose(!!gedeeldLinkFout, () => setGedeeldLinkFout(null)); // dode deel-link → weg met de melding

  // Army registry + per-army comps/items + the army-agnostic stat index + magic-items data.
  useEffect(() => {
    fetch(`${BASE}owb/index.json`).then((r) => r.json()).then((idx) => {
      if (Array.isArray(idx?.armies)) setArmies(idx.armies.map((a: { slug: string; name: string }) => ({ slug: a.slug, name: a.name })));
    }).catch(() => {});
    fetch(`${BASE}owb/composition-rules.json`).then((r) => r.json()).then((r) => setCompRules(r)).catch(() => {});
    fetch(`${BASE}owb/the-old-world.json`).then((r) => r.json()).then((m) => {
      const map: Record<string, ArmyMeta> = {};
      for (const a of (m.armies ?? [])) map[a.id] = {
        comps: Array.isArray(a.armyComposition) ? a.armyComposition : [a.id],
        items: Array.isArray(a.items) ? a.items : [],
        mercenaries: (a.mercenaries && typeof a.mercenaries === 'object') ? a.mercenaries : {},
      };
      setMetaByArmy(map);
    }).catch(() => {});
    // + extra-items.json: wat New Recruit heeft en OWB niet (24-11-2026, The Briar-bow). Ontbreekt dat
    // bestand, dan blijft de OWB-catalogus gewoon werken.
    Promise.all([
      fetch(`${BASE}owb/magic-items.json`).then((r) => r.json()),
      fetch(`${BASE}extra-items.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([items, extra]) => setItemsData(mergeExtraItems(items, extra))).catch(() => setItemsData(null));
    // mount-text (regelnamen) + mount-details (armour value, base, equipment per model), 22-11-2026.
    // Ontbreekt mount-details, dan blijft mount-text gewoon werken.
    Promise.all([
      fetch(`${BASE}owb/mount-text.json`).then((r) => r.json()),
      fetch(`${BASE}mount-details.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([text, details]) => setBaseMountText(mergeMountDetails(text, details))).catch(() => {});
    Promise.all([
      fetch(`${BASE}owb/magic-item-text.json`).then((r) => r.json()),
      fetch(`${BASE}extra-item-text.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([text, extra]) => setBaseMagicText(mergeExtraMagicText(text, extra))).catch(() => {});
    if (statIndexCache) setStatIdx(statIndexCache);
    else fetch(`${BASE}owb/rules-index.json`).then((r) => r.json()).then((idx) => { statIndexCache = idx; setStatIdx(idx); }).catch(() => {});
  }, []);

  /** Haal een gedeelde lijst op en zet hem in beeld. Faalt hij, dan komt de melding uit
   *  `openGedeeldeLijst` zelf — die is al in leesbaar Engels geschreven. */
  const haalGedeeld = (code: string, uitUrl = false) => {
    setGedeeldLaden(true);
    setGedeeldFout(null);
    setGedeeldLinkFout(null);
    setLinkFoutTegen(false); // een fout van een deel-link heet weer "Shared list"
    openGedeeldeLijst(code)
      .then((g) => { setGedeeld(g); setCodeVeld(null); })
      .catch((e: unknown) => {
        const m = e instanceof Error ? e.message : 'Could not open that shared list.';
        if (uitUrl) setGedeeldLinkFout(m); else setGedeeldFout(m);
      })
      .finally(() => setGedeeldLaden(false));
  };

  // Binnenkomen via een deel-link: /?lijst=<code>. De parameter wordt door `gedeeldeCodeUitUrl` uit
  // de adresbalk gehaald (zelfde vorm als ?army= en ?battle= in AppShell), zodat een herlaadbeurt
  // hem niet opnieuw afvuurt en er geen code van een ander in je adresbalk blijft staan.
  useEffect(() => {
    // VERBRUIKEND lezen: dit scherm mount opnieuw bij elke tabwissel, en anders zou dezelfde
    // gedeelde lijst bij elke terugkeer naar Army opnieuw openklappen.
    const code = neemGedeeldeCode();
    if (code) haalGedeeld(code, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Binnenkomen via `?tegenlijst=<battle-id>`, of terugkomen op Army met een link die nog op
  // inloggen wachtte (zie `onthoudTotInlog` in lib/tegenLijst). Hier alleen VASTLEGGEN wat er
  // opgehaald moet worden; het ophalen zelf wacht in het effect hieronder op de auth-store.
  useEffect(() => {
    const id = neemTegenLijst() ?? wachtendeTegenLijst();
    if (id) setTegenVraag(id);
  }, []);

  /** Haal het leger van de tegenstander op en zet het in dezelfde leesweergave als een gedeelde
   *  lijst. Fouten gaan naar hetzelfde eigen scherm als een dode deel-link. */
  const haalTegen = (battleId: number) => {
    setGedeeldLaden(true);
    setGedeeldLinkFout(null);
    openTegenLijst(battleId)
      .then((t) => {
        vergeetWachtendeTegenLijst();
        setTegenVraag(null);
        setLinkFoutTegen(false);
        setGedeeld(t);
      })
      .catch((e: unknown) => {
        const nietIngelogd = e instanceof TegenFout && e.code === 'NIET_INGELOGD';
        // Niet ingelogd: het id BLIJFT staan, zowel hier (een sessie die binnenkomt terwijl Army
        // openstaat, haalt hem meteen op) als in de module (wie eerst naar Settings gaat om in te
        // loggen, krijgt hem bij terugkeer op Army). Elke andere fout is definitief voor deze link.
        if (nietIngelogd) onthoudTotInlog(battleId);
        else { vergeetWachtendeTegenLijst(); setTegenVraag(null); }
        setLinkFoutTegen(true);
        setGedeeldLinkFout(e instanceof Error ? e.message : "Could not load your opponent's army.");
      })
      .finally(() => setGedeeldLaden(false));
  };

  // Pas ophalen als de auth-store weet of er een sessie is: bij het openen van de app wordt een
  // bewaarde sessie eerst nog hersteld, en dan zou een te vroege aanroep onterecht "Sign in" zeggen.
  // `!!session` als afhankelijkheid: komt er alsnog een sessie bij (inloggen terwijl Army openstaat),
  // dan draait dit opnieuw voor de link die nog wachtte.
  const ingelogd = !!session;
  useEffect(() => {
    if (tegenVraag === null || authLoading) return;
    haalTegen(tegenVraag);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tegenVraag, authLoading, ingelogd]);

  // One-time migration: fold an earlier single saved list (`tow:builder-de`) into the collection.
  useEffect(() => {
    if (lists.length > 0) return;
    try {
      const legacy = JSON.parse(localStorage.getItem('tow:builder-de') || 'null');
      if (legacy && Array.isArray(legacy.entries) && legacy.entries.length) {
        const id = newId('l');
        setLists([{ id, name: 'My list', army: FALLBACK_ARMY, composition: legacy.composition || 'dark-elves', rule: legacy.rule || 'open-war', points: legacy.points || 2000, entries: legacy.entries, createdAt: Date.now(), updatedAt: Date.now() }]);
        localStorage.removeItem('tow:builder-de');
      }
    } catch { /* ignore */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps


  // ── Composition overlays (Renegade Legacy Pack) ────────────────────────────────────────────────
  // Een pack is een PRIJS-patch op de OWB-catalogus, per compositie-id. We laden ze voor de compositie
  // van ELKE opgeslagen lijst, niet alleen de open lijst: de puntensom die de campagne beoordeelt moet
  // exact het getal zijn dat de builder toont, en de builder toont de herprijsde versie. Deed hij dat
  // niet, dan zag je "496/500 legal" in de builder en "501/500, over de cap" in de campagne-band.
  // Een ontbrekend of kapot bestand degradeert naar "geen overlay", zodat een slechte deploy nooit
  // iemand zijn lijst kan blokkeren.
  const [overlays, setOverlays] = useState<Record<string, CompositionOverlay>>({});
  useEffect(() => {
    // Ook de compositie van een GEDEELDE lijst. Zonder zijn overlay rekent een Renegade V2-lijst met
    // de legacy-prijzen van het basisleger door, en dan ziet de ontvanger stilletjes andere punten
    // dan de eigenaar — precies de stille afwijking die dit bestand overal probeert te vermijden.
    const composities = gedeeld ? [...lists.map((l) => l.composition), gedeeld.lijst.composition] : lists.map((l) => l.composition);
    const nodig = Array.from(new Set(composities.filter((c) => c && hasOverlay(c) && !overlays[c])));
    if (nodig.length === 0) return;
    let cancelled = false;
    Promise.all(nodig.map((comp) => fetch(`${BASE}renegade/${OVERLAY_FILES[comp]}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (isOverlay(j) ? ([comp, j] as const) : null))
      .catch(() => null)))
      .then((paren) => {
        if (cancelled) return;
        const add: Record<string, CompositionOverlay> = {};
        for (const pr of paren) if (pr) add[pr[0]] = pr[1];
        if (Object.keys(add).length) setOverlays((m) => ({ ...m, ...add }));
      });
    return () => { cancelled = true; };
  }, [lists, overlays, gedeeld]);

  // ── REPARATIE: unit-id's uit de teruggedraaide OWB-sync (15-09) ──────────────────────────────
  // Tussen 7 en 15 september stond er een herstructurering van Old World Builder in de catalogus,
  // waarin elke unit een tweede regel kreeg met een `…-renegade`-id. Wie in die week een unit uit
  // die tweede regel koos, heeft nu een id dat nergens meer bestaat — en zo'n entry valt stil uit
  // zijn lijst, inclusief punten en campagne-XP. Zie lib/legacyUnitIds.ts voor het hele verhaal.
  //
  // Draait pas als de catalogus van dát leger binnen is (anders zou "bestaat niet" alleen maar
  // betekenen "nog niet geladen"), verandert alleen entries die echt kapot zijn, en raakt
  // `updatedAt` niet aan: dit is een reparatie, geen bewerking van de speler.
  useEffect(() => {
    const raak = new Map<string, Record<string, string>>();
    for (const l of lists) {
      const cat = catalogues[l.army];
      if (!cat) continue;
      const ids = new Set<string>();
      for (const arr of Object.values(cat as Record<string, unknown>)) {
        if (Array.isArray(arr)) for (const u of arr as { id?: string }[]) if (u?.id) ids.add(u.id);
      }
      const overlay = hasOverlay(l.composition) ? overlays[l.composition] : null;
      for (const arr of Object.values(overlay?.addedUnits ?? {})) {
        if (Array.isArray(arr)) for (const u of arr as { id?: string }[]) if (u?.id) ids.add(u.id);
      }
      if (ids.size === 0) continue;
      const perEntry: Record<string, string> = {};
      for (const e of l.entries) {
        const nieuwId = herstelUnitId(e.unitId, (k) => ids.has(k));
        if (nieuwId) perEntry[e.uid] = nieuwId;
      }
      if (Object.keys(perEntry).length) raak.set(l.id, perEntry);
    }
    if (raak.size === 0) return;
    setLists((ls) => ls.map((l) => {
      const perEntry = raak.get(l.id);
      if (!perEntry) return l;
      return { ...l, entries: l.entries.map((e) => (perEntry[e.uid] ? { ...e, unitId: perEntry[e.uid] } : e)) };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, catalogues, overlays]);


  /** De puntensom van een lijst zoals de BUILDER hem berekent — inclusief de herprijzing van een
   *  Renegade-compositie. `null` = nog niet te bepalen (catalogus of overlay nog niet binnen); dan
   *  schrijven we liever niets dan een verkeerd getal. */
  // Onthouden per lijst (25-12-2026): elke kaart vroeg dit bij elke schermverversing opnieuw. Een bewerkte
  // lijst is altijd een nieuw object, dus het oude getal kan niet blijven hangen; komt er andere data of een
  // andere overlay binnen, dan telt hij opnieuw.
  const puntenCache = useRef(new WeakMap<SavedList, { cat: OwbArmy; itemsData: MagicItemsData; ov: CompositionOverlay | null; total: number }>());
  const puntenVan = (l: SavedList): number | null => {
    const cat = catalogues[l.army];
    if (!cat || !itemsData) return null;
    let c: OwbArmy = cat;
    let items: MagicItemsData = itemsData;
    let ov: CompositionOverlay | null = null;
    if (hasOverlay(l.composition)) {
      ov = overlays[l.composition] ?? null;
      if (!ov || ov.baseArmy !== l.army) return null; // overlay nodig maar (nog) niet bruikbaar
    }
    const bekend = puntenCache.current.get(l);
    if (bekend && bekend.cat === cat && bekend.itemsData === itemsData && bekend.ov === ov) return bekend.total;
    // itemsFor (16-10-2026): overlay plus de compositie-tag van de items -- dit getal gaat als
    // computedPoints naar de campagne en moet dus exact de builder volgen.
    items = itemsFor(itemsData, l.composition, ov);
    c = catalogueFor(cat, l.composition, ov);
    // findUnit, niet c[k].find (22-09-2026). Dit was de ACHTSTE lookup, en de gevaarlijkste: hij
    // schrijft `computedPoints`, en dat veld is wat de CAMPAGNE-server als puntensom leest
    // (towc_lijst_diff: v_punten := computedPoints). Stond een entry-id niet in zijn eigen categorie
    // -- na een catalogus-verschuiving, zie findUnit -- dan viel die unit hier stil weg en schreef dit
    // scherm een te laag totaal naar de cloud, terwijl de builder zelf al het juiste getal toonde.
    // Tim zag 648/750 in het overzicht en 750/750 in de lijst; de server geloofde de 648.
    const total = validate(l, (k, id) => findUnit(c, k, id), items).total;
    puntenCache.current.set(l, { cat, itemsData, ov, total });
    return total;
  };

  // ── Campagne: de ECHTE puntensom meeschrijven (`computedPoints`) ────────────────────────────────
  // De campagne moet kunnen toetsen of een campagne-lijst binnen de fase-cap valt, maar `points` is
  // enkel het DOEL waarop de lijst is aangemaakt — niet de som. Dit scherm is de betrouwbaarste plek:
  // het bezit `tow:lists`, laadt de catalogus én de overlay van elke army/compositie die voorkomt, dus
  // de som klopt inclusief items en herprijzing — ook voor lijsten die je niet openslaat (bv. van een
  // ander device gesynct). `updatedAt` bumpen we bewust niet (afgeleide waarde, geen bewerking); de
  // list-sync pikt de wijziging op via de snapshot en duwt het veld mee naar `tow_lists`.
  useEffect(() => {
    const sommen = new Map<string, number>();
    for (const l of lists) {
      // 04-10-2026: alleen DE campagnelijst (de server-wijzer); dit getal leest towc_lijst_diff.
      if (!isCampagneLijst(l, campagne)) continue;
      const exact = puntenVan(l);
      const t2 = exact == null ? null : serverPunten(exact); // de server leest een heel getal
      if (t2 != null && l.computedPoints !== t2) sommen.set(l.id, t2);
    }
    if (sommen.size === 0) return;
    setLists((ls) => ls.map((l) => {
      const t2 = sommen.get(l.id);
      return t2 === undefined ? l : { ...l, computedPoints: t2 };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, catalogues, itemsData, overlays, setLists, campagne]);

  // ── Campagne: DE campagnelijst (04-10-2026) ─────────────────────────────────────────────────────
  // Besluit Joost: "Er is altijd maar 1 campagnelijst en dat is die in het gele vak." Welke dat is,
  // bepaalt de SERVER (de wijzer towc_campagne_slot, als `slotLijstId` in de context). Geen markering
  // meer op de lijst, dus een kopie, een import of een nieuwe lijst kan er nooit vanzelf in belanden.
  // De speler kan hem niet wisselen of leegmaken; alleen de campaign master zet hem om.
  const factieSlug = campagne?.speler.factieSlug ?? null;
  const campagneLijsten = campagne ? lists.filter((l) => isCampagneLijst(l, campagne)) : [];

  // ── De EERSTE campagnelijst, voor een speler die nog geen wijzer heeft ─────────────────────────
  // Er is niets te kiezen (factie, cap en regel komen van de campagne), dus dit gebeurt vanzelf:
  //   1. lokaal: een oude gemarkeerde lijst van zijn eigen factie als die er is (van vóór 04-10; niet-
  //      leeg eerst, dan de laatst bewerkte, zoals de oude server koos), anders een nieuwe lege lijst;
  //   2. server: zodra die in de cloud staat, towc_campagne_slot_eerste. De server zet de wijzer maar
  //      één keer. Was een ander apparaat net eerder (SLOT_BEZET), dan gaat onze verse, nog lege lijst
  //      weer weg; daarmee is de race van 16-09 (Yannick, Tim) in de kern dicht.
  // Het lopende voorstel staat in localStorage, zodat een tabwissel halverwege geen tweede lijst maakt.
  // Voorwaarden voor stap 1: sync aan en een keer opgehaald (anders kennen we de lijsten van deze
  // speler niet, en zonder cloud kan de server de lijst nooit zien), de catalogus-metadata binnen, en
  // een vaste factie die in de catalogus bestaat.
  const geenWijzer = !!campagne && campagne.slotBekend && !campagne.slotLijstId;
  const [eersteLijst, setEersteLijst] = usePersistentState<{ id: string; nieuw: boolean; key: string } | null>('tow:campagne-eerste', null);
  const [eersteFout, setEersteFout] = useState<string | null>(null);
  const eersteBezig = useRef(false);
  const eerstePogingen = useRef(0);

  useEffect(() => {
    if (!campagne || !factieSlug || !geenWijzer) return;
    if (eersteLijst && eersteLijst.key === campagne.key && lists.some((l) => l.id === eersteLijst.id)) return;
    if (!sync.key || sync.status !== 'synced' || !sync.lastSyncedAt) return;
    if (armies.length === 0 || Object.keys(metaByArmy).length === 0) return;
    if (!campagne.factieVast || !armies.some((a) => a.slug === factieSlug)) return;
    eerstePogingen.current = 0;
    setEersteFout(null);
    const oud = lists
      .filter((l) => l.army === factieSlug && hoortBijCampagneOud(l, campagne))
      .sort((a, b) => Number((b.entries?.length ?? 0) > 0) - Number((a.entries?.length ?? 0) > 0)
        || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
    if (oud) { setEersteLijst({ id: oud.id, nieuw: false, key: campagne.key }); return; }
    // Bewust metaByArmy en niet compsByArmy: die laatste wordt hieronder pas berekend, en de
    // overlay-composities (Renegade-pack) zijn hier toch niet wat je als campagne-default wilt.
    const comps = metaByArmy[factieSlug]?.comps ?? [factieSlug];
    const regels = campagne.compositie.filter((id) => COMPOSITION_RULES.some((r) => r.id === id));
    const id = newId('l');
    setLists((ls) => [{
      id, name: `${campagne.label} army`, army: factieSlug, composition: comps[0] ?? factieSlug,
      rule: regels[0] ?? 'open-war', points: campagne.puntenCap, entries: [],
      createdAt: Date.now(), updatedAt: Date.now(),
    }, ...ls]);
    setEersteLijst({ id, nieuw: true, key: campagne.key });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campagne, factieSlug, geenWijzer, sync.key, sync.status, sync.lastSyncedAt, armies, metaByArmy, lists, eersteLijst]);

  useEffect(() => {
    if (!campagne || !eersteLijst || eersteLijst.key !== campagne.key) return;
    // De wijzer staat er al (een ander apparaat, of de campaign master): niets meer te doen.
    if (!geenWijzer) { setEersteLijst(null); return; }
    if (!lists.some((l) => l.id === eersteLijst.id)) { setEersteLijst(null); return; }
    if (sync.status !== 'synced' || eersteBezig.current) return;
    if (eerstePogingen.current >= 3) return;
    eersteBezig.current = true;
    eerstePogingen.current += 1;
    const voorstel = eersteLijst;
    void (async () => {
      try {
        // De server wijst alleen een lijst aan die al in de cloud van dit account staat.
        await sync.pushNow();
        const r = await zetEersteCampagneLijst(voorstel.id);
        if (r.ok || r.fout === 'SLOT_BEZET') {
          // Een ander apparaat was eerder: onze verse lijst is overbodig, zolang er niets in zit.
          if (!r.ok && voorstel.nieuw) {
            setLists((ls) => ls.filter((l) => !(l.id === voorstel.id && (l.entries?.length ?? 0) === 0)));
          }
          setEersteFout(null);
          // Eerst de context verversen: met de wijzer erin wist het effect hierboven het voorstel zelf.
          // Zelf eerst op null zetten gaf een gat waarin `geenWijzer` nog waar was en stap 1 een
          // tweede lijst aanmaakte.
          await verversCampagnes();
        } else if (r.fout === 'LIJST_NIET_GEVONDEN') {
          // Nog niet in de cloud: de volgende sync probeert het opnieuw (hooguit drie keer).
          if (eerstePogingen.current >= 3) setEersteFout('LIJST_NIET_GEVONDEN');
        } else {
          setEersteFout(r.fout ?? 'CAMPAGNE_FOUT');
        }
      } catch {
        if (eerstePogingen.current >= 3) setEersteFout('VERBINDING');
      } finally {
        eersteBezig.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campagne, eersteLijst, geenWijzer, lists, sync.status, sync.lastSyncedAt]);

  /** Opnieuw proberen na een mislukte eerste wijzer (knop in het gele vak). */
  const probeerEersteOpnieuw = () => {
    eerstePogingen.current = 0;
    setEersteFout(null);
    if (eersteLijst) setEersteLijst({ ...eersteLijst });
  };

  // ── Campagne: de puntenlimiet van een campagne-lijst volgt de Act ───────────────────────────────
  // `points` is het doel waartegen de builder valideert. Voor een campagne-lijst is dat NIET vrij: het
  // is de fase-cap (500 + 250×(Act−1)). Schuift de Act op, dan moet het doel mee, anders staat een
  // legale lijst van 750 punten in Act 2 "over budget". Dit hoort hier en niet in een builder-scherm:
  // ListBuilder bezit `tow:lists`, dus het geldt in elke builder-versie en ook voor een lijst die je
  // niet openslaat. Alleen de lijst van de ACTIEVE campagne — een lijst van een andere campagne heeft
  // een andere cap en wordt hier dus met rust gelaten.
  // Hetzelfde geldt voor de compositieregel (25-10-2026, Joost): Act 1-2 is Battle March, vanaf Act 3
  // Combined Arms + Grand Melee. Staat de regel van de lijst niet in wat de campagne nu toestaat, dan
  // gaat hij naar de eerste toegestane — anders bleef iedereen in Act 3 op Battle March staan.
  useEffect(() => {
    if (!campagne) return;
    const regels = campagne.compositie.filter((id) => COMPOSITION_RULES.some((r) => r.id === id));
    const regelFout = (l: SavedList) => regels.length > 0 && !regels.includes(l.rule);
    const raak = lists.filter((l) => isCampagneLijst(l, campagne) && (l.points !== campagne.puntenCap || regelFout(l)));
    if (raak.length === 0) return;
    const ids = new Set(raak.map((l) => l.id));
    setLists((ls) => ls.map((l) => (ids.has(l.id)
      ? { ...l, points: campagne.puntenCap, rule: regelFout(l) ? regels[0] : l.rule }
      : l)));
  }, [campagne, lists, setLists]);

  const active = lists.find((l) => l.id === activeId) || null;

  /** DE LIJST DIE IN BEELD IS. Alles hieronder — welke catalogus geladen wordt, welke overlay erop
   *  gaat, welke statlines en magic-item-teksten gelden — hing aan de ACTIEVE lijst. Een gedeelde
   *  lijst hoort door exact dezelfde molen, anders krijgt de ontvanger de verkeerde prijzen te zien.
   *  De gedeelde lijst wint als hij openstaat: dat is dan ook wat er gerenderd wordt. */
  const zichtbaar: { army: string; composition: string } | null = gedeeld ? gedeeld.lijst : active;

  // Load the VISIBLE list's army catalogue on demand (cache by slug) before opening the workspace.
  const activeArmySlug = zichtbaar?.army ?? null;
  useEffect(() => {
    if (!activeArmySlug || catalogues[activeArmySlug]) return;
    let cancelled = false;
    fetch(`${BASE}owb/${activeArmySlug}.json`).then((r) => r.json()).then((c) => { if (!cancelled) setCatalogues((m) => ({ ...m, [activeArmySlug]: c })); }).catch(() => {});
    return () => { cancelled = true; };
  }, [activeArmySlug, catalogues]);

  // ── Huurlingen ─────────────────────────────────────────────────────────────────────────────────
  // Een huurling staat in de catalogus van ZIJN EIGEN leger; de metadata zegt alleen wie hem mag
  // inhuren, per compositie. Dus eerst die bron-legers binnenhalen, en daarna de units erbij zoeken.
  /** De bron-legers die de compositie van de open lijst nodig heeft. */
  const mercBronnen = useMemo<MercBron[]>(() => {
    if (!zichtbaar) return [];
    const perComp = metaByArmy[zichtbaar.army]?.mercenaries;
    // Een Renegade V2-pack kan zijn huurlingen zelf noemen (29-10-2026, Vampire Counts: Free Company
    // Militia en Empire Archers); de OWB-metadata kent alleen de Legacy-compositie.
    return mercenarySources(perComp, zichtbaar.army, zichtbaar.composition, overlays[zichtbaar.composition]);
  }, [zichtbaar, metaByArmy, overlays]);

  useEffect(() => {
    const need = Array.from(new Set(mercBronnen.map((b) => b.army))).filter((s) => s && !catalogues[s]);
    if (!need.length) return;
    let cancelled = false;
    Promise.all(need.map((slug) =>
      fetch(`${BASE}owb/${slug}.json`).then((r) => r.json()).then((c) => [slug, c] as const).catch(() => null)))
      .then((paren) => {
        if (cancelled) return;
        const verse = paren.filter((p): p is readonly [string, OwbArmy] => !!p);
        if (verse.length) setCatalogues((m) => ({ ...m, ...Object.fromEntries(verse) }));
      });
    return () => { cancelled = true; };
  }, [mercBronnen, catalogues]);

  /** De huurlingen-units zelf, opgezocht in het bron-leger. Een unit die (nog) niet te vinden is —
   *  catalogus nog aan het laden, of een id dat OWB hernoemde — wordt overgeslagen: liever een
   *  kortere lijst dan een rij die nergens op slaat. */
  const mercUnits = useMemo(() => {
    const uit: OwbUnit[] = [];
    for (const bron of mercBronnen) {
      const cat = catalogues[bron.army];
      if (!cat) continue;
      const alle = Object.values(cat).filter(Array.isArray).flat() as OwbUnit[];
      for (const id of bron.units) {
        const u = alle.find((x) => x && x.id === id);
        // De naam van het bron-leger erbij: "Badlands Ogre Bulls" zegt niet dat je Orcs inhuurt, en
        // in een lijst van drie huurlingen uit drie legers wil je dat wél weten.
        if (u) uit.push(u);
      }
    }
    return uit;
  }, [mercBronnen, catalogues]);

  // Load the catalogue of every distinct army among the saved lists (for the "My lists" totals).
  useEffect(() => {
    const need = Array.from(new Set(lists.map((l) => l.army))).filter((s) => s && !catalogues[s]);
    if (need.length === 0) return;
    let cancelled = false;
    Promise.all(need.map((s) => fetch(`${BASE}owb/${s}.json`).then((r) => r.json()).then((c) => [s, c] as const).catch(() => null)))
      .then((pairs) => { if (cancelled) return; const add: Record<string, OwbArmy> = {}; for (const p of pairs) if (p) add[p[0]] = p[1]; if (Object.keys(add).length) setCatalogues((m) => ({ ...m, ...add })); });
    return () => { cancelled = true; };
  }, [lists, catalogues]);

  const rawActiveCatalogue = activeArmySlug ? catalogues[activeArmySlug] ?? null : null;

  // ── Composition overlays (Renegade Legacy Pack) ────────────────────────────────────────────────
  // A pack is a POINTS patch on top of the OWB catalogue, keyed by composition id. Fetched on demand
  // and cached by id; a missing or malformed file degrades to "no overlay" so a bad deploy can never
  // leave someone unable to open their list.
  const activeComp = zichtbaar?.composition ?? null;

  const activeOverlay = activeComp ? overlays[activeComp] ?? null : null;
  // Only patch when the overlay actually belongs to this army — a composition id is unique, but a
  // stale cache entry pointing at another faction would silently reprice the wrong units.
  const activeCatalogue = useMemo(() => {
    const bruikbaar = activeOverlay && activeOverlay.baseArmy === activeArmySlug ? activeOverlay : null;
    const basis = rawActiveCatalogue && activeComp
      ? catalogueFor(rawActiveCatalogue, activeComp, bruikbaar)
      : rawActiveCatalogue;
    if (!basis || !mercUnits.length) return basis;
    // De huurlingen als `mercenaries`-categorie erbij zetten in plaats van ergens apart. Die categorie
    // BESTAAT al in de hele keten — picker-chip, 20%-limiet in validate(), punten, roster, export —
    // dus alles werkt hierna vanzelf en er hoeft nergens anders iets van huurlingen te weten.
    // Overschrijft niet: een leger dat ze zelf al in z'n catalogus heeft (Empire, O&G, Dwarfs) houdt
    // die, en de metadata vult alleen aan wat er nog niet staat.
    const bestaand = Array.isArray(basis.mercenaries) ? basis.mercenaries : [];
    const ids = new Set(bestaand.map((u) => u.id));
    const extra = mercUnits.filter((u) => !ids.has(u.id));
    if (!extra.length) return basis;
    return { ...basis, mercenaries: [...bestaand, ...extra] };
  }, [rawActiveCatalogue, activeOverlay, activeArmySlug, mercUnits]);
  const activeItemsData = useMemo(() => {
    if (!itemsData) return itemsData;
    const bruikbaar = activeOverlay && activeOverlay.baseArmy === activeArmySlug ? activeOverlay : null;
    // Ook ZONDER overlay door de compositie-filter (16-10-2026): een Grand Army Tomb King krijgt de
    // Royal Mantle van de Nehekharan Royal Hosts niet meer aangeboden.
    return activeComp ? itemsFor(itemsData, activeComp, bruikbaar) : itemsData;
  }, [itemsData, activeOverlay, activeArmySlug, activeComp]);
  // De 0-X/1+-beperkingen: composition-rules.json plus die van een overlay-compositie die OWB kent maar
  // onze bevroren snapshot niet (Barrow Kingdoms, 19-12-2026). Voor elke andere compositie dezelfde tabel.
  const activeCompRules = useMemo(() => {
    const bruikbaar = activeOverlay && activeOverlay.baseArmy === activeArmySlug ? activeOverlay : null;
    return compRulesFor(compRules, bruikbaar);
  }, [compRules, activeOverlay, activeArmySlug]);
  const activeStatIdx = useMemo(
    () => statIdx ? applyOverlayStatIndex(statIdx, activeOverlay) : statIdx,
    [statIdx, activeOverlay],
  );
  const activeMountText = useMemo(
    () => applyOverlayMountText(baseMountText, activeOverlay),
    [baseMountText, activeOverlay],
  );
  const activeMagicText = useMemo(
    () => applyOverlayMagicText(baseMagicText, activeOverlay),
    [baseMagicText, activeOverlay],
  );
  // The pack's own wording for the rules it changes, installed globally while a pack list is open. It
  // has to be global: the rule sheet renders outside this tree, so a local override would leave the
  // sheet showing the standard rule for a list the pack has already repriced.
  useEffect(() => {
    const on = activeOverlay && activeOverlay.baseArmy === activeArmySlug;
    setRuleOverlay(on ? activeOverlay : null);
    return () => setRuleOverlay(null);
  }, [activeOverlay, activeArmySlug, setRuleOverlay]);
  // Per army: the compositions from the synced OWB metadata, PLUS our own overlay compositions. The
  // overlay ids are appended here rather than written into `the-old-world.json`, because that file is
  // regenerated by `npm run sync-owb` and would silently drop them at the next data refresh.
  const compsByArmy = useMemo(() => Object.fromEntries(
    Object.entries(metaByArmy).map(([slug, v]) => {
      const extra = overlayCompsFor(slug).filter((id) => !v.comps.includes(id));
      return [slug, extra.length ? [...v.comps, ...extra] : v.comps];
    }),
  ), [metaByArmy]);
  // Army slug → its magic-item list ids (the same `items` array BuilderFlow gets as armyItemLists).
  const itemListsByArmy = useMemo(() => Object.fromEntries(Object.entries(metaByArmy).map(([slug, m]) => [slug, m.items ?? []])), [metaByArmy]);
  const armyName = (slug: string) => armies.find((a) => a.slug === slug)?.name ?? slug;
  const statsFor = useMemo(() => (unitName: string): StatRow[] => {
    if (!statIdx) return [];
    return overlayStatsFor(statIdx, unitName, activeOverlay);
  }, [statIdx, activeOverlay]);

  const updateActive = (p: Partial<BuilderList> | ((l: SavedList) => Partial<BuilderList>)) =>
    setLists((ls) => ls.map((l) => (l.id === activeId ? { ...l, ...(typeof p === 'function' ? p(l) : p), updatedAt: Date.now() } : l)));
  const setName = (name: string) => setLists((ls) => ls.map((l) => (l.id === activeId ? { ...l, name, updatedAt: Date.now() } : l)));

  const createListWith = (v: NewListValues) => {
    const id = newId('l');
    // 04-10-2026: een nieuwe lijst is ALTIJD een gewone lijst; de campagnelijst wijst de server aan.
    setLists((ls) => [{ id, name: v.name, army: v.army, composition: v.composition, rule: v.rule, points: v.points, entries: v.entries, createdAt: Date.now(), updatedAt: Date.now() }, ...ls]);
    setSetupOpen(false);
    setActiveId(id);
  };
  /** Duplicate (de ⧉-knop in het overzicht) is ALTIJD een gewone kopie: zonder campagne-markering.
   *  29-09-2026: Joris dupliceerde zijn campagnelijst om zijn Act 3-lijst voor te bereiden; de kopie
   *  droeg `campaign`/`campaignSpeler` mee, was de nieuwste, en werd zo stilletjes DE campagnelijst
   *  (997 pts in de Act 2-hub). De campagnelijst is er één, en die staat in het kader. */
  const duplicateList = (l: SavedList) => duplicateAsPlain(l);
  /** Copy a campaign list to a PLAIN one: same army and units, a new id, so the campaign keeps reading
   *  its own list while the player is free to tinker with the copy. De oude campagnevelden worden
   *  weggehaald (niet gezet): een kopie van een oude gemarkeerde lijst mag nergens meer voor de
   *  campagnelijst doorgaan, ook niet bij een oudere Companion op een ander apparaat. */
  const duplicateAsPlain = (l: SavedList) => {
    const id = newId('l');
    setLists((ls) => [{
      ...l, id, name: `${l.name} (copy)`, createdAt: Date.now(), updatedAt: Date.now(),
      campaign: undefined, campaignKey: undefined, campaignSpeler: undefined, campaignNaam: undefined, campaignFase: undefined,
      computedPoints: undefined,
    }, ...ls]);
    setActiveId(id);
  };
  const deleteList = (id: string) => { setLists((ls) => ls.filter((l) => l.id !== id)); if (activeId === id) setActiveId(null); };
  /** REINFORCEMENT DETACHMENT (23-10-2026, lib/versterking.ts): een nieuwe, lege versterkingslijst bij
   *  deze lijst — zelfde army book en army composition, de helft van de battle-grootte. De battle-grootte
   *  is bij DE campagnelijst de Act-cap (de regels van wat je op dat moment speelt), anders de
   *  puntenlimiet van de lijst. Hij komt in dezelfde map als de hoofdlijst en gaat meteen open. */
  const battleGrootteVan = (l: SavedList): number =>
    (campagne && isCampagneLijst(l, campagne) ? campagne.puntenCap : 0) || l.points || 0;
  const maakVersterking = (l: SavedList) => {
    const id = newId('l');
    const rf = maakVersterkingLijst(l, battleGrootteVan(l), id, Date.now());
    setLists((ls) => [{ ...rf, groupId: l.groupId ?? null }, ...ls]);
    setInstellingenOpen(false);
    setActiveId(id);
  };

  // ── groups (folders) ──
  const addGroup = () => { const name = window.prompt('Group name'); if (name && name.trim()) setGroups((g) => [...g, { id: newId('g'), name: name.trim() }]); };
  const renameGroup = (id: string, current: string) => { const name = window.prompt('Group name', current); if (name && name.trim()) setGroups((g) => g.map((x) => (x.id === id ? { ...x, name: name.trim() } : x))); };
  const deleteGroup = (id: string, name: string) => {
    if (!window.confirm(`Delete folder “${name}”? Its lists move back to Ungrouped.`)) return;
    setGroups((g) => g.filter((x) => x.id !== id));
    setLists((ls) => ls.map((l) => (l.groupId === id ? { ...l, groupId: null } : l)));
  };
  // Reorder a list within the manual `lists` order (drag-drop). `targetId` null = append to the end of
  // `groupId`'s section; otherwise insert before/after the target card. Also adopts the target's group.
  const reorderList = (draggedId: string, targetId: string | null, before: boolean, groupId: string | null) =>
    setLists((ls) => {
      const arr = [...ls];
      const di = arr.findIndex((x) => x.id === draggedId);
      if (di < 0) return ls;
      const [moved] = arr.splice(di, 1);
      const next = { ...moved, groupId: groupId ?? null, updatedAt: Date.now() };
      if (targetId == null) { arr.push(next); }
      else {
        const ti = arr.findIndex((x) => x.id === targetId);
        if (ti < 0) { arr.push(next); }
        else { arr.splice(before ? ti : ti + 1, 0, next); }
      }
      return arr;
    });

  // SLEPEN MET JE VINGER (Joost 28-10-2026: "ik kan op mijn telefoon geen lijsten draggen naar de groepen").
  // De muisversie (HTML5 drag & drop hieronder in renderCard) start niet met een vinger. Lang drukken pakt
  // een lijst op; dezelfde reorderList zet hem neer, zodat volgorde en map precies als met de muis gaan.
  // De sectie-sleutel '__ungrouped__' is UNGROUPED verderop: geen map.
  const [lijstScroller, lijstScrollerRef] = useState<HTMLDivElement | null>(null);
  // De HTML5-sleepfunctie alleen op een apparaat met een MUIS: op een aanraakscherm start Chrome bij lang
  // drukken anders z'n eigen sleepactie en breekt hij onze aanraking af (zie useAanraakSlepen).
  const [metMuis] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches);
  const aanraak = useAanraakSlepen(lijstScroller, {
    onOver: (doel) => {
      setDragOver(doel && doel.kaartId == null ? doel.sectie : null);
      setDragOverCard(doel && doel.kaartId ? { id: doel.kaartId, before: doel.voor } : null);
    },
    onDrop: (id, doel) => reorderList(id, doel.kaartId, doel.voor, doel.sectie === '__ungrouped__' ? null : doel.sectie),
  });

  // A list is a HAIRLINE ROW, not a bordered card — the same primitive the redesigned roster uses, so
  // the overview and the builder read as one app. Cards put a frame around every entry and a gap
  // between them, which is a lot of furniture for "here are your lists": eight of them became eight
  // boxes. A shared separator does the same job with none of the weight.
  const card: React.CSSProperties = {
    borderBottom: `1px solid ${TOW.hairline}`, background: 'transparent',
  };
  /** A bare glyph action. Same reasoning as the option editor's eye: a column of outlined boxes down
   *  the right edge competes with the names, which are the thing you are scanning. */
  const glyphBtn: React.CSSProperties = {
    width: 34, height: 34, flexShrink: 0, border: 'none', background: 'transparent',
    borderRadius: 8, cursor: 'pointer', color: TOW.faint,
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, lineHeight: 1,
  };

  // Is this the campaign list that has been SUBMITTED for the current Act? Then it may be read, not
  // changed (the campaign already holds a snapshot of it, so this is about being clear rather than
  // about guarding the data — see LockedListView).
  //
  // Welke lijst de campagne op slot heeft, beslist `staatOpSlot` in lib/campaign.ts — dezelfde
  // helper die het Celedon-paneel gebruikt, zodat er nooit meer twee verschillende antwoorden zijn.
  //
  // 20-08-2026: die belofte gold alleen zolang beide kanten dezelfde argumenten meegaven. Het paneel
  // geeft sinds vandaag óók de campagne-lijsten mee (zodat een opnieuw opgebouwde lijst met een nieuw
  // builder-id alsnog als de inzending telt); zonder dat hier zou de editor "bewerkbaar" concluderen
  // waar het paneel "op slot" zegt — exact de dubbele staat die Jasper meldde, maar omgekeerd.
  const opSlot = staatOpSlot(campagne ?? null, active, campagneLijsten);

  // Een DEEL-LINK die niet meer werkt. Eigen scherm, vóór alles: de inline melding op het
  // lijsten-overzicht ziet niemand die met een open lijst binnenkomt.
  if (gedeeldLinkFout) {
    return (
      <div className="tow-field" style={{ height: '100%', overflowY: 'auto', color: TOW.ink }}>
        <div style={{ maxWidth: 680, margin: '0 auto', padding: '24px 14px 48px' }}>
          <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep }}>{linkFoutTegen ? "Opponent's army" : 'Shared list'}</div>
          <p style={{ fontFamily: towFont.serif, fontSize: 14, lineHeight: 1.6, color: TOW.inkDim, margin: '8px 0 14px' }}>{gedeeldLinkFout}</p>
          <button onClick={() => setGedeeldLinkFout(null)} style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13, padding: '7px 14px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${TOW.line}`, background: 'transparent', color: TOW.ink }}>Close</button>
        </div>
      </div>
    );
  }

  // ── een GEDEELDE lijst in beeld ────────────────────────────────────────────────────────────────
  // Gaat VOOR de eigen open lijst: staat er een gedeelde lijst open, dan is dat wat je bekijkt. Het
  // scherm is `LockedListView` — hetzelfde leesscherm als een campagne-lijst op slot, met een eigen
  // band bovenaan. Geen bewerk-knoppen, en ook geen "Duplicate": dat is niet gevraagd, en het zou
  // betekenen dat de lijst van iemand anders alsnog in `tow:lists` belandt.
  if (gedeeld) {
    const g = gedeeld.lijst;
    const sluit = () => { setGedeeld(null); setGedeeldFout(null); };
    const gedeeldOp = kortDatum(gedeeld.gedeeldOp);
    // Het leger van je TEGENSTANDER (31-10-2026) gebruikt precies dit scherm; alleen de woorden
    // verschillen. Geen deelcode in de band, wel van wie het leger is en voor welke battle. Net als bij
    // een gedeelde lijst is er geen actie in de band: kopiëren naar je eigen lijsten is niet gevraagd.
    const tegen = isTegenLijst(gedeeld) ? gedeeld.tegen : null;
    const kopLabel = tegen ? "Opponent's army" : 'Shared list';
    // Het leger van de deler kan er een zijn dat deze build niet kent (oudere app, of een pack dat
    // hier nog niet is uitgerold). Dan liever dit zeggen dan eindeloos "Loading the catalogue…".
    if (armies.length > 0 && !armies.some((a) => a.slug === g.army)) {
      return (
        <div className="tow-field" style={{ height: '100%', overflowY: 'auto', color: TOW.ink }}>
          <div style={{ maxWidth: 680, margin: '0 auto', padding: '24px 14px 48px' }}>
            <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep }}>{kopLabel}</div>
            <p style={{ fontFamily: towFont.serif, fontSize: 14, lineHeight: 1.6, color: TOW.inkDim, margin: '8px 0 14px' }}>
              This list is built from an army this version of Companion does not know ({g.army}). Try again after the
              next update.
            </p>
            <button onClick={sluit} style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13, padding: '7px 14px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${TOW.line}`, background: 'transparent', color: TOW.ink }}>Close</button>
          </div>
        </div>
      );
    }
    // WACHTEN OP DE OVERLAY, niet alleen op de catalogus. Zonder de Renegade-patch rekent
    // `catalogueFor` met de legacy-prijzen van het basisleger door: geen foutmelding, gewoon een
    // ander getal dan de eigenaar ziet. Dat is precies het soort stille afwijking dat hier niet mag,
    // dus tonen we liever nog even niets.
    const overlayKlaar = !hasOverlay(g.composition) || (!!activeOverlay && activeOverlay.baseArmy === g.army);
    if (!activeCatalogue || !overlayKlaar) {
      return <div style={{ padding: 24, fontFamily: towFont.serif, color: TOW.muted }}>Loading the catalogue…</div>;
    }
    return (
      <LockedListView
        list={{ name: g.name, army: g.army, composition: g.composition, rule: g.rule, points: g.points, entries: g.entries }}
        army={activeCatalogue}
        armyName={armyName(g.army)}
        compName={(c) => compName(c, g.army)}
        itemsData={activeItemsData ?? undefined}
        cap={g.points}
        onBack={sluit}
        backLabel="Close"
        // Tegenstander: de echte unitkaarten van de Game-tab in plaats van het kale roster (Joost,
        // 31-10-2026: "met alle rules enzo"). De gedeelde lijst houdt zijn roster.
        inhoud={tegen ? <TegenLegerKaarten lijst={g} /> : undefined}
        banner={tegen ? {
          eyebrow: `${tegen.tegenstander}'s army${tegen.fase > 0 ? ` · Act ${tegen.fase} battle` : ''} · view only`,
          body: (
            <>
              The army your opponent <strong>{tegen.tegenstander}</strong> locked for this battle
              {tegen.gelocktOp && kortDatum(tegen.gelocktOp) ? <> · Locked on {kortDatum(tegen.gelocktOp)}</> : null}. Tap a unit
              for its profile, equipment and special rules. You can read this army, but not change it, and it is
              not saved to your own lists.
            </>
          ),
        } : {
          eyebrow: 'Shared list · view only',
          body: (
            <>
              “{g.name}” was shared with you with code <strong style={{ letterSpacing: '0.12em' }}>{gedeeld.code}</strong>
              {gedeeldOp ? <> · Shared on {gedeeldOp}</> : null}. You can read this army, but not change it, and it is
              not saved to your own lists.
            </>
          ),
        }}
      />
    );
  }

  // ── De indeling van "My lists": hier al, want de open lijst hieronder veegt langs dezelfde rij ──
  const UNGROUPED = '__ungrouped__'; // synthetic section id for the Ungrouped drop target
  const groupIds = new Set(groups.map((g) => g.id));
  // MANUAL order = the `lists` array order (drag to reorder; new lists prepend via createListWith).
  // DE CAMPAGNE-LIJST STAAT AL BOVENAAN (24-09-2026). CeledonPanel toont hem in zijn eigen kader --
  // met dezelfde filter (isCampagneLijst op de ACTIEVE campagne) -- dus hem hieronder nog eens in
  // "My lists" zetten is één lijst op twee plekken op hetzelfde scherm. Joost: "Laat de campaign list
  // alleen bovenaan zien in het kader. niet ook nog eens in de lijst." Lijsten van een ANDERE campagne
  // (wie er twee heeft) blijven gewoon staan: het kader laat die niet zien.
  const inKader = new Set(campagneLijsten.map((l) => l.id));
  // Ook de lijst die net als eerste campagnelijst is voorgesteld: die hoort al bij het kader.
  if (eersteLijst && campagne && eersteLijst.key === campagne.key) inKader.add(eersteLijst.id);
  const overzicht = lists.filter((l) => !inKader.has(l.id));

  const listsInGroup = (gid: string) => overzicht.filter((l) => l.groupId === gid);
  // Ungrouped = no/null groupId OR a groupId that no longer maps to an existing group.
  const ungrouped = overzicht.filter((l) => !l.groupId || !groupIds.has(l.groupId));

  const perFactie = () => {
    const m = new Map<string, SavedList[]>();
    for (const l of overzicht) { const k = l.army || '?'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(l); }
    return [...m.entries()].map(([slug, ls]) => ({ key: 'faction:' + slug, title: armyName(slug), ls }))
      .sort((a, b) => a.title.localeCompare(b.title));
  };
  const perPunten = () => {
    const m = new Map<number, SavedList[]>();
    for (const l of overzicht) { const k = Number(l.points) || 0; if (!m.has(k)) m.set(k, []); m.get(k)!.push(l); }
    return [...m.entries()].sort((a, b) => a[0] - b[0])
      .map(([cap, ls]) => ({ key: 'points:' + cap, title: cap ? fmt(cap) + ' pts' : 'No points cap', ls }));
  };

  // DE VOLGORDE VAN HET OVERZICHT, als één rij (26-12-2026). Vegen over de kop van een open lijst loopt
  // hierlangs: de secties zoals het overzicht ze nu toont. Ook lijsten in een ingeklapte map doen mee,
  // anders zou je er met vegen nooit bij kunnen. De campagnelijst NIET (Joost 26-12-2026: "Campaignlijst
  // hoeft er niet bij"): die staat in zijn eigen kader en hoort niet tussen de lijsten die je vergelijkt.
  const secties = ordening === 'faction' ? perFactie().map((x) => x.ls)
    : ordening === 'points' ? perPunten().map((x) => x.ls)
    : groups.length === 0 ? [ungrouped]
    : [...groups.map((g) => listsInGroup(g.id)), ungrouped];
  const volgorde = secties.flat();
  const wisselVoor = (id: string): LijstWissel | undefined => {
    const i = volgorde.findIndex((l) => l.id === id);
    if (i < 0 || volgorde.length < 2) return undefined;
    const naar = (stap: 1 | -1) => {
      const doel = volgorde[i + stap];
      return doel ? () => { setVeegRichting(stap); setInstellingenOpen(false); setActiveId(doel.id); } : null;
    };
    return { positie: i + 1, totaal: volgorde.length, vorige: naar(-1), volgende: naar(1), binnen: veegRichting };
  };

  // ── open list → the responsive builder (wait for that army's catalogue to load) ──
  if (active) {
    if (!activeCatalogue) return <div style={{ padding: 24, fontFamily: towFont.serif, color: TOW.muted }}>Loading the catalogue…</div>;
    const meta = metaByArmy[active.army];
    if (opSlot && campagne) {
      return (
        <LockedListView
          list={active}
          army={activeCatalogue}
          armyName={armyName(active.army)}
          compName={(c) => compName(c, active.army)}
          itemsData={activeItemsData ?? undefined}
          fase={campagne.fase}
          cap={campagne.puntenCap}
          onBack={() => setActiveId(null)}
          onDuplicate={() => duplicateAsPlain(active)}
          onVersterking={() => maakVersterking(active)}
          versterkingPunten={helftVan(battleGrootteVan(active))}
        />
      );
    }
    // Het instellingen-blad hoort bij de open lijst: naam + army composition (en buiten de campagne
    // ook punten + game mode). Vóór 28-07 riepen de army-rijen in de builder een `onEditArmyField` aan
    // die de container nooit implementeerde, en op een telefoon was er helemaal geen ingang — een naam
    // die je bij het aanmaken typte, was definitief.
    const instellingenBlad = instellingenOpen && (
      <ListSettings
        naam={active.name}
        army={active.army}
        armyName={armyName(active.army)}
        composition={active.composition}
        comps={compsByArmy[active.army] ?? metaByArmy[active.army]?.comps ?? [active.army]}
        compName={(c) => compName(c, active.army)}
        rule={active.rule}
        points={active.points}
        campagneLabel={isCampagneLijst(active, campagne) && campagne ? campagne.label : null}
        campagneAct={isCampagneLijst(active, campagne) && campagne ? campagne.fase : null}
        versterkingBasis={versterkingBasis(active)}
        onVersterking={isVersterkingLijst(active) ? null : () => maakVersterking(active)}
        versterkingPunten={helftVan(battleGrootteVan(active))}
        onClose={() => setInstellingenOpen(false)}
        onOpslaan={(v) => {
          setLists((ls) => ls.map((l) => (l.id === active.id
            // Een versterkingslijst: de battle-grootte is wat je instelt, de puntengrens volgt (de helft).
            ? isVersterkingLijst(l) && v.basis != null
              ? { ...l, name: v.naam, composition: v.composition, rule: v.rule, points: helftVan(v.basis), versterking: { ...l.versterking, basis: v.basis }, updatedAt: Date.now() }
              : { ...l, name: v.naam, composition: v.composition, rule: v.rule, points: v.points, updatedAt: Date.now() }
            : l)));
          // ListSettings closes itself after saving (with its exit animation) through onClose.
        }}
      />
    );

    return (
      <>
      <BuilderFlow
        // Per lijst een verse builder: na een veeg naar een andere lijst mag er geen open unit, picker of
        // markering van de vorige blijven hangen.
        key={active.id}
        list={active}
        name={active.name}
        onUpdate={updateActive}
        onSetName={setName}
        onBack={() => setActiveId(null)}
        wissel={wisselVoor(active.id)}
        lijstId={active.id}
        army={activeCatalogue}
        armySlug={active.army}
        statsFor={statsFor}
        comps={compsByArmy[active.army] ?? meta?.comps ?? [active.army]}
        armyName={armyName(active.army)}
        compName={(c) => compName(c, active.army)}
        itemsData={activeItemsData ?? undefined}
        armyItemLists={meta?.items ?? []}
        // Delen: het OPGESLAGEN lijst-object, want `id` is de sleutel waarop een share hangt. De
        // share-sheet knipt er zelf de velden uit die de ontvanger niet aangaan (zie listShare).
        deelLijst={active}
      compRules={activeCompRules}
        statIdx={activeStatIdx}
        // PDF: vier gegevens die het PDF-blad nodig heeft om het SPELMODEL van deze lijst
        // te bouwen (zie `bouwPrintInput` in BuilderFlow). Ze komen hiervandaan omdat dit scherm ze al
        // heeft, MET de overlay-patch van een Renegade-lijst erop — nog een keer laden zou een
        // tweede kopie opleveren die stilletjes uit de pas kan lopen.
        magicText={activeMagicText}
        mountText={activeMountText}
        overlayId={activeOverlay?.baseArmy === active.army ? activeOverlay?.id : undefined}
        factionNames={armies.map((a) => a.name)}
        // The desktop rail no longer carries a list-switcher: switching or creating a list belongs on
        // the lists overview (reachable via "‹ LISTS" in the builder header), not in the left column
        // of a list being built, where it crowded out the unit catalogue.
        // The army-summary rows (and the phone header's title) open the list settings. Every field
        // routes to the same sheet: which one you tapped only tells us you want the settings, and a
        // four-field sheet is less surprising than four different one-field editors.
        onEditArmyField={() => setInstellingenOpen(true)}
        // Import OWB exists, but only as "create a list from a paste" — not as "import into THIS
        // list", which is what the top-bar button implies. Export and Print do not exist at all.
        // All three are left undefined so the shell disables them with an explanation.
        onImportOwb={undefined}
        // Rule resolution stays OUT of the builder: this screen owns the rules data and the app's
        // rule sheet, so it maps a label to a slug here. An unresolvable label opens nothing rather
        // than an empty sheet.
        onShowInfo={(what) => {
          if (what.kind === 'item') {
            // Magic items have NO page in rules.json — the scrape does not cover them — so there is no
            // slug for `openRule` to resolve and this used to `return` here, which is why the eye on
            // every magic item and banner did nothing. Their text lives in `magic-item-text.json`, and
            // `InfoSheet` exists precisely for "things with no rule page of their own". `body` is a
            // comma-separated list of special rules, and InfoSheet turns each into a rule link, so it
            // is split rather than shown as one string.
            const tx = activeMagicText[what.itemId];
            // De special rules UIT HET WAPENPROFIEL horen bij dezelfde chip-rij als die uit de body
            // (15-08-2026): Armour Bane, Magical Attacks en Multiple Wounds hebben allemaal hun eigen
            // regelpagina, dus als losse tekstregel zou je er niet op kunnen tikken. Dubbelen eruit,
            // want een item kan dezelfde regel in beide velden dragen.
            const uitProfiel = (tx?.profiel ?? []).flatMap((p) => (p.specialRules ?? '').split(','));
            // PROZA IS GEEN REGELLIJST. De body van een item is meestal "Armour Bane (1), Magical
            // Attacks" — een opsomming die je op komma's splitst tot losse chips. Maar hij kan ook
            // een zin zijn, en dan levert splitsen zinsfragmenten op die als chip worden getoond:
            // de Cold-Blooded Banner werd één gouden pil van een halve alinea die het scherm uit
            // liep, met de rest eronder als losse regels (Joost, 17-08). magicItemRules maakt dat
            // onderscheid al voor het spel-scherm — een punt gevolgd door een spatie betekent
            // proza — en die toets hoort hier net zo goed.
            const regels = [...magicItemRules(tx?.body), ...uitProfiel]
              .map((r) => r.trim())
              .filter(Boolean);
            // TERUGVAL OP DE REGELPAGINA (15-08-2026). Zeven catalogus-items zijn geen echte magic
            // item maar een FACTIE-UPGRADE — de Forbidden Poisons en Gifts of Khaine van de Dark
            // Elves — en die hebben upstream geen /magic-item-pagina, dus geen tekst in de
            // snapshot. Ze staan wél gewoon in rules.json ("Manbane: When this character makes a
            // roll To Wound, a roll of 4+ is always a success…"). Die tekst pakken we hier, zodat
            // je niet langer "No description recorded" krijgt voor een regel die we gewoon hebben.
            const heeftTekst = !!(tx?.description || tx?.body || tx?.profiel?.length);
            const regelSlug = heeftTekst ? null : (resolveRuleSlug(what.name, ruleIdx) ?? resolveOptionSlug(what.name, ruleIdx));
            const regelTekst = regelSlug ? String((rules?.[regelSlug] as { bodyIndex?: string } | undefined)?.bodyIndex ?? '').trim() : '';
            setMountInfo({
              title: what.name,
              flavour: tx?.description,
              rules: [...new Set(regels)],
              wapen: tx?.profiel,
              // Say so when there is no text at all, instead of opening a blank sheet.
              details: heeftTekst ? undefined
                : regelTekst ? [regelTekst]
                  : ['No description recorded for this item.'],
            });
            return;
          }
          if (what.kind === 'lore') {
            const lore = lores[what.slug];
            if (lore) {
              setMountInfo({
                title: lore.name,
                details: [`${lore.spells.length} spell${lore.spells.length === 1 ? '' : 's'} in this army composition`],
                // Mét de slug, niet alleen de naam: "Storm Call" bestaat twee keer — als signature
                // spell van Elementalism en als bound spell op een item — en de naam-index koos de
                // verkeerde. De lore weet z'n eigen spreukpagina's al, dus geef die door.
                rules: lore.spells.map((spell) => ({ label: spell.name, slug: spell.slug })),
              });
            }
            return;
          }
          const label = what.name;
          if (what.kind === 'mount') {
            // FACTIE-BEWUST OPZOEKEN. mount-text sleutelt de factie plat in de sleutel — "cold one
            // dark elves", "manticore renegade", "warhorse bretonnia" — omdat dezelfde mount per
            // leger andere regels heeft. Een gekozen mount-OPTIE draagt die tag nog in z'n naam en
            // vindt zichzelf dus. Maar een mount die in de unit is INGEBAKKEN staat alleen als
            // profielrij ("Cold One" in Cold One Knights) en heeft geen tag; die miste alles.
            // Daarom hier de factienaam als extra kandidaat, plus "renegade" voor de packs.
            // 21-11-2026: plus het meervoud ("War Boars (x2)" → "war boar") en de kortere leger-tag
            // ("skeletal steed tomb kings" bij Tomb Kings of Khemri). Achteraan, zodat wat al goed
            // ging — de mounts van characters — dezelfde pagina blijft vinden.
            const legerNaam = armyName(active.army);
            const fac = normMountProfile(legerNaam);
            const sleutelsVoor = (naam: string) => {
              const profileKey = normMountProfile(naam);
              return [
                profileKey, normMountTag(naam), `${profileKey} ${fac}`, `${profileKey} renegade`,
                ...extraMountSleutels(naam, legerNaam, Object.keys(activeStatIdx ?? {})),
              ];
            };
            // Bij welk model hoort een equipment-regel? De wiki schrijft "Knight Charioteers: …" en
            // "Cold Ones: …"; de profielrijen heten "Knight Charioteer (x2)" en "Cold One (x2)".
            const modelSleutel = (s: string) => s.toLowerCase().split('(')[0].trim()
              .split(/\s+/).map((w) => w.replace(/s$/, '')).join(' ');

            // 22-11-2026 (Joost over een Cold One Chariot: "ik mis toch wel wat info zoals armour save
            // en de equipment van crew en Cold Ones, oogje voor regels daarvan enzo"):
            //  - armour value en base size als vaste kop, niet als losse tekstregels;
            //  - de uitrusting ONDER het model dat haar draagt, met de wapens aantikbaar;
            //  - een oogje bij een model in de mount dat zelf een pagina heeft (de Cold Ones van de
            //    chariot), met een terugweg naar de chariot.
            const bouw = (naam: string, terug?: InfoSheetData): InfoSheetData => {
              const sleutels = sleutelsVoor(naam);
              const eigenSleutel = sleutels.find((k) => activeMountText[k]);
              const rows = sleutels.map((k) => statsFor(k)).find((r) => r.length) ?? statsFor(naam);
              const text = (eigenSleutel ? activeMountText[eigenSleutel] : undefined) ?? {};
              const regels = (text.equipment ?? []).map((line, i) => {
                const m = line.match(/^([^:()]{2,40}):\s*(.+)$/);
                return { model: m ? m[1] : null, line: m ? m[2] : line, links: text.equipmentLinks?.[i] ?? [] };
              });
              const gekoppeld = new Set<number>();
              const info: InfoSheetData = {
                // "(x2)" is een aantal in de chariot, geen deel van de naam van het model.
                title: naam.replace(/\s*\{[^}]*\}/g, '').replace(/\s*\(x\s*\d+\)\s*$/i, '').trim(),
                // rules-index stores troop-type CODES ("MCa"), so this showed a raw "MCA" — unreadable,
                // and never resolvable to the rule page it names. Mapped to the rulebook's own wording.
                troopType: troopTypeName(text.troopType
                  ?? sleutels.map((k) => activeStatIdx?.[k]?.troopType).find(Boolean)),
                meta: [
                  text.armourValue ? { label: 'Armour value', value: text.armourValue } : null,
                  text.baseSize ? { label: 'Base', value: text.baseSize } : null,
                ].filter((x): x is { label: string; value: string } => !!x),
                profiles: [],
                rules: text.specialRules ?? [],
                details: text.notes ?? [],
                terug: terug ? { label: terug.title, open: () => setMountInfo(terug) } : undefined,
              };
              info.profiles = rows.map((row) => {
                const ms = modelSleutel(row.Name);
                const eigen = regels.flatMap((r, i) => {
                  const past = r.model ? modelSleutel(r.model) === ms : rows.length === 1;
                  if (past) gekoppeld.add(i);
                  return past ? [{ line: r.line, links: r.links }] : [];
                });
                // Een model met een EIGEN pagina, anders dan de mount zelf: de Cold Ones van een Cold
                // One Chariot. De bemanning ("Knight Charioteer") heeft er geen en krijgt dus geen oogje.
                const rijSleutel = rows.length > 1 ? sleutelsVoor(row.Name).find((k) => activeMountText[k]) : undefined;
                return {
                  label: row.Name,
                  stats: ['M', 'WS', 'BS', 'S', 'T', 'W', 'I', 'A', 'Ld']
                    .map((key) => ({ k: key, v: row[key as keyof StatRow] ?? '-' })),
                  uitrusting: eigen,
                  openInfo: rijSleutel && rijSleutel !== eigenSleutel
                    ? () => setMountInfo(bouw(row.Name, info))
                    : undefined,
                };
              });
              // Regels die bij geen enkel model passen, blijven zichtbaar als losse uitrusting.
              info.uitrusting = regels.filter((_, i) => !gekoppeld.has(i))
                .map((r) => ({ line: r.model ? `${r.model}: ${r.line}` : r.line, links: r.links }));
              return info;
            };
            setMountInfo(bouw(label));
            return;
          }
          // Kent de aanroeper de pagina al, gebruik die. Een spreuk deelt z'n naam soms met een
          // gewone special rule, en dan is opzoeken op naam een gok met een verkeerd antwoord.
          if (what.kind === 'rule' && what.slug) { openRule(what.slug); return; }
          const slug = resolveRuleSlug(label, ruleIdx) ?? resolveOptionSlug(label, ruleIdx);
          if (slug) { openRule(slug); return; }

          // A label naming SEVERAL pieces of wargear ("Hand weapons, Additional hand weapon",
          // "Light armour, Shields") matches no page, because no page is named after the
          // combination — so the eye on 261 of the catalogue's option rows did nothing at all.
          // The parts each have a page, so offer the parts: InfoSheet already turns a list of
          // labels into one tappable chip apiece, which is exactly the choice being offered.
          const parts = splitCompoundLabel(label);
          const slugs = parts.map((p) => resolveRuleSlug(p, ruleIdx) ?? resolveOptionSlug(p, ruleIdx));
          const found = slugs.filter((s): s is string => !!s);
          if (!found.length) return; // nothing to read — better than an empty sheet
          // Both halves pointing at one page ("Two Hand Weapons/Additional Hand Weapon" covers each)
          // means there is a single rule to read: open it, rather than a sheet holding one chip.
          if (found.length === parts.length && new Set(found).size === 1) { openRule(found[0]); return; }
          setMountInfo({ title: label, rules: parts });
        }}
      />
      {instellingenBlad}
      <InfoSheet info={mountInfo} onClose={() => setMountInfo(null)} />
      </>
    );
  }

  // ── My lists ── (de indeling zelf staat hierboven, bij `volgorde`)
  // One saved-list card. `sectionId` is the section it currently sits in (so a drop adopts that group).
  const renderCard = (l: SavedList, sectionId: string, sleepbaar = true) => {
    // Same sum as the builder — via `puntenVan`, so a Renegade composition is counted at ITS prices.
    // Counting off the raw catalogue here showed Legacy points for a repriced list: the card and the
    // builder disagreed about the very same list. `null` renders as '…' rather than a wrong number.
    const total = puntenVan(l);
    // Group this card currently lives in (null = Ungrouped) — a drop adopts this section's group.
    const cardGroup = sectionId === UNGROUPED ? null : sectionId;
    const dropLine = dragOverCard?.id === l.id ? dragOverCard.before : null; // true=top, false=bottom, null=none
    return (
      <div
        key={l.id}
        draggable={sleepbaar && metMuis}
        onDragStart={(e) => { if (!sleepbaar) return; e.dataTransfer.setData('text/plain', l.id); e.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={(e) => {
          if (!sleepbaar) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const r = e.currentTarget.getBoundingClientRect();
          const before = e.clientY < r.top + r.height / 2;
          setDragOverCard({ id: l.id, before });
        }}
        onDragLeave={() => { if (!sleepbaar) return; setDragOverCard((d) => (d?.id === l.id ? null : d)); }}
        onDrop={(e) => {
          if (!sleepbaar) return;
          e.preventDefault();
          e.stopPropagation(); // don't also fire the section's append-to-end drop
          const dragged = e.dataTransfer.getData('text/plain');
          const r = e.currentTarget.getBoundingClientRect();
          const before = e.clientY < r.top + r.height / 2;
          if (dragged && dragged !== l.id) reorderList(dragged, l.id, before, cardGroup);
          setDragOverCard(null);
        }}
        {...(sleepbaar ? { 'data-sleep-lijst': l.id, 'data-sleep-naam': l.name, 'data-sleep-sectie': sectionId } : {})}
        style={{ ...card, position: 'relative', display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', cursor: sleepbaar ? 'grab' : 'default',
          ...(sleepbaar ? { WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none', ...(metMuis ? {} : { WebkitUserDrag: 'none' }) } : {}),
          opacity: aanraak.gesleept?.id === l.id ? 0.4 : 1 }}
      >
        {dropLine != null && <div style={{ position: 'absolute', left: 0, right: 0, [dropLine ? 'top' : 'bottom']: -1, height: 2, background: TOW.goldDeep, borderRadius: 2, pointerEvents: 'none' }} />}
        {/* De GREEP (28-10-2026): vastpakken = meteen slepen, met je vinger. `touch-action: none` houdt de
            browser hier weg van scrollen, zodat hij het slepen niet kan overnemen. Ook met de muis zichtbaar:
            hij laat zien dat een lijst te verplaatsen is. */}
        {sleepbaar && (
          <span data-sleep-greep aria-hidden title="Drag to move"
            style={{ flexShrink: 0, alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, marginLeft: -4, touchAction: 'none', cursor: 'grab', color: TOW.faint }}>
            <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
              <circle cx="3" cy="3" r="1.4" /><circle cx="9" cy="3" r="1.4" /><circle cx="3" cy="8" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="3" cy="13" r="1.4" /><circle cx="9" cy="13" r="1.4" />
            </svg>
          </span>
        )}
        {/* Same anatomy as the roster's UnitRow: name on one line, a faint whisper beneath, and the
            number right-aligned in tabular figures so a column of lists lines up. */}
        <button className="m-nopress" onClick={() => { if (!aanraak.netGesleept()) setActiveId(l.id); }} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ fontFamily: towFont.serif, fontWeight: 400, fontSize: 15.5, lineHeight: 1.25, color: TOW.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
          <span style={{ fontFamily: towFont.serif, fontSize: 11, lineHeight: 1.3, color: TOW.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {armyName(l.army)} · {compName(l.composition, l.army)}
            {isVersterkingLijst(l) ? <span style={{ color: TOW.goldDeep }}> · Reinforcement ({l.versterking.basis}-pt rules)</span> : null}
          </span>
        </button>
        <span style={{ fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {total ?? '…'}/{l.points}
        </span>
        <button data-geen-sleep onClick={() => duplicateList(l)} onMouseDown={(e) => e.stopPropagation()} aria-label="Duplicate" title="Duplicate" style={{ ...glyphBtn, fontSize: 14 }}>⧉</button>
        <button data-geen-sleep onClick={() => { if (confirm(`Delete “${l.name}”?`)) deleteList(l.id); }} onMouseDown={(e) => e.stopPropagation()} aria-label="Delete" title="Delete" style={{ ...glyphBtn, fontSize: 17 }}>×</button>
      </div>
    );
  };

  // A drop target wrapping a section's cards. `targetId` is the group id, or null for Ungrouped.
  const sectionId = (targetId: string | null) => targetId ?? UNGROUPED;
  const dropProps = (targetId: string | null) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOver(sectionId(targetId)); },
    onDragLeave: () => setDragOver((d) => (d === sectionId(targetId) ? null : d)),
    // Dropping on a section's empty area → move the dragged list to the END of that section.
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) reorderList(id, null, false, targetId); setDragOver(null); setDragOverCard(null); },
  });

  // A collapsible section header: a chevron + title (+ count), with optional right-aligned actions.
  // No decorative folder icon — just the chevron, which also drives the collapse.
  const sectionHeader = (key: string, title: string, count: number | null, actions?: React.ReactNode) => {
    const isCol = collapsed.includes(key);
    return (
      // Mirrors the builder's SectionHeader: engraved label in Blood dark, then a hairline rule that
      // takes the slack, then the count on the right. The chevron stays — unlike the roster's sections
      // these collapse — but the rest of the anatomy is the same, so a folder here and a category there
      // read as the same kind of divider.
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 0 5px' }}>
        <button onClick={() => toggleCollapse(key)} aria-expanded={!isCol} style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, textAlign: 'left' }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={TOW.goldDeep} strokeWidth="2.8" style={{ flexShrink: 0, transform: isCol ? 'none' : 'rotate(90deg)', transition: 'transform var(--m-base) var(--m-ease-out)' }} aria-hidden="true"><path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, whiteSpace: 'nowrap' }}>{title}</span>
        </button>
        <span style={{ flex: 1, height: 1, background: TOW.line }} />
        {count != null && <span style={{ fontFamily: towFont.serif, fontSize: 10.5, color: TOW.faint, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{count}</span>}
        {actions}
      </div>
    );
  };

  const renderSection = (targetId: string | null, title: string, sectionLists: SavedList[], actions?: React.ReactNode) => {
    const key = sectionId(targetId);
    const hovered = dragOver === key;
    const isCol = collapsed.includes(key);
    return (
      <div
        key={key}
        data-sleep-doel={key}
        {...dropProps(targetId)}
        style={{ border: `1px ${hovered ? 'dashed' : 'solid'} ${hovered ? TOW.goldDeep : 'transparent'}`, borderRadius: 12, background: hovered ? 'rgba(176,141,87,0.10)' : 'transparent', padding: hovered ? '5px 5px' : '0 6px', transition: 'background 120ms' }}
      >
        {sectionHeader(key, title, targetId === null ? null : sectionLists.length, actions)}
        {!isCol && (
          <div className="m-rise" style={{ display: 'flex', flexDirection: 'column' }}>
            {sectionLists.length === 0
              ? <div style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 12.5, color: TOW.faint, padding: '8px 4px' }}>Drop lists here</div>
              : sectionLists.map((l) => renderCard(l, key))}
          </div>
        )}
      </div>
    );
  };

  // Een AFGELEIDE sectie: ingedeeld op factie of puntencap, niet op een map van de speler. Geen
  // drop-target en geen sleepbare kaarten. Het inklappen werkt wel, met een eigen sleutel zodat het
  // niet botst met de map-ids.
  const renderAfgeleideSectie = (key: string, title: string, sectionLists: SavedList[]) => {
    const isCol = collapsed.includes(key);
    return (
      <div key={key} style={{ padding: '0 6px' }}>
        {sectionHeader(key, title, sectionLists.length)}
        {!isCol && <div className="m-rise" style={{ display: 'flex', flexDirection: 'column' }}>{sectionLists.map((l) => renderCard(l, key, false))}</div>}
      </div>
    );
  };
  // Folder actions as quiet glyphs, not outlined buttons. Two bordered "Rename"/"Delete" pills sat in
  // every section header and out-shouted the folder name they belonged to — a divider should not be the
  // loudest thing between two lists.
  const groupActions = (g: { id: string; name: string }) => (
    <>
      <button onClick={() => renameGroup(g.id, g.name)} aria-label={`Rename folder ${g.name}`} title="Rename folder"
        style={{ ...glyphBtn, width: 28, height: 28, fontSize: 12 }}>✎</button>
      <button onClick={() => deleteGroup(g.id, g.name)} aria-label={`Delete folder ${g.name}`} title="Delete folder"
        style={{ ...glyphBtn, width: 28, height: 28, fontSize: 15 }}>×</button>
    </>
  );

  return (
    <div ref={lijstScrollerRef} className="tow-field m-fade" style={{ height: '100%', overflowY: 'auto', color: TOW.ink }}>
      {/* De lijst die je met je vinger sleept, zwevend boven je vinger (alleen tijdens aanraak-slepen). */}
      {aanraak.gesleept && (
        <div aria-hidden style={{
          position: 'fixed', left: Math.max(8, aanraak.gesleept.x - 110), top: aanraak.gesleept.y - 56, zIndex: 120,
          width: 220, padding: '9px 12px', borderRadius: 10, pointerEvents: 'none',
          background: TOW.cardLt, border: `1px solid ${TOW.goldDeep}`, boxShadow: '0 8px 22px rgba(0,0,0,0.28)',
          fontFamily: towFont.serif, fontSize: 14.5, color: TOW.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>{aanraak.gesleept.naam}</div>
      )}
      <div style={{ maxWidth: 680, margin: '0 auto', padding: '14px 14px 48px' }}>
        {/* Campagne bovenaan: dit is waar een speler die vanaf Isle of Celedon binnenkomt landt. */}
        <CeledonPanel
          lijsten={lists.map((l) => ({
            id: l.id, name: l.name, army: l.army, units: l.entries?.length ?? 0, points: l.points,
            computed: puntenVan(l) ?? l.computedPoints ?? null,
            campaign: l.campaign, campaignKey: l.campaignKey, campaignSpeler: l.campaignSpeler,
          }))}
          onOpen={(id) => setActiveId(id)}
          onTour={() => setPersisted('tow:celedon-tour', 'pending')}
          eersteFout={eersteFout}
          onEersteOpnieuw={probeerEersteOpnieuw}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <h1 style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 22, color: TOW.ink, margin: 0 }}>My lists</h1>
          {/* ORDENING (Joost, 09-09). Mappen zijn handig als je ze bijhoudt, maar "alle Dark Elves-
              lijsten" of "alles op 2 000 punten" is een vraag die je vaker hebt dan een map ervoor
              maakt. Die twee komen uit de lijst zelf, dus ze kloppen altijd. */}
          <div role="tablist" aria-label="Organise lists by"
            style={{ marginLeft: 'auto', display: 'inline-flex', border: `1px solid ${TOW.line}`, borderRadius: 9, overflow: 'hidden' }}>
            {([['groups', 'Groups'], ['faction', 'Faction'], ['points', 'Points']] as [Ordening, string][]).map(([id, label]) => {
              const aan = ordening === id;
              return (
                <button key={id} role="tab" aria-selected={aan} onClick={() => setOrdening(id)}
                  style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 12, padding: '7px 11px', border: 'none', cursor: 'pointer',
                    background: aan ? 'rgba(184,134,47,0.16)' : 'transparent', color: aan ? TOW.goldDeep : TOW.muted }}>
                  {label}
                </button>
              );
            })}
          </div>
          {ordening === 'groups' && (
            <button onClick={addGroup} style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13, padding: '7px 13px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${TOW.line}`, background: 'transparent', color: TOW.ink }}>＋ New group</button>
          )}
          <button onClick={() => setSetupOpen(true)} style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13, padding: '7px 14px', borderRadius: 9, cursor: 'pointer', border: 'none', background: goldGrad, color: TOW.onGrad }}>＋ New list</button>
        </div>

        {/* IEMAND ANDERS ZIJN LIJST OPENEN (Joost, 12-09). Klein en dicht bij "My lists", want het is
            de tegenhanger van de deel-code in de share-sheet: daar krijg je zes tekens, hier plak je
            ze. Bewust geen dialoog — de app heeft geen prompt-component, en één veldje met één knop
            is minder dan een dialoog toch al zou kosten. Een geplakte LINK werkt ook: `codeUitInvoer`
            vist de code er zelf uit. */}
        <div style={{ marginBottom: 12 }}>
          {codeVeld === null ? (
            <button
              onClick={() => { setCodeVeld(''); setGedeeldFout(null); }}
              style={{ fontFamily: towFont.serif, fontSize: 12.5, padding: 0, border: 'none', background: 'none', cursor: 'pointer', color: TOW.muted, textDecoration: 'underline', textUnderlineOffset: 3 }}
            >Open a shared list</button>
          ) : (
            <form
              onSubmit={(e) => { e.preventDefault(); const c = codeUitInvoer(codeVeld); if (c) haalGedeeld(c); }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
            >
              <input
                value={codeVeld}
                onChange={(e) => setCodeVeld(e.target.value)}
                placeholder="Share code"
                aria-label="Share code"
                autoFocus
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                style={{
                  width: 150, padding: '7px 10px', borderRadius: 9, textTransform: 'uppercase',
                  fontFamily: towFont.display, fontWeight: 700, fontSize: 13, letterSpacing: '0.14em',
                  border: `1px solid ${TOW.line}`, background: TOW.panel, color: TOW.ink,
                }}
              />
              <button
                type="submit" disabled={gedeeldLaden || !codeUitInvoer(codeVeld)}
                style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13, padding: '7px 14px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.12)', color: TOW.ink, opacity: gedeeldLaden || !codeUitInvoer(codeVeld) ? 0.55 : 1 }}
              >{gedeeldLaden ? 'Opening…' : 'Open'}</button>
              <button
                type="button" onClick={() => { setCodeVeld(null); setGedeeldFout(null); }}
                style={{ fontFamily: towFont.serif, fontSize: 12.5, padding: '7px 6px', border: 'none', background: 'none', cursor: 'pointer', color: TOW.muted }}
              >Cancel</button>
            </form>
          )}
          {/* De melding staat BUITEN de wissel hierboven: een deel-link die niet meer werkt komt via
              de URL binnen, en dan staat het veldje dicht. */}
          {codeVeld === null && gedeeldLaden && (
            <p style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.muted, margin: '6px 0 0' }}>{tegenVraag !== null ? "Opening your opponent's army…" : 'Opening the shared list…'}</p>
          )}
          {gedeeldFout && (
            <p style={{ fontFamily: towFont.serif, fontSize: 12, lineHeight: 1.5, color: TOW.blood, margin: '6px 0 0' }}>{gedeeldFout}</p>
          )}
        </div>
        {overzicht.length === 0 && (groups.length === 0 || ordening !== 'groups') ? (
          <p style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 14, color: TOW.muted }}>
            {/* Met alleen een campagne-lijst is "geen lijsten" niet waar: die staat hierboven. */}
            {campagneLijsten.length > 0
              ? 'Nothing else yet — your campaign army is at the top. Tap “New list” for a list of your own.'
              : 'No saved lists yet — tap “New list” to start building.'}
          </p>
        ) : ordening === 'faction' ? (
          // Keyed per ordering, so switching Groups / Faction / Points cross-fades the new grouping in.
          <div key="o-faction" className="m-fade" style={{ display: 'flex', flexDirection: 'column' }}>
            {perFactie().map((s) => renderAfgeleideSectie(s.key, s.title, s.ls))}
          </div>
        ) : ordening === 'points' ? (
          <div key="o-points" className="m-fade" style={{ display: 'flex', flexDirection: 'column' }}>
            {perPunten().map((s) => renderAfgeleideSectie(s.key, s.title, s.ls))}
          </div>
        ) : groups.length === 0 ? (
          // No folders yet — keep the original flat look.
          <div key="o-flat" className="m-fade" style={{ display: 'flex', flexDirection: 'column' }}>
            {ungrouped.map((l) => renderCard(l, UNGROUPED))}
          </div>
        ) : (
          <div key="o-groups" className="m-fade" style={{ display: 'flex', flexDirection: 'column' }}>
            {groups.map((g) => renderSection(g.id, g.name, listsInGroup(g.id), groupActions(g)))}
            {renderSection(null, 'Ungrouped', ungrouped)}
          </div>
        )}
        <p style={{ fontFamily: towFont.serif, fontSize: 11, color: TOW.faint, marginTop: 18, textAlign: 'center', lineHeight: 1.6 }}>
          Lists are saved on this device. Catalogue from <a href="https://github.com/nthiebes/old-world-builder" target="_blank" rel="noreferrer" className="underline">Old World Builder</a> (CC BY 4.0).
        </p>
      </div>
      {setupOpen && (
        <NewListSetup
          armies={armies}
          compsByArmy={compsByArmy}
          defaultArmy={armies.find((a) => a.slug === FALLBACK_ARMY)?.slug ?? armies[0]?.slug ?? FALLBACK_ARMY}
          defaultName={`New list ${lists.length + 1}`}
          onCancel={() => setSetupOpen(false)}
          onCreate={createListWith}
          itemsData={itemsData ?? undefined}
          itemListsByArmy={itemListsByArmy}
        />
      )}
    </div>
  );
}
