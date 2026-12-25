import { ProfielTabel, SmalleKolom } from './ProfielTabel';
import { useContext, useMemo, useState } from 'react';
import { celDelta } from '../../lib/veteraanStats';
import { useData } from '../../data';
import { useUI } from '../../state';
import { TOW, towFont, engraved } from '../../design/tow';
import { getRuleIndex, resolveRuleSlug } from '../../lib/armyRules';
import {
  unitWeapons,
  effectiveMelee,
  rangedToHit,
  statValue,
  SHOOTING_MODS,
  type WeaponProfile,
} from '../../lib/weaponStats';
import { equipmentVoor, wapensPerRij, rijMeleeWapen } from '../../lib/unitDetails';
import { useUnitDetails } from '../../lib/useUnitDetails';
import type { ArmyUnit, UnitProfile } from '../../types';

const eb = engraved as React.CSSProperties;
const goldGrad = `linear-gradient(180deg, ${TOW.goldBright} 0%, ${TOW.gold} 55%, ${TOW.goldDeep} 100%)`;
const fmtAP = (ap: number) => (ap === 0 ? '–' : String(ap));

// The profile + weapon view of a unit. A small "Loadout" button toggles between the base profile
// and the EFFECTIVE stats for the chosen weapons (effective Strength + an AP column, +1 Attacks
// from an extra hand weapon) and a shooting line whose To Hit comes from the model's Ballistic
// Skill, with the shooting modifiers picked from a compact dropdown.
export function CombatStats({ unit, onProfileInfo }: { unit: ArmyUnit; onProfileInfo?: (p: UnitProfile) => void }) {
  const { rules } = useData();
  const { openRule } = useUI();
  const smal = useContext(SmalleKolom);
  const idx = useMemo(() => getRuleIndex(rules), [rules]);
  const { melee, ranged } = useMemo(() => unitWeapons(unit, rules), [unit, rules]);
  // A profile is a weapon-WIELDER (gets the loadout's effective stats) if it has a Leadership and
  // Strength value — i.e. the unit's models including its champion (Reaver/Dread Knight/Herald),
  // but NOT mounts/steeds or a chariot frame (those carry "-" for Ld). Each wielder uses its OWN
  // base S/A, so a champion's +1 Attack stacks with an extra hand weapon's +1.
  const isWielder = (stats: { k: string; v: string }[]) =>
    statValue(stats, 'Ld') != null && statValue(stats, 'S') != null;

  // WHICH MODEL CARRIES WHICH WEAPON (22-11-2026): the wiki's equipment line per model
  // (public/unit-details.json). A row without a line (null) keeps the old behaviour.
  const details = useUnitDetails();
  const perRij = useMemo(() => wapensPerRij(
    unit.profiles.map((p) => ({ label: p.label, wielder: isWielder(p.stats) })),
    equipmentVoor(unit, details),
    { melee, ranged },
  ), [unit, details, melee, ranged]);
  const hoofd = unit.profiles.findIndex((p) => isWielder(p.stats));
  // The chips offer the main model's weapons only (never the handlers' whip for the Hydra itself).
  const keuzes = (hoofd >= 0 ? perRij[hoofd]?.melee : undefined) ?? melee;

  // Default the melee pick to the unit's actual upgrade weapon (cavalry spear, great weapon,
  // two hand weapons, …) rather than the baseline hand weapon, if it has one.
  const defaultMelee = Math.max(0, keuzes.findIndex((w) => !/^hand weapon$/i.test(w.name)));
  const [on, setOn] = useState(true); // loadout view on by default
  // By slug: the list can change once unit-details.json has loaded.
  const [meleeSlug, setMeleeSlug] = useState<string | null>(null);
  const [charge, setCharge] = useState(false);
  const [rangedSel, setRangedSel] = useState(0);
  const [mods, setMods] = useState<Record<string, boolean>>({});
  const [custom, setCustom] = useState(0); // extra "to hit" modifier (+ = easier, − = harder)
  const [modsOpen, setModsOpen] = useState(false);
  const [multiOn, setMultiOn] = useState(true); // fire the multiple-shots mode (−1 To Hit)

  const mw: WeaponProfile | undefined = keuzes.find((w) => w.slug === meleeSlug) ?? keuzes[defaultMelee];
  // The melee weapon of profile row i: the chosen one if that model carries it, else its own default
  // (unitDetails.rijMeleeWapen). Without a line: every wielder takes the chosen weapon, as before.
  const rijWapen = (i: number, stats: { k: string; v: string }[]): WeaponProfile | null => {
    const rwp = perRij[i];
    if (rwp) return rijMeleeWapen(rwp, mw);
    return isWielder(stats) ? mw ?? null : null;
  };
  const rw = ranged[rangedSel];
  const showCharge = melee.some((w) => w.chargeBonus || w.chargeAp != null);
  const bs = Math.max(0, ...unit.profiles.map((p) => statValue(p.stats, 'BS') ?? 0));
  // The firing model's Strength — used for ranged weapons whose profile S is relative ("S" = use the
  // wielder's Strength, e.g. thrown weapons), so the shooting table shows a number, not an em-dash.
  const shooterS = Math.max(0, ...unit.profiles.filter((p) => isWielder(p.stats)).map((p) => statValue(p.stats, 'S') ?? 0));

  // The Leadbelcher gun of the December 2026 Renegade list has no penalty for long range, moving or Multiple Shots.
  const vrij = !!rw?.noShootingPenalties;
  const shootingMods = SHOOTING_MODS.filter((m) => !(vrij && (m.key === 'long' || m.key === 'moved')));
  const activeMods = shootingMods.filter((m) => mods[m.key]);
  // Firing the multiple-shots mode adds an extra −1 To Hit (the "Multiple Shots" rule).
  const multiActive = !!(rw && rw.multiShots && multiOn);
  const penalty = activeMods.reduce((n, m) => n + m.penalty, 0) - custom + (multiActive && !vrij ? 1 : 0);
  const modCount = activeMods.length + (custom !== 0 ? 1 : 0);
  // Bombardment en Cannon Fire gebruiken geen BS: geen To Hit tonen (04-10-2026, Empire Mortar).
  const hit = bs > 0 && !rw?.noToHit ? rangedToHit(bs, penalty) : null;
  const shotsShown = rw ? (rw.multiShots && multiOn ? rw.multiShots : String(rw.shots)) : '';
  // In rapid-fire mode the weapon switches to its OWN (weaker) profile; ordinary Multiple Shots
  // weapons keep this same profile (only the To Hit penalty applies). `eff` is the profile to show.
  const eff = rw && multiActive && rw.multiProfile ? rw.multiProfile : rw;
  // Effective ranged Strength to display: an absolute value as-is, else the wielder's S (+ any
  // relative modifier); null when the weapon's S is truly variable ("*", e.g. a Hydra's breath).
  const rangedS = !eff ? null : eff.sAbs != null ? eff.sAbs : eff.sMod != null && shooterS > 0 ? shooterS + eff.sMod : null;

  // ── small shared chip styles ──
  const chip: React.CSSProperties = { fontFamily: towFont.serif, fontSize: 11.5, padding: '3px 9px', borderRadius: 999, cursor: 'pointer', lineHeight: 1.35, whiteSpace: 'nowrap' };
  const selChip = (sel: boolean): React.CSSProperties => ({ ...chip, border: `1px solid ${sel ? TOW.goldDeep : TOW.line}`, background: sel ? 'rgba(184,134,47,0.14)' : 'transparent', color: sel ? TOW.goldDeep : TOW.parchDim, fontWeight: sel ? 600 : 400 });
  const stepBtn: React.CSSProperties = { width: 24, height: 24, borderRadius: 7, cursor: 'pointer', border: `1px solid ${TOW.lineStrong}`, background: TOW.cardLt, color: TOW.parchDim, fontFamily: towFont.display, fontWeight: 700, fontSize: 15, lineHeight: 1 };

  // A weapon's special rule → a tappable chip that opens the rule pop-up (plain if unmatched).
  const ruleChips = (list: string[]) =>
    list.length === 0 ? null : (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {list.map((label, i) => {
          const slug = resolveRuleSlug(label, idx);
          return slug ? (
            <button key={i} onClick={() => openRule(slug)} style={{ ...chip, cursor: 'pointer', border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.10)', color: TOW.goldDeep }}>{label}</button>
          ) : (
            <span key={i} style={{ ...chip, border: `1px solid ${TOW.line}`, background: 'transparent', color: TOW.muted }}>{label}</span>
          );
        })}
      </div>
    );

  const th: React.CSSProperties = { ...eb, fontSize: 8.5, color: TOW.goldDeep, border: `1px solid ${TOW.line}`, padding: '3px 2px', textAlign: 'center', background: 'rgba(184,134,47,0.08)' };
  const td = (hl: boolean): React.CSSProperties => ({ textAlign: 'center', color: hl ? TOW.goldDeep : TOW.ink, fontWeight: hl ? 700 : 400, border: `1px solid ${TOW.line}`, padding: '3px 2px', background: hl ? 'rgba(184,134,47,0.10)' : 'transparent' });

  // One profile row. In loadout mode an AP column is inserted after S; every wielder profile (each
  // model, incl. the champion) shows ITS weapon's effective S/AP (from its OWN base S) and Attacks;
  // mounts/steeds keep their base S (natural attacks, no AP). Off = verbatim base profile.
  const profileTable = (stats: { k: string; v: string; modified?: boolean; base?: string; source?: string }[], i: number) => {
    const sBase = statValue(stats, 'S');
    const w = on ? rijWapen(i, stats) : null;
    const e = w ? effectiveMelee(sBase ?? 0, w, charge) : null;
    const cols: { k: string; v: string; hl: boolean; title?: string; d?: number | null }[] = [];
    for (const st of stats) {
      const isS = st.k.toUpperCase() === 'S';
      const isA = st.k.toUpperCase() === 'A';
      if (on && isS && e) {
        cols.push({ k: 'S', v: String(e.s), hl: e.s !== sBase });
        cols.push({ k: 'AP', v: fmtAP(e.ap), hl: e.ap !== 0 });
      } else if (on && isS) {
        cols.push({ k: 'S', v: st.v, hl: false });
        cols.push({ k: 'AP', v: '–', hl: false });
      } else if (on && isA && e && e.aMod) {
        const baseA = parseInt(st.v.match(/\d+/)?.[0] ?? '', 10);
        cols.push({ k: 'A', v: Number.isFinite(baseA) ? String(baseA + e.aMod) : st.v, hl: true });
      } else {
        cols.push({ k: st.k, v: st.v, hl: !!st.modified, title: st.modified ? `${st.base} + ${st.source ?? 'modified'}` : undefined, d: celDelta(st) });
      }
    }
    return cols;
  };

  return (
    <div style={{ margin: '2px 0 6px' }}>
      {/* Loadout toggle + (when on) the melee weapon picker, all on one compact row. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <button
          onClick={() => setOn((o) => !o)}
          title={on ? 'Showing loadout stats — tap for base profile' : 'Show effective loadout stats'}
          style={{ fontFamily: towFont.display, fontWeight: 600, fontSize: 9.5, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '3px 9px', borderRadius: 7, cursor: 'pointer', border: `1px solid ${on ? 'rgba(184,134,47,0.5)' : TOW.line}`, background: on ? 'rgba(184,134,47,0.12)' : 'transparent', color: on ? TOW.goldDeep : TOW.muted }}
        >
          Loadout
        </button>
        {on && keuzes.map((w) => (
          <button key={w.slug} onClick={() => setMeleeSlug(w.slug)} style={selChip(w.slug === mw?.slug)}>{w.name}</button>
        ))}
        {on && showCharge && (
          <button onClick={() => setCharge((c) => !c)} style={selChip(charge)}>{charge ? '✓ ' : ''}On charge</button>
        )}
      </div>

      {(() => {
        // Alle profielen onder één kop (ProfielTabel). De kolommen zijn per profiel gelijk: de AP-kolom
        // komt er in loadout-modus bij ieder profiel bij (een mount krijgt "–").
        const perProfiel = unit.profiles.map((p, i) => ({ p, i, cols: profileTable(p.stats, i) }));
        // A model that fights with another weapon than the chosen chip says which, under its name.
        const sub = (p: UnitProfile, i: number): string | undefined => {
          const rwp = perRij[i];
          if (!on || !rwp) return undefined;
          const w = rijWapen(i, p.stats);
          // Ook voor een model zonder Ld (de Medusa op haar Shrine): haar S en AP komen van HAAR wapen.
          if (w) return w.slug !== mw?.slug ? w.name : undefined;
          if (!isWielder(p.stats)) return undefined;
          return mw && rwp.hand ? 'Hand weapon' : undefined;
        };
        return (
          <ProfielTabel
            minWidth={on ? 300 : 280}
            koppen={(perProfiel[0]?.cols ?? []).map((c) => c.k)}
            rijen={perProfiel.map(({ p, i, cols }) => ({
              label: p.label,
              sub: sub(p, i),
              cellen: cols.map((c) => ({ v: c.v, hl: c.hl, title: c.title, d: c.d })),
              onInfo: p.info && onProfileInfo ? () => onProfileInfo(p) : undefined,
            }))}
          />
        );
      })()}
      {on && mw && ruleChips(mw.specialRules)}

      {/* Shooting — only in loadout mode and only when the unit has a ranged weapon. */}
      {on && ranged.length > 0 && (
        <div style={{ marginTop: 14, borderTop: `1px solid ${TOW.line}`, paddingTop: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <span style={{ ...eb, fontSize: 8.5, color: TOW.muted, marginRight: 2 }}>Ranged</span>
            {ranged.map((w, i) => (
              <button key={w.slug} onClick={() => setRangedSel(i)} style={selChip(i === rangedSel)}>{w.name}</button>
            ))}
          </div>
          {rw && (
            <>
              <div className="no-scrollbar" style={{ overflowX: 'auto' }}>
                <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: '100%', minWidth: smal ? 240 : 300, fontSize: smal ? 12 : 12.5, fontFamily: towFont.serif }}>
                  <thead><tr>{['Range', 'Shots', 'S', 'AP', 'To Hit'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody><tr>
                    <td style={td(false)}>{eff?.range}</td>
                    <td style={td(multiActive)}>{shotsShown}</td>
                    <td style={td(false)}>{eff?.sLabel ?? rangedS ?? '—'}</td>
                    <td style={td((eff?.ap ?? 0) !== 0)}>{eff?.apLabel ?? fmtAP(eff?.ap ?? 0)}</td>
                    <td style={{ ...td(true), fontFamily: towFont.display }}>{rw.noToHit ? 'Template' : !hit ? '—' : hit.impossible ? '—' : `${hit.value}+`}</td>
                  </tr></tbody>
                </table>
              </div>

              {/* Firing mode — Multiple Shots / Rapid Fire let the weapon fire 1 OR X shots,
                  the multiple-shot mode costing −1 To Hit. */}
              {rw.multiShots && (
                <div style={{ display: 'inline-flex', gap: 3, padding: 3, borderRadius: 9, background: 'rgba(74,55,22,0.07)', border: `1px solid ${TOW.line}`, marginTop: 8, marginRight: 8 }}>
                  {([['single', `Single shot`], ['multi', `${rw.multiProfile ? 'Rapid fire' : 'Multiple'} (${rw.multiShots})${vrij ? '' : ' −1'}`]] as const).map(([k, label]) => {
                    const sel = (k === 'multi') === multiOn;
                    return (
                      <button key={k} onClick={() => setMultiOn(k === 'multi')} style={{ padding: '4px 10px', borderRadius: 7, cursor: 'pointer', border: 'none', fontFamily: towFont.serif, fontSize: 11.5, background: sel ? goldGrad : 'transparent', color: sel ? TOW.onGrad : TOW.muted, fontWeight: sel ? 600 : 400, whiteSpace: 'nowrap' }}>
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Compact modifiers dropdown (check on/off) — keeps the card tidy. */}
              {rw.noToHit ? (
                <p style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.parchDim, margin: '8px 0 0' }}>No To Hit roll: this weapon places a template and uses its own firing procedure (tap the rule below).</p>
              ) : (
                <>
                <div style={{ position: 'relative', display: 'inline-block', marginTop: 8 }}>
                  <button
                    onClick={() => setModsOpen((o) => !o)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: towFont.serif, fontSize: 12.5, padding: '5px 11px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${modCount ? TOW.goldDeep : TOW.lineStrong}`, background: modCount ? 'rgba(184,134,47,0.10)' : TOW.cardLt, color: modCount ? TOW.goldDeep : TOW.parchDim }}
                  >
                    To Hit modifiers{modCount ? ` (${modCount})` : ''}
                    <span style={{ fontSize: 9, opacity: 0.8 }}>{modsOpen ? '▲' : '▼'}</span>
                  </button>
                  {modsOpen && (
                    <>
                      <div onClick={() => setModsOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                      <div className="m-dialog" style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 41, transformOrigin: 'top left', width: 232, maxWidth: '78vw', background: TOW.panel2, border: `1px solid ${TOW.lineStrong}`, borderRadius: 12, boxShadow: '0 10px 30px rgba(40,24,8,0.22)', padding: 7 }}>
                        <div style={{ ...eb, fontSize: 8, color: TOW.muted, padding: '2px 8px 6px', display: 'flex', justifyContent: 'space-between' }}>
                          <span>To Hit modifiers</span>
                          <span style={{ color: TOW.goldDeep }}>{hit && !hit.impossible ? `${hit.value}+` : '—'}</span>
                        </div>
                        {shootingMods.map((m) => {
                          const checked = !!mods[m.key];
                          return (
                            <button key={m.key} onClick={() => setMods((p) => ({ ...p, [m.key]: !p[m.key] }))} style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '6px 8px', borderRadius: 8, border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                              <span style={{ width: 16, height: 16, flexShrink: 0, borderRadius: 4, border: `1px solid ${checked ? TOW.goldDeep : TOW.muted}`, background: checked ? TOW.goldDeep : 'transparent', color: '#fff', fontSize: 11, lineHeight: '15px', textAlign: 'center', transition: 'background-color var(--m-fast) var(--m-ease-out), border-color var(--m-fast) var(--m-ease-out)' }}>{checked ? '✓' : ''}</span>
                              <span style={{ flex: 1, fontFamily: towFont.serif, fontSize: 13, color: TOW.ink }}>{m.label}</span>
                              <span style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.muted }}>−{m.penalty}</span>
                            </button>
                          );
                        })}
                        <div style={{ borderTop: `1px solid ${TOW.line}`, margin: '5px 0' }} />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 8px' }}>
                          <span style={{ flex: 1, fontFamily: towFont.serif, fontSize: 13, color: TOW.ink }}>
                            Custom{custom !== 0 ? ` ${custom > 0 ? `+${custom}` : custom}` : ''}
                          </span>
                          <button onClick={() => setCustom((c) => c - 1)} aria-label="harder to hit" style={stepBtn}>–</button>
                          <button onClick={() => setCustom((c) => c + 1)} aria-label="easier to hit" style={stepBtn}>+</button>
                        </div>
                        <div style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 10.5, color: TOW.faint, padding: '4px 8px 2px' }}>
                          Custom: + easier · − harder (magic item, army rule)
                        </div>
                      </div>
                    </>
                  )}
                </div>
                <span style={{ fontFamily: towFont.serif, fontSize: 11.5, color: TOW.muted, marginLeft: 8 }}>BS {bs > 0 ? bs : '—'}</span>
                </>
              )}
              {ruleChips(eff?.specialRules ?? [])}
              {eff?.notes && <p style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.ink, margin: '8px 0 0' }}>{eff.notes}</p>}
            </>
          )}
        </div>
      )}

    </div>
  );
}
