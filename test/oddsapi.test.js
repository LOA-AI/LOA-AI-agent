import test from 'node:test';
import assert from 'node:assert/strict';
import { createSource } from '../src/oddsapi.js';
import { analyse } from '../public/saisie/model.js';

// Réponses au format documenté sur docs.odds-api.io (contenu inventé).
const T = Date.parse('2026-12-31T15:00:00Z');
const ev = (id, status, date, x = {}) => ({ id, home: 'Alpha', away: 'Bêta', date, status, sport: { name: 'Football', slug: 'football' }, league: { name: 'Ligue test', slug: 'l' }, scores: { home: 0, away: 0 }, ...x });
const books = {
  FDJ: [
    { name: 'ML', odds: [{ home: '2.10', draw: '3.40', away: '3.20' }] },
    { name: 'Totals', odds: [{ hdp: 2.5, over: '1.90', under: '1.90' }, { hdp: 3.5, over: '3.2', under: '1.3' }] },
    { name: 'Spread', odds: [{ hdp: -0.5, home: '1.95', away: '1.85' }] },
    { name: 'Double Chance', odds: [{ '1X': '1.30', 12: '1.28', X2: '1.65' }] },
    { name: 'Correct Score', odds: [{ label: '1-0', odds: '7.5' }, { label: '1-1', odds: '6.5' }] },
    { name: 'ML Promo', odds: [{ home: '9.0', promo: {} }] },
  ],
  Unibet: [{ name: 'ML', odds: [{ home: '2', draw: '3', away: '3' }] }, { name: 'Anytime Goalscorer', odds: [{ label: 'Joueur Test', hdp: 0.5, over: '2.75' }] }],
};
function fake(log, over = {}) {
  return async (url) => {
    const u = new URL(url), p = u.pathname.replace('/v3', ''); log.push(p);
    const list = [ev(1, 'pending', '2026-12-31T20:00:00Z'), ev(2, 'live', '2026-12-31T14:30:00Z')];
    const live = over.live ?? [ev(2, 'live', '2026-12-31T14:30:00Z', { scores: { home: 2, away: 1 }, clock: { minute: 30 } })];
    const body = p === '/events' ? (u.searchParams.get('sport') === 'football' ? list : []) : p === '/events/live' ? live
      : u.searchParams.get('eventIds').split(',').map((id) => ({ id: +id, bookmakers: books }));
    return { ok: !over.status, status: over.status ?? 200, json: async () => body };
  };
}
const env = { ODDS_API_KEY: 'x' };

test('convertit matchs, direct, marchés et buteurs', async () => {
  const r = await createSource({ env, fetcher: fake([]), now: () => T }).fetchAll();
  assert.equal(r.length, 2);
  const [a, b] = r.map(analyse);
  assert.equal(a.live, false); assert.equal(a.score, null);
  assert.deepEqual(b.score, { h: 2, a: 1 }); assert.equal(b.minute, 30);
  assert.equal(a.summary.pick.label, 'Alpha');
  assert.ok(a.expected && b.expected.home >= 2);
  assert.equal(a.summary.scorers[0].label, 'Joueur Test');
  assert.equal(a.markets.find((m) => m.type === 'scorer').bookmaker, 'Unibet');
  assert.equal(a.markets.filter((m) => m.type === '1x2').length, 1);
  assert.deepEqual(a.markets.find((m) => m.name === 'Handicap').outcomes.map((o) => o.label).sort(), ['Alpha (-0,5)', 'Bêta (+0,5)']);
  assert.equal(a.markets.find((m) => m.type === 'double').outcomes.length, 3);
});

test('au cycle suivant, seul le direct est rechargé ; un match terminé disparaît', async () => {
  let t = T; const log = [], over = {};
  const s = createSource({ env, fetcher: fake(log, over), now: () => t });
  await s.fetchAll(); log.length = 0; t += 30_000;
  await s.fetchAll();
  assert.deepEqual(log, ['/events/live', '/odds/multi']);
  over.live = []; t += 30_000;
  assert.deepEqual((await s.fetchAll()).map((m) => m.id), ['1']);
});

test('erreurs explicites : clé absente, clé refusée, quota', async () => {
  await assert.rejects(createSource({ env: {} }).fetchAll(), /ODDS_API_KEY/);
  await assert.rejects(createSource({ env, fetcher: fake([], { status: 401 }), now: () => T }).fetchAll(), /clé API refusée/);
  await assert.rejects(createSource({ env: { ...env, HOURLY_LIMIT: 3 }, fetcher: fake([]), now: () => T }).fetchAll(), /Quota/);
});
