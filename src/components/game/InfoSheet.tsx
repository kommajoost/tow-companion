import { useEffect, useMemo, useState } from 'react';
import { useData } from '../../data';
import { useUI } from '../../state';
import { getRuleIndex, resolveRuleSlug, resolveOptionSlug } from '../../lib/armyRules';
import { useBackClose } from '../../lib/backStack';
import { useSwipeToDismiss, DragHandle } from '../../lib/useSwipeToDismiss';
import { useExit } from '../../lib/motion';
import { TOW, towFont, engraved } from '../../design/tow';
import type { UnitProfile } from '../../types';
import { splitsBoundSpell } from '../../lib/spreukInfo';
import { parseNotitieLijst } from '../../lib/notitieLijst';
import { isItemProza } from '../../lib/builderToArmy';
import { itemWapens } from '../../lib/itemWapens';
import { RichText } from '../../lib/RichText';

const eb = engraved as React.CSSProperties;

// What an InfoSheet shows: a title, optional flavour line, optional stat profile(s) (mounts), and a
// list of special-rule labels — short rule names render as tappable chips (each opens its rule page),
// while a magic item's prose effect text renders as a wrapped paragraph.
/** Eén equipment-regel, verbatim van de wiki, met de woorden die daar een link zijn. */
export interface UitrustingRegel { line: string; links?: { text: string; rule: string }[] }

export interface InfoSheetData {
  title: string;
  troopType?: string;
  flavour?: string;
  /** Vaste datasheet-feiten als kop onder de titel: Armour value 4+ · Base 50 x 100 mm. */
  meta?: { label: string; value: string }[];
  /** Per model: de uitrusting die DAT model draagt, en `openInfo` als het model zelf een pagina
   *  heeft (de Cold Ones in een Cold One Chariot). */
  profiles?: (UnitProfile & { uitrusting?: UitrustingRegel[]; openInfo?: () => void })[];
  /** Uitrusting die bij geen enkel profiel past. */
  uitrusting?: UitrustingRegel[];
  /** Terug naar de sheet waar je vandaan kwam (Cold One → Cold One Chariot). */
  terug?: { label: string; open: () => void };
  /** Een regel als LABEL (naam → pagina opzoeken) of, waar de bron de pagina al kent, als
   *  `{ label, slug }`. Dat tweede is nodig omdat een naam twee pagina's kan hebben: "Storm Call" is
   *  zowel de signature spell van Elementalism als een bound spell op een item, en de naam-index
   *  koos de eerst geregistreerde — dus de verkeerde (Joost, 12-08). */
  rules: (string | { label: string; slug: string })[];
  /** Datasheet context that is neither a stat nor a special rule (base, equipment, mount note). */
  details?: string[];
  /** Het wapenprofiel van een magic weapon (15-08-2026): Range/Strength/AP + de special rules.
   *  Stond wél op tow.whfb.app maar viel bij het scrapen weg, dus een magic weapon toonde hier
   *  alleen z'n flavour en z'n Notes-regel. Zie `profiel` in magic-item-text.json. */
  wapen?: { naam?: string; range?: string; strength?: string; ap?: string; specialRules?: string }[];
}

// A modal for things that have no rule page of their own — a magic item (flavour + rules) or a mount
// (profile + rules). On phones it's a bottom sheet (matching the rule sheet); on wide screens a small
// centred dialog. Shared by the unit card so every "tap a magic item / mount" looks the same.
export function InfoSheet({ info, onClose }: { info: InfoSheetData | null; onClose: () => void }) {
  const { rules, getRule } = useData();
  const { openRule } = useUI();
  const idx = useMemo(() => getRuleIndex(rules), [rules]);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 800);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= 800);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  // In-app Back closes the sheet instead of leaving the app.
  useBackClose(info !== null, onClose);
  // Close button / scrim tap animate out (useExit); a swipe animates itself, so it gets plain onClose.
  // Switching `info` (terug, Cold One → Chariot) keeps `open` true, so the sheet stays put.
  const { close, exitProps } = useExit(onClose, { open: info !== null });
  const { handleProps, sheetStyle, backdropStyle } = useSwipeToDismiss(onClose);
  if (!info) return null;

  const th: React.CSSProperties = { ...eb, fontSize: 8.5, color: TOW.goldDeep, border: `1px solid ${TOW.line}`, padding: '3px 2px', textAlign: 'center', background: 'rgba(184,134,47,0.08)' };
  const td: React.CSSProperties = { textAlign: 'center', color: TOW.ink, border: `1px solid ${TOW.line}`, padding: '3px 2px' };
  const chip: React.CSSProperties = { fontFamily: towFont.serif, fontSize: 12, padding: '3px 9px', borderRadius: 999, lineHeight: 1.35, whiteSpace: 'nowrap' };

  // Rules that resolve to a rule page → tappable chips; the rest (a magic item's prose effect) →
  // wrapped paragraphs, so a long sentence reads normally instead of one horizontally-scrolling line.
  //
  // `resolveOptionSlug` is the second try, not a different question: it is the same label→page lookup
  // with the wargear aliases the rulebook needs — a command role ("Alluress (champion)" → Champions),
  // "General", "Battle Standard Bearer". A hundred of the labels this sheet is now handed resolve ONLY
  // that way, and without it they would print as dead paragraphs beside their tappable neighbours.
  const labelOf = (r: string | { label: string; slug: string }) => (typeof r === 'string' ? r : r.label);
  const slugOf = (r: string | { label: string; slug: string }) => (typeof r === 'string'
    ? resolveRuleSlug(r, idx) ?? resolveOptionSlug(r, idx)
    : r.slug);
  // Een ZIN wordt nooit een knop, ook niet als de opzoeker er achteraan een woord met een pagina in
  // vindt (Hydra's Tooth, 29-11-2026: "such as a champion or a character." stond als knop tussen de
  // echte regels). Een regel die de bron met een eigen pagina meegeeft blijft altijd een knop.
  const isKnop = (r: string | { label: string; slug: string }) => (typeof r === 'string' ? !isItemProza(r) && !!slugOf(r) : !!r.slug);
  const chips = info.rules.filter(isKnop);
  const prose = info.rules.filter((r) => !isKnop(r)).map(labelOf);
  // Een wapen dat het item geeft ("gains noxious breath"): de regelpagina van dat wapen, met profiel
  // en Notes, komt onder de itemtekst. Letterlijk de regel, niets samengevat (Joost, 08-12-2026).
  const wapenSlugs = prose.flatMap((t) => itemWapens(t, rules)).filter((s, i, a) => a.indexOf(s) === i && !!getRule(s)?.body);

  // Een equipment-regel verbatim, met de woorden die op de wiki een link zijn als aantikbare link
  // ("Hand weapons, cavalry spears and repeater crossbows" → drie links). Een woord zonder pagina
  // blijft gewone tekst; de regel zelf wordt nooit herschreven.
  const linkStijl: React.CSSProperties = {
    border: 'none', background: 'none', padding: 0, margin: 0, font: 'inherit', cursor: 'pointer',
    color: TOW.goldDeep, borderBottom: `1px dotted ${TOW.goldDeep}`,
  };
  const uitrustingTekst = (r: UitrustingRegel) => {
    const delen: React.ReactNode[] = [];
    let rest = r.line;
    let n = 0;
    for (const l of r.links ?? []) {
      const at = rest.indexOf(l.text);
      const slug = resolveRuleSlug(l.rule, idx) ?? resolveOptionSlug(l.rule, idx)
        ?? resolveRuleSlug(l.text, idx) ?? resolveOptionSlug(l.text, idx);
      if (at < 0 || !slug) continue;
      if (at > 0) delen.push(rest.slice(0, at));
      delen.push(<button key={n++} type="button" onClick={() => openRule(slug)} style={linkStijl}>{l.text}</button>);
      rest = rest.slice(at + l.text.length);
    }
    if (rest) delen.push(rest);
    return delen;
  };
  const uitrustingP: React.CSSProperties = { margin: '0 0 4px', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.parchDim, lineHeight: 1.45 };
  const oogje = (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="2.6" />
    </svg>
  );

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: wide ? 'center' : 'flex-end', justifyContent: 'center', padding: wide ? 16 : 0 }}
    >
      <div
        className="m-backdrop"
        {...exitProps}
        onClick={close}
        style={{ position: 'absolute', inset: 0, background: 'rgba(30,20,8,0.45)', ...(wide ? null : backdropStyle) }}
      />
      <div
        className={wide ? 'm-dialog' : 'm-sheet'}
        {...exitProps}
        onClick={(e) => e.stopPropagation()}
        style={{ position: 'relative', width: '100%', maxWidth: wide ? 440 : '100%', maxHeight: '85vh', overflowY: 'auto', background: TOW.panel2, border: `1px solid ${TOW.lineStrong}`, borderRadius: wide ? 16 : '18px 18px 0 0', padding: 16, paddingTop: wide ? 16 : 4, paddingBottom: wide ? 16 : 'max(16px, env(safe-area-inset-bottom))', boxShadow: '0 -10px 40px rgba(0,0,0,0.25)', ...sheetStyle }}
      >
        {!wide && <DragHandle {...handleProps} />}
        {/* Keyed on the title: re-opening with other content (terug, Cold One → Chariot) only fades
            the content, the sheet itself stays where it is. */}
        <div key={info.title} className="m-fade">
        {info.terug && (
          <button
            type="button"
            onClick={info.terug.open}
            style={{ ...linkStijl, borderBottom: 'none', display: 'flex', alignItems: 'center', gap: 4, minHeight: 32, ...eb, fontSize: 8.5 }}
          >
            <span aria-hidden>‹</span>{info.terug.label}
          </button>
        )}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
          <h3 style={{ margin: 0, flex: 1, minWidth: 0, fontFamily: towFont.display, fontWeight: 700, fontSize: 16, color: TOW.ink }}>{info.title}</h3>
          <button onClick={close} aria-label="Close" className="m-press" style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 22, lineHeight: 1, color: TOW.muted, padding: '0 4px' }}>×</button>
        </div>

        {/* The troop type is a LINK when the rulebook has a page for it, which it does for all fourteen
            of them. It is a bundle of rules — how the thing moves, how it fights, what it may join — and
            printing it as a dead label left the reader with the name of a rule they could not read.
            `resolveRuleSlug` handles the plural titles ("Behemoth" → Behemoths). No page, no link. */}
        {info.troopType && (() => {
          const ttSlug = resolveRuleSlug(info.troopType, idx);
          return (
            <div style={{ ...eb, fontSize: 8, color: TOW.muted, margin: '0 0 8px' }}>
              {ttSlug ? (
                <button
                  type="button"
                  onClick={() => openRule(ttSlug)}
                  title={`What ${info.troopType} means`}
                  style={{
                    border: 'none', background: 'none', padding: 0, margin: 0, font: 'inherit',
                    letterSpacing: 'inherit', textTransform: 'inherit',
                    color: TOW.goldDeep, cursor: 'pointer', borderBottom: `1px dotted ${TOW.goldDeep}`,
                  }}
                >
                  {info.troopType}
                </button>
              ) : info.troopType}
            </div>
          );
        })()}

        {/* Armour value en base: vaste feiten van de datasheet, dus als kop en niet als proza. */}
        {info.meta?.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', margin: '0 0 10px' }}>
            {info.meta.map((m) => (
              <span key={m.label} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
                <span style={{ ...eb, fontSize: 8, color: TOW.muted }}>{m.label}</span>
                <span style={{ fontFamily: towFont.serif, fontSize: 14, color: TOW.ink, fontVariantNumeric: 'tabular-nums' }}>{m.value}</span>
              </span>
            ))}
          </div>
        ) : null}

        {info.flavour && (
          <p style={{ margin: '0 0 6px', fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 13, color: TOW.parchDim, lineHeight: 1.5 }}>{info.flavour}</p>
        )}

        {info.uitrusting?.map((r, i) => (
          <p key={`u${i}`} style={uitrustingP}>
            <span style={{ ...eb, fontSize: 8, color: TOW.muted, marginRight: 6 }}>Equipment</span>
            {uitrustingTekst(r)}
          </p>
        ))}

        {info.details?.map((detail, i) => (
          <p key={i} style={{ margin: '0 0 5px', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.parchDim, lineHeight: 1.45 }}>{detail}</p>
        ))}

        {/* WAPENPROFIEL — direct onder de flavour, want dit is waar het item mechanisch om draait.
            Zelfde tabelstijl als de mount-profielen hieronder (th/td), zodat de sheet één taal spreekt. */}
        {info.wapen?.map((w, wi) => (
          <div key={wi} className="no-scrollbar" style={{ overflowX: 'auto', marginBottom: 8 }}>
            {info.wapen!.length > 1 && w.naam && (
              <div style={{ ...eb, fontSize: 8, color: TOW.muted, marginBottom: 3 }}>{w.naam}</div>
            )}
            <table style={{ borderCollapse: 'collapse', width: '100%', fontFamily: towFont.serif, fontSize: 12.5 }}>
              <thead>
                <tr>
                  {w.range && <th style={th}>Range</th>}
                  {w.strength && <th style={th}>Strength</th>}
                  {w.ap && <th style={th}>Armour Piercing</th>}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {w.range && <td style={td}>{w.range}</td>}
                  {w.strength && <td style={td}>{w.strength}</td>}
                  {w.ap && <td style={td}>{w.ap}</td>}
                </tr>
              </tbody>
            </table>
          </div>
        ))}

        {info.profiles?.map((p, pi) => (
          <div key={pi} className="no-scrollbar" style={{ overflowX: 'auto', marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minHeight: 24, marginBottom: 3 }}>
              <span style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.parchDim }}>{p.label}</span>
              {p.openInfo && (
                <button
                  type="button"
                  onClick={p.openInfo}
                  aria-label={`Rules for ${p.label.replace(/\s*\(x\d+\)\s*$/i, '')}`}
                  title={`Rules for ${p.label.replace(/\s*\(x\d+\)\s*$/i, '')}`}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', color: TOW.muted, padding: 0, width: 32, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >{oogje}</button>
              )}
            </div>
            <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: '100%', minWidth: 280, fontSize: 12.5, fontFamily: towFont.serif }}>
              <thead><tr>{p.stats.map((s, j) => <th key={j} style={th}>{s.k}</th>)}</tr></thead>
              <tbody><tr>{p.stats.map((s, j) => <td key={j} style={td}>{s.v}</td>)}</tr></tbody>
            </table>
            {/* De uitrusting van DIT model, direct onder z'n profiel. */}
            {p.uitrusting?.map((r, i) => (
              <p key={i} style={{ ...uitrustingP, margin: '4px 0 0' }}>{uitrustingTekst(r)}</p>
            ))}
          </div>
        ))}

        {chips.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {chips.map((r, i) => (
              <button key={i} onClick={() => openRule(slugOf(r)!)} style={{ ...chip, cursor: 'pointer', border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.10)', color: TOW.goldDeep }}>{labelOf(r)}</button>
            ))}
          </div>
        )}

        {prose.map((label, i) => {
          // pre-line: de regelovergangen van de bron blijven staan ("…the following profile:" en
          // daaronder "Notes: …"), in plaats van één doorlopende alinea.
          const p: React.CSSProperties = { margin: '8px 0 0', fontFamily: towFont.serif, fontSize: 13, color: TOW.ink, lineHeight: 1.5, whiteSpace: 'pre-line' };
          // Een Bound spell (Hand of Dust, Storm Daemon…): de tekst ervoor, Type/Casting Value/Range als
          // tabelletje, en het effect erna — zie splitsBoundSpell.
          // Een opsomming (de New Recruit-items: Restriction / Limits / Result, met ingesprongen
          // onderdelen) als echte lijst. De tekst blijft letterlijk; alleen het kopje vóór de dubbele
          // punt is gezet als label, en de regels achter "Special Rules" zijn aantikbaar waar ze een
          // pagina hebben.
          const lijst = parseNotitieLijst(label);
          if (lijst) {
            return (
              <ul key={i} style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 7 }}>
                {lijst.map((r, j) => {
                  const namen = r.label && /^special rules$/i.test(r.label) ? r.tekst.split(',').map((s) => s.trim()).filter(Boolean) : null;
                  return (
                    <li
                      key={j}
                      style={{
                        display: 'grid', gridTemplateColumns: r.niveau ? '10px 1fr' : '1fr', columnGap: 8,
                        marginLeft: r.niveau ? 2 + (r.niveau - 1) * 16 : 0,
                        fontFamily: towFont.serif, fontSize: 13, color: TOW.ink, lineHeight: 1.45,
                      }}
                    >
                      {r.niveau > 0 && <span aria-hidden style={{ color: TOW.goldDeep }}>–</span>}
                      <div style={{ minWidth: 0 }}>
                        {r.label && (
                          <span style={{ ...eb, fontSize: 8, color: TOW.goldDeep, marginRight: 7, whiteSpace: 'nowrap' }}>{r.label}</span>
                        )}
                        {namen ? namen.map((n, k) => {
                          const slug = resolveRuleSlug(n, idx) ?? resolveOptionSlug(n, idx);
                          return (
                            <span key={k}>
                              {k > 0 && ', '}
                              {slug ? <button type="button" onClick={() => openRule(slug)} style={linkStijl}>{n}</button> : n}
                            </span>
                          );
                        }) : r.tekst}
                      </div>
                    </li>
                  );
                })}
              </ul>
            );
          }
          // Een item waarvan wij de officiële tekst niet hebben, verwijst naar het boek en de pagina
          // (extra-item-text.json). Het adres op de laatste regel wordt een knop.
          const link = /^([\s\S]*?)\s*(https:\/\/tow\.whfb\.app\/\S+)$/.exec(label);
          if (link) {
            return (
              <div key={i}>
                <p style={p}>{link[1]}</p>
                <a
                  href={link[2]} target="_blank" rel="noreferrer" data-officiele-regel
                  style={{
                    display: 'inline-block', marginTop: 9, padding: '9px 13px', borderRadius: 10, textDecoration: 'none',
                    border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.10)', color: TOW.goldDeep,
                    fontFamily: towFont.display, fontWeight: 600, fontSize: 13,
                  }}
                >Read the official rule</a>
              </div>
            );
          }
          const sp = splitsBoundSpell(label);
          if (!sp) return <p key={i} style={p}>{label}</p>;
          return (
            <div key={i}>
              {sp.voor && <p style={p}>{sp.voor}</p>}
              <table style={{ borderCollapse: 'collapse', width: '100%', fontFamily: towFont.serif, fontSize: 12.5, marginTop: 8 }}>
                <thead><tr><th style={th}>Type</th><th style={th}>Casting Value</th><th style={th}>Range</th></tr></thead>
                <tbody><tr><td style={td}>{sp.type}</td><td style={td}>{sp.cv}</td><td style={td}>{sp.range}</td></tr></tbody>
              </table>
              {sp.na && <p style={p}>{sp.na}</p>}
            </div>
          );
        })}

        {wapenSlugs.map((s) => {
          const r = getRule(s)!;
          return (
            <div key={s} className="item-wapen" style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${TOW.line}` }}>
              <button
                type="button"
                onClick={() => openRule(s)}
                style={{ ...linkStijl, borderBottom: 'none', fontFamily: towFont.display, fontWeight: 700, fontSize: 14, color: TOW.goldDeep, marginBottom: 4 }}
              >
                {r.name}
              </button>
              <RichText doc={r.body} />
            </div>
          );
        })}

        {/* "Geen special rules" alleen als de sheet verder ECHT leeg is. Stond er ook onder een item
            dat z'n hele regeltekst via `details` toont (Manbane) of een wapenprofiel heeft — dan is
            het geen nuttige mededeling maar ruis onder een sheet die juist wél iets vertelt. */}
        {chips.length === 0 && prose.length === 0 && !info.profiles?.length
          && !info.wapen?.length && !info.details?.length && !info.flavour && !info.uitrusting?.length && !info.meta?.length && (
          <p style={{ fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted }}>No special rules listed.</p>
        )}
        </div>
      </div>
    </div>
  );
}
