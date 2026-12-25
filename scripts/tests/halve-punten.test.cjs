// Gnoblar Fighters kosten 2.5 per model (Ogre Kingdoms Renegade V1.5.3.2.1). De app rekent exact; de
// campagneserver leest punten als heel getal, dus wat daarheen gaat is naar boven afgerond (25-12-2026).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8').replaceAll('import.meta', '({})'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, f);
globalThis.__APP_VERSION__ = 'test';
globalThis.fetch = async (url) => {
  const f = path.join(root, 'public', String(url).replace(/^\//, ''));
  return fs.existsSync(f) ? { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) } : { ok: false, json: async () => null };
};
const R = require(path.join(root, 'src/lib/renderedLists.ts'));
const NR = require(path.join(root, 'src/lib/newRecruitParser.ts'));

const gnoblars = (uid, count) => ({ uid, cat: 'core', unitId: 'gnoblar-fighters', count, opts: [] });
const lijst = (composition, entries) => ({ id: composition, name: 'Test', army: 'ogre-kingdoms', composition, rule: 'open-war', points: 1000, entries });

test('naar de server gaan alleen hele punten, en de som is de exacte som naar boven', async () => {
  const [dec, v2] = await R.renderLists([
    lijst('ok-renegade-v2-2026-12', [gnoblars('a', 21), gnoblars('b', 23)]),
    lijst('ok-renegade-v2', [gnoblars('a', 21), gnoblars('b', 23)]),
  ]);
  assert.deepEqual(dec.entries.map((e) => e.punten), [53, 58]); // 52.5 en 57.5
  assert.equal(dec.punten, 110);                                // 52.5 + 57.5, niet 53 + 58
  assert.deepEqual([...v2.entries.map((e) => e.punten), v2.punten], [42, 46, 88]);
  const [oneven] = await R.renderLists([lijst('ok-renegade-v2-2026-12', [gnoblars('a', 21)])]);
  assert.equal(oneven.punten, 53);
  assert.equal(R.serverPunten(1000.5), 1001);
});

test('New Recruit: [52.5 pts] wordt gelezen als 52.5', () => {
  const army = NR.newRecruitToArmy(['Test - [1252.5 pts]', '', '# ++ Main Force ++ [1252.5 pts]', '## Core Units [52.5 pts]', 'Gnoblar Fighters [52.5 pts]:', '• 21x Gnoblar Fighter'].join('\n'));
  const u = army.units.find((x) => /Gnoblar/.test(x.name));
  assert.equal(u.points, 52.5);
  assert.equal(army.points, 1252.5);
});
