// Het duel van Act 5 (25-12-2026). Zie src/lib/act5Duel.ts, src/lib/act5Lab.ts en, in de campagne-repo,
// supabase/migrations/20261225e_act5_battles.sql en 20261225g_act5_uitslag.sql. Vastgezet:
//   1. Alleen een Act 5-duel is een duel; elke andere battle blijft buiten schot.
//   2. Het rapport van elk testscenario heeft precies de vorm die towc_act5_duel_uitslag eist.
//   3. Zonder antwoord gaat er niets weg; 0 beurten en "Nobody" zijn wel antwoorden.
//   4. Alle foutcodes hebben een Engelse tekst; een weigering opent de juiste vraag.
//   5. De boeking leest rite, artefact, goud en items, en zegt nooit dat een district wisselt.
//   6. De scenario-VP van de zes bladen op 72x48 en 1500 punten.
//   7. De foto-stap van een Act 4-tafel: elke general aan zijn eigen battle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const compile = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText.replace(/import\.meta\.env/g, '({ VITE_SUPABASE_URL: "http://localhost", VITE_SUPABASE_ANON_KEY: "x", BASE_URL: "/" })'), f);
require.extensions['.ts'] = compile;
require.extensions['.tsx'] = compile;

const d = require(path.join(root, 'src/lib/act5Duel.ts'));
const lab = require(path.join(root, 'src/lib/act5Lab.ts'));
const st = require(path.join(root, 'src/lib/scenarioTest.ts'));
const sb = require(path.join(root, 'src/lib/scenarioBonus.ts'));
const cs = require(path.join(root, 'src/lib/campaignScenario.ts'));
const BLADEN = JSON.parse(fs.readFileSync(path.join(root, 'public/scenario-lab/act5-duels.json'), 'utf8'));
const battleVan = (id) => st.battleUitPayload(lab.duelLabPayload(lab.DUEL_LAB.find((k) => k.id === id), BLADEN));
const metPost = (b) => !!cs.scenarioBonusVan(b.scenario)?.posten.some((p) => p.id === 'ks-artefact');

/** Dezelfde controles, in dezelfde volgorde, als towc_battle_resultaat + towc_act5_duel_uitslag. */
function server(battle, rapport) {
  const art = battle.scenario.act4.artefact;
  const raiders = [battle.aanvaller, battle.verdediger].filter((s) => s.raider).map((s) => s.id);
  if (art && !('artefactControleur' in rapport)) return 'ARTEFACT_MELDING';
  if (!art && rapport.artefactControleur) return 'GEEN_ARTEFACT';
  if (rapport.artefactControleur && ![battle.aanvaller.id, battle.verdediger.id].includes(rapport.artefactControleur)) return 'ONGELDIGE_CONTROLEUR';
  for (const r of raiders) if (!Number.isInteger(rapport.raiders?.[r]?.beurten) || rapport.raiders[r].beurten < 0) return 'RAIDER_MELDING';
  for (const r of Object.keys(rapport.raiders ?? {})) if (!raiders.includes(r)) return 'ONGELDIGE_RAIDER';
  return 'ok';
}

test('alleen een Act 5-duel is een duel', () => {
  const b = battleVan('square');
  assert.ok(d.duelVan(b)?.plein);
  assert.equal(d.duelVan({ ...b, type: 'attack' }), null);
  assert.equal(d.duelVan({ ...b, fase: 4, scenario: { ...b.scenario, act5: undefined } }), null, 'Act 4');
  assert.equal(d.duelVan(null), null);
  assert.equal(d.keuzesVerborgen({ ...b, type: 'attack', perks: undefined }), false);
  assert.equal(d.legerVerborgen({ ...b, type: 'attack', warFase: false }, null), false);
});

test('beide allianties kunnen aanvallen', () => {
  assert.equal(d.duelVan(battleVan('square')).aanvKant, 'stoppen');
  const u = d.duelVan(battleVan('square-unchained'));
  assert.equal(u.aanvKant, 'bevrijden');
  assert.equal(u.verdKant, 'stoppen');
  assert.equal(u.artefact.aura, 9);
});

test('rapport per scenario: geweigerd zolang er iets mist, daarna precies wat de server vraagt', () => {
  for (const k of lab.DUEL_LAB) {
    const b = battleVan(k.id);
    const duel = d.duelVan(b);
    const rollen = d.raiderRollen(b, {}, undefined);
    const raiders = k.raiders ?? [];
    let tr = {};
    const leeg = d.duelRapport(b, duel, tr, rollen, metPost(b));
    assert.equal(leeg.ontbreekt.length, (duel.artefact ? 1 : 0) + raiders.length, k.id);
    assert.equal(server(b, leeg.extra) === 'ok', leeg.ontbreekt.length === 0, `${k.id}: onvolledig wordt geweigerd`);
    if (duel.artefact) tr = d.metControleur(b, tr, null, metPost(b));
    tr = { ...tr, duel: { ...(tr.duel ?? {}), raiders: Object.fromEntries(raiders.map((r) => [b[r].id, 0])) } };
    const vol = d.duelRapport(b, duel, tr, rollen, metPost(b));
    assert.deepEqual(vol.ontbreekt, [], k.id);
    assert.equal(server(b, vol.extra), 'ok', k.id);
    assert.equal('artefactControleur' in JSON.parse(JSON.stringify(vol.extra)), !!duel.artefact, `${k.id}: null blijft in de JSON staan`);
  }
});

test('de controleur en de 200 VP lopen gelijk', () => {
  const b = battleVan('square-artefact');
  let tr = d.metControleur(b, { bonus: { host: { scenario: { 'ks-plaza-turn': 3 } } } }, 'scen-a', true);
  assert.equal(tr.bonus.host.scenario['ks-artefact'], 1);
  assert.equal(tr.bonus.host.scenario['ks-plaza-turn'], 3, 'de andere posten blijven staan');
  assert.equal(tr.bonus.guest.scenario['ks-artefact'], 0);
  tr = d.metControleur(b, tr, 'scen-b', true);
  assert.equal(d.controleurVan(b, tr, true), 'scen-b');
  tr = d.metControleur(b, tr, null, true);
  assert.equal(d.controleurVan(b, tr, true), null);
  assert.equal(tr.bonus.host.scenario['ks-artefact'] + tr.bonus.guest.scenario['ks-artefact'], 0);
});

test('foutcodes: elke code een tekst, en de vraag gaat open', () => {
  for (const c of ['ARTEFACT_MELDING', 'RAIDER_MELDING', 'ONGELDIGE_RAIDER', 'ONGELDIGE_CONTROLEUR', 'GEEN_ARTEFACT', 'GEEN_RAPPORTEUR', 'AL_VERWERKT', 'GEEN_KANTEN', 'GEEN_DUEL']) {
    assert.equal(d.duelFoutCode(`${c}: iets`), c);
    assert.ok(d.duelFoutTekst(c).length > 20 && !/[\u2013\u2014]/.test(d.duelFoutTekst(c)), c);
  }
  assert.equal(d.duelFoutTekst('LEGERS_NIET_GELOCKT'), null, 'de gewone codes blijven van de gewone reporter');
  const b = battleVan('square-raider');
  const na = d.standNaFout('RAIDER_MELDING', {});
  assert.deepEqual(d.raiderRollen(b, {}, na), { 'scen-a': null, 'scen-b': null });
  assert.equal(d.raiderRollen(b, {}, { ...na, rol: { 'scen-a': true, 'scen-b': false } })['scen-a'], true);
});

test('soldij: 12 plus 2 per beurt, hoogstens 5 beurten', () => {
  assert.deepEqual([0, 1, 5, 6].map(d.raiderGoud), [12, 14, 22, 22]);
});

test('boeking: rite, artefact, goud en item; geen districtwissel', () => {
  const b = battleVan('square-raider');
  const duel = d.duelVan(b);
  const boeking = d.leesBoeking({ tafel: {
    duel: true, ritueel: 2, ritueelKant: 'bevrijden', artefactNaar: 'scen-a', controleur: 'scen-a',
    boeking: { 'scen-a': { fame: 3, goud: 18, itemKeuze: false, items: [], raider: true, beurten: 3 }, 'scen-b': { fame: 1, goud: 5, items: ['Charm'], raider: false } },
  } });
  const z = d.boekingZinnen(b, duel, boeking, 'x. The Wardens keep The Phoenix Shrine. y.');
  assert.equal(z.rite, '+2 to the rite for the Unchained');
  assert.match(z.artefact, /takes the Bound Crown/);
  assert.equal(z.district, 'The Wardens keep The Phoenix Shrine. Districts do not change hands.');
  assert.deepEqual(z.generals[0].regels, ['+3 Fame', '+18 gold (raider: 12, plus 6 for 3 turns with an objective)']);
  assert.equal(d.leesBoeking({ tafel: {} }), null);
  const draw = d.voorbeeldBoeking(b, duel, 'D', { raiders: { 'scen-a': { beurten: 0 } }, artefactControleur: null });
  assert.equal(draw.ritueelKant, 'stoppen', 'gelijkspel: de rite gaat naar de verdediger');
  assert.equal(draw.artefactNaar, 'scen-b', 'niemand controleert: de drager houdt het');
});

test('bladen: 72x48, 1500 punten, geldige posten en de juiste eerste beurt', () => {
  const vp = { 'square': 750, 'square-artefact': 950 };
  const beurt = { square: null, 'square-artefact': null, 'ad-loot-cart': 'verdediger', 'ad-special-feature': 'aanvaller', 'ad-breakthrough': 'verdediger', 'ad-strategic': null };
  for (const [id, s] of Object.entries(BLADEN)) {
    assert.deepEqual([s.tableW, s.tableH, s.fase], [72, 48, 5], id);
    assert.match(s.reden, /1500 points each/, id);
    const def = sb.parseScenarioBonus(s.scenarioBonus);
    assert.equal(def.posten.length, s.scenarioBonus.posten.length, id);
    assert.equal(cs.eersteBeurtVast(s), beurt[id], id);
    if (vp[id]) assert.equal(def.posten.reduce((n, p) => n + p.vp * (p.soort === 'per-beurt' ? p.max : 1), 0), vp[id], id);
  }
});

test('The Phoenix Gate: marker 6 inch voor de zone, 30 VP per spelerbeurt voor beide kanten', () => {
  const s = BLADEN['ad-breakthrough'];
  assert.deepEqual(s.secLayout.objectives, [{ x: 36, y: 18, n: 1 }]);
  assert.equal(s.secLayout.objectives[0].y - s.layout.zones[0].h, 6);
  const p = sb.parseScenarioBonus(s.scenarioBonus).posten.find((x) => x.id === 'gate-turn');
  assert.deepEqual([p.kant, p.soort, p.vp, p.max], ['beide', 'per-beurt', 30, 12]);
  for (const id of s.secondaries) assert.ok(cs.CAMPAGNE_OBJECTIVES[id], id);
  assert.equal(d.RAIDER_OBJECTIVE['ad-breakthrough'], 'the supplies');
  // Gewone objective control (tow.whfb.app/matched-play/strategic-locations): Core, US 10+, bij gelijke afstand US.
  for (const t of [p.uitleg, s.gameEnd, d.raiderControle('ad-breakthrough'), cs.CAMPAGNE_OBJECTIVES['phoenix-gate'].uitleg]) assert.match(t, /Core unit with Unit Strength 10.*equal distance.*higher Unit Strength/);
  assert.doesNotMatch(JSON.stringify(s), /the gate\b/i);
});

test('foto-stap van een Act 4-tafel: elke general aan zijn eigen battle', () => {
  const tafel = require(path.join(root, 'src/lib/tafel.ts'));
  const g = (id, battleId) => ({ id, naam: id, battleId });
  const info = { codes: ['EEN', 'TWEE'], kanten: { wardens: { generals: [g('w1', 21), g('w2', 20)] }, unchained: { generals: [g('u1', 20), g('u2', 21)] } } };
  assert.deepEqual(tafel.fotoBattle(info, 'w1'), { battleId: 21, code: 'TWEE' });
  assert.deepEqual(tafel.fotoBattle(info, 'u1'), { battleId: 20, code: 'EEN' });
  assert.equal(tafel.fotoBattle({ ...info, codes: ['EEN'] }, 'w1'), null);
  assert.equal(tafel.fotoBattle(info, null), null);
});
