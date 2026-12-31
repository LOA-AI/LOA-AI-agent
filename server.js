import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyse } from './public/saisie/model.js';

try { process.loadEnvFile(fileURLToPath(new URL('.env', import.meta.url))); } catch { /* pas de fichier .env */ }
const demo = process.argv.includes('--demo');
const { createSource } = await import(demo ? './src/demo.js' : './src/oddsapi.js');
const source = createSource();
const PORT = Number(process.env.PORT) || 3000;
const EVERY = Math.max(demo ? 2 : 15, Number(process.env.REFRESH_SECONDS) || (demo ? 4 : 30)) * 1000;
const PUBLIC = join(fileURLToPath(new URL('.', import.meta.url)), 'public');

let matches = new Map(); // id -> analyse complète
let prints = new Map(); // id -> empreinte des données brutes
const state = { demo, source: source.name, updatedAt: null, error: null, every: EVERY };
const clients = new Set();

const summary = ({ markets, derived, ...m }) => ({ ...m, count: markets.reduce((s, x) => s + x.outcomes.length, 0) + derived.reduce((s, x) => s + x.outcomes.length, 0) });
const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const broadcast = (s) => { for (const c of clients) c.write(s); };

/** Sens de variation de chaque cote depuis son dernier mouvement. */
function trends(next, prev) {
  if (!prev) return;
  const old = new Map(prev.markets.flatMap((m) => m.outcomes.map((o) => [`${m.id}/${o.id}`, o])));
  for (const m of next.markets) for (const o of m.outcomes) {
    const b = old.get(`${m.id}/${o.id}`);
    if (b) o.trend = o.odds > b.odds ? 1 : o.odds < b.odds ? -1 : b.trend;
  }
}

async function refresh() {
  try {
    const raw = await source.fetchAll();
    const next = new Map(), nextPrints = new Map(), changed = [];
    for (const m of raw) {
      const print = JSON.stringify(m);
      nextPrints.set(m.id, print);
      if (prints.get(m.id) === print) { next.set(m.id, matches.get(m.id)); continue; }
      trends(m, matches.get(m.id));
      const full = analyse(m);
      next.set(m.id, full);
      changed.push(summary(full));
    }
    const removed = [...matches.keys()].filter((id) => !next.has(id));
    matches = next; prints = nextPrints;
    state.updatedAt = Date.now(); state.error = null;
    broadcast(frame('update', { state, changed, removed }));
  } catch (e) {
    console.error(`[${new Date().toISOString()}]`, e.message);
    state.error = e.message;
    broadcast(frame('update', { state, changed: [], removed: [] }));
  }
  setTimeout(refresh, EVERY);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

http.createServer(async (req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return json(res, 400, { error: 'URL invalide' }); }
  if (path === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write(frame('snapshot', { state, matches: [...matches.values()].map(summary) }));
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (path === '/api/matches') return json(res, 200, { state, matches: [...matches.values()].map(summary) });
  if (path.startsWith('/api/match/')) {
    const m = matches.get(path.slice(11));
    return m ? json(res, 200, m) : json(res, 404, { error: 'Match introuvable ou terminé' });
  }
  const file = normalize(join(PUBLIC, path.endsWith('/') ? `${path}index.html` : path));
  if (!file.startsWith(PUBLIC)) return json(res, 403, { error: 'Interdit' });
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { json(res, 404, { error: 'Introuvable' }); }
}).listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Pronos Live : http://localhost:${PORT}  (source : ${source.name})`));

setInterval(() => broadcast(': ping\n\n'), 20000).unref();
refresh();
