const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (p) => (p > 0 && p < 0.01 ? '< 1\u00a0%' : p > 0.99 && p < 1 ? '> 99\u00a0%' : `${Math.round(p * 100)}\u00a0%`);
const odd = (o) => o.toFixed(2).replace('.', ',');
const time = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const matches = new Map();
const expanded = new Set();
let state = {}, open = null, full = null, limit = 80, ready = false;

const isScorer = (x) => x.type === 'scorer' || x.group === 'scorer';
const title = (m) => (m.away ? `${m.home} – ${m.away}` : m.home);
const clock = (m) => (m.live
  ? `<span class="live num">Direct${m.minute != null ? ` ${esc(m.minute)}′` : ''}${m.score ? ` · ${m.score.h}-${m.score.a}` : ''}</span>`
  : m.start ? time.format(m.start) : '');

function visible() {
  const q = $('q').value.trim().toLowerCase(), s = $('sport').value, w = $('when').value, now = Date.now();
  const r = [...matches.values()].filter((m) => (!s || m.sport === s)
    && (!q || `${title(m)} ${m.competition}`.toLowerCase().includes(q))
    && (!w || (w === 'live' ? m.live : w === 'today' ? new Date(m.start).toDateString() === new Date().toDateString() : m.live || (m.start > now && m.start < now + 864e5))));
  const byTime = (a, b) => b.live - a.live || a.start - b.start || a.competition.localeCompare(b.competition);
  return r.sort($('sort').value === 'conf' ? (a, b) => (b.summary.pick?.p ?? 0) - (a.summary.pick?.p ?? 0) : byTime);
}

function renderList() {
  const all = visible();
  let comp = null, html = '';
  for (const m of all.slice(0, limit)) {
    const c = `${m.sport} · ${m.competition}`;
    if (c !== comp) { html += `<h2 class="comp">${esc(c)}</h2>`; comp = c; }
    const p = m.summary.pick, s = m.summary.scorers[0], x = m.summary.exact;
    html += `<button class="match" data-id="${esc(m.id)}" aria-pressed="${m.id === open}"><span class="row"><span class="teams">${esc(title(m))}</span><span class="meta">${clock(m)}</span></span>${p
      ? `<div class="pick"><b>${esc(p.label)}</b> <span class="num">${pct(p.p)} · cote ${odd(p.odds)}</span></div>` : ''}${x || s
      ? `<div class="meta" style="white-space:normal">${[x && `Score probable ${esc(x.label)}`, s && `Buteur : ${esc(s.label)} (${pct(s.p)})`].filter(Boolean).join(' · ')}</div>` : ''}</button>`;
  }
  if (all.length > limit) html += `<button id="moreMatches">Afficher plus de matchs (${all.length - limit})</button>`;
  const focus = document.activeElement?.dataset?.id;
  $('list').innerHTML = html || `<p class="empty">${!ready || !state.updatedAt ? (state.error ? 'Aucun match : la source ne répond pas.' : 'Chargement des matchs…') : 'Aucun match ne correspond à ces filtres.'}</p>`;
  if (focus) $('list').querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

function market(m, key) {
  const n = expanded.has(key) ? Infinity : 8;
  const rows = m.outcomes.slice(0, n).map((o) => `<div class="out" style="--w:${(o.p * 100).toFixed(1)}%"><span>${esc(o.label)}</span><span class="num">${pct(o.p)}</span><span class="odd num" title="${o.odds ? 'Cote proposée' : 'Cote équitable, sans marge'}">${o.odds
    ? `${o.trend > 0 ? '↑ ' : o.trend < 0 ? '↓ ' : ''}${odd(o.odds)}` : o.p > 0.005 ? odd(1 / o.p) : '–'}</span></div>`).join('');
  return `<div class="market"><h4>${esc(m.name)}${m.line != null && !m.outcomes.some((o) => /\d/.test(o.label)) ? ` ${esc(m.line)}` : ''}${m.bookmaker ? ` <small>cotes ${esc(m.bookmaker)}</small>` : ''}${m.margin ? ` <small>marge ${(m.margin * 100).toFixed(1).replace('.', ',')} %</small>` : ''}</h4>${rows}${m.outcomes.length > n ? `<button class="more" data-key="${esc(key)}">Voir les ${m.outcomes.length} issues</button>` : ''}</div>`;
}

function renderDetail() {
  const m = full;
  if (!m) return;
  const s = m.summary, scorers = m.markets.filter(isScorer), rest = m.markets.filter((x) => !isScorer(x));
  const facts = [
    s.pick && ['Pronostic', `${s.pick.label}, ${pct(s.pick.p)}`],
    s.exact && ['Score le plus probable', `${s.exact.label}, ${pct(s.exact.p)}`],
    m.expected && ['Buts attendus au final', `${m.expected.home.toFixed(1)} – ${m.expected.away.toFixed(1)}`.replaceAll('.', ',')],
    s.scorers[0] && ['Buteur le plus probable', `${s.scorers[0].label}, ${pct(s.scorers[0].p)}`],
  ].filter(Boolean);
  const block = (h, note, list, k) => (list.length ? `<h3>${h}</h3><p class="note">${note}</p><div class="grid">${list.map((x, i) => market(x, `${k}${x.id ?? i}`)).join('')}</div>` : '');
  $('detail').innerHTML = `<button id="back">Retour aux matchs</button><h2>${esc(title(m))}</h2><div class="meta">${esc(m.sport)} · ${esc(m.competition)} · ${clock(m)}</div>
  <dl class="facts">${facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
  ${block('Buteurs', scorers[0]?.bookmaker ? `Les cotes buteurs de Parions Sport ne sont pas accessibles : celles-ci viennent de ${esc(scorers[0].bookmaker)} et peuvent différer.` : 'Probabilité estimée et cote proposée.', scorers, 's')}
  ${m.sport === 'Football' && !scorers.length ? '<h3>Buteurs</h3><p class="note">Aucune cote buteur disponible pour ce match à cet instant.</p>' : ''}
  ${block('Paris proposés', 'Probabilité estimée et cote proposée.', rest, 'm')}
  ${block('Autres possibilités calculées', 'Déduites des buts attendus. À droite, la cote équitable (sans marge) : ce ne sont pas des paris proposés.', m.derived, 'd')}`;
}

async function load(id) {
  try {
    const r = await fetch(`/api/match/${encodeURIComponent(id)}`);
    if (id !== open) return;
    if (!r.ok) throw 0;
    full = await r.json();
    if (id === open) renderDetail();
  } catch {
    if (id === open) $('detail').innerHTML = '<button id="back">Retour aux matchs</button><p class="empty">Ce match n’est plus disponible.</p>';
  }
}

function renderState() {
  const at = state.updatedAt && new Date(state.updatedAt).toLocaleTimeString('fr-FR');
  $('status').textContent = at ? `${matches.size} matchs · mis à jour à ${at}` : state.error ? 'Source indisponible' : 'Chargement…';
  const msg = [state.demo && 'Mode démonstration : équipes, joueurs, scores et cotes sont fictifs.', state.error && `Mise à jour impossible : ${state.error}${at ? ` Données affichées : celles de ${at}.` : ''}`].filter(Boolean).join(' ');
  $('banner').hidden = !msg; $('banner').textContent = msg;
  const sports = [...new Set([...matches.values()].map((m) => m.sport))].sort(), cur = $('sport').value;
  $('sport').innerHTML = '<option value="">Tous les sports</option>' + sports.map((s) => `<option${s === cur ? ' selected' : ''}>${esc(s)}</option>`).join('');
}

const es = new EventSource('/api/stream');
es.addEventListener('snapshot', (e) => {
  const d = JSON.parse(e.data); ready = true; state = d.state; matches.clear();
  d.matches.forEach((m) => matches.set(m.id, m)); renderState(); renderList(); if (open) load(open);
});
es.addEventListener('update', (e) => {
  const d = JSON.parse(e.data); state = d.state;
  d.changed.forEach((m) => matches.set(m.id, m)); d.removed.forEach((id) => matches.delete(id));
  renderState(); renderList();
  if (open && (d.removed.includes(open) || d.changed.some((m) => m.id === open))) load(open);
});
es.onerror = () => { $('status').textContent = 'Connexion perdue, nouvelle tentative…'; };

$('list').onclick = (e) => {
  if (e.target.id === 'moreMatches') { limit += 80; return renderList(); }
  const b = e.target.closest('.match'); if (!b) return;
  open = b.dataset.id; full = null; expanded.clear();
  $('detail').innerHTML = '<p class="empty">Chargement…</p>';
  document.body.classList.add('open'); renderList(); load(open); scrollTo(0, 0);
};
$('detail').onclick = (e) => {
  if (e.target.id === 'back') { document.body.classList.remove('open'); open = null; renderList(); }
  if (e.target.dataset.key) { expanded.add(e.target.dataset.key); renderDetail(); }
};
for (const id of ['q', 'sport', 'when', 'sort']) $(id).addEventListener('input', () => { limit = 80; renderList(); });
