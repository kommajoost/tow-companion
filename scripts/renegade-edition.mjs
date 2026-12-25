// Which EDITION of the Renegade packs a script works on.
//
// "Renegade V2" (<key>-renegade-v2.json) stays exactly as it is, so saved and campaign lists keep their points.
// A newer edition of a document is a separate composition next to it, with the month of its change log in the
// id: <key>-renegade-v2-2026-12.json, shown as "Renegade V2 (Dec 2026)" (Joost 25-12-2026).
//
//   node scripts/compile-renegade-v2.mjs de                            → the V2 pack
//   RENEGADE_EDITION=2026-12 node scripts/compile-renegade-v2.mjs de   → the December 2026 pack
import { existsSync } from 'node:fs';

const REN = new URL('../public/renegade/', import.meta.url);

export const EDITION = process.env.RENEGADE_EDITION ?? '';
if (EDITION && !/^[0-9]{4}-[0-9]{2}$/.test(EDITION)) throw new Error(`RENEGADE_EDITION must look like 2026-12, not "${EDITION}"`);
const SUFFIX = EDITION ? `-${EDITION}` : '';

/** The composition id of a pack in this edition. */
export const packId = (key) => `${key}-renegade-v2${SUFFIX}`;
/** Its file under public/renegade: the overlay itself, or its "reference" / "coverage". */
export const packFile = (key, kind = '') => `${packId(key)}${kind ? `-${kind}` : ''}.json`;
/** Not every army has every edition. */
export const hasPack = (key) => existsSync(new URL(packFile(key), REN));
