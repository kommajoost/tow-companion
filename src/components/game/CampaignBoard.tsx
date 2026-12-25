import { useId, useMemo } from 'react';
import { TOW, towFont } from '../../design/tow';
import { terrainLegend, terrainStyle, terrainTrait, type CampaignTerrainPiece } from '../../lib/campaignTerrain';

/**
 * READ-ONLY deployment map for a CAMPAIGN battle (16-08-2026).
 *
 * Draws nothing it has not been handed. The campaign app works the deployment out itself and writes
 * the finished thing into the BattleSheet (`layout` / `secLayout`, in table inches); this component
 * is a renderer for exactly that. It deliberately does NOT import `deploymentFor`/`secondaryLayout`
 * from `src/lib/battle.ts`: that module is an older fork of the campaign's scenario catalogue — it
 * does not know the three Battle March maps nor the attacker/defender setups — so re-deriving a
 * layout here would quietly draw a DIFFERENT battle than the one the campaign set up.
 *
 * Two registers on purpose (Joost, 16-08-2026):
 *   • zones, dimension lines and objectives are drawn CRISP — those are rules. Where you may deploy,
 *     how deep your zone is and where the objectives sit is not a matter of taste.
 *   • terrain is NOT drawn at all (16-08-2026, Joost). It used to sit here muted, but scattered
 *     woods and hills landed on top of the objective markers, and the plan then claims something it
 *     does not decide. WHAT goes on the table is the list below the board; WHERE it goes you settle
 *     at the table by the official rules (tow.whfb.app/battlefield-terrain).
 *   • (old note) terrain was drawn MUTED (low opacity, dashed outline) with a caption saying so — at the table
 *     you put the pieces down by eye, and those inches are not a rule.
 *
 *   • 18-10-2026: terrain that is a RULE is drawn after all. The building of an attacked hex and the
 *     low wall in front of it stand on the defender's half before the turn-by-turn placement starts,
 *     so where they stand is not a matter of taste. The panel hands this board only those pre-placed
 *     pieces (`terrain` prop); without the prop it draws exactly what it drew before.
 *
 *   • 22-10-2026: the Act 3+ setups (campaign, 20-10-2026) bring more of their own furniture, all drawn
 *     crisp because it is part of the setup: BUILDINGS that belong to the deployment (`layout.buildings`:
 *     the two storage buildings of Plunder, the Forge), extra DIMENSION LINES (`layout.dims` /
 *     `secLayout.dims`: the inset of Plunder, the radius of The Forge, the spacing of the Strategic Locations markers), a
 *     LABEL POSITION for polygon zones (`zone.labelAt`, so "Defender" does not sit on the Forge) and a
 *     label under the baggage (`baggage[].label`, the Baggage Train). All optional: an older sheet draws as before.
 *
 * Styling follows `BattleBoard` (the planning tool) so both boards read as the same object, but the
 * two share no code or state: this one is static, has no drag/selection, and is fed by the wire.
 */

export interface CampaignZone {
  x: number; y: number; w: number; h: number;
  label: string;
  kind: 'main' | 'flank';
  /** Free-form polygon (diagonal/corner deployments); wins from x/y/w/h when present. */
  poly?: [number, number][];
  /** Where the zone label goes (inches), when the polygon's centroid is a bad spot (The Forge). */
  labelAt?: [number, number];
}

/** A dimension line on the board (inches), with its label ("11″"). Baked into the sheet. */
export interface CampaignDim { x1: number; y1: number; x2: number; y2: number; label: string }
/** A building that belongs to the DEPLOYMENT (Plunder: two storage buildings; The Forge). Impassable, stands where
 *  the map draws it and does not scatter. Not a piece from the terrain list. */
export interface CampaignBuilding { x: number; y: number; w: number; h: number; label: string }

export interface CampaignLayout {
  zones: CampaignZone[];
  objective?: { x: number; y: number };
  impassable?: { x: number; y: number; w: number; h: number }[];
  hill?: { x: number; y: number; w: number; h: number };
  keepoutCircle?: { x: number; y: number; r: number };
  buildings?: CampaignBuilding[];
  dims?: CampaignDim[];
  /** ACT 4 (King of the Shrine, sheet v6, 24-11-2026): het plein rond de shrine in het midden, straal in
   *  inches (r 4 = ongeveer 8" doorsnede). De shrine zelf staat in het midden: impassable. */
  plein?: { x: number; y: number; r: number; label: string; vorm?: 'vierkant' };
}

/** ACT 4: een artefact-marker met zijn aura (inches), uit `secLayout.artefacten`. */
export interface CampaignArtefact { x: number; y: number; aura: number; id: string; naam: string; opShrine: boolean }

export interface CampaignSecLayout {
  quarters: boolean;
  specialFeature?: { x: number; y: number };
  objectives: { x: number; y: number; n: number }[];
  /** `label` (20-10-2026) = the word under the cart; without it (older sheets) nothing is written. */
  baggage: { x: number; y: number; w: number; h: number; label?: string }[];
  dims?: CampaignDim[];
  /** ACT 4 (24-11-2026): de artefacten aan deze tafel, met hun aura. */
  artefacten?: CampaignArtefact[];
}

// Het terreinstuk-type woont sinds 18-10-2026 in lib/campaignTerrain.ts (samen met de parser en de
// legenda); hier opnieuw geëxporteerd zodat bestaande imports blijven werken.
export type { CampaignTerrainPiece };

// ── Terrein tekenen (18-10-2026) ──
// De kleuren wonen sinds 22-10-2026 in lib/campaignTerrain.ts (`terrainStyle`): dezelfde tinten als
// het bord in de campagne-app, en ook gebruikt door de kleurstaaltjes in de terreinlijst.
export { terrainStyle };
/** Kort woord óp het stuk (als het past); de legenda eronder noemt het kenmerk voluit. */
const TERRAIN_SHORT: Record<string, string> = {
  building: 'Building', hill: 'Hill', wood: 'Woods', 'dense-wood': 'Dense woods', rocks: 'Rocks', marsh: 'Marsh', field: 'Field',
  'rocky-ground': 'Rocks', outcrop: 'Outcrop', bog: 'Bog', scree: 'Scree',
};

/** Eén terreinstuk. Dangerous krijgt een driehoekje met uitroepteken (een polygon, geen emoji);
 *  het gebouw is een dicht blok met een nokleiding (impassable); de muur een donkere, dunne strook. */
function TerrainShape({ t, uid }: { t: CampaignTerrainPiece; uid: string }) {
  const x = num(t.x), y = num(t.y), w = num(t.w), h = num(t.h);
  if (x == null || y == null || w == null || h == null || w <= 0 || h <= 0) return null;
  const st = terrainStyle(t.type);
  const trait = terrainTrait(t);
  const solid = t.type === 'building' || t.type === 'obstacle' || t.type === 'outcrop';
  const pattern =
    t.type === 'wood' || t.type === 'dense-wood' ? `cbTree-${uid}`
      : t.type === 'field' ? `cbField-${uid}`
        : t.type === 'marsh' || t.type === 'bog' ? `cbWater-${uid}`
          : t.type === 'rocks' || t.type === 'rocky-ground' || t.type === 'scree' ? `cbRock-${uid}`
            : null;
  const word = TERRAIN_SHORT[t.type];
  const fs = Math.min(2.2, h * 0.42);
  // The dangerous triangle sits top right; the centred word has to clear it on both sides.
  const markerRoom = trait === 'dangerous' ? 2 * (2 * Math.min(1.5, w / 3, h / 3) + 0.4) : 0;
  const fits = !!word && h >= 3 && word.length * fs * 0.56 <= w - 1 - markerRoom;
  const rx = Math.min(st.rx, w / 2, h / 2);
  return (
    <g style={{ pointerEvents: 'none' }}>
      <rect x={x} y={y} width={w} height={h} rx={rx} fill={st.fill} stroke={st.edge} strokeWidth={solid ? 0.2 : 0.22} />
      {pattern && <rect x={x} y={y} width={w} height={h} rx={rx} fill={`url(#${pattern})`} />}
      {t.type === 'building' && (w >= h
        ? <line x1={x + 0.6} y1={y + h / 2} x2={x + w - 0.6} y2={y + h / 2} stroke={st.ink} strokeOpacity={0.45} strokeWidth={0.2} />
        : <line x1={x + w / 2} y1={y + 0.6} x2={x + w / 2} y2={y + h - 0.6} stroke={st.ink} strokeOpacity={0.45} strokeWidth={0.2} />)}
      {fits && (
        <text x={x + w / 2} y={y + h / 2 + fs * (t.type === 'building' ? 1.15 : 0.35)} fontSize={fs} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill={st.ink}>
          {word}
        </text>
      )}
      {trait === 'dangerous' && (() => {
        const r = Math.min(1.5, w / 3, h / 3);
        const cx = x + w - r - 0.4, cy = y + r + 0.3;
        return (
          <g>
            <polygon points={`${cx},${cy - r} ${cx + r},${cy + r * 0.8} ${cx - r},${cy + r * 0.8}`} fill="#b8452f" stroke="#fbfaf6" strokeWidth={0.12} />
            <text x={cx} y={cy + r * 0.62} fontSize={r * 1.2} textAnchor="middle" fontWeight={800} fill="#fbfaf6">!</text>
          </g>
        );
      })()}
    </g>
  );
}

/** Eén losse maatlijn met kapjes en z'n label (22-10-2026). Horizontaal: label erboven; verticaal:
 *  links ervan; schuin (de straal van The Forge): naast het midden, aan de kant van de normaal.
 *  Zelfde vorm als MaatlijnSvg in de campagne-app. */
function DimLine({ d, halo }: { d: CampaignDim; halo: React.CSSProperties }) {
  const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
  if (!(len >= 0.5)) return null;
  const kleur = 'rgba(60,45,30,0.65)', ink = '#46341a', lw = 0.18, cap = 1.6, fs = 2.4;
  const ux = (d.x2 - d.x1) / len, uy = (d.y2 - d.y1) / len;
  const nx = -uy, ny = ux;
  const kap = (x: number, y: number) => (
    <line x1={x - (nx * cap) / 2} y1={y - (ny * cap) / 2} x2={x + (nx * cap) / 2} y2={y + (ny * cap) / 2} stroke={kleur} strokeWidth={lw} />
  );
  const mx = (d.x1 + d.x2) / 2, my = (d.y1 + d.y2) / 2;
  const horizontaal = Math.abs(uy) < 0.2;
  const verticaal = Math.abs(ux) < 0.2;
  const tx = horizontaal ? mx : verticaal ? mx - cap / 2 - 0.7 : mx + Math.sign(nx || 1) * 1.6;
  const ty = horizontaal ? my - cap / 2 - 0.8 : verticaal ? my + fs * 0.35 : my + Math.sign(ny || 1) * 1.6 + fs * 0.35;
  const anker = horizontaal ? 'middle' : verticaal ? 'end' : nx >= 0 ? 'start' : 'end';
  return (
    <g style={{ pointerEvents: 'none' }}>
      <line x1={d.x1} y1={d.y1} x2={d.x2} y2={d.y2} stroke={kleur} strokeWidth={lw} />
      {kap(d.x1, d.y1)}
      {kap(d.x2, d.y2)}
      {d.label && (
        <text x={tx} y={ty} fontSize={fs} textAnchor={anker} fontFamily={towFont.display} fontWeight={700} fill={ink} style={halo}>{d.label}</text>
      )}
    </g>
  );
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ── De sheet lezen ───────────────────────────────────────────────────────────────────────────────
// Het BattleSheet is jsonb van een ANDERE app: elk veld wordt gecontroleerd, nooit aangenomen. Deze
// parsers staan hier en niet in het paneel omdat ze samen mét de tekenaar hét contract zijn — wie de
// vorm verandert, verandert allebei. Ze zijn puur, zodat ze los te testen zijn.

const sStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const sRec = (v: unknown): Record<string, unknown> | null =>
  (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** {x,y,w,h} met echte getallen en een positief formaat, anders null. */
function parseBox(v: unknown): { x: number; y: number; w: number; h: number } | null {
  const o = sRec(v);
  if (!o) return null;
  const x = num(o.x), y = num(o.y), w = num(o.w), h = num(o.h);
  return x != null && y != null && w != null && w > 0 && h != null && h > 0 ? { x, y, w, h } : null;
}

function parsePoint(v: unknown): { x: number; y: number } | null {
  const o = sRec(v);
  if (!o) return null;
  const x = num(o.x), y = num(o.y);
  return x != null && y != null ? { x, y } : null;
}

/** Eén deployment-zone. Een `poly` van ≥3 punten wint van het rechthoek-formaat (diagonale/hoek-
 *  opstellingen); zonder allebei is de zone onbruikbaar en valt hij weg in plaats van op 0,0 te landen. */
function parseZone(v: unknown): CampaignZone | null {
  const o = sRec(v);
  if (!o) return null;
  const label = sStr(o.label) ?? '';
  const kind: 'main' | 'flank' = o.kind === 'flank' ? 'flank' : 'main';
  const poly = (Array.isArray(o.poly) ? o.poly : [])
    .map((p) => {
      if (!Array.isArray(p)) return null;
      const x = num(p[0]), y = num(p[1]);
      return x != null && y != null ? ([x, y] as [number, number]) : null;
    })
    .filter((p): p is [number, number] => !!p);
  const la = Array.isArray(o.labelAt) ? [num(o.labelAt[0]), num(o.labelAt[1])] : null;
  const labelAt: [number, number] | undefined = la && la[0] != null && la[1] != null ? [la[0], la[1]] : undefined;
  if (poly.length >= 3) return { x: 0, y: 0, w: 0, h: 0, label, kind, poly, ...(labelAt ? { labelAt } : {}) };
  const box = parseBox(o);
  return box ? { ...box, label, kind, ...(labelAt ? { labelAt } : {}) } : null;
}

/** Losse maatlijnen (`dims`). Een lijn zonder vier getallen valt weg. */
function parseDims(v: unknown): CampaignDim[] {
  return (Array.isArray(v) ? v : []).map((raw) => {
    const o = sRec(raw);
    if (!o) return null;
    const x1 = num(o.x1), y1 = num(o.y1), x2 = num(o.x2), y2 = num(o.y2);
    return x1 != null && y1 != null && x2 != null && y2 != null ? { x1, y1, x2, y2, label: sStr(o.label) ?? '' } : null;
  }).filter((d): d is CampaignDim => !!d);
}

/** Gebouwen van de opstelling (`layout.buildings`). */
function parseBuildings(v: unknown): CampaignBuilding[] {
  return (Array.isArray(v) ? v : []).map((raw) => {
    const box = parseBox(raw);
    return box ? { ...box, label: sStr(sRec(raw)?.label) ?? '' } : null;
  }).filter((b): b is CampaignBuilding => !!b);
}

/** De hele opstelling uit `sheet.layout`, of null als er geen bruikbare zones in zitten — een kaart
 *  zonder zones is geen kaart, en een leeg raster tekenen zou net zulke schijnprecisie zijn als de
 *  plattegrond die er op 14-08 juist uitging. */
export function parseSheetLayout(v: unknown): CampaignLayout | null {
  const o = sRec(v);
  if (!o) return null;
  const zones = (Array.isArray(o.zones) ? o.zones : []).map(parseZone).filter((z): z is CampaignZone => !!z);
  if (zones.length === 0) return null;
  const kc = sRec(o.keepoutCircle);
  const kcx = kc ? num(kc.x) : null, kcy = kc ? num(kc.y) : null, kcr = kc ? num(kc.r) : null;
  const pl = sRec(o.plein);
  const plx = pl ? num(pl.x) : null, ply = pl ? num(pl.y) : null, plr = pl ? num(pl.r) : null;
  return {
    plein: plx != null && ply != null && plr != null && plr > 0 ? { x: plx, y: ply, r: plr, label: sStr(pl?.label) ?? 'Plaza', ...(pl?.vorm === 'vierkant' ? { vorm: 'vierkant' as const } : {}) } : undefined,
    zones,
    objective: parsePoint(o.objective) ?? undefined,
    impassable: (Array.isArray(o.impassable) ? o.impassable : []).map(parseBox).filter((b): b is NonNullable<typeof b> => !!b),
    hill: parseBox(o.hill) ?? undefined,
    keepoutCircle: kcx != null && kcy != null && kcr != null && kcr > 0 ? { x: kcx, y: kcy, r: kcr } : undefined,
    buildings: parseBuildings(o.buildings),
    dims: parseDims(o.dims),
  };
}

/** De secondary-objective-overlay uit `sheet.secLayout`. Null als er niets op tafel komt te liggen. */
export function parseSheetSecLayout(v: unknown): CampaignSecLayout | null {
  const o = sRec(v);
  if (!o) return null;
  const objectives = (Array.isArray(o.objectives) ? o.objectives : [])
    .map((raw) => {
      const p = parsePoint(raw);
      const n = num(sRec(raw)?.n);
      return p ? { ...p, n: n ?? 0 } : null;
    })
    .filter((p): p is { x: number; y: number; n: number } => !!p);
  const baggage = (Array.isArray(o.baggage) ? o.baggage : []).map((raw) => {
    const box = parseBox(raw);
    const label = sStr(sRec(raw)?.label);
    return box ? { ...box, ...(label ? { label } : {}) } : null;
  }).filter((b): b is NonNullable<typeof b> => !!b);
  const specialFeature = parsePoint(o.specialFeature) ?? undefined;
  const quarters = o.quarters === true;
  const dims = parseDims(o.dims);
  const artefacten = (Array.isArray(o.artefacten) ? o.artefacten : []).map((raw): CampaignArtefact | null => {
    const r = sRec(raw);
    const x = r ? num(r.x) : null, y = r ? num(r.y) : null;
    if (!r || x == null || y == null) return null;
    const aura = num(r.aura);
    return { x, y, aura: aura != null && aura > 0 ? aura : 6, id: sStr(r.id) ?? '', naam: sStr(r.naam) ?? 'Artefact', opShrine: r.opShrine === true };
  }).filter((a): a is CampaignArtefact => !!a);
  if (!quarters && !specialFeature && objectives.length === 0 && baggage.length === 0 && dims.length === 0 && artefacten.length === 0) return null;
  return { quarters, specialFeature, objectives, baggage, dims, ...(artefacten.length ? { artefacten } : {}) };
}

/** Middelpunt van een zone op de diepte-as — werkt voor rechthoeken én polygonen. */
export const zoneCy = (z: CampaignZone): number =>
  z.poly && z.poly.length ? z.poly.reduce((s, p) => s + p[1], 0) / z.poly.length : z.y + z.h / 2;

/**
 * Ligt de VERDEDIGER boven op de kaart? De campagne zet de verdediger in zone A en A ligt boven
 * (`verdedigerKant: 'A'`), maar we leiden het liever af uit de zones zelf: de nieuwe attacker/
 * defender-opstellingen labelen hun zones al letterlijk "Defender"/"Attacker". Pas als geen van
 * beide te vinden is, valt dit terug op de afspraak — want een gok die de kanten omdraait is erger
 * dan geen kaart.
 */
export function defenderIsTop(layout: CampaignLayout | null, tableH: number, verdedigerKant?: string | null): boolean {
  const mains = (layout?.zones ?? []).filter((z) => z.kind === 'main');
  const kant = (sStr(verdedigerKant) ?? 'A').toUpperCase();
  const def = mains.find((z) => /defender/i.test(z.label)) ?? mains.find((z) => z.label.trim().toUpperCase() === kant);
  if (def && tableH > 0) return zoneCy(def) < tableH / 2;
  const att = mains.find((z) => /attacker/i.test(z.label));
  if (att && tableH > 0) return zoneCy(att) > tableH / 2;
  return true;
}

/** Rough text width in inches for the board's own display font — good enough to decide whether a
 *  label fits inside its zone. Deliberately pessimistic (0.58em/char) so labels never spill. */
const textWidth = (s: string, fs: number) => s.length * fs * 0.58;

/**
 * Fit a zone label to the space it has. A flank zone is a narrow sliver, and the campaign's own
 * label can be a sentence ("Flank entry, from Turn 2") — too long to sit inside it. Shorten to the
 * generic "Flank entry" rather than clipping mid-word, and drop the label entirely if even that
 * does not fit: an unreadable smear of letters is worse than a clean empty zone.
 */
function fitLabel(label: string, maxW: number, fs: number, flank: boolean): string | null {
  if (!label) return null;
  if (textWidth(label, fs) <= maxW) return label;
  if (flank) {
    const short = 'Flank entry';
    if (textWidth(short, fs) <= maxW) return short;
  }
  return null;
}

/**
 * The two 12″-style dimension lines: how deep each main zone is and how much no-man's-land sits
 * between them. Worked out from the zones THEMSELVES — the campaign has already placed them, so the
 * depths are a measurement, not a re-derivation. Only for the ordinary case of two rectangular main
 * zones stacked top and bottom (which is how the campaign lays every board out); anything else
 * (polygons, corner deployments) returns null and simply gets no dimension lines.
 */
function bandDims(zones: CampaignZone[]): { depthTop: number; depthBottom: number; gapStart: number; gapEnd: number; gap: number; lo: number; hi: number } | null {
  const mains = zones.filter((z) => z.kind === 'main' && !z.poly && z.w > 0 && z.h > 0);
  if (mains.length !== 2) return null;
  const [p, q] = mains;
  const xOverlap = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
  const yOverlap = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
  if (yOverlap > 1 || xOverlap <= 0.5 * Math.min(p.w, q.w)) return null;
  const [top, bot] = p.y <= q.y ? [p, q] : [q, p];
  return {
    depthTop: top.h,
    depthBottom: bot.h,
    gapStart: top.y + top.h,
    gapEnd: bot.y,
    gap: Math.max(0, bot.y - (top.y + top.h)),
    lo: Math.max(top.x, bot.x),
    hi: Math.min(top.x + top.w, bot.x + bot.w),
  };
}

export function CampaignBoard({ layout, secLayout, tableW, tableH, youSide, terrain }: {
  layout: CampaignLayout;
  secLayout?: CampaignSecLayout | null;
  tableW: number;
  tableH: number;
  /** Terrain to DRAW (18-10-2026): the panel passes only the pre-placed pieces (building + wall).
   *  Absent or empty = no terrain, exactly as before. A legend appears under the board. */
  terrain?: CampaignTerrainPiece[] | null;
  /** Which half of the table the viewer deploys on. Only used for a subtle accent — the labels
   *  around the board carry the actual "you / opponent" reading. */
  youSide?: 'top' | 'bottom';
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const W = num(tableW) && tableW > 0 ? tableW : 0;
  const H = num(tableH) && tableH > 0 ? tableH : 0;

  // 1″ grid with the 12″ / foot lines a touch stronger, exactly as the planning board draws them.
  const grid = useMemo(() => {
    if (!W || !H) return null;
    const lines: React.ReactNode[] = [];
    const stroke = (i: number) => (i % 12 === 0 ? 'rgba(74,55,22,0.28)' : 'rgba(74,55,22,0.11)');
    const width = (i: number) => (i % 12 === 0 ? 0.16 : 0.08);
    for (let x = 0; x <= Math.ceil(W); x++) lines.push(<line key={`v${x}`} x1={x} y1={0} x2={x} y2={H} stroke={stroke(x)} strokeWidth={width(x)} />);
    for (let y = 0; y <= Math.ceil(H); y++) lines.push(<line key={`h${y}`} x1={0} y1={y} x2={W} y2={y} stroke={stroke(y)} strokeWidth={width(y)} />);
    return lines;
  }, [W, H]);

  if (!W || !H) return null;

  const pieces = (terrain ?? []).filter((t) => !!t && typeof t.type === 'string');
  // Eén legenda-regel per soort+kenmerk, in de volgorde waarin ze op het bord staan.
  const legend: { label: string; type: string }[] = [];
  for (const t of pieces) {
    const label = terrainLegend(t);
    if (!legend.some((l) => l.label === label)) legend.push({ label, type: t.type });
  }

  const zones = (layout.zones || []).filter((z) => !!z && (z.poly ? z.poly.length >= 3 : num(z.w) !== null && num(z.h) !== null));
  const dims = bandDims(zones);
  const hatch = `cbhatch-${uid}`;
  const buildings = (layout.buildings ?? []).filter((g) => num(g.x) !== null && num(g.y) !== null && (num(g.w) ?? 0) > 0 && (num(g.h) ?? 0) > 0);
  // Een lichte rand om tekst die over lijnen en vlakken heen valt, in de kleur van het bord.
  const halo: React.CSSProperties = { paintOrder: 'stroke', stroke: '#efe7d4', strokeWidth: 0.9, strokeLinejoin: 'round' };

  /** Is this zone on the viewer's half? Used only for the accent outline. */
  const isMine = (z: CampaignZone): boolean => {
    if (!youSide) return false;
    const cy = z.poly ? z.poly.reduce((s, p) => s + p[1], 0) / z.poly.length : z.y + z.h / 2;
    return youSide === 'top' ? cy < H / 2 : cy > H / 2;
  };


  return (
    <div>
      <svg
        viewBox={`-0.5 -0.5 ${W + 1} ${H + 1}`}
        role="img"
        aria-label={`Deployment map, ${fmt(W)} by ${fmt(H)} inches`}
        style={{ width: '100%', aspectRatio: `${W} / ${H}`, display: 'block', background: '#efe7d4', borderRadius: 10, border: `1px solid ${TOW.lineStrong}` }}
      >
        <defs>
          {/* Cliff hatching for impassable strips — diagonal rule lines, not a flat block, so it
              reads as "you cannot go here" rather than as another terrain feature. */}
          <pattern id={hatch} width={1.4} height={1.4} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={1.4} height={1.4} fill="rgba(60,45,30,0.30)" />
            <line x1={0} y1={0} x2={0} y2={1.4} stroke="rgba(40,30,18,0.65)" strokeWidth={0.45} />
          </pattern>
          {pieces.length > 0 && (
            <>
              {/* Terrain textures, so a piece reads by its kind and not only by its colour. */}
              <pattern id={`cbTree-${uid}`} width={2.4} height={2.4} patternUnits="userSpaceOnUse">
                <circle cx={1.2} cy={1.2} r={0.55} fill="none" stroke="rgba(30,60,28,0.6)" strokeWidth={0.14} />
              </pattern>
              <pattern id={`cbField-${uid}`} width={1.2} height={1.2} patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
                <line x1={0} y1={0.6} x2={1.2} y2={0.6} stroke="rgba(96,84,30,0.55)" strokeWidth={0.12} />
              </pattern>
              <pattern id={`cbWater-${uid}`} width={2.4} height={1.4} patternUnits="userSpaceOnUse">
                <path d="M0.2 0.8 q0.5 -0.5 1 0 t1 0" fill="none" stroke="rgba(30,64,78,0.6)" strokeWidth={0.13} />
              </pattern>
              <pattern id={`cbRock-${uid}`} width={2.2} height={2.2} patternUnits="userSpaceOnUse">
                <polygon points="0.4,1.6 0.9,0.6 1.5,1.4" fill="none" stroke="rgba(43,39,34,0.65)" strokeWidth={0.13} />
              </pattern>
            </>
          )}
        </defs>

        {/* Deployment zones — a rule, so drawn crisply: a shaded area with a hairline border.
            Gold = main deployment zone, blue = flank/reserve entry. */}
        {zones.map((z, i) => {
          const flank = z.kind === 'flank';
          const fill = flank ? 'rgba(70,110,150,0.20)' : 'rgba(120,92,40,0.20)';
          const edge = flank ? 'rgba(70,110,150,0.55)' : 'rgba(120,92,40,0.55)';
          const txtFill = flank ? 'rgba(70,110,150,0.85)' : 'rgba(120,92,40,0.85)';
          const fs = flank ? 2.2 : 3;
          const mine = isMine(z);
          if (z.poly) {
            const pts = z.poly;
            // 22-10-2026: `labelAt` wint van het zwaartepunt. Bij de kwartcirkels van The Forge viel het
            // zwaartepunt op de Forge zelf; de campagne geeft daarom een eigen plek mee.
            const cx = z.labelAt?.[0] ?? pts.reduce((s, p) => s + p[0], 0) / pts.length;
            const cy = z.labelAt?.[1] ?? pts.reduce((s, p) => s + p[1], 0) / pts.length;
            // Widest horizontal run of the polygon's bounding box is the only honest budget here.
            const bw = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
            const label = fitLabel(z.label, Math.max(0, bw - 1), fs, flank);
            return (
              <g key={`z${i}`}>
                <polygon points={pts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill={fill} stroke={edge} strokeWidth={0.16} />
                {mine && <polygon points={pts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill="none" stroke={TOW.goldDeep} strokeWidth={0.28} strokeDasharray="1.6 1.1" />}
                {label && <text x={cx} y={cy + fs / 2} fontSize={fs} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill={txtFill}>{label}</text>}
              </g>
            );
          }
          // A flank zone is usually a narrow vertical sliver down a table edge — no horizontal label
          // ever fits in 6″. Turn the text with the zone instead of dropping it.
          const upright = z.h > z.w * 1.5;
          const budget = Math.max(0, (upright ? z.h : z.w) - 2);
          const label = fitLabel(z.label, budget, fs, flank);
          const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
          return (
            <g key={`z${i}`}>
              <rect x={z.x} y={z.y} width={z.w} height={z.h} fill={fill} stroke={edge} strokeWidth={0.16} />
              {mine && <rect x={z.x} y={z.y} width={z.w} height={z.h} fill="none" stroke={TOW.goldDeep} strokeWidth={0.28} strokeDasharray="1.6 1.1" />}
              {label && (upright ? (
                <text
                  x={cx} y={cy} transform={`rotate(-90 ${cx} ${cy})`}
                  fontSize={fs} textAnchor="middle" dominantBaseline="central"
                  fontFamily={towFont.display} fontWeight={700} fill={txtFill}
                >
                  {label}
                </text>
              ) : (
                <text
                  x={z.x + Math.min(1.5, z.w / 2)}
                  y={z.y + Math.min(3.6, Math.max(1.6, z.h - 0.8))}
                  fontSize={fs}
                  fontFamily={towFont.display}
                  fontWeight={700}
                  fill={txtFill}
                >
                  {label}
                </text>
              ))}
            </g>
          );
        })}

        {/* Impassable strips (cliffs / walls). Also a rule: nothing crosses these. */}
        {(layout.impassable || []).filter((c) => num(c?.w) !== null && num(c?.h) !== null).map((c, i) => (
          <rect key={`imp${i}`} x={c.x} y={c.y} width={c.w} height={c.h} fill={`url(#${hatch})`} stroke="rgba(40,30,18,0.6)" strokeWidth={0.15} />
        ))}

        {grid}

        {/* Terrain (only what the panel hands over), under the rules so markers stay on top. */}
        {pieces.map((t, i) => <TerrainShape key={t.id ?? `ter${i}`} t={t} uid={uid} />)}


        {/* ACT 4 (24-11-2026): het plein met de shrine in het midden (King of the Shrine). De shrine is
            impassable en blokkeert zicht; het plein is de cirkel eromheen. */}
        {layout.plein && (
          <g data-testid="bord-plein">
            {/* Act 5 (25-12-2026): The Square is een vierkant van 2r tegen de zone van de verdediger. */}
            {layout.plein.vorm === 'vierkant'
              ? <rect x={layout.plein.x - layout.plein.r} y={layout.plein.y - layout.plein.r} width={2 * layout.plein.r} height={2 * layout.plein.r} fill="rgba(184,134,47,0.16)" stroke={TOW.goldDeep} strokeWidth={0.3} />
              : <circle cx={layout.plein.x} cy={layout.plein.y} r={layout.plein.r} fill="rgba(184,134,47,0.16)" stroke={TOW.goldDeep} strokeWidth={0.3} />}
            <rect x={layout.plein.x - 1.1} y={layout.plein.y - 1.1} width={2.2} height={2.2} rx={0.3} fill="rgba(58,47,28,0.85)" stroke={TOW.goldDeep} strokeWidth={0.18} transform={`rotate(45 ${layout.plein.x} ${layout.plein.y})`} />
            {/* Bij het vierkant staat de naam ernaast: eronder raakt hij het label van het artefact (aura 9"). */}
            <text {...(layout.plein.vorm === 'vierkant' ? { x: layout.plein.x + layout.plein.r + 0.9, y: layout.plein.y + 0.7, textAnchor: 'start' as const } : { x: layout.plein.x, y: layout.plein.y + layout.plein.r + 2.4, textAnchor: 'middle' as const })} fontSize={2.1} fontFamily={towFont.display} fontWeight={700} fill="#46341a" style={halo}>{layout.plein.label} · shrine</text>
          </g>
        )}

        {/* Central objective (a rule — full strength). Bij een plein staat de shrine al op die plek. */}
        {!layout.plein && layout.objective && num(layout.objective.x) !== null && num(layout.objective.y) !== null && (
          <g>
            <circle cx={layout.objective.x} cy={layout.objective.y} r={3.4} fill="rgba(138,108,48,0.18)" stroke={TOW.goldDeep} strokeWidth={0.3} />
            <text x={layout.objective.x} y={layout.objective.y + 1.7} fontSize={4.4} textAnchor="middle" fill={TOW.goldDeep}>★</text>
          </g>
        )}

        {/* A scenario's own central hill. Not scatter terrain — the scenario puts it there. */}
        {layout.hill && num(layout.hill.w) !== null && num(layout.hill.h) !== null && (
          <g>
            <rect x={layout.hill.x} y={layout.hill.y} width={layout.hill.w} height={layout.hill.h} rx={2} fill="rgba(176,138,79,0.34)" stroke="rgba(120,92,40,0.6)" strokeWidth={0.25} />
            <text x={layout.hill.x + layout.hill.w / 2} y={layout.hill.y + layout.hill.h / 2 + 1.3} fontSize={3.6} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill="#5c4326">Hill</text>
          </g>
        )}

        {/* Central no-deploy circle. */}
        {layout.keepoutCircle && num(layout.keepoutCircle.r) !== null && layout.keepoutCircle.r > 0 && (
          <circle cx={layout.keepoutCircle.x} cy={layout.keepoutCircle.y} r={layout.keepoutCircle.r} fill="none" stroke="rgba(60,45,30,0.45)" strokeWidth={0.3} strokeDasharray="1.5 1.2" />
        )}

        {/* Secondary-objective overlay (battle quests that put something ON the table). */}
        {secLayout?.quarters && (
          <g stroke="rgba(120,92,40,0.5)" strokeWidth={0.22} strokeDasharray="2 1.4">
            <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
            <line x1={0} y1={H / 2} x2={W} y2={H / 2} />
          </g>
        )}
        {secLayout?.specialFeature && num(secLayout.specialFeature.x) !== null && (
          <g>
            <rect x={secLayout.specialFeature.x - 2.5} y={secLayout.specialFeature.y - 2.5} width={5} height={5} rx={0.8} fill="rgba(60,45,30,0.55)" />
            <text x={secLayout.specialFeature.x} y={secLayout.specialFeature.y + 1.3} fontSize={3.4} textAnchor="middle" fill="#fff">★</text>
          </g>
        )}
        {(secLayout?.objectives || []).filter((o) => num(o?.x) !== null && num(o?.y) !== null).map((o, i) => (
          <g key={`sobj${i}`}>
            <circle cx={o.x} cy={o.y} r={2.4} fill="rgba(138,108,48,0.20)" stroke={TOW.goldDeep} strokeWidth={0.3} />
            <text x={o.x} y={o.y + 1.1} fontSize={3} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill={TOW.goldDeep}>{num(o.n) ?? ''}</text>
          </g>
        ))}
        {/* ACT 4 (24-11-2026): de artefact-marker met zijn aura (gestippelde ring). */}
        {(secLayout?.artefacten ?? []).map((a, i) => (
          <g key={`art${i}`} data-testid="bord-artefact">
            <circle cx={a.x} cy={a.y} r={a.aura} fill="rgba(140,40,30,0.07)" stroke={TOW.blood} strokeWidth={0.25} strokeDasharray="1.2 0.9" />
            <circle cx={a.x} cy={a.y} r={0.9} fill={TOW.blood} stroke="#fbfaf6" strokeWidth={0.2} />
            <text x={a.x} y={Math.min(H - 0.6, a.y + a.aura + 2.2)} fontSize={2} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill="#5a1d14" style={halo}>
              {a.naam} · {a.aura}″ aura
            </text>
          </g>
        ))}
        {(secLayout?.baggage || []).filter((b) => num(b?.w) !== null && num(b?.h) !== null).map((b, i) => (
          <g key={`bag${i}`}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={0.6} fill="rgba(120,92,40,0.5)" stroke="#5c4326" strokeWidth={0.2} />
            {/* two wheels, so a baggage train reads as a cart rather than as a block of terrain */}
            <circle cx={b.x + b.w * 0.25} cy={b.y + b.h} r={0.5} fill="none" stroke="#5c4326" strokeWidth={0.18} />
            <circle cx={b.x + b.w * 0.75} cy={b.y + b.h} r={0.5} fill="none" stroke="#5c4326" strokeWidth={0.18} />
            {/* 22-10-2026: de naam eronder (de Baggage Train van Flank Attack). Past hij onder de kar niet
                meer op het bord, dan erboven. */}
            {b.label && (() => {
              const fsK = 2;
              const onder = b.y + b.h + 0.6 + fsK <= H;
              return (
                <text x={b.x + b.w / 2} y={onder ? b.y + b.h + 0.6 + fsK : Math.max(fsK, b.y - 0.5)} fontSize={fsK} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill="#46341a" style={halo}>
                  {b.label}
                </text>
              );
            })()}
          </g>
        ))}

        {/* Gebouwen van de OPSTELLING (22-10-2026): de storage buildings van Plunder, de Forge. Impassable en hun
            plek is een regel, dus strak getekend: een donker blok met een nok, de naam eronder (of
            erboven als er onder geen ruimte is). Zelfde vorm als het bord in de campagne-app. */}
        {buildings.map((g, i) => {
          const fsG = 2.1;
          const onder = g.y + g.h + fsG + 0.8 <= H;
          return (
            <g key={`geb${i}`} style={{ pointerEvents: 'none' }}>
              <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={0.5} fill="rgba(58,47,28,0.78)" stroke={TOW.goldDeep} strokeWidth={0.25} />
              {g.w >= g.h
                ? <line x1={g.x + 0.7} y1={g.y + g.h / 2} x2={g.x + g.w - 0.7} y2={g.y + g.h / 2} stroke="#f2e7cd" strokeOpacity={0.6} strokeWidth={0.2} />
                : <line x1={g.x + g.w / 2} y1={g.y + 0.7} x2={g.x + g.w / 2} y2={g.y + g.h - 0.7} stroke="#f2e7cd" strokeOpacity={0.6} strokeWidth={0.2} />}
              {g.label && (
                <text x={g.x + g.w / 2} y={onder ? g.y + g.h + fsG + 0.4 : Math.max(fsG, g.y - 0.6)} fontSize={fsG} textAnchor="middle" fontFamily={towFont.display} fontWeight={700} fill="#46341a" style={halo}>
                  {g.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Losse maatlijnen die de sheet meebrengt (22-10-2026): de inzet van Plunder, de straal van The
            Forge, de afstanden bij Strategic Locations. Zelfde lijn, kapjes en letter als de band-maten. */}
        {[...(layout.dims ?? []), ...(secLayout?.dims ?? [])].map((d, i) => <DimLine key={`dim${i}`} d={d} halo={halo} />)}

        {/* Inch dimension lines: each zone's depth and the no-man's-land between them. These are the
            numbers you actually measure out with a tape before the first turn. */}
        {dims && (() => {
          const m = dims;
          const L = 'rgba(60,45,30,0.65)', ink = '#46341a', lw = 0.18, cap = 1.6, fs = 2.7;
          // 22-10-2026: valt de rail (of de maat links ervan) door een gebouw van de opstelling (de
          // rechter storage building van Plunder), dan wijkt hij uit: net buiten de zone, links in de zone, het midden.
          const raakt = (x: number) => buildings.some((g) => x > g.x - 6 && x < g.x + g.w + 1);
          const kandidaten = [m.hi - 3, m.hi + 3, m.lo + 9, W / 2 + 4].map((x) => Math.max(3, Math.min(W - 3, x)));
          const xr = kandidaten.find((x) => !raakt(x)) ?? kandidaten[0];
          const seg = (y1: number, y2: number, label: string, key: string) => (
            <g key={key}>
              <line x1={xr} y1={y1} x2={xr} y2={y2} stroke={L} strokeWidth={lw} />
              <line x1={xr - cap / 2} y1={y1} x2={xr + cap / 2} y2={y1} stroke={L} strokeWidth={lw} />
              <line x1={xr - cap / 2} y1={y2} x2={xr + cap / 2} y2={y2} stroke={L} strokeWidth={lw} />
              <text x={xr - cap / 2 - 0.7} y={(y1 + y2) / 2 + fs * 0.35} fontSize={fs} textAnchor="end" fontFamily={towFont.display} fontWeight={700} fill={ink} style={halo}>{label}</text>
            </g>
          );
          return (
            <g style={{ pointerEvents: 'none' }}>
              {seg(0, m.depthTop, `${fmt(m.depthTop)}″`, 'dTop')}
              {m.gap > 0 && seg(m.gapStart, m.gapEnd, `${fmt(m.gap)}″`, 'gap')}
              {seg(H - m.depthBottom, H, `${fmt(m.depthBottom)}″`, 'dBot')}
            </g>
          );
        })()}
      </svg>
      {legend.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 6 }}>
          {legend.map((l) => {
            const st = terrainStyle(l.type);
            return (
              <span key={l.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: towFont.serif, fontSize: 12, color: TOW.parchDim }}>
                <span aria-hidden style={{ display: 'inline-block', width: 14, height: 10, borderRadius: 2, background: st.fill, border: `1px solid ${st.edge}` }} />
                {l.label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
