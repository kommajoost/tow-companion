import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../data';
import { useUI } from '../state';
import { TOW, towFont } from '../design/tow';
import { TurnsIcon } from '../design/icons';
import type { ErrataItem, NavSection } from '../types';
import { RichText } from '../lib/RichText';
import { QuickRollButton, QuickRollSheet } from './CombatCalc';
import { useExit, withViewTransition, type VtKind } from '../lib/motion';

const MAX_RESULTS = 60;

// The wiki's table of contents in reading groups (same split as the comments in scripts/scrape.mjs).
// A nav section that is in none of these lands under "Other", so a new wiki section never vanishes;
// a slug listed here that the nav doesn't have is simply skipped.
const SECTION_GROUPS: [string, string[]][] = [
  ['Core rules', ['overview-of-the-game', 'general-principles', 'model-profiles', 'forming-units', 'removing-casualties', 'model-and-unit-facing', 'troop-types-at-a-glance']],
  ['The turn', ['the-turn-sequence', 'the-strategy-phase', 'the-movement-phase', 'movement-in-detail', 'the-shooting-phase', 'the-combat-phase']],
  ['Magic', ['magic', 'the-lores-of-magic', 'magic-items']],
  ['Supporting rules', ['the-psychology-of-war', 'special-rules', 'unusual-formations', 'troop-types-in-detail', 'command-groups', 'characters', 'weapons-of-war', 'war-machines', 'battlefield-terrain']],
  ['Playing the game', ['warhammer-armies', 'warhammer-battles', 'campaign-battles', 'narrative-battles', 'matched-play', 'quick-reference']],
];

const groupHeading = 'mb-2 px-1 font-display text-[9px] uppercase tracking-widest text-ink-faint';
// On the phone the section rows are 18px display type; a 9px heading above them disappears. The
// sidebar rows are 14px, so the small heading still reads there.
const groupHeadingPhone = 'mb-2 px-1 font-display text-[11px] uppercase tracking-widest text-ink-dim';

// De ingang naar de turn-companion, in dezelfde familie als QuickRollButton hiernaast: een compacte
// pil in de Rulebook-kop. (Joost, 12-09) Turns was een hele eigen tab voor iets dat vrijwel niemand
// aantikte; de companion hoort thuis náást de regels die je er tijdens een potje bij opzoekt.
// `compact` laat het woord "Turns" weg waar de kop-rij daar geen plek voor heeft (de smalle
// zijbalk op breed); het aria-label blijft dan de naam dragen. Zie `kopKnoppen` hieronder.
function TurnsButton({ onClick, compact }: { onClick: () => void; compact: boolean }) {
  return (
    <button
      onClick={onClick}
      data-tour="turns-mode"
      aria-label="Turn companion"
      // `title` = muis-tooltip; op breed is dit alleen een icoon, dus die wil je erbij
      title="Turn companion"
      className="m-press"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        flexShrink: 0,
        padding: compact ? '7px 10px' : '7px 12px 7px 10px',
        borderRadius: 11,
        cursor: 'pointer',
        border: `1px solid ${TOW.lineStrong}`,
        background: TOW.cardLt,
        color: TOW.goldDeep,
        fontFamily: towFont.display,
        fontWeight: 600,
        fontSize: 12.5,
        letterSpacing: '0.02em',
        lineHeight: 1,
      }}
    >
      <TurnsIcon size={18} color={TOW.goldDeep} />
      {!compact && 'Turns'}
    </button>
  );
}

// Pinned rules — a dropdown at the top of the Rulebook (replaces the old "Pinned" nav tab).
// Tapping a rule opens it in the stacked pop-up; the ★ unpins it.
function PinnedMenu() {
  const { favorites, openRule, toggleFavorite } = useUI();
  const { getRule } = useData();
  const [open, setOpen] = useState(false);
  // Every close from inside the menu fades it out first (the transparent tap-away layer has no
  // animation of its own and keeps catching taps for those 200 ms).
  const { close, exitProps } = useExit(() => setOpen(false), { open });
  return (
    <div className="relative">
      <button onClick={() => (open ? close() : setOpen(true))} aria-label="Pinned rules" aria-expanded={open}
        className="m-press flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-sm text-gold active:bg-surface-3">
        <span aria-hidden>★</span>
        {favorites.length > 0 && <span className="text-xs text-ink-faint">{favorites.length}</span>}
        <span aria-hidden className="text-[10px] text-ink-faint">▾</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} />
          <div className="m-dialog absolute right-0 z-50 mt-1 w-64 rounded-xl border border-border bg-surface-2 p-1.5 shadow-xl" {...exitProps}>
            <div className="px-2 py-1 font-display text-[10px] uppercase tracking-widest text-ink-faint">Pinned rules</div>
            {favorites.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-faint">Tap the ★ on any rule to pin it here for quick access during a game.</p>
            ) : (
              <ul className="max-h-80 overflow-y-auto">
                {favorites.map((slug) => {
                  const r = getRule(slug);
                  return (
                    <li key={slug} className="flex items-center gap-1">
                      <button onClick={() => { openRule(slug); close(); }} className="min-w-0 flex-1 truncate rounded-md px-2 py-2 text-left text-sm text-ink active:bg-surface-3">{r?.name ?? slug}</button>
                      <button aria-label="Unpin" onClick={() => toggleFavorite(slug)} className="shrink-0 px-2 py-1 text-gold active:scale-95">★</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// The Rulebook: search across every rule + browse the wiki sections. Phone is a single
// column; wide screens get a TOC + search sidebar beside a reading pane (the design's
// two-pane reference). Rules open in the stacked pop-up sheet.
export function BrowseMode({ onTurns }: { onTurns?: () => void } = {}) {
  const { nav, rules, getRule, errata, faq } = useData();
  const { openRule } = useUI();
  const [section, setSection] = useState<NavSection | null>(null);
  // De wiki's Errata- en FAQ-pagina's staan niet in de nav (die kent alleen regelsecties), dus ze
  // krijgen hier hun eigen ingang naast de secties. Ze zijn geen Rule en openen dus niet in het
  // regel-paneel; ze klappen ter plekke open.
  const [blad, setBlad] = useState<'errata' | 'faq' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(420);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver((es) => setW(es[0].contentRect.width));
    ro.observe(el);
    setW(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);
  const wide = w >= 700;
  // Phone: going into a section / Errata / FAQ slides in ('push'), "‹ All" slides back ('pop'). Wide
  // swaps only the reading pane, which fades by itself (keyed m-fade below), so no page transition.
  const navigeer = (update: () => void, kind: VtKind) => (wide ? update() : withViewTransition(update, kind));

  // Kop-knoppen in drie maten (Joost, 12-09), want de rij is krap: ★-menu + Quick roll + Turns
  // naast een titel past lang niet overal. Gemeten op een 375px-telefoon:
  //   'label'   — de twee ROOT-koppen (titel "Rulebook"): de rij mag daar wrappen, dus het woord
  //               "Turns" past er gewoon bij. Dit is de plek waar je binnenkomt, dus hier hoort de
  //               duidelijkste ingang.
  //   'compact' — de 280px-zijbalk op breed: de knoppen staan er al op een eigen regel onder de
  //               titel en het label erbij zou hem een regel verder duwen. Alleen icoon + aria-label.
  //   'geen'    — de sub-koppen met "‹ All" + sectienaam: daar bleef van de titel nog "SPECI…"
  //               over. De sectienaam is daar de context van je scherm; die weegt zwaarder dan een
  //               derde knop. Turns ligt één tik verderop via "‹ All".
  // Zonder `onTurns` (BrowseMode los gebruikt) verdwijnt de knop overal.
  const kopKnoppen = (turns: 'geen' | 'compact' | 'label') => (
    <div className="flex items-center gap-2">
      <PinnedMenu />
      <QuickRollButton onClick={() => setQuickOpen(true)} />
      {onTurns && turns !== 'geen' && <TurnsButton onClick={onTurns} compact={turns === 'compact'} />}
    </div>
  );
  const headerControlsRuim = kopKnoppen('label');
  const headerControlsZijbalk = kopKnoppen('compact');
  const headerControls = kopKnoppen('geen');

  // nav in leesgroepen (zie SECTION_GROUPS). Lege groepen vallen weg.
  const navGroups = useMemo<[string, NavSection[]][]>(() => {
    const bySlug = new Map(nav.map((s) => [s.slug, s] as const));
    const used = new Set<string>();
    const out: [string, NavSection[]][] = [];
    for (const [label, slugs] of SECTION_GROUPS) {
      const list = slugs.flatMap((s) => {
        const sec = bySlug.get(s);
        if (!sec || used.has(s)) return [];
        used.add(s);
        return [sec];
      });
      if (list.length) out.push([label, list]);
    }
    const rest = nav.filter((s) => !used.has(s.slug));
    if (rest.length) out.push(['Other', rest]);
    return out;
  }, [nav]);

  // Lower-cased search index over every rule, built once.
  // Elk item draagt zijn sectie (sleutel + naam, voor de filterchips en de meta-regel) en pagina.
  const index = useMemo(
    () => [
      ...Object.values(rules)
        // Skip empty section stubs and the standalone weapon/chart "(Profile)" entries —
        // those are already shown inline on their parent weapon/rule.
        .filter((r) => r.body && !r.slug.endsWith('-profile') && !r.slug.endsWith('-chart'))
        .map((r) => {
          const parent = r.parentSlug ? rules[r.parentSlug] : undefined;
          // Een sectie hoort bij zichzelf; een losse regel (spreuk, tabel) zonder bestaande parent
          // valt in de verzamelchip "Other" en krijgt geen sectienaam in de meta-regel.
          const sec = parent ?? (r.childSlugs.length > 0 ? r : undefined);
          return {
            slug: r.slug,
            name: r.name,
            nameLower: r.name.toLowerCase(),
            hay: (r.name + ' ' + r.bodyIndex).toLowerCase(),
            bodyIndex: r.bodyIndex,
            soort: 'rule' as const,
            secKey: sec ? sec.slug : '~other',
            secName: sec ? sec.name : 'Other',
            metaSec: sec?.name ?? null,
            page: r.pageReference,
            // A page number means nothing without its book: "p.2" for Bellowers is Ravening Hordes,
            // not the rulebook. The rulebook itself is the default and stays unnamed.
            book: r.association?.[0] && r.association[0] !== 'Rulebook' ? r.association[0] : null,
          };
        }),
      // Errata en FAQ zijn OFFICIËLE regelwijzigingen, geen aantekening erbij: 188 van de 285
      // errata gaan over legerboek-eenheden en -items die hier helemaal geen regelpagina hebben,
      // dus het errata-item is dáár de enige vindplaats van de geldende regel. Ze horen dus in de
      // zoekresultaten — anders zoek je op "Bestigor Herds" en vind je de wijziging niet.
      ...[...errata.map((e) => [e, 'errata'] as const), ...faq.map((e) => [e, 'faq'] as const)]
        .map(([e, soort]) => ({
          slug: e.slug,
          name: e.name,
          nameLower: e.name.toLowerCase(),
          hay: (e.name + ' ' + e.bodyIndex).toLowerCase(),
          bodyIndex: e.bodyIndex,
          soort,
          // Errata en FAQ tellen als eigen "secties" in de filterchips.
          secKey: '~' + soort,
          secName: soort === 'errata' ? 'Errata' : 'FAQ',
          metaSec: null as string | null,
          page: null as number | null,
          book: null as string | null,
        })),
    ],
    [rules, errata, faq],
  );

  const q = query.trim().toLowerCase();
  // Alle treffers (nog NIET afgekapt) + de aantallen per sectie. De chips moeten de echte aantallen
  // tonen en een sectiefilter moet ook treffers voorbij de eerste MAX_RESULTS vinden, dus het
  // afkappen gebeurt pas na het filteren, hieronder.
  const hits = useMemo(() => {
    const nameHits: typeof index = [];
    const bodyHits: typeof index = [];
    const counts = new Map<string, { name: string; n: number }>();
    if (q.length < 2) return { nameHits, bodyHits, chips: [] as { key: string; name: string; n: number }[] };
    for (const e of index) {
      if (e.nameLower.includes(q)) nameHits.push(e);
      else if (e.hay.includes(q)) bodyHits.push(e);
      else continue;
      const c = counts.get(e.secKey);
      if (c) c.n++; else counts.set(e.secKey, { name: e.secName, n: 1 });
    }
    nameHits.sort((a, b) => a.name.length - b.name.length);
    const chips = [...counts.entries()]
      .map(([key, c]) => ({ key, ...c }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    return { nameHits, bodyHits, chips };
  }, [q, index]);

  // Gekozen sectiechip, onthouden SAMEN met de zoekterm waarvoor hij gekozen is: bij een nieuwe term
  // past hij niet meer en valt hij vanzelf terug op "All" (geen effect nodig).
  const [chipPick, setChipPick] = useState<{ q: string; key: string } | null>(null);
  const activeChip = chipPick && chipPick.q === q && hits.chips.some((c) => c.key === chipPick.key) ? chipPick.key : null;

  const results = useMemo(() => {
    const keep = (e: (typeof index)[number]) => !activeChip || e.secKey === activeChip;
    const names = hits.nameHits.filter(keep);
    const bodies = hits.bodyHits.filter(keep);
    const total = names.length + bodies.length;
    // Eerst naamtreffers, dan teksttreffers; samen maximaal MAX_RESULTS.
    const shownNames = names.slice(0, MAX_RESULTS);
    const shownBodies = bodies.slice(0, MAX_RESULTS - shownNames.length);
    return { names: shownNames, bodies: shownBodies, total, shown: shownNames.length + shownBodies.length };
  }, [hits, activeChip]);

  const f = filter.trim().toLowerCase();
  const children = section
    ? section.childSlugs.filter((slug) => {
        if (!f) return true;
        const r = getRule(slug);
        return r ? r.name.toLowerCase().includes(f) : false;
      })
    : [];

  const SearchBox = (
    <div className="relative">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search all rules…"
        className="w-full rounded-xl border border-border bg-bg px-4 py-3 pr-9 text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
      />
      {query && (
        <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-lg text-ink-faint active:bg-surface-2">
          ✕
        </button>
      )}
    </div>
  );

  const resultItem = (e: (typeof index)[number]) => {
    const pageLabel = e.page != null ? `p.${e.page}` : null;
    const meta = [e.metaSec, [e.book, pageLabel].filter(Boolean).join(' ') || null].filter(Boolean).join(' · ');
    return (
      <li key={e.soort + '/' + e.slug}>
        <button
          onClick={() => {
            if (e.soort === 'rule') { openRule(e.slug); return; }
            // Geen regelpagina: open het bijbehorende blad met dit item al uitgeklapt.
            const soort = e.soort;
            navigeer(() => { setBlad(soort); setSection(null); setOpen(e.slug); setFilter(''); setQuery(''); }, 'push');
          }}
          className="m-nopress flex w-full flex-col gap-0.5 rounded-lg border border-border-soft bg-surface-2 px-3 py-2.5 text-left active:bg-surface-3"
        >
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{e.name}</span>
            {e.soort !== 'rule' && (
              <span className="shrink-0 rounded-full border border-border px-1.5 text-[10px] uppercase tracking-wider text-gold">
                {e.soort === 'errata' ? 'Errata' : 'FAQ'}
              </span>
            )}
          </span>
          {/* Sectie + pagina op een eigen regel, zodat de naam op 375px de volle breedte houdt. */}
          {meta && <span className="truncate text-[11px] uppercase tracking-wide text-gold/80">{meta}</span>}
          {e.bodyIndex && <span className="line-clamp-2 text-xs text-ink-faint">{e.bodyIndex.slice(0, 160)}</span>}
        </button>
      </li>
    );
  };

  const resultsList = (
    <>
      <div className="mb-2 px-1 text-xs uppercase tracking-widest text-ink-faint">
        {results.total === 0
          ? 'No matches'
          : `${results.shown < results.total ? `${results.shown} of ${results.total}` : results.total} result${results.total === 1 ? '' : 's'} for “${query.trim()}”`}
      </div>
      {hits.chips.length > 1 && (
        // Eén regel die horizontaal scrolt (geen wrap): bij een brede term zijn er al snel 15+ secties.
        <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by section">
          {[{ key: null as string | null, name: 'All', n: hits.nameHits.length + hits.bodyHits.length }, ...hits.chips].map((c) => {
            const on = activeChip === c.key;
            return (
              <button
                key={c.key ?? '~all'}
                aria-pressed={on}
                onClick={() => setChipPick(c.key === null || on ? null : { q, key: c.key })}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm ${on ? 'border-accent bg-surface-3 text-gold' : 'border-border bg-surface-2 text-ink-dim'} active:bg-surface-3`}
              >
                {c.name}
                <span className="text-[11px] text-ink-faint">{c.n}</span>
              </button>
            );
          })}
        </div>
      )}
      {results.total === 0 ? (
        <p className="px-1 py-4 text-sm text-ink-faint">No rules match “{query}”.</p>
      ) : (
        <>
          {results.names.length > 0 && (
            <>
              <div className={groupHeading}>Rules</div>
              <ul className="mb-4 space-y-1">{results.names.map(resultItem)}</ul>
            </>
          )}
          {results.bodies.length > 0 && (
            <>
              <div className={groupHeading}>Mentioned in</div>
              <ul className="space-y-1">{results.bodies.map(resultItem)}</ul>
            </>
          )}
        </>
      )}
    </>
  );

  /** De zichtbare kinderen gegroepeerd op hun bron-boek. Eén groep (= geen `association` in de data)
   *  rendert als de kale lijst van vroeger, zonder koppen. */
  const groepen = useMemo<[string, string[]][]>(() => {
    const per = new Map<string, string[]>();
    for (const slug of children) {
      const r = getRule(slug);
      const bron = r?.association?.[0] ?? '';
      const lijst = per.get(bron);
      if (lijst) lijst.push(slug); else per.set(bron, [slug]);
    }
    if (per.size <= 1) return [['', children]];
    return [...per.entries()].sort((a, b) => {
      if (a[0] === 'Rulebook') return -1;   // de kernregels eerst; die zoek je het vaakst
      if (b[0] === 'Rulebook') return 1;
      if (!a[0]) return 1;                  // naamloos achteraan
      if (!b[0]) return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [children, getRule]);

  /** Errata/FAQ: één filterbare lijst waarin een item ter plekke openklapt. Geen eigen paneel, want
   *  dit is geen regel maar een aantekening erbij — en een tik minder om te lezen. */
  const bladItems: ErrataItem[] = blad === 'errata' ? errata : blad === 'faq' ? faq : [];
  const bladZichtbaar = bladItems.filter((it) =>
    !f || it.name.toLowerCase().includes(f) || it.bodyIndex.toLowerCase().includes(f));
  const bladContent = blad && (
    <>
      <p className="mb-3 text-[12.5px] leading-relaxed text-ink-dim">
        {blad === 'errata'
          ? 'Official corrections from Games Workshop. These change the rules. Where a rule has its own page here its wording is already updated, but most of these amend army-book entries that appear nowhere else — so this is the only place to read them.'
          : 'Official rulings from Games Workshop. They settle questions the rules leave open and carry the same weight as the rules themselves.'}
      </p>
      <input value={filter} onChange={(e) => setFilter(e.target.value)}
        placeholder={`Filter ${bladItems.length} ${blad === 'errata' ? 'corrections' : 'answers'}…`}
        className="mb-3 w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none" />
      <ul className="space-y-1">
        {bladZichtbaar.map((it) => (
          <li key={it.slug}>
            <button onClick={() => setOpen((o) => (o === it.slug ? null : it.slug))}
              className="m-nopress flex w-full items-start gap-2 rounded-lg border border-border-soft bg-surface/40 px-3 py-2.5 text-left active:bg-surface-3">
              <span className="min-w-0 flex-1 text-ink">{it.name}</span>
              <span className="mt-0.5 shrink-0 text-ink-faint">{open === it.slug ? '–' : '+'}</span>
            </button>
            {/* Conditional (285 items with rich text; one open at a time); the opened answer rises in. */}
            {open === it.slug && (
              <div className="m-rise mt-1 rounded-lg border border-border-soft bg-surface-2 px-3 py-3 text-[13.5px] leading-relaxed text-ink">
                {it.body ? <RichText doc={it.body} /> : <p>{it.bodyIndex}</p>}
                {it.source && <p className="mt-2 text-[11px] text-ink-faint">{it.source}</p>}
              </div>
            )}
          </li>
        ))}
        {bladZichtbaar.length === 0 && <li className="px-1 py-4 text-sm text-ink-faint">Nothing matches.</li>}
      </ul>
    </>
  );

  const sectionContent = section && (
    <>
      <button onClick={() => openRule(section.slug)} className="mb-3 w-full rounded-xl border border-border-soft bg-surface-2 px-3 py-2.5 text-left text-sm text-accent active:bg-surface-3">
        Read the “{section.name}” overview ›
      </button>
      {section.childSlugs.length > 12 && (
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${section.childSlugs.length} rules…`} className="mb-3 w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none" />
      )}
      {/* Gegroepeerd op het BOEK waar de regel uit komt — de wiki's eigen `association`. Special Rules
          telt 663 kinderen en Weapons of War 271; als platte lijst is dat niet te overzien, terwijl
          er maar 83 respectievelijk 49 uit het Rulebook komen en de rest bij één legerboek hoort.
          Rulebook staat bovenaan, de rest alfabetisch. Secties zonder die data (de meeste) houden
          precies de lijst die ze hadden. */}
      {groepen.map(([bron, slugs]) => (
        <div key={bron} className="mb-3">
          {groepen.length > 1 && (
            <div className="mb-1 px-1 font-display text-[9px] uppercase tracking-widest text-ink-faint">
              {bron} <span className="text-ink-faint/70">{slugs.length}</span>
            </div>
          )}
          <ul className="space-y-1">
            {slugs.map((slug) => {
              const r = getRule(slug);
              return (
                <li key={slug}>
                  <button onClick={() => openRule(slug)} className="m-nopress flex w-full items-center gap-2 rounded-lg border border-border-soft bg-surface/40 px-3 py-2.5 text-left active:bg-surface-3">
                    <span className="min-w-0 flex-1 truncate text-ink">{r?.name ?? slug}</span>
                    {r?.pageReference != null && <span className="shrink-0 text-xs text-ink-faint">p.{r.pageReference}</span>}
                    <span className="text-ink-faint">›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {children.length === 0 && <p className="px-1 py-4 text-sm text-ink-faint">No matching rules.</p>}
    </>
  );

  const sourceNote = (
    <p className="mt-6 px-1 text-center text-[11px] leading-relaxed text-ink-faint">
      Rules quoted verbatim from{' '}
      <a href="https://tow.whfb.app/" target="_blank" rel="noreferrer" className="underline">tow.whfb.app</a>. Unofficial personal-use aid. Warhammer: The Old World © Games Workshop.
    </p>
  );

  // ════════════════ WIDE — TOC/search sidebar + reading pane ════════════════
  let body: React.ReactNode;
  if (wide) {
    body = (
      <div ref={rootRef} className="flex h-full">
        <div style={{ width: 280, flexShrink: 0, borderRight: `1px solid ${TOW.lineStrong}`, background: TOW.panel }} className="flex flex-col">
          <div className="px-4 pt-5">
            {/* flex-wrap: de zijbalk is maar 280px breed en de titel + knoppen pasten daar samen al
                niet in (ze liepen over de kolomrand het leespaneel in); met de Turns-knop erbij is
                het zeker te veel. Nu zakken de knoppen netjes naar een eigen regel zodra het niet
                past. (Joost, 12-09) */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h1 className="font-display text-2xl text-gold">Rulebook</h1>
              {headerControlsZijbalk}
            </div>
            {SearchBox}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {/* De secties in leesgroepen; de groepskoppen vervangen het oude losse kopje "Sections". */}
            {navGroups.map(([label, secs], gi) => (
              <div key={label}>
                <div className={`${groupHeading}${gi > 0 ? ' mt-4' : ''}`}>{label}</div>
                <ul className="space-y-1">
                  {secs.map((s) => {
                    const active = section?.slug === s.slug && q.length < 2;
                    return (
                      <li key={s.slug}>
                        <button
                          onClick={() => { setSection(s); setBlad(null); setOpen(null); setFilter(''); setQuery(''); }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left"
                          style={{ background: active ? 'rgba(138,108,48,0.12)' : 'transparent', color: active ? TOW.goldDeep : TOW.ink }}
                        >
                          <span className="min-w-0 flex-1 truncate text-sm" style={{ fontWeight: active ? 600 : 400 }}>{s.name}</span>
                          <span className="shrink-0 text-xs text-ink-faint">{s.childSlugs.length || '—'}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {/* Errata en FAQ staan niet in de wiki-nav, maar zijn wel de recentste regelwijzigingen —
                dus een eigen kopje onder de secties in plaats van verstopt. */}
            <div className="mb-2 mt-4 px-1 font-display text-[9px] uppercase tracking-widest text-ink-faint">Amendments</div>
            <ul className="space-y-1">
              {([['errata', 'Errata', errata.length], ['faq', 'FAQ', faq.length]] as const).map(([id, label, n]) => {
                const active = blad === id && q.length < 2;
                return (
                  <li key={id}>
                    <button
                      onClick={() => { setBlad(id); setSection(null); setOpen(null); setFilter(''); setQuery(''); }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left"
                      style={{ background: active ? 'rgba(138,108,48,0.12)' : 'transparent', color: active ? TOW.goldDeep : TOW.ink }}
                    >
                      <span className="min-w-0 flex-1 truncate text-sm" style={{ fontWeight: active ? 600 : 400 }}>{label}</span>
                      <span className="shrink-0 text-xs text-ink-faint">{n || '—'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <div className="min-w-0 flex-1 overflow-y-auto">
          {/* Keyed on what the pane shows: picking another section (or starting a search) fades the
              new content in. Typing within a search keeps the key, so results do not flicker. */}
          <div key={q.length >= 2 ? '~search' : blad ? `~${blad}` : section ? section.slug : '~empty'} className="m-fade mx-auto max-w-2xl px-7 py-7">
            {q.length >= 2 ? (
              resultsList
            ) : blad ? (
              <>
                <h2 className="mb-4 font-display text-2xl text-gold">{blad === 'errata' ? 'Errata' : 'FAQ'}</h2>
                {bladContent}
              </>
            ) : section ? (
              <>
                <h2 className="mb-4 font-display text-2xl text-gold">{section.name}</h2>
                {sectionContent}
              </>
            ) : (
              <div className="py-16 text-center">
                <p className="font-display text-lg text-ink-dim">Pick a section on the left, or search above.</p>
                {sourceNote}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ════════════════ PHONE — single column ════════════════
  // Search results replace the section list while typing.
  else if (!section && q.length >= 2) {
    body = (
      <div ref={rootRef} className="flex h-full flex-col">
        <div className="border-b border-border-soft px-3 py-2.5">
          {/* flex-wrap: titel + drie knoppen passen op 375px niet op een regel (de Turns-knop liep
              er rechts uit), dus de knoppen zakken naar een eigen regel eronder. Alleen hier, in de
              root-koppen waar verticale ruimte is; de koppen met "< All" houden een regel en laten
              het Turns-label weg. (Joost, 12-09) */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display text-2xl text-gold">Rulebook</h1>
            {headerControlsRuim}
          </div>
          {SearchBox}
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-28 pt-3">{resultsList}</div>
      </div>
    );
  } else if (!section && !blad) {
    body = (
      <div ref={rootRef} className="flex h-full flex-col">
        <div className="border-b border-border-soft px-3 py-2.5">
          {/* flex-wrap: titel + drie knoppen passen op 375px niet op een regel (de Turns-knop liep
              er rechts uit), dus de knoppen zakken naar een eigen regel eronder. Alleen hier, in de
              root-koppen waar verticale ruimte is; de koppen met "< All" houden een regel en laten
              het Turns-label weg. (Joost, 12-09) */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display text-2xl text-gold">Rulebook</h1>
            {headerControlsRuim}
          </div>
          {SearchBox}
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-28 pt-3">
          {navGroups.map(([label, secs], gi) => (
            <div key={label}>
              <div className={`${groupHeadingPhone}${gi > 0 ? ' mt-5' : ''}`}>{label}</div>
              <ul className="space-y-1.5">
                {secs.map((s) => (
                  <li key={s.slug}>
                    <button onClick={() => navigeer(() => { setSection(s); setFilter(''); }, 'push')} className="m-nopress flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2 px-3 py-3 text-left active:bg-surface-3">
                      <span className="min-w-0 flex-1 truncate font-display text-lg text-ink">{s.name}</span>
                      <span className="shrink-0 text-xs text-ink-faint">{s.childSlugs.length || '—'}</span>
                      <span className="text-ink-faint">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {/* Errata en FAQ — niet in de wiki-nav, wel de recentste wijzigingen. */}
          <div className={`${groupHeadingPhone} mt-5`}>Amendments</div>
          <ul className="space-y-1.5">
            {([['errata', 'Errata', errata.length], ['faq', 'FAQ', faq.length]] as const).map(([id, label, n]) => (
              <li key={id}>
                <button onClick={() => navigeer(() => { setBlad(id); setOpen(null); setFilter(''); }, 'push')} className="m-nopress flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2 px-3 py-3 text-left active:bg-surface-3">
                  <span className="min-w-0 flex-1 truncate font-display text-lg text-ink">{label}</span>
                  <span className="shrink-0 text-xs text-ink-faint">{n || '—'}</span>
                  <span className="text-ink-faint">›</span>
                </button>
              </li>
            ))}
          </ul>
          {sourceNote}
        </div>
      </div>
    );
  } else if (blad) {
    body = (
      <div ref={rootRef} className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-border-soft px-3 py-2">
          <button onClick={() => navigeer(() => { setBlad(null); setOpen(null); setFilter(''); }, 'pop')} className="rounded-lg px-2 py-1.5 text-sm text-ink-dim active:bg-surface-2">‹ All</button>
          <span className="min-w-0 flex-1 truncate font-display text-lg text-gold">{blad === 'errata' ? 'Errata' : 'FAQ'}</span>
          {headerControls}
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-28 pt-3">{bladContent}</div>
      </div>
    );
  } else {
    body = (
      <div ref={rootRef} className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-border-soft px-3 py-2">
          <button onClick={() => navigeer(() => { setSection(null); setFilter(''); }, 'pop')} className="rounded-lg px-2 py-1.5 text-sm text-ink-dim active:bg-surface-2">‹ All</button>
          <span className="min-w-0 flex-1 truncate font-display text-lg text-gold">{section?.name}</span>
          {headerControls}
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-28 pt-3">{sectionContent}</div>
      </div>
    );
  }

  return (
    <>
      {body}
      <QuickRollSheet open={quickOpen} onClose={() => setQuickOpen(false)} />
    </>
  );
}
