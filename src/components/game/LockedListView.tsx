import { TOW, towFont, engraved } from '../../design/tow';
import { findUnit, validate, type Category, type OwbArmy, type OwbUnit, type MagicItemsData, type ListEntry } from '../../lib/owbBuilder';
import { COMPOSITION_RULES } from '../../lib/owbBuilder';
import { useKopVegen, type LijstWissel } from '../../lib/kopVegen';
import { VERSTERKING_OVERAL } from '../../lib/versterking';

// EEN LIJST DIE JE ALLEEN MAG LEZEN. Twee gebruikers:
//   1. een campagne-lijst die op slot staat voor de huidige Act (de oorspronkelijke reden), en
//   2. sinds 12-09 een GEDEELDE lijst van iemand anders ("alleen bekijken, niet aanpassen" —
//      Joost, 12-09).
//
// Deliberately NOT the real builder in a read-only mode. Every control in the builder mutates, so a
// read-only variant would mean auditing dozens of them and trusting that none slipped through; this
// screen simply cannot write. The escape hatch is a copy: duplicating gives a normal, unlocked list
// to experiment with, which leaves the submitted one untouched.
//
// The lock is also enforced server-side — locking snapshots the list into towc_spel_lijst, so the Act
// that was played is fixed no matter what happens here afterwards. This screen is about being clear,
// not about being the guard.
//
// DE TWEEDE GEBRUIKER KOSTTE PRECIES DRIE PROPS. Alles wat verschilt zit in de BAND bovenaan: het
// kleine label, de uitleg en de knop eronder. De rest — het roster, de puntenregel, de terugknop —
// is voor beide gevallen hetzelfde, en juist dát moest hergebruikt worden. `banner` en `backLabel`
// zijn optioneel, dus de bestaande campagne-aanroep blijft ongewijzigd werken: zonder `banner`
// bouwt dit bestand de vertrouwde "Locked for Act N"-band uit `fase` en `onDuplicate`.

const eb = engraved as React.CSSProperties;
const ruleName = (id: string): string => COMPOSITION_RULES.find((r) => r.id === id)?.name ?? id;

interface Lijst {
  name: string; army: string; composition: string; rule: string; points: number;
  entries: ListEntry[];
}

/** De band bovenaan het scherm: waarom mag je deze lijst niet bewerken? */
export interface LeesBanner {
  /** Het kleine kapitaal-label ("Locked for Act 2", "Shared list · view only"). */
  eyebrow: string;
  /** De uitleg eronder. Vrije inhoud, want de gedeelde variant zet er ook de code in. */
  body?: React.ReactNode;
  /** Eén knop in de band. Weglaten = geen knop (de gedeelde lijst heeft er geen: kopiëren naar je
   *  eigen lijsten is niet gevraagd). */
  actie?: { label: string; onClick: () => void };
}

export function LockedListView({
  list, army, armyName, compName, itemsData, fase, cap, onBack, onDuplicate,
  onVersterking, versterkingPunten,
  banner, backLabel = 'My lists', inhoud, wissel,
}: {
  list: Lijst;
  army: OwbArmy;
  armyName: string;
  compName: (comp: string) => string;
  itemsData?: MagicItemsData;
  /** The Act this list is locked for. Alleen nodig voor de ingebouwde campagne-band. */
  fase?: number;
  /** Waar de punten tegen afgezet worden (de fase-cap, of de puntenlimiet van de lijst zelf). */
  cap: number;
  onBack: () => void;
  /** Alleen de campagne-band: "Copy to a normal list". */
  onDuplicate?: () => void;
  /** REINFORCEMENT DETACHMENT (23-10-2026): een versterkingslijst bij deze (gelockte) lijst maken. Juist
   *  in Act 4 en 7 staat de campagnelijst op slot, en dan is dit de plek waar je hem nodig hebt. */
  onVersterking?: () => void;
  versterkingPunten?: number;
  /** Overschrijft de ingebouwde campagne-band. */
  banner?: LeesBanner;
  /** Het opschrift van de terugknop linksboven. */
  backLabel?: string;
  /** VERVANGT HET ROSTER (31-10-2026). Het leger van je tegenstander toont hier de echte unitkaarten
   *  (TegenLegerKaarten); band, kop en puntenregel blijven van dit scherm. Weglaten = het vertrouwde
   *  roster, dus de campagne-lock en de gedeelde lijst merken niets. */
  inhoud?: React.ReactNode;
  /** Vegen over de bovenste regel naar de vorige/volgende lijst, zoals in de builder (26-12-2026). */
  wissel?: LijstWissel;
}) {
  const vegen = useKopVegen(wissel);
  const getUnit = (c: Category, id: string): OwbUnit | undefined => findUnit(army, c, id); // alle categorieën, 22-09-2026
  const v = validate(list, getUnit, itemsData);

  // De campagne-band als er geen eigen band is meegegeven — woord voor woord dezelfde tekst als
  // hiervoor, zodat de campagne-kant niets merkt van deze generalisatie.
  const band: LeesBanner = banner ?? {
    eyebrow: `Locked for Act ${fase ?? 1}`,
    body: (
      <>
        This is the army you submitted. It cannot change until Act {(fase ?? 1) + 1} opens — then you add your next 250
        points on top of it. Want to try something out in the meantime? Make a copy and play with that.
      </>
    ),
    actie: onDuplicate ? { label: 'Copy to a normal list', onClick: onDuplicate } : undefined,
  };

  // Group the entries by category so the list reads like a roster rather than a flat dump.
  const cats = Array.from(new Set(list.entries.map((e) => e.cat)));

  return (
    <div className={`tow-field ${wissel?.binnen === 1 ? 'm-veeg-rechts' : wissel?.binnen === -1 ? 'm-veeg-links' : 'm-fade'}`}
      style={{ height: '100%', overflowY: 'auto', color: TOW.ink,
        transform: vegen.dx ? `translateX(${vegen.dx}px)` : undefined, transition: vegen.dx ? 'none' : 'transform 180ms ease-out' }}>
      <div style={{ maxWidth: 680, margin: '0 auto', padding: '14px 14px 48px' }}>
        {/* De bovenste regel is de "kop" van dit scherm: terugknop links, en erover vegen wisselt van lijst. */}
        <div {...vegen.kop} {...(wissel && wissel.totaal > 1 ? { 'data-lijst-kop': `${wissel.positie}/${wissel.totaal}` } : {})}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, margin: '-14px -14px 0', padding: '14px 14px 12px', touchAction: 'pan-y' }}>
        <button onClick={onBack} style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'transparent',
          cursor: 'pointer', padding: 0, color: TOW.muted,
          fontFamily: towFont.display, fontWeight: 600, fontSize: 13,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
            <path d="M15 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {backLabel}
        </button>
          {wissel && wissel.totaal > 1 && (
            <span title="Swipe here left or right to switch lists" style={{ fontFamily: towFont.display, fontWeight: 600, fontSize: 12, color: TOW.goldDeep, fontVariantNumeric: 'tabular-nums' }}>
              {wissel.positie}/{wissel.totaal}
            </span>
          )}
        </div>

        <div style={{
          border: `1px solid ${TOW.goldDeep}`, borderRadius: 12, padding: '12px 14px',
          background: 'rgba(138,108,48,0.06)', marginBottom: 18,
        }}>
          <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep }}>{band.eyebrow}</div>
          {band.body && (
            <div style={{ fontFamily: towFont.serif, fontSize: 13.5, lineHeight: 1.6, color: TOW.inkDim, margin: '7px 0 0' }}>
              {band.body}
            </div>
          )}
          {band.actie && (
            <button onClick={band.actie.onClick} style={{
              marginTop: 10, padding: '8px 14px', borderRadius: 9, cursor: 'pointer',
              border: `1px solid ${TOW.lineStrong}`, background: TOW.cardLt, color: TOW.inkDim,
              fontFamily: towFont.display, fontWeight: 700, fontSize: 12.5,
            }}>{band.actie.label}</button>
          )}
          {/* Verborgen tot het nodig is (28-10-2026): zie VERSTERKING_OVERAL in lib/versterking.ts. */}
          {onVersterking && !banner && VERSTERKING_OVERAL && (
            <button data-testid="maak-versterking" onClick={onVersterking} style={{
              marginTop: 10, marginLeft: band.actie ? 8 : 0, padding: '8px 14px', borderRadius: 9, cursor: 'pointer',
              border: `1px solid ${TOW.goldDeep}`, background: 'rgba(184,134,47,0.10)', color: TOW.inkDim,
              fontFamily: towFont.display, fontWeight: 700, fontSize: 12.5,
            }}>New reinforcement detachment{versterkingPunten ? ` · up to ${versterkingPunten} pts` : ''}</button>
          )}
        </div>

        <h1 style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 22, color: TOW.ink, margin: '0 0 2px' }}>{list.name}</h1>
        <p style={{ fontFamily: towFont.serif, fontSize: 12.5, color: TOW.faint, margin: '0 0 4px' }}>
          {armyName} · {compName(list.composition)} · {ruleName(list.rule)}
        </p>
        <p style={{ fontFamily: towFont.serif, fontSize: 14, color: v.total > cap ? TOW.blood : TOW.muted, margin: '0 0 16px', fontVariantNumeric: 'tabular-nums' }}>
          {v.total} / {cap} points
        </p>

        {inhoud ?? cats.map((cat) => {
          const rijen = list.entries.filter((e) => e.cat === cat);
          if (rijen.length === 0) return null;
          return (
            <div key={cat} style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0 4px' }}>
                <span style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, whiteSpace: 'nowrap' }}>{cat}</span>
                <span style={{ flex: 1, height: 1, background: TOW.line }} />
              </div>
              {rijen.map((e, i) => {
                const u = getUnit(e.cat, e.unitId);
                return (
                  <div key={`${e.unitId}-${i}`} style={{
                    display: 'flex', alignItems: 'baseline', gap: 10, padding: '7px 0',
                    borderBottom: `1px solid ${TOW.hairline}`,
                  }}>
                    <span style={{ flex: 1, minWidth: 0, fontFamily: towFont.serif, fontSize: 15, color: TOW.ink }}>
                      {/* Datasheet primair; de eigen campagne-naam eronder. Anders lees je een lijst
                          van louter eigennamen en zie je nergens welke units je hebt ingediend. */}
                      {u?.name_en || e.customName?.trim() || e.unitId}
                      {u?.name_en && e.customName?.trim() ? (
                        <span style={{ fontStyle: 'italic', color: TOW.muted }}> · {e.customName.trim()}</span>
                      ) : null}
                      {e.count > 1 && <span style={{ color: TOW.faint }}> ×{e.count}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
        {!inhoud && list.entries.length === 0 && (
          <p style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 14, color: TOW.muted }}>This list is empty.</p>
        )}
      </div>
    </div>
  );
}
