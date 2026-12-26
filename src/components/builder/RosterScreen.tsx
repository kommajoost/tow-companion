// Army-builder REDESIGN — phone screen 1a "Roster" (and, as a STATE of the same screen, spec 2c
// "over budget"). Presentation only: this screen computes nothing numeric and mutates nothing.
//
// WHAT IT READS  — `ctx.derived` (the read-only projection from `src/lib/builderDerived.ts`), the
//                  pre-built `rows` (assembled by the container), and `ctx.labels` / `ctx.list`.
// WHAT IT WRITES — nothing. Duplicate/remove/add/select are all delegated upward as callbacks, so
//                  `ctx.list.entries` is never touched here, no entry `uid` is ever regenerated
//                  (the campaign veteran key, see REBUILD-CONSTRAINTS §2) and `ctx.update` is not
//                  called at all. `ctx.itemsData`, `ctx.army`, `ctx.getUnit`, `ctx.armyItemLists`
//                  and `ctx.update` are deliberately unused: with nothing to prune or rewrite, the
//                  "catalogue still loading" window (`itemsData === undefined`) is a non-event here
//                  — the screen renders `rows` as handed to it and `opts` cannot be damaged.
//
// LAYOUT — three bands in one column: a fixed 74px header, the body (THE ONLY scroll container) and
// a fixed 63px footer. The over-budget warning band is a SIBLING between header and body, never a
// child of the header and never an inserted card, so the header stays exactly 74px whether or not
// anything is wrong (acceptance criterion 6).
//
// No statline appears on this screen (`StatStrip` is intentionally not imported): the roster row is
// a two-line summary, characteristics belong to the unit-options screen.

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TOW, towFont, engraved } from '../../design/tow';
import { useBackClose } from '../../lib/backStack';
import { useKopVegen, type LijstWissel } from '../../lib/kopVegen';
import type { Category } from '../../lib/owbBuilder';
import { BudgetBar, BUILDER, fmt, SectionHeader, UnitRow, type BudgetSegment } from './primitives';
import type { BuilderCtx, RosterRow } from './types';

const eb = engraved as React.CSSProperties; // Cinzel 600 · uppercase · letterSpacing .22em

// The spec's warning-band fill and top rule — the accent at low alpha. They are real tokens now
// (`--tow-band-fill` / `--tow-band-line` in src/index.css) rather than hardcoded Ivory values, so the
// band follows the Slate-Night theme switch like everything else. Aliased locally to keep call sites
// short.
const BAND_FILL = TOW.bandFill;
const BAND_LINE = TOW.bandLine;

/** The four categories with a budget segment / a footer chip, in the spec's fixed order. Typed as
 *  `BudgetSegment['key']` (the narrow union) rather than `Category`, so the budget bar's segments
 *  type-check without a cast while still being assignable to `Category` everywhere else. */
const SPEC_KEYS: readonly BudgetSegment['key'][] = ['characters', 'core', 'special', 'rare'];
/** Sections the spec does not mention but a composition can still produce (`unitCategoryFor` may map
 *  a unit into Mercenaries/Allies). Rendered AFTER Rare rather than dropped: a row with no section
 *  would be invisible and therefore un-editable and un-deletable — a worse outcome than one extra
 *  heading. They get no meta, because `derived.categoryTotals` holds only the four spec categories
 *  and this screen does not compute totals of its own. */
const EXTRA_KEYS: readonly Category[] = ['mercenaries', 'allies'];

const SECTION_LABEL: Record<Category, string> = {
  characters: 'Characters', core: 'Core', special: 'Special', rare: 'Rare',
  mercenaries: 'Mercenaries', allies: 'Allies',
};
/** Footer-chip / header-row-3 abbreviations, exactly as the spec prints them ("Chr 460 / Core 638
 *  / Spec 560 / Rare 340") — mixed case, so these labels deliberately skip `engraved`'s uppercase. */
const SHORT_LABEL: Record<BudgetSegment['key'], string> = {
  characters: 'Chr', core: 'Core', special: 'Spec', rare: 'Rare',
};

/** De twee actieknoppen in rij 1 van de header (Share en PDF), in één stijl zodat ze als paar lezen.
 *
 *  36px raakvlak, teruggetrokken tot een 24px layout-voetafdruk met negatieve marges — dezelfde
 *  behandeling als de terugknop ernaast. Zonder dat rekt zo'n knop rij 1 van 24 naar 36px op, loopt
 *  de header 15px over z'n vaste 74px heen en snijdt `overflow: hidden` de categorie-totalen
 *  doormidden: op een smal scherm lijkt het dan alsof de waarschuwingsband eroverheen ligt (Joost,
 *  17-08). Er staan er nu TWEE naast elkaar, dus ook horizontaal een beetje negatief (-3px): de
 *  rij heeft een gap van 10px, dus tussen de twee knoppen blijft 4px licht over — bij -6px zouden
 *  de randen elkaar 2px overlappen. Samen kosten ze zo 60px in plaats van 82px.
 *
 *  Goud met een rand, want een kaal pijltje in `TOW.faint` las niet als knop (Joost, 09-09). De
 *  MAAT blijft gelijk aan de oude enkele knop, dus de 74px staat nog. */
const KOP_KNOP: React.CSSProperties = {
  flexShrink: 0, width: 36, height: 36, padding: 0,
  margin: '-6px -3px',
  border: `1px solid ${TOW.lineStrong}`, borderRadius: 9,
  background: TOW.panel2, color: TOW.goldDeep, cursor: 'pointer',
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
  WebkitTapHighlightColor: 'transparent',
};

// ─── numbers ───
// The canonical points formatter lives in primitives.tsx (thin space, per the spec's "1 998" and
// "of 2 000") and is now shared by every builder screen AND by UnitRow’s own points cell, so the
// header and the rows can no longer disagree. Kept as a local alias to avoid churning call sites.
const pts = fmt;

// ─────────────────────────── warning-band message ───────────────────────────
// `DerivedList.violations` and `.warnings` OVERLAP BY DESIGN (see their doc comments): `violations`
// is the four typed kinds worded per the spec, `warnings` is validate()'s complete list worded its
// own way. Joining both raw would print the same complaint twice in one band ("34 points over the
// limit · Over the points limit by 34").
//
// So every warning whose complaint IS one of the four typed kinds is dropped by shape, and only the
// warnings the typed set cannot express survive — `unitAllowedIn`, the Grand Melee 25%/wizard caps,
// Combined Arms per-datasheet counts, Battle March minimums, the campaign named-unit requirement.
// The patterns below are validate()'s own templates (owbBuilder.ts:429-443, :505).
//
// CONSEQUENCE, stated rather than hidden: `deriveList` suppresses the percentage violations while the
// points target is 0 (they would read "Characters at 0% of max 50%"). Because the filter here is
// unconditional, the percentage WARNINGS are dropped in that case too, so a target-less list shows
// only its overshoot and its unit-size/composition problems. That matches deriveList's documented
// intent — a percentage verdict against a zero base says nothing — and the overshoot itself always
// still fires, so such a list is never reported as clean.
const TYPED_COUNTERPART: readonly RegExp[] = [
  /^Over the points limit by /,                 // ← Violation 'over-cap'
  / over its \d+% cap \(/,                      // ← Violation 'category-max'
  / below its \d+% minimum \(/,                 // ← Violation 'core-min'
  /: (?:below minimum|above maximum) size \(/,  // ← Violation 'unit-size' (identical wording, in fact)
];

/**
 * De lijstnaam in de kop (Joost 26-12-2026: "de naam van de list past er al snel niet meer op").
 * Past hij op één regel, dan staat hij er groot, zoals altijd. Past hij niet, dan gaat hij naar twee
 * kleinere regels in hetzelfde vak: de kop blijft even hoog en er hoeft geen knop voor weg. We METEN of hij
 * past (een onzichtbare kopie op volle grootte) in plaats van letters te tellen: het lettertype verschilt per
 * thema en het vak is op een tablet breder dan op een telefoon.
 */
function KopNaam({ naam, children }: { naam: string; children?: React.ReactNode }): React.JSX.Element {
  const vak = useRef<HTMLSpanElement | null>(null);
  const maat = useRef<HTMLSpanElement | null>(null);
  const [krap, setKrap] = useState(false);
  useLayoutEffect(() => {
    const meet = () => {
      if (vak.current && maat.current) setKrap(maat.current.offsetWidth > vak.current.clientWidth + 0.5);
    };
    meet();
    const kijker = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(meet) : null;
    if (vak.current) kijker?.observe(vak.current);
    // Het weblettertype kan na de eerste meting pas binnenkomen en is breder dan de terugval.
    void document.fonts?.ready.then(meet);
    return () => kijker?.disconnect();
  }, [naam]);
  const letter: React.CSSProperties = { fontFamily: towFont.display, fontWeight: 700, color: TOW.ink };
  return (
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
    <span ref={vak} title={naam} style={{ position: 'relative', display: 'block', minWidth: 0, overflow: 'hidden' }}>
      <span ref={maat} aria-hidden style={{ ...letter, fontSize: 15.5, position: 'absolute', left: 0, top: 0, whiteSpace: 'nowrap', visibility: 'hidden', pointerEvents: 'none' }}>{naam}</span>
      <span
        data-kop-naam={krap ? 'twee' : 'een'}
        style={krap
          ? { ...letter, fontSize: 11, lineHeight: 1.04, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }
          : { ...letter, fontSize: 15.5, lineHeight: 1, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {naam}
      </span>
    </span>
      {/* De regel eronder: plek in de rij, leger, compositie en game mode. In de krappe stand iets kleiner,
          zodat twee naamregels en deze regel samen binnen het vak van 36px blijven. */}
      <span
        style={{
          ...eb, fontSize: krap ? 7 : 7.5, letterSpacing: '0.18em', lineHeight: 1, marginTop: krap ? 1 : 2,
          color: TOW.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}
      >
        {children}
      </span>
    </span>
  );
}

/** Hoe ver elke lijst gescrold stond, zolang de app open is (26-12-2026). Bij heen en weer vegen tussen
 *  twee lijsten zie je dan dezelfde sectie terug, en dat is wat vergelijken bruikbaar maakt. */
const scrollPerLijst = new Map<string, number>();

export function RosterScreen(props: {
  ctx: BuilderCtx;
  rows: RosterRow[];              // AL gebouwd door de container — bouw ze niet zelf op
  onBack: () => void;
  onAddUnit: (category?: Category) => void;
  onSelectUnit: (uid: string) => void;
  onDuplicate: (uid: string) => void;
  onRemove: (uid: string) => void;
  onResolve?: () => void;
  highlightUid?: string;
  /** Opent de deel-sheet (klembord / .txt). Op een telefoon was er geen enkele ingang: de knop
   *  bestond alleen in de desktop-topbar, terwijl je je lijst juist op je telefoon bij je hebt. */
  onExport?: () => void;
  /** Maakt de PDF en start de download. Eigen knop naast Share, want het is een andere handeling:
   *  delen levert tekst op, dit levert een bestand op (Joost, 09-09). */
  onPdf?: () => void;
  /** Staat de PDF nog te bouwen? Dan is de knop uit en half doorzichtig, zodat een tweede tik geen
   *  tweede download start. */
  pdfBezig?: boolean;
  /** Opens the container's list-settings sheet (rename, army composition). Without it the header
   *  title is inert text, exactly as it was before. */
  onEditList?: () => void;
  /** Gesplitst scherm (Joost 28-10-2026): de unit die rechts open staat. Die rij blijft gemarkeerd
   *  zolang hij open staat — anders dan `highlightUid`, dat alleen de laatste wijziging aanwijst. Op
   *  de telefoon blijft hij leeg: daar ligt het optiescherm óver de roster en is er niets te markeren. */
  selectedUid?: string;
  /** Vegen over de kop naar de vorige/volgende lijst, plus "3/7" onder de naam. Weglaten = geen van beide.
   *  Omlaag vegen over de kop gaat altijd terug naar het overzicht (`onBack`). */
  wissel?: LijstWissel;
  /** Sleutel waaronder de scrollstand van deze lijst wordt onthouden. */
  lijstId?: string;
}): React.JSX.Element {
  const { ctx, rows, onBack, onAddUnit, onSelectUnit, onDuplicate, onRemove, onResolve, highlightUid, onEditList, onExport, onPdf, pdfBezig, selectedUid, wissel, lijstId } = props;
  const vegen = useKopVegen(wissel, onBack);
  const { derived, labels, list } = ctx;

  // LONG-PRESS ACTIONS — chosen shape and why.
  // A long press reveals Duplicate + Remove as a two-button strip absolutely positioned INSIDE the
  // pressed row, right-anchored, on the row's own `selected` white background. Reasons:
  //   • no reflow — the strip overlays the row instead of being inserted next to it, so the 44px row
  //     rhythm and the 12-rows-on-a-390x812-screen budget are untouched whether it is open or not;
  //   • no modal layer — nothing covers the roster, so the neighbouring rows stay readable and the
  //     unit's own name stays visible next to "Remove" (you can see what you are about to delete);
  //   • cheapest correct thing — no portal, no backdrop, no focus trap, no gesture library.
  // Dismissal: hardware Back (the one `useBackClose` layer below), scrolling the body, tapping the
  // row again, long-pressing another row, or either action firing. There is deliberately no
  // full-screen backdrop: an invisible element over the whole screen would have to out-stack the
  // scroll container, and the five dismissal routes above already cover it.
  const [actionUid, setActionUid] = useState<string | null>(null);
  const closeActions = useCallback(() => setActionUid(null), []);
  // The screen itself registers NO back-stack layer (the container owns that, via `onBack`). This is
  // the only layer, so it is trivially the deepest — no ordering hazard (REBUILD-CONSTRAINTS §5).
  useBackClose(actionUid !== null, closeActions);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const stand = lijstId ? scrollPerLijst.get(lijstId) : undefined;
    if (stand && bodyRef.current) bodyRef.current.scrollTop = stand;
  }, [lijstId]);
  // The total pulses (m-pop) when it changes, but not on mount (opening the roster is not a change)
  // and not when the magic-item data lands and the total is merely completed.
  const seenTotal = useRef<{ pts: number; items: boolean } | null>(null);
  const totalPop = useRef(false);
  {
    const prev = seenTotal.current;
    if (prev && prev.pts !== derived.totalPoints && prev.items && !!ctx.itemsData) totalPop.current = true;
    seenTotal.current = { pts: derived.totalPoints, items: !!ctx.itemsData };
  }
  const sectionRefs = useRef<Partial<Record<Category, HTMLDivElement | null>>>({});

  // ── grouping: by the EFFECTIVE category (`row.category`), never `entry.cat` ──────────────────
  const grouped = useMemo(() => {
    const map = new Map<Category, RosterRow[]>();
    for (const r of rows ?? []) {
      const list_ = map.get(r.category);
      if (list_) list_.push(r);
      else map.set(r.category, [r]);
    }
    return map;
  }, [rows]);

  const totalFor = useMemo(
    () => new Map((derived.categoryTotals ?? []).map((t) => [t.key, t] as const)),
    [derived.categoryTotals],
  );

  const segments = useMemo<BudgetSegment[]>(
    () => SPEC_KEYS.map((key) => ({ key, points: totalFor.get(key)?.points ?? 0 })),
    [totalFor],
  );

  const bandMessages = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const push = (m: string) => {
      const s = (m ?? '').trim();
      if (!s || seen.has(s)) return;   // ← second guard: exact duplicates, whatever their origin
      seen.add(s);
      out.push(s);
    };
    for (const v of derived.violations ?? []) push(v.message);       // typed first (severity order)
    for (const w of derived.warnings ?? []) {
      if (TYPED_COUNTERPART.some((re) => re.test(w))) continue;      // already said above
      push(w);
    }
    return out;
  }, [derived.violations, derived.warnings]);

  // The cap comes straight from the list; `BudgetBar` clamps a non-positive/NaN cap itself, and the
  // overshoot is read back from `derived.remainingPoints` rather than recomputed — no fourth points
  // calculation anywhere in this file (REBUILD-CONSTRAINTS §7).
  const cap = list?.points ?? 0;
  const overBy = Math.max(0, -(derived.remainingPoints ?? 0));

  // Scroll the body to a section AND open the picker pre-filtered — the spec's footer chip does both,
  // so the roster is already at that section when the picker closes. rect-based rather than
  // `scrollIntoView`, which would scroll the nearest scrollable ancestor (possibly the page).
  const goToSection = useCallback((cat: Category) => {
    const body = bodyRef.current;
    const el = sectionRefs.current[cat];
    if (!body || !el) return;
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, []);

  const order: Category[] = [...SPEC_KEYS, ...EXTRA_KEYS];
  const sections = order.filter((cat) => (grouped.get(cat)?.length ?? 0) > 0);

  return (
    <div
      className={wissel?.binnen === 1 ? 'm-veeg-rechts' : wissel?.binnen === -1 ? 'm-veeg-links' : undefined}
      style={{
        width: '100%', height: '100%', minHeight: 0, boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        background: TOW.bg, color: TOW.parch,
        // De hele lijst schuift mee met de vinger op de kop; loslaten zonder wissel veert terug.
        transform: vegen.dx ? `translateX(${vegen.dx}px)` : vegen.dy ? `translateY(${vegen.dy}px)` : undefined,
        opacity: vegen.dy ? Math.max(0.55, 1 - vegen.dy / 260) : undefined,
        transition: vegen.dx || vegen.dy ? 'none' : 'transform 180ms ease-out, opacity 180ms ease-out',
      }}
    >
      {/* ═══════════════ header — exactly 74px, band or no band ═══════════════
          Vertical budget, for the record: 12 (pad) + 24 (row 1: 15.5/16 + 1 + 7.5/7) + 11 (gap)
          + 5 (bar) + 6 (gap) + 9 (row 3) = 67, inside a fixed 74px border-box. The spec's own
          numbers over-book the box — its 12/10 paddings plus its 11+6 gaps leave 30px for two text
          rows that need ~33 — so the HEIGHT wins (it is hard, and the 12-row body budget is measured
          against it) and the effective bottom padding lands at ~7px instead of 10px. Nothing is
          clipped: content is laid out from the top and ends 7px above the bottom edge. */}
      <div
        {...vegen.kop}
        {...(wissel && wissel.totaal > 1 ? { 'data-lijst-kop': `${wissel.positie}/${wissel.totaal}` } : {})}
        style={{
          flexShrink: 0, height: BUILDER.headerH, boxSizing: 'border-box',
          padding: `12px ${BUILDER.gutter}px 10px`, overflow: 'hidden',
          // De kop scrolt zelf niet: alle gebaren die hier beginnen zijn van ons (ook omlaag, dus geen
          // pull-to-refresh van de browser erdoorheen).
          touchAction: 'none',
          background: `linear-gradient(180deg, ${TOW.paper2}, ${TOW.leatherDark})`,
          borderBottom: `1px solid ${TOW.lineStrong}`,
        }}
      >
        {/* ── row 1: back · name + eyebrow · total + micro-caps · status dot ── */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          {/* TERUG NAAR DE LIJSTEN (Joost 25-10-2026: "de terugknop is niet zo duidelijk"). Was een los
              "‹"-tekentje zonder rand, dat je makkelijk voor versiering hield. Nu hetzelfde soort knop als
              delen en PDF ernaast: een vlak met een pijl, en het woord eronder zodat je niet hoeft te raden
              waar hij heen gaat. */}
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to your lists"
            title="Back to your lists"
            style={{ ...KOP_KNOP, marginLeft: -2 }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span aria-hidden style={{ ...eb, fontSize: 6.5, letterSpacing: '0.1em', lineHeight: 1 }}>Lists</span>
          </button>

          {/* DE LIJSTINSTELLINGEN (Joost 25-10-2026: "niet zo helder dat je daar settings van je leger
              moet aanpassen"). De titel wás al de weg naar naam, compositie, punten en game mode, maar
              dat las je alleen af aan een vaag pennetje. Nu staat hij in een vlak met een rand en een
              tandwiel: hij ziet eruit als wat hij is, een knop. Zonder `onEditList` blijft het platte
              tekst — dan doet hij niets, en een knop die niets doet is erger dan geen knop. */}
          <span
            {...(onEditList ? { role: 'button', tabIndex: 0, onClick: onEditList,
                                onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEditList(); } },
                                'aria-label': 'List settings: name, composition, points and game mode',
                                title: 'List settings' } : {})}
            data-tour="lijst-naam"
            style={{
              flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 5,
              cursor: onEditList ? 'pointer' : 'default', WebkitTapHighlightColor: 'transparent',
              ...(onEditList ? {
                height: 36, boxSizing: 'border-box', margin: '-6px 0', padding: '0 6px 0 8px',
                border: `1px solid ${TOW.lineStrong}`, borderRadius: 9, background: TOW.panel2,
              } : {}),
            }}
          >
            <KopNaam naam={list?.name || 'Untitled list'}>
              {wissel && wissel.totaal > 1 && (
                <span title="Swipe the header left or right to switch lists" style={{ color: TOW.goldDeep }}>
                  {wissel.positie}/{wissel.totaal}{' · '}
                </span>
              )}
              {[labels?.faction, labels?.composition, labels?.rule].filter(Boolean).join(' · ')}
            </KopNaam>
            {onEditList && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={TOW.goldDeep} strokeWidth="2" aria-hidden="true" style={{ flexShrink: 0 }}>
                <circle cx="12" cy="12" r="3.2" />
                <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1.03 1.56V21a2 2 0 11-4 0v-.09A1.7 1.7 0 009 19.35a1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.65 15a1.7 1.7 0 00-1.56-1.03H3a2 2 0 110-4h.09A1.7 1.7 0 004.65 9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.65a1.7 1.7 0 001.03-1.56V3a2 2 0 114 0v.09A1.7 1.7 0 0015 4.65a1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.35 9a1.7 1.7 0 001.56 1.03H21a2 2 0 110 4h-.09A1.7 1.7 0 0019.4 15z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>

          {/* Share en PDF — twee glyphs naast de punten, want de titel is al de weg naar de
              instellingen en tekstknoppen passen niet in een 74px-header.
              APART, niet één knop met een menu: delen levert TEKST op (klembord/.txt), PDF levert
              een BESTAND op. Dat zijn twee handelingen, en de PDF is de handeling die het vaakst
              gevraagd wordt — die hoort niet twee tikken diep te liggen (Joost, 09-09).
              Verschillende pijlen dus ook: omhoog-uit-een-bakje = delen, omlaag-in-een-bakje =
              downloaden. Twee dezelfde pijltjes naast elkaar zeggen niets. */}
          {onExport && (
            <button
              type="button"
              onClick={onExport}
              aria-label="Share this list"
              title="Share this list"
              style={KOP_KNOP}
            >
              {/* Het bekende deel-icoon: drie verbonden bolletjes. Het oude pijltje-uit-een-bakje
                  las als "exporteren" (Joost, 22-11-2026: "Export knop kan beter de herkenbare
                  share knop hebben"). De PDF-knop houdt zijn pijl omlaag. */}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <circle cx="18" cy="5" r="2.6" />
                <circle cx="6" cy="12" r="2.6" />
                <circle cx="18" cy="19" r="2.6" />
                <path d="M8.3 10.7l7.4-4.4M8.3 13.3l7.4 4.4" strokeLinecap="round" />
              </svg>
            </button>
          )}

          {onPdf && (
            <button
              type="button"
              onClick={onPdf}
              disabled={pdfBezig}
              aria-label={pdfBezig ? 'Building the PDF' : 'Save as PDF'}
              aria-busy={pdfBezig || undefined}
              title={pdfBezig ? 'Building the PDF…' : 'Save as PDF'}
              style={{
                ...KOP_KNOP,
                cursor: pdfBezig ? 'default' : 'pointer',
                opacity: pdfBezig ? 0.5 : 1,
              }}
            >
              {/* Pijl + het woord eronder. De letters zijn klein (6.5px) maar ze passen binnen de
                  36px en ze zijn het waard: "PDF" is precies wat je zoekt, en een pijl alleen laat
                  je gokken welke van de twee knoppen het is. */}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" />
              </svg>
              <span aria-hidden style={{ ...eb, fontSize: 6.5, letterSpacing: '0.1em', lineHeight: 1 }}>PDF</span>
            </button>
          )}

          <span
            data-tour="lijst-punten"
            style={{
              flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
            }}
          >
            <span
              key={derived.totalPoints}
              className={totalPop.current ? 'm-pop' : undefined}
              style={{
                fontFamily: towFont.display, fontWeight: 700, fontSize: 16, lineHeight: 1,
                fontVariantNumeric: 'tabular-nums',
                // Spec 2c: over budget re-colours the total to the accent.
                color: overBy > 0 ? TOW.gold : TOW.ink,
              }}
            >
              {pts(derived.totalPoints)}
            </span>
            <span
              style={{
                ...eb, fontSize: 7, letterSpacing: '0.14em', lineHeight: 1, marginTop: 1,
                color: overBy > 0 ? TOW.gold : TOW.faint, whiteSpace: 'nowrap',
              }}
            >
              {/* Spec 2c: "of 2 000" → "34 over". */}
              {overBy > 0 ? `${pts(overBy)} over` : `of ${pts(cap)}`}
            </span>
          </span>

          {/* 8px status dot. Two states only, both from the existing token set: the accent when the
              band has anything to say, a quiet neutral when the list is clean. */}
          <span
            aria-hidden
            style={{
              flexShrink: 0, width: 8, height: 8, borderRadius: BUILDER.radius.pill, marginTop: 4,
              background: bandMessages.length > 0 ? TOW.gold : TOW.faint,
            }}
          />
        </div>

        {/* ── row 2: the budget bar, 11px below row 1 ── */}
        <div style={{ marginTop: 11 }}>
          {/* Always the REAL total: BudgetBar draws its hatched overage tail itself as soon as
              total > cap, which is exactly the spec-2c bar state. */}
          <BudgetBar segments={segments} cap={cap} total={derived.totalPoints} height={5} />
        </div>

        {/* ── row 3: the four category totals, 6px below the bar ── */}
        <div
          style={{
            marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
            gap: 6,
          }}
        >
          {SPEC_KEYS.map((key) => {
            const t = totalFor.get(key);
            return (
              <span
                key={key}
                style={{
                  fontFamily: towFont.display, fontWeight: 600, fontSize: 9, lineHeight: 1,
                  letterSpacing: '0.04em', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                  color: t && !t.ok ? TOW.gold : TOW.muted,
                }}
              >
                {SHORT_LABEL[key]} {pts(t?.points ?? 0)}
              </span>
            );
          })}
        </div>
      </div>

      {/* ═══════════════ warning band (spec 2c) ═══════════════
          A SIBLING of the header, attached directly under it: full-bleed fill, 1px top rule, 5px
          vertical padding, content on the screen gutter. Single line, ellipsised — the spec puts every
          active violation on ONE line, and a wrapping band would silently steal body height. */}
      {bandMessages.length > 0 ? (
        // Rises in when the first problem appears (enter only; it is never delayed or held back).
        <div
          className="m-rise"
          style={{
            flexShrink: 0, boxSizing: 'border-box', width: '100%',
            padding: `5px ${BUILDER.gutter}px`,
            background: BAND_FILL, borderTop: `1px solid ${BAND_LINE}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, color: TOW.goldDeep }}>
            <span aria-hidden style={{ flexShrink: 0, fontSize: 8.5, lineHeight: 1.25 }}>▲</span>
            {/* ONE MESSAGE PER LINE. These used to be joined with " · " into a single nowrap line, so
                with more than one problem the run never fit and the rest was ellipsised away — the band
                said there was a problem while hiding what it was. Each message is a separate row now and
                the band grows to fit; a list with three problems is worth three lines. */}
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {bandMessages.map((m) => (
                <span
                  key={m}
                  style={{ fontFamily: towFont.serif, fontSize: 10.5, lineHeight: 1.25 }}
                >
                  {m}
                </span>
              ))}
            </span>
            {/* The Resolve SHEET is another phase's work — this is only the link that asks for it, and
                it is omitted entirely when no handler was passed (a dead link is worse than none). */}
            {onResolve ? (
              <button
                type="button"
                onClick={onResolve}
                style={{
                  flexShrink: 0, background: 'none', border: 'none', padding: 0, margin: 0,
                  cursor: 'pointer', color: TOW.goldDeep, textDecoration: 'underline',
                  ...eb, fontSize: 8, letterSpacing: '0.16em',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                Resolve
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ═══════════════ body — THE ONLY scroll container ═══════════════ */}
      <div
        ref={bodyRef}
        onScroll={(e) => {
          if (lijstId) scrollPerLijst.set(lijstId, e.currentTarget.scrollTop);
          if (actionUid !== null) closeActions();
        }}
        style={{
          flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch', boxSizing: 'border-box',
          padding: `0 ${BUILDER.gutter}px 8px`,
        }}
      >
        {sections.map((cat) => {
          const catRows = grouped.get(cat) ?? [];
          const t = totalFor.get(cat);
          // "460 · max 25%" for a capped category, "638 · min 25%" for Core, bare points when the
          // category is unlimited, and nothing at all for Mercenaries/Allies (no CategoryTotal).
          const meta = t ? `${pts(t.points)}${t.rule ? ` · ${t.rule}` : ''}` : undefined;
          return (
            <div
              key={cat}
              ref={(el) => { sectionRefs.current[cat] = el; }}
            >
              <SectionHeader label={SECTION_LABEL[cat]} meta={meta} violated={t ? !t.ok : false} />
              {catRows.map((row) => {
                const open = actionUid === row.uid;
                return (
                  <div key={row.uid} style={{ position: 'relative' }}>
                    <UnitRow
                      count={row.count}
                      name={row.name}
                      bijnaam={row.bijnaam}
                      whisper={row.whisper}
                      points={row.points}
                      groeiMax={row.groeiMax}
                      issues={row.issues}
                      // The row that caused the last change keeps the white background + 3px inset
                      // accent rail until the next interaction; the row whose actions are showing gets
                      // the same treatment, which is also what makes the action strip's own TOW.panel
                      // background blend seamlessly into the row.
                      // Gesplitst scherm: ook de unit die rechts open staat (28-10-2026).
                      selected={row.uid === highlightUid || open || (!!selectedUid && row.uid === selectedUid)}
                      onClick={() => {
                        if (open) { closeActions(); return; }  // second tap dismisses, never navigates
                        setActionUid(null);
                        onSelectUnit(row.uid);
                      }}
                      onLongPress={() => setActionUid(row.uid)}
                    />
                    {open ? (
                      <div
                        className="m-fade"
                        style={{
                          position: 'absolute', top: 0, right: 0, bottom: 1, zIndex: 1,
                          display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 16,
                          background: TOW.panel,
                        }}
                      >
                        <RowAction label="Duplicate" onClick={() => { closeActions(); onDuplicate(row.uid); }} />
                        <RowAction label="Remove" accent onClick={() => { closeActions(); onRemove(row.uid); }} />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}

        {/* Not in the spec, added deliberately: with no units every section is skipped (a category
            without units must not produce a heading), which would otherwise leave a completely blank
            body and no hint at all. One quiet line, pointing at the footer's own affordance. */}
        {sections.length === 0 ? (
          <div
            style={{
              padding: '30px 0', textAlign: 'center',
              fontFamily: towFont.serif, fontSize: 11.5, lineHeight: 1.5, color: TOW.faint,
            }}
          >
            No units yet.<br />Add your first with “+ Unit” below.
          </div>
        ) : null}
      </div>

      {/* ═══════════════ footer — 63px incl. 16px safe-area ═══════════════
          `minHeight` rather than `height`: on a device with a home indicator the real
          env(safe-area-inset-bottom) is larger than the spec's 16px reserve and the footer must grow
          rather than tuck its button under the indicator. Where there is no inset (every desktop
          browser, and the 390x812 measurement) it is exactly 63px: 5 + 38 + 16 = 59 → minHeight 63. */}
      <div
        style={{
          flexShrink: 0, minHeight: BUILDER.footerH, boxSizing: 'border-box',
          padding: `5px ${BUILDER.gutter}px max(16px, env(safe-area-inset-bottom))`,
          display: 'flex', alignItems: 'center', gap: 8,
          background: TOW.panel, borderTop: `1px solid ${TOW.lineStrong}`,
        }}
      >
        <button
          type="button"
          data-tour="lijst-toevoegen"
          className="m-press"
          onClick={() => { closeActions(); onAddUnit(); }}
          style={{
            flexShrink: 0, height: BUILDER.control.primary, padding: '0 14px',
            display: 'flex', alignItems: 'center', gap: 5,
            border: 'none', borderRadius: BUILDER.radius.button, cursor: 'pointer',
            background: `linear-gradient(180deg, ${TOW.goldBright}, ${TOW.gold} 55%, ${TOW.goldDeep})`,
            color: TOW.onGrad, fontFamily: towFont.display, fontWeight: 700, fontSize: 12.5,
            lineHeight: 1, WebkitTapHighlightColor: 'transparent',
          }}
        >
          {/* The spec prints a fullwidth "＋" (U+FF0B); neither Cinzel nor its declared fallbacks
              carry that codepoint, and a tofu box in the primary action is not a trade worth making.
              An ordinary "+" one step up in size reads identically. */}
          <span aria-hidden style={{ fontSize: 15, lineHeight: 1 }}>+</span>
          Unit
        </button>

        <div
          style={{
            flex: 1, minWidth: 0, display: 'flex', justifyContent: 'flex-end',
            alignItems: 'center', gap: 6,
          }}
        >
          {SPEC_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              // Both halves of the spec's chip behaviour: scroll the roster to that section AND open
              // the picker with that category pre-selected.
              onClick={() => { closeActions(); goToSection(key); onAddUnit(key); }}
              style={{
                flexShrink: 0, height: BUILDER.control.chip, padding: '0 8px',
                borderRadius: BUILDER.radius.chip, border: `1px solid ${TOW.lineStrong}`,
                background: TOW.panel2, cursor: 'pointer', color: TOW.goldDeep,
                ...eb, fontSize: 8, letterSpacing: '0.16em', lineHeight: 1,
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              {SHORT_LABEL[key]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One button in the long-press action strip. Chip geometry (26px, radius 8) so it sits inside a 44px
 *  row without touching its edges; `accent` marks the destructive one. */
function RowAction({ label, accent, onClick }: {
  label: string; accent?: boolean; onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        height: BUILDER.control.chip, padding: '0 9px', flexShrink: 0,
        borderRadius: BUILDER.radius.chip,
        border: `1px solid ${accent ? TOW.gold : TOW.lineStrong}`,
        background: accent ? TOW.panel : TOW.panel2,
        color: accent ? TOW.gold : TOW.goldDeep, cursor: 'pointer',
        ...eb, fontSize: 8, letterSpacing: '0.14em', lineHeight: 1,
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {label}
    </button>
  );
}
