// Matchs et cotes FDJ (Parions Sport) via https://docs.odds-api.io
// FDJ n'y a pas de cotes buteurs : elles viennent d'un second bookmaker, indiqué à l'écran.

const BASE = 'https://api.odds-api.io/v3';
const MIN = 60_000, HOUR = 60 * MIN;
const SPORTS = {
  football: 'Football', tennis: 'Tennis', basketball: 'Basketball', rugby: 'Rugby', handball: 'Handball',
  'ice-hockey': 'Hockey sur glace', volleyball: 'Volley-ball', 'american-football': 'Football américain',
  'mixed-martial-arts': 'MMA', 'table-tennis': 'Tennis de table',
};
const NAMES = {
  ML: 'Résultat du match', 'ML HT': 'Résultat à la mi-temps', 'ML 2H': 'Résultat de la 2e mi-temps', '3-Way Result': 'Résultat (nul possible)',
  'Draw No Bet': 'Remboursé si nul', 'Double Chance': 'Double chance', Spread: 'Handicap', 'European Handicap': 'Handicap (3 issues)',
  Totals: 'Total', 'Totals HT': 'Total à la mi-temps', 'Totals (Games)': 'Total de jeux', 'Spread (Games)': 'Handicap de jeux',
  'Team Total Home': 'Total domicile', 'Team Total Away': 'Total extérieur', 'Both Teams To Score': 'Les deux équipes marquent',
  'Correct Score': 'Score exact', 'Half Time / Full Time': 'Mi-temps / fin de match', 'Odd/Even': 'Total pair / impair',
  'First Team To Score': 'Première équipe à marquer', 'Anytime Goalscorer': 'Buteur', 'First Goalscorer': 'Premier buteur', 'Last Goalscorer': 'Dernier buteur',
};
const SCORERS = ['Anytime Goalscorer', 'First Goalscorer', 'Last Goalscorer'];
const EXCLUSIVE_LABELS = ['Correct Score', 'Half Time / Full Time'];
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 1 ? n : NaN; };
const fr = (n) => String(n).replace('.', ',');
const signed = (n) => (n > 0 ? '+' : '') + fr(n === 0 ? 0 : n);

export function convertMarket(raw, ev, bookmaker = null) {
  if (raw.name === 'ML Promo') return []; // promotion partielle : fausserait le calcul
  const football = ev.sport.slug === 'football';
  const name = NAMES[raw.name] ?? raw.name;
  const meta = { period: 'match', bookmaker, ...(SCORERS.includes(raw.name) && { group: 'scorer' }) };
  const out = [], labelled = new Map();
  for (const row of raw.odds ?? []) {
    const line = row.hdp ?? null;
    if (row.label != null) {
      const price = num(row.odds ?? row.over ?? row.yes ?? row.home);
      if (!price) continue;
      // Un tableau de joueurs n'a pas de ligne ; les autres sont regroupés par ligne.
      const k = SCORERS.includes(raw.name) ? '' : line ?? '';
      if (!labelled.has(k)) labelled.set(k, new Map());
      labelled.get(k).set(row.label, { id: row.label, key: row.label, label: row.label, odds: price });
      continue;
    }
    const id = `${raw.name}|${line ?? ''}`;
    const push = (type, defs, title = name, l = line) => {
      const outcomes = defs.map(([key, label]) => ({ id: key, key, label, odds: num(row[key]) })).filter((o) => o.odds);
      if (outcomes.length) out.push({ ...meta, id, name: title, type: outcomes.length === defs.length ? type : 'multi', line: l, outcomes });
    };
    const basis = row.basis ?? raw.basis;
    if (raw.name === 'Double Chance') {
      const o = [['1X', `${ev.home} ou nul`, row['1X'] ?? row.home], ['12', `${ev.home} ou ${ev.away}`, row['12'] ?? row.draw], ['X2', `${ev.away} ou nul`, row.X2 ?? row.away]]
        .map(([key, label, p]) => ({ id: key, key, label, odds: num(p) })).filter((x) => x.odds);
      if (o.length) out.push({ ...meta, id, name, type: 'double', line, outcomes: o });
    } else if ('over' in row || 'under' in row) {
      const defs = [['over', `Plus de ${fr(line)}`], ['under', `Moins de ${fr(line)}`]];
      if ('exactly' in row) defs.push(['exactly', `Exactement ${fr(line)}`]);
      push(['Totals', 'Goals Over/Under'].includes(raw.name) ? 'total' : 'other', defs, football && raw.name === 'Totals' ? 'Nombre de buts' : name);
    } else if ('yes' in row || 'no' in row) {
      push(raw.name === 'Both Teams To Score' ? 'btts' : 'other', [['yes', 'Oui'], ['no', 'Non']]);
    } else if ('odd' in row || 'even' in row) {
      push('other', [['even', 'Pair'], ['odd', 'Impair']]);
    } else if ('home' in row || 'away' in row) {
      const h = line == null || raw.name === 'Corners Race' ? '' : ` (${signed(line)})`;
      const a = h && ` (${signed(-line)})`;
      const defs = [['home', ev.home + h], ...('draw' in row ? [['draw', h ? `Nul${h}` : 'Match nul']] : []), ['away', ev.away + a]];
      const none = 'none' in row ? 'none' : 'neither' in row ? 'neither' : null;
      if (none) defs.push([none, 'Aucune']);
      const race = /To Score|Race/.test(raw.name) && !none; // issue « aucune » non cotée : liste incomplète
      push(raw.name === 'ML' ? ('draw' in row ? '1x2' : 'winner') : race ? 'multi' : 'other', defs,
        basis === 'rest_of_match' ? `${name} (reste du match)` : name);
    }
  }
  for (const [k, map] of labelled) out.push({
    ...meta, id: `${raw.name}|${k}`, name: k === '' ? name : `${name} ${fr(k)}`, line: k === '' ? null : k,
    type: raw.name === 'Anytime Goalscorer' ? 'scorer' : EXCLUSIVE_LABELS.includes(raw.name) ? 'other' : 'multi', outcomes: [...map.values()],
  });
  // Le moteur attend les clés 1/N/2 pour le résultat.
  for (const m of out) if (m.type === '1x2') for (const o of m.outcomes) o.key = { home: '1', draw: 'N', away: '2' }[o.key];
  return out;
}

export function convertEvent(ev, books, main, scorerBook) {
  const markets = (books[main] ?? []).flatMap((m) => convertMarket(m, ev));
  if (!markets.length) return null;
  if (!markets.some((m) => m.type === 'scorer') && scorerBook !== main)
    markets.push(...(books[scorerBook] ?? []).filter((m) => SCORERS.includes(m.name)).flatMap((m) => convertMarket(m, ev, scorerBook)));
  const live = ev.status === 'live', s = ev.scores;
  // Prolongations : le score affiché ne correspond plus au pari « temps réglementaire ».
  const extra = s?.periods && ('ot' in s.periods || 'ap' in s.periods);
  const score = live && !extra && Number.isFinite(s?.home) && Number.isFinite(s?.away) ? { h: s.home, a: s.away } : null;
  return {
    id: String(ev.id), sport: SPORTS[ev.sport.slug] ?? ev.sport.name, competition: ev.league?.name ?? '', home: ev.home, away: ev.away,
    start: Date.parse(ev.date), live, minute: live ? ev.clock?.minute ?? null : null, score, markets,
  };
}

export function createSource({ env = process.env, fetcher = fetch, now = Date.now } = {}) {
  const key = env.ODDS_API_KEY, main = env.BOOKMAKER || 'FDJ', scorerBook = env.SCORER_BOOKMAKER || 'Unibet';
  const limit = Number(env.HOURLY_LIMIT) || 4500, days = Number(env.DAYS_AHEAD) || 7, perCycle = 40;
  const events = new Map(), odds = new Map(); // odds : id -> { at, books }
  let calls = [], listedAt = -Infinity;

  const room = () => { calls = calls.filter((t) => t > now() - HOUR); return limit - calls.length; };
  async function get(path, params = {}) {
    if (room() <= 0) throw new Error('Quota horaire de requêtes atteint, reprise automatique dès que possible.');
    calls.push(now());
    const url = `${BASE}${path}?${new URLSearchParams({ ...params, apiKey: key })}`;
    let r;
    try { r = await fetcher(url, { signal: AbortSignal.timeout(15_000) }); } catch { throw new Error('Odds-API.io est injoignable.'); }
    if (r.ok) return r.json();
    const why = { 401: 'clé API refusée', 403: `accès refusé (bookmakers ${main} et ${scorerBook} à sélectionner dans votre compte ?)`, 429: 'trop de requêtes' }[r.status];
    throw new Error(`Odds-API.io : ${why ?? `erreur ${r.status}`}.`);
  }

  async function listEvents() {
    const to = new Date(now() + days * 24 * HOUR).toISOString();
    const lists = await Promise.all(Object.keys(SPORTS).map((sport) => get('/events', { sport, status: 'pending,live', bookmaker: main, to })));
    const seen = new Set();
    for (const e of lists.flat()) if (!e.replacedBy) { events.set(e.id, e); seen.add(e.id); }
    for (const id of events.keys()) if (!seen.has(id)) { events.delete(id); odds.delete(id); }
    listedAt = now();
  }

  /** Direct à chaque cycle, puis matchs proches, puis lointains. */
  function due() {
    const t = now();
    return [...events.values()].map((e) => {
      const live = e.status === 'live', left = Date.parse(e.date) - t;
      const every = live ? 0 : left < 2 * HOUR ? 2 * MIN : left < 24 * HOUR ? 10 * MIN : HOUR;
      const at = odds.get(e.id)?.at;
      return { e, live, left, ready: at === undefined || t - at >= every };
    }).filter((x) => x.ready).sort((a, b) => b.live - a.live || a.left - b.left).map((x) => x.e.id);
  }

  return {
    name: `${main} via Odds-API.io`,
    async fetchAll() {
      if (!key) throw new Error('clé ODDS_API_KEY absente. Ajoutez-la dans le fichier .env (voir README).');
      if (now() - listedAt > 10 * MIN) await listEvents();
      const live = new Map((await get('/events/live')).map((e) => [e.id, e]));
      for (const [id, e] of events) {
        if (live.has(id)) events.set(id, live.get(id));
        else if (e.status === 'live' || Date.parse(e.date) < now() - 15 * MIN) { events.delete(id); odds.delete(id); }
      }
      const ids = due(), batches = [];
      for (let i = 0; i < ids.length && batches.length < Math.min(perCycle, room()); i += 10) batches.push(ids.slice(i, i + 10));
      const bookmakers = [...new Set([main, scorerBook])].join(',');
      for (let i = 0; i < batches.length; i += 5) {
        await Promise.all(batches.slice(i, i + 5).map(async (b) => {
          const rows = await get('/odds/multi', { eventIds: b.join(','), bookmakers });
          const got = new Map(rows.map((r) => [r.id, r.bookmakers ?? {}]));
          for (const id of b) odds.set(id, { at: now(), books: got.get(id) ?? {} });
        }));
      }
      return [...events.values()].map((e) => odds.has(e.id) && convertEvent(e, odds.get(e.id).books, main, scorerBook)).filter(Boolean);
    },
  };
}
