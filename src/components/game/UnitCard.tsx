import { unitToon } from '../../lib/unitNaam';
import { useMemo, useState } from 'react';
import { useData } from '../../data';
import { useUI } from '../../state';
import { TOW, towFont, engraved } from '../../design/tow';
import { buildRuleIndex, resolveRuleSlug, resolveOptionSlug, wizardInfo, unitTotalStrength, unitArmourSave, unitSize, woundsPerModel } from '../../lib/armyRules';
import { unitWeapons } from '../../lib/weaponStats';
import { abilityLabel, abilityEffect, scarLabel } from '../../lib/campaignBattle';
import { CombatStats } from './CombatStats';
import { InfoSheet, type InfoSheetData } from './InfoSheet';
import { WizardSpells } from './WizardSpells';
import { WoundTracker } from './WoundTracker';
import { TargetCalc, isUitgeschakeld, type VijandStand } from './TargetCalc';
import { usePersistentState } from '../../store';

/** De Target-rekenhulp (mathhammer) op de unitkaart: standaard uit, aan te zetten in Settings (Joost,
 *  22-11-2026: "standaard uitzetten maar dat je bij settings deze kan aanzetten als je wilt"). */
const TARGET_SLEUTEL = 'tow:target-calc'; // zelfde sleutel als de schakelaar in SettingsMode.tsx
import { useBackClose } from '../../lib/backStack';
import { ProfielTabel } from './ProfielTabel';
import type { ArmyUnit, KillDetail, UnitProfile } from '../../types';
import { useStatIndex } from '../../lib/useStatIndex';
import { troopTypeName } from '../../lib/troopTypes';
import { statSleutels } from '../../lib/statSleutel';
import { overlayStatsFor } from '../../lib/overlays';
import { STAT_COLS } from '../../lib/builderToArmy';
import { profielenMetVeteraan, celDelta } from '../../lib/veteraanStats';

const eb = engraved as React.CSSProperties;

/** Eén scenario-knopje op de kaart (Breakthrough). */
export interface ScenarioKnop {
  postId: string;
  /** Korte naam op het knopje ("Breakthrough"). */
  label: string;
  aan: boolean;
  /** Waarom hij nu niet meetelt (fleeing, destroyed), of null. */
  uitgesloten: string | null;
  /** Wat hij nu oplevert. */
  nu: number;
  punten: number;
  /** De rekenregel, als tooltip. */
  uitleg: string;
  onToggle: () => void;
}

// One army unit: title + points, options, stat-profile table(s), tappable special-rule
// chips (open the pop-up sheet), a wizard spell picker, and a strength/casualty tracker.
// When the unit is wiped out it shows "Destroyed" and dims.
export function UnitCard({
  unit: unitIn,
  faction,
  editable = false,
  onChange,
  lost,
  weg,
  fleeing,
  kills,
  onSetLost,
  onRemoved,
  onFlee,
  onSetKills,
  killDetails,
  onSetKillDetail,
  vijandUnits,
  vijandStand,
  maxRound,
  collapsed = false,
  onToggleCollapse,
  scenarioKnoppen,
  selected,
  toonMount,
  onToonMount,
}: {
  unit: ArmyUnit;
  /** The army's faction, used to pick the right faction-variant of an ambiguously-named rule
   *  (e.g. the War Hydra's "Fiery breath" → Dark Elves variant, not Lizardmen/Renegade). */
  faction?: string;
  editable?: boolean;
  onChange?: (patch: Partial<ArmyUnit>) => void;
  /** Casualty tracking (only wired in the game roster). When `onSetLost` is given the card renders
   *  the WoundTracker and dims when the unit is wiped out or Removed. */
  lost?: number;
  weg?: boolean;
  fleeing?: boolean;
  /** Enemy units destroyed + trophies captured by this unit (feeds campaign veteran XP). */
  kills?: number;
  /** Absolute setter for total lost wounds (WoundTracker's two counters reduce to this). */
  onSetLost?: (lost: number) => void;
  /** Toggle the unit's Removed (destroyed / off-table → 100% VP) state. */
  onRemoved?: () => void;
  /** Toggle the unit's Fleeing state. */
  onFlee?: () => void;
  /** Absolute setter for the unit's kill count (min 0). */
  onSetKills?: (kills: number) => void;
  /** Per kill: welke vijandelijke unit en in welke beurt (index-gelijk aan de kill-teller). */
  killDetails?: KillDetail[];
  onSetKillDetail?: (i: number, patch: KillDetail) => void;
  /** Het leger aan de andere kant van de tafel — de keuzelijst bij een kill. */
  vijandUnits?: ArmyUnit[];
  /** MATHHAMMER (22-11-2026): de stand van elke vijandelijke unit (lost wounds, Removed), op de id zoals hij in
   *  `vijandUnits` staat (2v2: `stoel:id`). Voor de Target-rekenhulp: modellen over per doelwit, en wie weg is
   *  valt uit de lijst. Zonder deze prop telt elke vijand als vol en levend. */
  vijandStand?: Record<string, VijandStand>;
  /** Laatste game-round (6, of 5 bij Battle March) — bepaalt de beurt-knopjes. */
  maxRound?: number;
  /** In the game roster, units are collapsed by default; the header toggles open to show the card. */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** 24-10-2026: de puntwaarde-posten van de sheet waarvoor deze unit aangetikt kan worden (Breakthrough:
   *  "staat aan het eind helemaal in de zone van de verdediger"). GameView rekent uit of hij meetelt en voor
   *  hoeveel (lib/scenarioUnits.ts); de kaart toont alleen het knopje in de kopregel, ook dichtgeklapt. */
  scenarioKnoppen?: ScenarioKnop[];
  /** KIESLIJST-MODUS (Joost 28-10-2026): op een breed scherm staat de unitlijst links en de gekozen unit
   *  rechts. Is `selected` gezet (true/false), dan is deze dichte kaart een kiesbare rij: de kopregel
   *  roept `onToggleCollapse` aan (GameView kiest er de unit mee), de gekozen rij krijgt een gouden rand,
   *  onder de naam staat een korte stand (modellen/wonden over, fleeing, destroyed, kills) zodat je in de
   *  lijst ziet wat je rechts aanpast, en een lange naam mag over twee regels (de kolom is smal). Niet
   *  gezet (undefined) = precies het oude gedrag. */
  selected?: boolean;
  /** MOUNT-TABJE (Joost 28-10-2026): welke mount van deze unit nu getoond wordt (index in `unit.mounts`), of
   *  null voor de rider. Gezet door GameView (de subregel "↳ Manticore" in de kieslijst kiest hem); zonder
   *  deze props houdt de kaart het zelf bij. */
  toonMount?: number | null;
  onToonMount?: (i: number | null) => void;
}) {
  // 05-10-2026: een game bewaart bij de start een KOPIE van beide legers (tow_games.host_army/guest_army).
  // Wie startte vóór de statline-fix (0.1.406, o.a. de Empire-Mortar) heeft daarin een unit zonder
  // profiel. Vul dat hier aan uit de statline-index, zodat ook een lopende game de stats toont.
  const statIdx = useStatIndex();
  const hersteld = useMemo<ArmyUnit>(() => metProfielen(unitIn, statIdx, faction), [unitIn, statIdx, faction]);
  // 08-10-2026: veteran abilities die een characteristic veranderen (Grizzled +1 Ld, Weapon Master
  // +1 WS/BS) zitten nu IN de statline, in goud, en dus ook in de gevechtshulp (CombatStats krijgt
  // deze unit). Bij het renderen, nooit in het opgeslagen leger: zo kan het niet dubbel tellen.
  const unit = useMemo<ArmyUnit>(
    () => (hersteld.veteraan?.abilities?.length
      ? { ...hersteld, profiles: profielenMetVeteraan(hersteld.profiles, hersteld.veteraan.abilities) }
      : hersteld),
    [hersteld],
  );
  const toon = unitToon(unit);
  const { rules } = useData();
  const { openRule } = useUI();
  const idx = useMemo(() => buildRuleIndex(rules), [rules]);
  // "Heavy Infantry" heeft een eigen rulebook-pagina, net als de andere dertien troop types.
  // resolveRuleSlug vangt de meervoudstitels op ("Behemoth" -> Behemoths). Geen pagina, geen link.
  // Een extra profielrij (de Cold One onder zijn ruiter, de crew van een strijdwagen) is een EIGEN
  // model met eigen regels. Die zaten in de data maar hadden geen weg naar het scherm: bij een
  // character kon je de mount als optie openen, maar zit hij in de unit ingebakken dan bestond hij
  // hier alleen als naam boven een tabelletje (Joost, 17-08).
  const toonProfiel = (p: UnitProfile) => setInfo({
    title: p.label,
    profiles: [p],
    troopType: p.info?.troopType,
    rules: p.info?.specialRules ?? [],
    details: p.info?.details,
  });

  const ttSlug = useMemo(
    () => (unit.troopType ? resolveRuleSlug(unit.troopType, idx) : null),
    [unit.troopType, idx],
  );
  const isWizard = wizardInfo(unit).isWizard;
  const armour = useMemo(() => unitArmourSave(unit), [unit]);
  const weapons = useMemo(() => unitWeapons(unit, rules), [unit, rules]);
  const hasWeapons = weapons.melee.length > 0 || weapons.ranged.length > 0;
  const tracked = onSetLost != null; // casualty-UI is alleen gewired in de game-roster
  const dead = tracked && ((lost ?? 0) >= unitTotalStrength(unit) || (weg ?? false));
  // Kieslijst-modus (zie `selected`): de korte stand onder de naam. Zelfde afleiding als WoundTracker
  // (modellen over = start − floor(lost / W)); alleen weergave, er wordt hier niets geschreven.
  const kiesRij = selected !== undefined && collapsed;
  const stand = kiesRij && tracked ? korteStand(unit, { lost, weg, fleeing, kills }) : [];
  // Chosen magic items (weapons, armour, talismans, runes, banners, …) have no rule page; tapping one
  // in the loadout line opens its info sheet (flavour + special rules) instead of the rule sheet.
  const [info, setInfo] = useState<InfoSheetData | null>(null);
  // Target (mathhammer): alleen als er een levend vijandelijk doelwit is en deze unit zelf nog op tafel staat.
  // Op een los leger zonder tegenstander (TegenLegerKaarten) is `vijandUnits` leeg, dus geen knop.
  const [targetOpen, setTargetOpen] = useState(false);
  // Standaard uit; de speler zet hem aan in Settings ("Target calculator").
  const [targetAan] = usePersistentState<boolean>(TARGET_SLEUTEL, false);
  const kanMikken = targetAan && !dead && (unit.profiles?.length ?? 0) > 0
    && (vijandUnits ?? []).some((v) => !isUitgeschakeld(v, vijandStand?.[v.id]));
  // Android-Back sluit de sheet (zelfde backStack als InfoSheet/ExportSheet). Hier op de kaart, met een
  // wisselende `active`, zodat StrictMode's dubbele mount-effect in dev de val niet meteen weer opruimt.
  useBackClose(targetOpen && kanMikken, () => setTargetOpen(false));
  const herstelVijand = useMemo(() => (v: ArmyUnit) => metProfielen(v, statIdx), [statIdx]);
  const mounts = unit.mounts ?? [];
  const [mountIntern, setMountIntern] = useState<number | null>(null);
  const mountIdx = toonMount !== undefined ? toonMount : mountIntern;
  const zetMount = (i: number | null) => { if (onToonMount) onToonMount(i); else setMountIntern(i); };
  const mount = mountIdx != null ? mounts[mountIdx] : undefined;
  const mountTtSlug = mount?.troopType ? resolveRuleSlug(mount.troopType, idx) : null;
  // Special rules als één doorlopende regel (zie hieronder); gedeeld door de rider en de mount.
  // RUIMER (Joost 28-10-2026, na de compacte ronde: "de rules zitten nu wel heel dicht op elkaar … we hebben
  // ruimte gecreëerd, dus mag iets ruimer"). Geen doorlopende regel met puntjes meer, maar losse lichte
  // labels met lucht ertussen: rustiger dan de oude goudomrande pillen, beter te scannen dan een zin.
  const regelsRegel = (labels: string[]) => (
    <div style={{ margin: '6px 0 2px' }}>
      <div style={{ ...eb, fontSize: 8, color: TOW.muted, marginBottom: 5 }}>Special rules</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 6px' }}>
        {labels.map((label, i) => {
          const slug = resolveRuleSlug(label, idx, faction);
          const tag: React.CSSProperties = { fontFamily: towFont.serif, fontSize: 13, lineHeight: 1.3, padding: '3px 9px', borderRadius: 6, border: `1px solid ${TOW.line}`, whiteSpace: 'nowrap' };
          return slug ? (
            <button key={i} onClick={() => openRule(slug)} style={{ ...tag, cursor: 'pointer', background: 'rgba(184,134,47,0.07)', color: TOW.goldDeep }}>{label}</button>
          ) : (
            <span key={i} style={{ ...tag, background: 'transparent', color: TOW.muted }}>{label}</span>
          );
        })}
      </div>
    </div>
  );
  const magicByName = useMemo(() => {
    const m = new Map<string, { specialRules: string[]; flavour?: string }>();
    for (const mi of unit.magicItems ?? []) m.set(mi.name.toLowerCase(), mi);
    return m;
  }, [unit.magicItems]);
  // A chosen mount also appears in the loadout line; tapping it opens its profile + special rules.
  const mountByName = useMemo(() => {
    const m = new Map<string, { profiles: UnitProfile[]; specialRules: string[]; troopType?: string; details?: string[] }>();
    for (const mt of unit.mounts ?? []) m.set(mt.name.toLowerCase(), mt);
    return m;
  }, [unit.mounts]);

  // Breakthrough (24-10-2026): aan = deze unit staat aan het eind helemaal in de zone van de verdediger en
  // telt mee met zijn punten van nu. Dichtgeklapt in de kopregel (zo tik je hem aan zonder de kaart te
  // openen), opengeklapt in een eigen rij eronder: naast de naam drukte hij die anders in drie regels.
  // stopPropagation omdat de kopregel de kaart in- en uitklapt. Vlucht of sneuvelt een unit die nog niet
  // aan stond, dan is er niets aan te tikken.
  const knoppen = scenarioKnoppen?.filter((k) => k.aan || !k.uitgesloten).map((k) => {
    const telt = k.aan && !k.uitgesloten;
    return (
      <button
        key={k.postId}
        type="button"
        data-testid={`unit-knop-${k.postId}-${unit.id}`}
        aria-pressed={k.aan}
        title={k.uitgesloten ? `${k.label}: not counted (${k.uitgesloten}). ${k.uitleg}` : `${k.label}: ${k.aan ? `counts ${k.nu} of ${k.punten} pts` : 'tap if this unit ends wholly inside the defender’s zone'}. ${k.uitleg}`}
        onClick={(e) => { e.stopPropagation(); k.onToggle(); }}
        style={{
          flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 999, cursor: 'pointer',
          border: `1px ${k.aan && k.uitgesloten ? 'dashed' : 'solid'} ${telt ? TOW.goldDeep : TOW.lineStrong}`,
          background: telt ? TOW.goldDeep : 'transparent',
          color: telt ? TOW.onGrad : k.aan ? TOW.muted : TOW.parchDim,
          fontFamily: towFont.display, fontWeight: 700, fontSize: 11, whiteSpace: 'nowrap',
        }}
      >
        {telt && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 6.2l2.2 2.3 4.8-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        {k.label}
        {telt && k.nu !== k.punten ? ` · ${k.nu}` : ''}
        {k.aan && k.uitgesloten ? ` · ${k.uitgesloten}` : ''}
      </button>
    );
  });

  return (
    <section
      aria-current={kiesRij && selected ? 'true' : undefined}
      style={{
        border: `1px solid ${kiesRij && selected ? TOW.goldDeep : TOW.line}`, borderRadius: 12,
        background: kiesRij && selected ? TOW.cardLt : dead ? 'rgba(74,55,22,0.03)' : TOW.panel2,
        boxShadow: kiesRij && selected ? `inset 3px 0 0 ${TOW.goldDeep}` : undefined,
        padding: collapsed ? (kiesRij ? '9px 12px' : '11px 14px') : '10px 12px', marginBottom: kiesRij ? 6 : 8,
        opacity: dead ? 0.7 : 1,
      }}
    >
      <div
        onClick={onToggleCollapse}
        style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: collapsed ? 0 : 6, cursor: onToggleCollapse ? 'pointer' : 'default' }}
      >
        {onToggleCollapse && (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={kiesRij && selected ? TOW.goldDeep : TOW.muted} strokeWidth="2.6" style={{ flexShrink: 0, transform: collapsed ? 'none' : 'rotate(90deg)', transition: 'transform var(--m-base) var(--m-ease-out)' }} aria-hidden="true"><path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ margin: 0, fontFamily: towFont.display, fontWeight: 700, fontSize: 16, color: TOW.ink, textDecoration: dead ? 'line-through' : 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: collapsed && !kiesRij ? 'nowrap' : 'normal' }}>
            {unit.count ? <span style={{ color: TOW.goldDeep }}>{unit.count}× </span> : null}
            {toon.primair}
          </h3>
          {/* De eigen campagne-naam ("Dreth's Thunder") staat ONDER het datasheet, niet erboven: aan
              tafel moet de kop zeggen wat er staat. De naam blijft wel zichtbaar — het is de
              veteraan-identiteit en de speler noemt de unit zo. */}
          {/* Het troop type verdwijnt zodra de kaart dichtklapt: het is naslag, geen kenmerk dat je in
              een opgeklapte rij hoeft te herkennen. In een lijst van tien units eist het de aandacht
              op naast de naam, terwijl je er tijdens het spelen zelden naar kijkt (Joost, 17-08). De
              campagne-eigennaam blijft wél staan — dat is hoe de speler de unit noemt. */}
          {(toon.secundair || (unit.troopType && !collapsed)) && (
            <div style={{ ...eb, fontSize: 8, color: TOW.muted, marginTop: 2 }}>
              {toon.secundair ? <span style={{ color: TOW.gold }}>{toon.secundair}</span> : null}
              {toon.secundair && unit.troopType && !collapsed ? ' · ' : ''}
              {/* Het troop type is een BUNDEL regels — hoe het ding beweegt, hoe het vecht, wat het mag
                  joinen — en stond hier als dood label. De InfoSheet linkt het al door voor mounts;
                  aan tafel wil je dat ook op de unit zelf (Joost, 17-08). stopPropagation is nodig
                  omdat deze hele kopregel de kaart in- en uitklapt: zonder dat klap je hem dicht op
                  het moment dat je de regel opent. */}
              {collapsed ? null : unit.troopType && ttSlug ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openRule(ttSlug); }}
                  title={`What ${unit.troopType} means`}
                  style={{
                    border: 'none', background: 'none', padding: 0, margin: 0, font: 'inherit',
                    letterSpacing: 'inherit', textTransform: 'inherit',
                    color: TOW.goldDeep, cursor: 'pointer', borderBottom: `1px dotted ${TOW.goldDeep}`,
                  }}
                >
                  {unit.troopType}
                </button>
              ) : unit.troopType}
            </div>
          )}
          {stand.length > 0 && (
            <div style={{ ...eb, fontSize: 8, marginTop: 3, color: TOW.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {stand.map((s, i) => (
                <span key={i}>
                  {i > 0 ? <span style={{ color: TOW.faint }}> · </span> : null}
                  <span style={{ color: s.rood ? TOW.blood : TOW.parchDim }}>{s.t}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        {collapsed && knoppen}
        {unit.points != null && (
          <span style={{ ...eb, fontSize: 9, color: TOW.muted, whiteSpace: 'nowrap' }}>{unit.points} pts</span>
        )}
      </div>

      {/* m-fade (opacity only), not m-rise: the body holds WizardSpells, whose picker is position: fixed.
          Kept as a conditional render: a roster has many cards and the body is heavy. */}
      {!collapsed && (<div className="m-fade">
      {/* MOUNT ALS EIGEN TABJE (Joost 28-10-2026): "die wil ik ook zoals een gewone unit kunnen zien, met al
          zijn stats en zijn regels … een soort van knop om zijn mount te kiezen". Rider | Manticore. */}
      {mounts.length > 0 && (
        <div role="tablist" style={{ display: 'flex', gap: 4, margin: '0 0 8px' }}>
          {[{ label: toon.primair, i: null as number | null }, ...mounts.map((m, i) => ({ label: m.name.replace(/\s*\{[^}]*\}/g, '').trim(), i: i as number | null }))].map((t) => {
            const aan = (mountIdx ?? null) === t.i;
            return (
              <button key={String(t.i)} role="tab" aria-selected={aan} onClick={() => zetMount(t.i)}
                style={{ flex: '0 1 auto', minWidth: 0, maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '3px 11px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${aan ? TOW.goldDeep : TOW.line}`, background: aan ? 'rgba(184,134,47,0.14)' : 'transparent', color: aan ? TOW.goldDeep : TOW.muted, fontFamily: towFont.display, fontWeight: aan ? 700 : 600, fontSize: 12 }}>
                {t.i == null ? 'Rider' : t.label}
              </button>
            );
          })}
        </div>
      )}
      {mount ? (
        <div>
          {mount.troopType && (
            <div style={{ ...eb, fontSize: 8, color: TOW.muted, margin: '0 0 4px' }}>
              {mountTtSlug ? (
                <button type="button" onClick={() => openRule(mountTtSlug)} title={`What ${mount.troopType} means`}
                  style={{ border: 'none', background: 'none', padding: 0, margin: 0, font: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit', color: TOW.goldDeep, cursor: 'pointer', borderBottom: `1px dotted ${TOW.goldDeep}` }}>
                  {mount.troopType}
                </button>
              ) : mount.troopType}
            </div>
          )}
          {mount.profiles.length > 0 && (
            <ProfielTabel
              koppen={(mount.profiles[0]?.stats ?? []).map((st) => st.k)}
              rijen={mount.profiles.map((p) => ({ label: p.label, cellen: p.stats.map((st) => ({ v: st.v, hl: false })) }))}
            />
          )}
          {(mount.details?.length ?? 0) > 0 && (
            // OPGEMAAKT (Joost 28-10-2026: "de tekst bij de Manticore is nog een beetje raar onopgemaakt"): elk
            // gegeven op een eigen regel, het label ervoor ("Base size", "Equipment", "Note") als klein kopje.
            // De tekst zelf blijft letterlijk zoals in de bron.
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 10, rowGap: 3, alignItems: 'baseline', margin: '2px 0 8px' }}>
              {mount.details!.map((d, i) => {
                const m = d.match(/^([^:]{2,24}):\s*(.*)$/s);
                return (
                  <div key={i} style={{ display: 'contents' }}>
                    <span style={{ ...eb, fontSize: 7.5, color: TOW.muted, whiteSpace: 'nowrap' }}>{m ? m[1] : ''}</span>
                    <span style={{ fontFamily: towFont.serif, fontSize: 12.5, lineHeight: 1.4, color: TOW.parchDim }}>{m ? m[2] : d}</span>
                  </div>
                );
              })}
            </div>
          )}
          {mount.specialRules.length > 0 && regelsRegel(mount.specialRules)}
        </div>
      ) : (<>
      {((knoppen && knoppen.length > 0) || kanMikken) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, margin: '-2px 0 8px' }}>
          {knoppen}
          {kanMikken && (
            <button
              type="button"
              data-testid={`target-knop-${unit.id}`}
              onClick={() => setTargetOpen(true)}
              title="Expected wounds against each enemy unit"
              style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: towFont.display, fontWeight: 600, fontSize: 9.5, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '4px 10px', borderRadius: 7, cursor: 'pointer', border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.12)', color: TOW.goldDeep }}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><circle cx="8" cy="8" r="1.6" /><path d="M8 0.8v3M8 12.2v3M0.8 8h3M12.2 8h3" /></svg>
              Target
            </button>
          )}
        </div>
      )}
      {/* All profiles share the column set (M WS BS S T W I A Ld). When the unit has weapons,
          CombatStats owns the profile display + a small "Loadout" toggle for effective stats;
          otherwise we just show the base profile table(s). */}
      {hasWeapons ? (
        <CombatStats unit={unit} onProfileInfo={toonProfiel} />
      ) : (
        <ProfielTabel
          koppen={(unit.profiles[0]?.stats ?? []).map((st) => st.k)}
          rijen={unit.profiles.map((p) => ({
            label: p.label,
            cellen: p.stats.map((st) => ({ v: st.v, hl: !!st.modified, d: celDelta(st), title: st.modified ? `${st.base} ${st.source ? `+ ${st.source}` : 'modified'}` : undefined })),
            onInfo: p.info ? () => toonProfiel(p) : undefined,
          }))}
        />
      )}

      {armour && (
        <div style={{ margin: '2px 0 6px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '3px 8px' }}>
            <button
              onClick={() => openRule('determining-armour-value')}
              title="How armour value is determined"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', borderRadius: 999, border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.10)', cursor: 'pointer' }}
            >
              <span style={{ ...eb, fontSize: 8, color: TOW.muted }}>Armour Save</span>
              <span style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13.5, color: TOW.goldDeep, lineHeight: 1 }}>{armour.save}+</span>
            </button>
            <span style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.parchDim }}>
              {armour.parts.join(' · ')}{armour.capped ? ' · max 2+' : ''}
            </span>
          </div>
          {armour.conditional?.map((c, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 4 }}>
              <span style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 13.5, color: TOW.goldDeep, lineHeight: 1 }}>{c.save}+</span>
              <span style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.parchDim }}>{c.when}</span>
            </div>
          ))}
          {armour.notes?.map((n, i) => (
            <div key={i} style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 11.5, color: TOW.muted, marginTop: 4 }}>{n}</div>
          ))}
        </div>
      )}

      {unit.options.length > 0 && (
        <div style={{ fontFamily: towFont.serif, fontSize: 13, color: TOW.parchDim, lineHeight: 1.75, margin: '4px 0 4px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 4px' }}>
          {unit.options.map((opt, i) => {
            // A magic item or a mount → open its info sheet; otherwise a wargear rule → the rule sheet.
            const mi = magicByName.get(opt.toLowerCase());
            const mt = !mi ? mountByName.get(opt.toLowerCase()) : undefined;
            const slug = mi || mt ? null : resolveOptionSlug(opt, idx, faction);
            // Drop a "{faction}" tag from the visible label (resolution uses the faction prop).
            const shown = opt.replace(/\s*\{[^}]*\}/g, '').trim();
            const onClick = mi
              ? () => setInfo({ title: shown, flavour: mi.flavour, rules: mi.specialRules })
              : mt
                ? () => zetMount(Math.max(0, mounts.indexOf(mt as typeof mounts[number])))
                : slug ? () => openRule(slug) : null;
            return (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center' }}>
                {i > 0 && <span style={{ color: TOW.faint, marginRight: 4 }}>·</span>}
                {onClick ? (
                  <button
                    onClick={onClick}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.goldDeep, borderBottom: `1px dotted ${TOW.goldDeep}` }}
                  >
                    {shown}
                  </button>
                ) : (
                  <span>{shown}</span>
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* COMPACT (Joost 28-10-2026: "die special rules hebben allemaal zo'n pil om zich heen"): één doorlopende
          regel, net als de uitrusting erboven; een regel met een pagina is goud en onderstreept. */}
      {unit.specialRules.length > 0 && regelsRegel(unit.specialRules)}

      {/* Campagne-veteraan (De Grensvorsten): campagne-XP, gewonnen veteran-abilities + battle-scars,
          read-only. Alleen getoond als de unit gematcht is en er iets te tonen valt (XP, ability of
          scar). Effect hangt als tooltip aan de chip; scars zijn een bloedkleurige badge.
          XP staat vooraan (20-08-2026): het is het getal waarmee deze unit ná het potje op de
          veteran-tabel rolt, dus aan tafel wil je het naast de abilities zien staan. */}
      {unit.veteraan && ((unit.veteraan.xp ?? 0) > 0 || unit.veteraan.abilities.length > 0 || unit.veteraan.littekens > 0) && (
        <div style={{ marginTop: 6 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
            <span style={{ ...eb, fontSize: 8, color: TOW.muted, marginRight: 1 }}>Veteran</span>
            {(unit.veteraan.xp ?? 0) > 0 && (
              <span
                title={`${unit.veteraan.xp} campaign XP — this unit rolls D6+${unit.veteraan.xp} on the veteran table after the battle`}
                style={{ fontFamily: towFont.serif, fontSize: 11.5, padding: '2px 8px', borderRadius: 999, border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.18)', color: TOW.gold, fontVariantNumeric: 'tabular-nums', cursor: 'help' }}
              >
                {unit.veteraan.xp} XP
              </span>
            )}
            {unit.veteraan.abilities.map((a, i) => {
              const eff = abilityEffect(a.t);
              return (
                <span
                  key={i}
                  title={eff || undefined}
                  style={{ fontFamily: towFont.serif, fontSize: 11.5, padding: '2px 8px', borderRadius: 999, border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.10)', color: TOW.goldDeep, cursor: eff ? 'help' : 'default' }}
                >
                  {abilityLabel(a.t)}{a.keuze ? ` · ${a.keuze.toUpperCase()}` : ''}
                </span>
              );
            })}
            {unit.veteraan.littekens > 0 && (
              <span
                title="Battle scars carried from the campaign"
                style={{ fontFamily: towFont.serif, fontSize: 11.5, padding: '2px 8px', borderRadius: 999, border: `1px solid ${TOW.blood}`, background: 'transparent', color: TOW.blood, cursor: 'help' }}
              >
                {scarLabel(unit.veteraan.littekens)}
              </span>
            )}
          </div>
        </div>
      )}

      {isWizard && (
        <WizardSpells unit={unit} editable={editable} onChange={onChange ?? (() => {})} />
      )}

      </>)}

      {tracked && (
        <WoundTracker
          unit={unit}
          lost={lost ?? 0}
          onSetLost={onSetLost!}
          fleeing={fleeing ?? false}
          onFlee={onFlee ?? (() => {})}
          weg={weg ?? false}
          onRemoved={onRemoved ?? (() => {})}
          kills={kills ?? 0}
          onSetKills={onSetKills ?? (() => {})}
          toonKills={!!onSetKills}
          killDetails={killDetails ?? []}
          onSetKillDetail={onSetKillDetail ?? (() => {})}
          vijandUnits={vijandUnits ?? []}
          maxRound={maxRound ?? 6}
          editable={editable}
        />
      )}
      </div>)}

      <InfoSheet info={info} onClose={() => setInfo(null)} />
      {targetOpen && kanMikken && (
        <TargetCalc
          unit={unit}
          naam={toon.primair}
          lost={lost ?? 0}
          vijandUnits={vijandUnits ?? []}
          vijandStand={vijandStand}
          herstel={herstelVijand}
          onClose={() => setTargetOpen(false)}
        />
      )}
    </section>
  );
}

/** Vult een unit zonder profiel aan uit de statline-index (zie `hersteld` in UnitCard). Ook gebruikt door de
 *  kieslijst in GameView (28-10-2026), zodat de snelle stats daar dezelfde zijn als op de kaart. */
export function metProfielen(unitIn: ArmyUnit, statIdx: ReturnType<typeof useStatIndex>, faction?: string): ArmyUnit {
  if (unitIn.profiles?.length || !statIdx) return unitIn;
  const rows = overlayStatsFor(statIdx, unitIn.statNaam ?? unitIn.datasheet ?? unitIn.name, null, faction);
  if (!rows.length) return unitIn;
  const ttSleutel = statSleutels(unitIn.statNaam ?? unitIn.datasheet ?? unitIn.name, statIdx, faction).find((k) => statIdx[k]?.troopType);
  const tt = unitIn.troopType ?? troopTypeName(ttSleutel ? statIdx[ttSleutel]?.troopType : undefined);
  return { ...unitIn, ...(tt ? { troopType: tt } : {}), profiles: rows.map((r) => ({ label: r.Name, stats: STAT_COLS.map((k) => ({ k, v: r[k] ?? '-' })) })) };
}

/** De korte stand van een unit in het spel: "Removed", "Destroyed", "4/5 models" of "2/3 W", "Fleeing",
 *  "1 kill". Zelfde afleiding als WoundTracker (modellen over = start − floor(lost / W)); alleen
 *  weergave. Eén functie voor de ingeklapte kaart én de compacte kieslijst in het spelscherm (28-10-2026),
 *  zodat die twee nooit iets anders zeggen. */
export function korteStand(
  unit: ArmyUnit,
  s: { lost?: number; weg?: boolean; fleeing?: boolean; kills?: number },
): { t: string; rood: boolean }[] {
  const stand: { t: string; rood: boolean }[] = [];
  const totaal = unitTotalStrength(unit);
  const start = unitSize(unit);
  const wpm = Math.max(1, woundsPerModel(unit));
  const verloren = Math.min(totaal, Math.max(0, s.lost ?? 0));
  const dood = verloren >= totaal || !!s.weg;
  if (s.weg) stand.push({ t: 'Removed', rood: true });
  else if (verloren >= totaal) stand.push({ t: 'Destroyed', rood: true });
  else if (verloren > 0) {
    stand.push(start > 1
      ? { t: `${Math.max(0, start - Math.floor(verloren / wpm))}/${start} models`, rood: false }
      : { t: `${totaal - verloren}/${totaal} W`, rood: false });
  }
  if (s.fleeing && !dood) stand.push({ t: 'Fleeing', rood: true });
  const k = Math.max(0, Math.round(s.kills ?? 0));
  if (k > 0) stand.push({ t: `${k} kill${k === 1 ? '' : 's'}`, rood: false });
  return stand;
}
