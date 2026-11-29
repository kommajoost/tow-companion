// REGELTEKST ALS OPSOMMING (Joost, 29-11-2026: "Deze opmaak lukt niet", bij Barrow-dirt).
// De dertien items uit New Recruit (public/extra-item-text.json) hebben hun regeltekst als een
// opsomming met inspringing:
//
//   Notes: - Restriction: Barrow-dirt
//   - Limits: 0-1 per model; single use
//   - Result: breath weapon
//     - Special Rules: Breath Weapon, Magical Attacks, Multiple Wounds (2)
//
// Als één alinea is dat een brij van streepjes. Deze parser geeft de regels terug met hun niveau, zodat
// de sheet en de print er een echte lijst van maken. De tekst zelf blijft letterlijk: er wordt alleen
// geknipt op regels en op de eerste "label: ", nooit herschreven.

export interface NotitieRegel {
  /** 0 = hoofdpunt, 1 = ingesprongen onder het punt erboven. */
  niveau: number;
  /** Het korte kopje vóór de dubbele punt ("Restriction", "Special Rules"), als de regel er een heeft. */
  label?: string;
  /** De rest van de regel; leeg als de regel alleen een kopje is ("Result:"). */
  tekst: string;
}

const KOP = /^notes:\s*/i;
const PUNT = /^(\s*)- (.*)$/;
// Een kopje is kort en begint met een hoofdletter: "Restriction", "Special Rules", "Misfire instead".
// Een halve zin vóór een dubbele punt ("once the breath weapon is resolved: …") blijft gewone tekst.
const LABEL = /^([A-Z][A-Za-z' -]{1,23}):(?:\s+(.*))?$/;

function regel(inhoud: string, niveau: number): NotitieRegel {
  const m = LABEL.exec(inhoud);
  return m ? { niveau, label: m[1], tekst: m[2] ?? '' } : { niveau, tekst: inhoud };
}

/** De opsomming in een regeltekst, of `null` als de tekst geen opsomming is (dan blijft het proza).
 *  Kent ook de PLATTE vorm ("Notes: - A - B - C" op één regel): zo staat de tekst in spellen die al
 *  liepen voordat de regels bewaard bleven. Daar is de inspringing verloren, dus alles op niveau 0. */
export function parseNotitieLijst(tekst?: string): NotitieRegel[] | null {
  const t = (tekst || '').replace(/\r\n?/g, '\n').trim();
  if (!KOP.test(t)) return null;
  const rest = t.replace(KOP, '');
  if (!rest.startsWith('- ')) return null;
  if (!rest.includes('\n')) {
    const delen = rest.slice(2).split(' - ').map((d) => d.trim()).filter(Boolean);
    return delen.length > 1 ? delen.map((d) => regel(d, 0)) : null;
  }
  const uit: NotitieRegel[] = [];
  for (const r of rest.split('\n')) {
    if (!r.trim()) continue;
    const m = PUNT.exec(r);
    if (!m) return null; // geen zuivere opsomming: niets raden, als proza tonen
    uit.push(regel(m[2].trim(), Math.min(2, Math.floor(m[1].length / 2))));
  }
  return uit.length > 1 ? uit : null;
}

/** Is deze regeltekst een opsomming met regelovergangen (de vorm uit de databron)? */
export const isNotitieLijst = (tekst?: string): boolean =>
  /\n/.test((tekst || '').trim()) && parseNotitieLijst(tekst) !== null;
