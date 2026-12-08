// WAPEN DAT EEN ITEM GEEFT (Joost, 08-12-2026, bij de Black Dragon Egg: "daar moet ook gewoon wel de
// info van de breath attack zelf bij staan").
//
// Een item kan de drager een wapen geven: de Black Dragon Egg "gains noxious breath", de Honours van
// de High Elves "equipped with a Sword of Hoeth for no additional points". Het profiel en de Notes van
// dat wapen staan op de regelpagina in Weapons of War. Deze functie vindt die pagina's, zodat het
// itemblad ze eronder kan tonen.
//
// Bewust smal: alleen na "gains" of "equipped with", en alleen een pagina met een wapenprofiel. Een
// item dat een wapen alleen NOEMT ("if the bearer is armed with a hand weapon", "a magical great
// weapon") krijgt geen pagina eronder, en "gains the Armour Bane" wordt geen Armour.
import type { Rule, RichNode } from '../types';

const AANLOOP = /\b(?:gains?|equipped with)\s+(?:an?\s+|the\s+)?/gi;

function heeftWapenprofiel(n: RichNode | null | undefined): boolean {
  if (!n) return false;
  if (n.nodeType === 'embedded-entry-block' && n.data?.target?.kind === 'weaponProfile') return true;
  return (n.content ?? []).some(heeftWapenprofiel);
}

let cache: { rules: Record<string, Rule>; namen: { naam: string; slug: string }[] } | null = null;

function wapenNamen(rules: Record<string, Rule>) {
  if (cache?.rules === rules) return cache.namen;
  const namen = Object.values(rules)
    .filter((r) => r.parentSlug === 'weapons-of-war' && heeftWapenprofiel(r.body))
    .map((r) => ({ naam: r.name.toLowerCase(), slug: r.slug }))
    // Langste naam eerst: "Chracian Great Blade" vóór "Great Blade".
    .sort((a, b) => b.naam.length - a.naam.length);
  cache = { rules, namen };
  return namen;
}

/** De regelpagina's (slugs) van de wapens die deze itemtekst de drager geeft, in volgorde. */
export function itemWapens(tekst: string | undefined, rules: Record<string, Rule>): string[] {
  const t = tekst || '';
  if (!t) return [];
  const namen = wapenNamen(rules);
  const uit: string[] = [];
  for (const m of t.matchAll(AANLOOP)) {
    const staart = t.slice((m.index ?? 0) + m[0].length).toLowerCase();
    const raak = namen.find(({ naam }) => {
      // Ook het meervoud ("equipped with thrusting spears" bij de pagina Thrusting Spear).
      for (const vorm of [naam, `${naam}s`]) {
        if (staart.startsWith(vorm) && !/^[a-z]/.test(staart.slice(vorm.length))) return true;
      }
      return false;
    });
    if (raak && !uit.includes(raak.slug)) uit.push(raak.slug);
  }
  return uit;
}
