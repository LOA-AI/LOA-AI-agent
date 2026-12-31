// Moteur de pronostics.
// 1. Chaque marché : cotes -> probabilités, marge du bookmaker retirée.
// 2. Football : on cherche les buts attendus (Poisson + correction Dixon-Coles) qui
//    reproduisent le mieux les cotes, puis on en déduit tous les autres résultats.

const RHO = -0.06; // légère sur-représentation des 0-0 / 1-1
const MAX = 10; // buts supplémentaires max par équipe
const HALF_SHARE = 0.45; // part des buts marqués en 1re mi-temps

const FACT = [1];
for (let i = 1; i <= MAX; i++) FACT[i] = FACT[i - 1] * i;
const pois = (k, l) => (Math.exp(-l) * l ** k) / FACT[k];
const valid = (o) => Number.isFinite(o) && o > 1;

/** Retire la marge (méthode « puissance ») ; les probabilités somment à `target`. */
export function devig(odds, target = 1) {
  const raw = odds.map((o) => (valid(o) ? 1 / o : 0));
  const sum = raw.reduce((a, b) => a + b, 0);
  if (!sum) return raw;
  if (sum <= target) return raw.map((p) => (p * target) / sum);
  let lo = 1, hi = 20;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2;
    if (raw.reduce((a, p) => a + (p ? p ** k : 0), 0) > target) lo = k; else hi = k;
  }
  return raw.map((p) => (p ? p ** hi : 0));
}

/** Matrice des scores FINAUX : lh/la = buts restant à marquer, base = score actuel. */
export function scoreGrid(lh, la, base = { h: 0, a: 0 }) {
  const cells = [];
  let total = 0;
  const fresh = !base.h && !base.a;
  for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) {
    let p = pois(i, lh) * pois(j, la);
    if (fresh) {
      if (!i && !j) p *= 1 - lh * la * RHO;
      else if (!i && j === 1) p *= 1 + lh * RHO;
      else if (i === 1 && !j) p *= 1 + la * RHO;
      else if (i === 1 && j === 1) p *= 1 - RHO;
    }
    p = Math.max(p, 0);
    total += p;
    cells.push({ h: base.h + i, a: base.a + j, p });
  }
  for (const c of cells) c.p /= total;
  return cells;
}
const P = (grid, f) => grid.reduce((s, c) => (f(c) ? s + c.p : s), 0);

/** Contraintes tirées des marchés plein temps connus. */
function constraints(markets) {
  const out = [];
  for (const m of markets) {
    if (m.period !== 'match') continue;
    const by = Object.fromEntries(m.outcomes.map((o) => [o.key, o]));
    const add = (keys, tests, w) => {
      if (!keys.every((k) => valid(by[k]?.odds))) return;
      devig(keys.map((k) => by[k].odds)).forEach((p, i) => out.push({ p, w, test: tests[i] }));
    };
    if (m.type === '1x2') add(['1', 'N', '2'], [(c) => c.h > c.a, (c) => c.h === c.a, (c) => c.h < c.a], 3);
    if (m.type === 'total' && m.line % 1 === 0.5) add(['over', 'under'], [(c) => c.h + c.a > m.line, (c) => c.h + c.a < m.line], 1.5);
    if (m.type === 'btts') add(['yes', 'no'], [(c) => c.h > 0 && c.a > 0, (c) => !(c.h > 0 && c.a > 0)], 1);
  }
  return out;
}

export function fitGoals(markets, base) {
  const cs = constraints(markets);
  if (cs.length < 3) return null; // pas de 1N2 exploitable
  const cost = (x, y) => {
    const g = scoreGrid(Math.exp(x), Math.exp(y), base);
    return cs.reduce((s, c) => s + c.w * (P(g, c.test) - c.p) ** 2, 0);
  };
  let best = [0.3, 0.1], bc = cost(...best);
  for (let step = 0.8; step > 0.002; ) {
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const c = [best[0] + dx * step, best[1] + dy * step];
      if (c.some((v) => v < -6 || v > 1.8)) continue;
      const v = cost(...c);
      if (v < bc - 1e-12) { best = c; bc = v; moved = true; }
    }
    if (!moved) step /= 2;
  }
  const weight = cs.reduce((s, c) => s + c.w, 0);
  return { lh: Math.exp(best[0]), la: Math.exp(best[1]), error: Math.sqrt(bc / weight) };
}

/** Toutes les issues déduites du modèle de buts. */
export function derive(fit, home, away, base = { h: 0, a: 0 }, live = false) {
  const g = scoreGrid(fit.lh, fit.la, base);
  const h = P(g, (c) => c.h > c.a), a = P(g, (c) => c.h < c.a), n = 1 - h - a;
  const G = [];
  const add = (name, rows) => G.push({ name, outcomes: rows.map(([label, p]) => ({ label, p })) });
  add('Résultat', [[home, h], ['Match nul', n], [away, a]]);
  add('Double chance', [[`${home} ou nul`, h + n], [`${home} ou ${away}`, h + a], [`${away} ou nul`, a + n]]);
  add('Remboursé si nul', [[home, h / (h + a)], [away, a / (h + a)]]);
  const bt = P(g, (c) => c.h > 0 && c.a > 0);
  add('Les deux équipes marquent', [['Oui', bt], ['Non', 1 - bt]]);
  const lines = (min, count) => Array.from({ length: count }, (_, i) => min + i + 0.5);
  const fr = (l) => String(l).replace('.', ',');
  const totals = (name, f, min, count) => add(name, lines(min, count).flatMap((l) => {
    const p = P(g, (c) => f(c) > l);
    return [[`Plus de ${fr(l)}`, p], [`Moins de ${fr(l)}`, 1 - p]];
  }));
  totals('Nombre de buts', (c) => c.h + c.a, base.h + base.a, 6);
  totals(`Buts de ${home}`, (c) => c.h, base.h, 4);
  totals(`Buts de ${away}`, (c) => c.a, base.a, 4);
  add('Score exact', [...g].sort((x, y) => y.p - x.p).slice(0, 12).map((c) => [`${c.h} - ${c.a}`, c.p]));
  add('Écart', [
    [`${home} par 3 et plus`, P(g, (c) => c.h - c.a >= 3)], [`${home} par 2`, P(g, (c) => c.h - c.a === 2)],
    [`${home} par 1`, P(g, (c) => c.h - c.a === 1)], ['Match nul', n],
    [`${away} par 1`, P(g, (c) => c.a - c.h === 1)], [`${away} par 2`, P(g, (c) => c.a - c.h === 2)],
    [`${away} par 3 et plus`, P(g, (c) => c.a - c.h >= 3)],
  ]);
  const hz = P(g, (c) => c.a === 0), az = P(g, (c) => c.h === 0);
  add('Sans encaisser de but', [[home, hz], [away, az]]);
  const even = P(g, (c) => (c.h + c.a) % 2 === 0);
  add('Total pair / impair', [['Pair', even], ['Impair', 1 - even]]);
  const l = fit.lh + fit.la, some = 1 - Math.exp(-l);
  add(live ? 'Prochain but' : 'Premier but', [[home, (some * fit.lh) / l], ['Aucun but', 1 - some], [away, (some * fit.la) / l]]);
  if (!live) {
    const h1 = scoreGrid(fit.lh * HALF_SHARE, fit.la * HALF_SHARE);
    const h2 = scoreGrid(fit.lh * (1 - HALF_SHARE), fit.la * (1 - HALF_SHARE));
    const sign = (d) => (d > 0 ? 0 : d < 0 ? 2 : 1);
    const first = [0, 0, 0], htft = Array(9).fill(0);
    for (const x of h1) {
      const s = sign(x.h - x.a);
      first[s] += x.p;
      for (const y of h2) htft[s * 3 + sign(x.h + y.h - x.a - y.a)] += x.p * y.p;
    }
    const names = [home, 'Nul', away];
    add('Résultat à la mi-temps', first.map((p, i) => [names[i], p]));
    add('Mi-temps / fin de match', htft.map((p, i) => [`${names[Math.floor(i / 3)]} / ${names[i % 3]}`, p]));
  }
  return G;
}

/** Marché « buteur » : issues non exclusives, recalées sur les buts attendus. */
function scorerProbs(outcomes, goals) {
  const base = outcomes.map((o) => (valid(o.odds) ? (1 / o.odds) / 1.12 : 0));
  if (!goals) return base;
  const rate = base.reduce((s, p) => s - Math.log(1 - p), 0);
  const k = rate > goals ? goals / rate : 1; // on ne fait que réduire : la liste peut être partielle
  return base.map((p) => 1 - Math.exp(k * Math.log(1 - p)));
}

export function analyse(match) {
  const football = match.sport === 'Football';
  // En direct sans score connu, déduire un score serait faux : on s'en tient aux marchés.
  const usable = football && (!match.live || match.score);
  const base = match.live && match.score ? match.score : { h: 0, a: 0 };
  const fit = usable ? fitGoals(match.markets, base) : null;
  const goals = fit ? fit.lh + fit.la : null;

  const markets = match.markets.map((m) => {
    const odds = m.outcomes.map((o) => o.odds);
    let ps;
    if (m.type === 'scorer') ps = scorerProbs(m.outcomes, goals);
    else if (m.type === 'multi') ps = odds.map((o) => (valid(o) ? 1 / o / 1.1 : 0));
    else if (m.type === 'double') ps = odds.length === 3 ? devig(odds, 2) : odds.map((o) => (valid(o) ? 1 / o / 1.06 : 0));
    else ps = devig(odds);
    const outcomes = m.outcomes.map((o, i) => ({ ...o, p: ps[i] })).filter((o) => valid(o.odds));
    if (m.type !== 'total' && m.type !== '1x2') outcomes.sort((x, y) => y.p - x.p);
    const book = odds.reduce((s, o) => s + (valid(o) ? 1 / o : 0), 0);
    const exclusive = !['scorer', 'multi', 'double'].includes(m.type);
    return { ...m, outcomes, margin: exclusive && book > 1 ? book - 1 : null };
  }).filter((m) => m.outcomes.length);

  const derived = fit ? derive(fit, match.home, match.away, base, match.live) : [];
  const main = markets.find((m) => (m.type === '1x2' || m.type === 'winner') && m.period === 'match')
    ?? markets.find((m) => m.margin !== null) ?? null;
  const pick = main && main.outcomes.reduce((x, y) => (y.p > x.p ? y : x));
  const scorers = markets.find((m) => m.type === 'scorer')?.outcomes.slice(0, 3) ?? [];
  const exact = derived.find((d) => d.name === 'Score exact')?.outcomes[0] ?? null;
  return {
    ...match, markets, derived,
    expected: fit && { home: base.h + fit.lh, away: base.a + fit.la, error: fit.error },
    summary: {
      main: main && { name: main.name, outcomes: main.outcomes },
      pick: pick && { label: pick.label, p: pick.p, odds: pick.odds },
      scorers, exact,
    },
  };
}
