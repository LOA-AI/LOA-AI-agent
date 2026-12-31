import test from 'node:test';
import assert from 'node:assert/strict';
import { devig, scoreGrid, fitGoals, analyse } from '../public/saisie/model.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);
const mk = (type, keys, odds, line) => ({ id: type + (line ?? ''), name: type, type, line, period: 'match', outcomes: keys.map((key, i) => ({ key, label: key, odds: odds[i] })) });
const pr = (g, f) => sum(g.filter(f).map((c) => c.p));

test('devig somme à 1 et garde l’ordre', () => {
  const p = devig([1.5, 4, 6]);
  near(sum(p), 1, 1e-6);
  assert.ok(p[0] > p[1] && p[1] > p[2]);
  near(sum(devig([1.2, 1.3, 1.8], 2)), 2, 1e-6);
});

function marketsFor(lh, la, base) {
  const g = scoreGrid(lh, la, base), m = 1.06;
  const o = (f) => 1 / (pr(g, f) * m);
  const line = (base?.h ?? 0) + (base?.a ?? 0) + 2.5;
  return [
    mk('1x2', ['1', 'N', '2'], [o((c) => c.h > c.a), o((c) => c.h === c.a), o((c) => c.h < c.a)]),
    mk('total', ['over', 'under'], [o((c) => c.h + c.a > line), o((c) => c.h + c.a < line)], line),
  ];
}

test('retrouve les buts attendus à partir des cotes', () => {
  const f = fitGoals(marketsFor(1.8, 0.9));
  near(f.lh, 1.8, 0.1); near(f.la, 0.9, 0.1);
});

test('en direct, tient compte du score', () => {
  const base = { h: 1, a: 1 };
  const f = fitGoals(marketsFor(0.7, 0.6, base), base);
  near(f.lh, 0.7, 0.1);
  const r = analyse({ sport: 'Football', live: true, score: base, home: 'A', away: 'B', markets: marketsFor(0.7, 0.6, base) });
  assert.equal(r.summary.exact.label, '1 - 1');
});

test('issues déduites cohérentes', () => {
  const r = analyse({ sport: 'Football', live: false, home: 'A', away: 'B', markets: marketsFor(1.5, 1.2) });
  for (const n of ['Résultat', 'Écart', 'Premier but', 'Résultat à la mi-temps', 'Mi-temps / fin de match'])
    near(sum(r.derived.find((d) => d.name === n).outcomes.map((o) => o.p)), 1, 1e-6);
});

test('direct sans score : aucune déduction inventée', () => {
  const r = analyse({ sport: 'Football', live: true, score: null, home: 'A', away: 'B', markets: marketsFor(1.5, 1.2) });
  assert.equal(r.derived.length, 0);
  assert.ok(r.summary.pick);
});

test('buteurs : plafonnés par les buts attendus', () => {
  const s = mk('scorer', [...'abcdefghijklmnop'], Array(16).fill(2));
  const r = analyse({ sport: 'Football', live: false, home: 'A', away: 'B', markets: [...marketsFor(1.5, 1.2), s] });
  const o = r.markets.find((m) => m.type === 'scorer').outcomes;
  assert.ok(sum(o.map((x) => -Math.log(1 - x.p))) <= r.expected.home + r.expected.away + 1e-6);
});
