// Army-agnostic helpers for the multi-army builder. The catalogue ships 18 armies under
// public/owb/; this module turns OWB's slug ids into the display names the UI shows.

// Words kept lower-case inside a title (unless they're the first word).
const SMALL_WORDS = new Set(['of', 'and', 'the']);

/** "royal-clan" → "Royal Clan", "wolves-of-the-sea" → "Wolves of the Sea". */
export function titleCase(slug: string): string {
  return (slug || '')
    .split('-')
    .filter(Boolean)
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Which edition of the Renegade Legacy Pack a composition is: "" for the first V2 pack
 *  (`de-renegade-v2`), "Dec 2026" for the later document beside it (`de-renegade-v2-2026-12`, the month of
 *  its own change log), null for anything that is not a Renegade V2 pack. A new document never replaces
 *  the old one: a list keeps its version until the player picks another (Joost 25-12-2026). */
export function renegadeEdition(comp: string): string | null {
  const m = /-renegade-v2(?:-(\d{4})-(\d{2}))?$/.exec(comp || '');
  if (!m) return null;
  return m[1] ? `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : '';
}

/** The composition's display name within an army:
 *  - the comp whose id equals the army id is the army's own "Grand Army";
 *  - any "*-renegade-v2" comp is "Renegade V2" — the community Renegade Legacy Pack, which is a
 *    DIFFERENT thing from the older Renegade Crowns list and must not read as it; a later edition of
 *    the pack adds its month ("de-renegade-v2-2026-12" → "Renegade V2 (Dec 2026)");
 *  - "renegade-crowns" and any "*-renegade" comp are "Renegade Crowns";
 *  - everything else is its title-cased slug (e.g. "royal-clan" → "Royal Clan"). That includes an
 *    OFFICIAL composition that ships as an overlay ("barrow-kingdoms" → "Barrow Kingdoms"): only the
 *    "-renegade-v2" ids are the community pack, so an overlay alone never makes a "Renegade" label.
 *  (e.g. dark-elves→"Grand Army", de-renegade→"Renegade Crowns", ok-renegade-v2→"Renegade V2".)
 *  Order matters: the v2 test comes first, or the title-cased fallback would print "Ok Renegade V2". */
export function compName(comp: string, army: string): string {
  if (comp === army) return 'Grand Army';
  const pack = renegadeEdition(comp);
  if (pack !== null) return pack ? `Renegade V2 (${pack})` : 'Renegade V2';
  if (comp === 'renegade-crowns' || comp.endsWith('-renegade')) return 'Renegade Crowns';
  return titleCase(comp);
}
