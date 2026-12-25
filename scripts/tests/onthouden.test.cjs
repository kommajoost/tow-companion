// De app onthoudt itemvoorraad, items en catalogus per compositie (25-12-2026, snelheid). Dat mag nooit een
// ander antwoord geven dan opnieuw rekenen: ook niet als composities door elkaar worden opgevraagd.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
const ov = require(path.join(root, 'src/lib/overlays.ts'));
const ow = require(path.join(root, 'src/lib/owbBuilder.ts'));
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, 'public', p), 'utf8'));
const items = read('owb/magic-items.json');

const gevallen = Object.entries(ov.OVERLAY_BASE_ARMY).flatMap(([comp, army]) => [
  { army, comp, overlay: read(`renegade/${ov.OVERLAY_FILES[comp]}`) }, { army, comp: army, overlay: null }]);

test('elke compositie: onthouden is gelijk aan opnieuw rekenen met verse gegevens', () => {
  const bases = Object.fromEntries(gevallen.map((g) => [g.army, read(`owb/${g.army}.json`)]));
  for (let ronde = 0; ronde < 2; ronde++) for (const { army, comp, overlay } of gevallen) {
    const vers = structuredClone(bases[army]);
    const versItems = structuredClone(items);
    const versOverlay = overlay && structuredClone(overlay);
    const cat = ov.catalogueFor(bases[army], comp, overlay);
    const it = ov.itemsFor(items, comp, overlay);
    assert.deepEqual(cat, ov.catalogueFor(vers, comp, versOverlay), comp);
    assert.deepEqual(it, ov.itemsFor(versItems, comp, versOverlay), comp);
    assert.equal(ov.catalogueFor(bases[army], comp, overlay), cat, 'tweede keer hetzelfde object');
    for (const unit of cat.characters ?? []) {
      const entry = { uid: 'x', cat: 'characters', unitId: unit.id, count: 1, opts: [] };
      const lijsten = ['general', army];
      assert.deepEqual(ow.magicCategories(unit, lijsten, it, entry), ow.magicCategories(unit, lijsten, structuredClone(it), entry), `${comp}/${unit.id}`);
    }
  }
});

test('andere overlay of andere legerselectie geeft een eigen antwoord', () => {
  const de = gevallen.filter((g) => g.army === 'dark-elves');
  const base = read('owb/dark-elves.json');
  const punten = de.map((g) => ov.catalogueFor(base, g.comp, g.overlay).core.find((u) => u.id === 'dark-elf-warriors')?.points);
  assert.deepEqual(Object.fromEntries(de.map((g, i) => [g.comp, punten[i]])), {
    'de-renegade-v2': 8, 'de-renegade-v2-2026-12': 7, 'dark-elves': base.core.find((u) => u.id === 'dark-elf-warriors').points,
  });
});
