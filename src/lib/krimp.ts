// Minor adjustments (campagne): welke bestaande units zijn goedkoper dan bij de vorige inzending?
// Joost, 29-12-2026: de melding noemde alleen het totaal, dus je zag niet wat en waar.

/** Een bestaande campagne-unit die nu minder kost dan bij de vorige inzending. */
export interface KrimpUnit { uid: string; naam: string; van: number; naar: number }

/** "Dark Riders -31 (132 → 101), …", grootste verschil eerst. Gedeeld door de builder en het
 *  Celedon-paneel, zodat de minor-adjustments-melding overal dezelfde units noemt. */
export function krimpUitleg(units: KrimpUnit[]): string {
  if (!units.length) return '';
  return `Now cheaper: ${[...units].sort((a, b) => (b.van - b.naar) - (a.van - a.naar))
    .map((k) => `${k.naam} -${k.van - k.naar} (${k.van} → ${k.naar})`).join(', ')}.`;
}

/** Welke units goedkoper zijn dan bij de vorige inzending, uit de cijfers die de server meestuurt.
 *  De server noemt zelf alleen het totaal. */
export function krimpUitKeuring(d: Record<string, unknown>): KrimpUnit[] {
  const rec = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const vorige = new Map(arr(d.baseline).map(rec).map((b) => [b.uid, b.laatsteKosten]));
  return arr(d.units).map(rec).flatMap((u) => {
    const van = vorige.get(u.uid);
    return typeof van === 'number' && typeof u.punten === 'number' && u.punten < van
      ? [{ uid: String(u.uid), naam: typeof u.naam === 'string' ? u.naam : 'Unit', van, naar: u.punten }] : [];
  });
}
