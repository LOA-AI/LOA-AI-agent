import { analyse, scoreGrid } from './model.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FIELDS = ['home', 'away', 'sport', 'o1', 'oN', 'o2', 'line', 'ov', 'un', 'by', 'bn', 'sc', 'live', 'gh', 'ga'];
const KEY = 'pronos-cotes-v1';
const blank = () => ({ sport: 'Football', line: '2,5' });
const example = { ...blank(), home: 'Port-Azur', away: 'Valmont', o1: '1,85', oN: '3,50', o2: '4,20', ov: '1,80', un: '1,95', by: '1,75', bn: '1,95', sc: 'Avant-centre A 2,40\nAilier A 3,20\nAvant-centre B 3,60' };
const num = (s) => { const n = Number(String(s ?? '').trim().replace(',', '.')); return n > 1 ? n : NaN; };
const pct = (p) => (p > 0 && p < 0.01 ? '< 1\u00a0%' : p > 0.99 && p < 1 ? '> 99\u00a0%' : `${Math.round(p * 100)}\u00a0%`);
const dec = (n) => (n >= 100 ? Math.round(n) : n.toFixed(2).replace('.', ','));
const goals = (s) => Math.min(30, Math.max(0, parseInt(s, 10) || 0));
let state = { list: [example], i: 0 }, removed = null;

export function parseScorers(text) {
  return String(text ?? '').split('\n').map((l) => l.trim().match(/^(.+?)[\s:;–-]+(\d+(?:[.,]\d+)?)$/)).filter((m) => m && num(m[2]))
    .map((m, i) => ({ id: String(i), key: String(i), label: m[1], odds: num(m[2]) }));
}

function toMatch(m) {
  const home = m.home?.trim() || 'Domicile', away = m.away?.trim() || 'Extérieur', markets = [], bad = [];
  const add = (name, type, rows, line) => {
    const outcomes = rows.map(([key, label, v]) => ({ id: key, key, label, odds: num(v) }));
    if (outcomes.some((o) => !o.odds)) return;
    const sum = outcomes.reduce((s, o) => s + 1 / o.odds, 0);
    if (sum < 0.98 || sum > 1.3) bad.push(name);
    markets.push({ id: name, name, type, line, period: 'match', outcomes });
  };
  const draw = String(m.oN ?? '').trim();
  if (draw) add('Résultat', '1x2', [['1', home, m.o1], ['N', 'Match nul', m.oN], ['2', away, m.o2]]);
  else add('Résultat', 'winner', [['1', home, m.o1], ['2', away, m.o2]]);
  if (m.sport === 'Football') {
    add('Nombre de buts', 'total', [['over', `Plus de ${m.line}`, m.ov], ['under', `Moins de ${m.line}`, m.un]], num(m.line) || 0.5);
    add('Les deux équipes marquent', 'btts', [['yes', 'Oui', m.by], ['no', 'Non', m.bn]]);
    const outcomes = parseScorers(m.sc);
    if (outcomes.length) markets.push({ id: 'sc', name: 'Buteurs', type: 'scorer', period: 'match', outcomes });
  }
  return { bad, home, away, sport: m.sport, live: !!m.live, score: m.live ? { h: goals(m.gh), a: goals(m.ga) } : null, markets };
}

function block(name, outcomes) {
  return `<div><h3>${esc(name)}</h3>${outcomes.map((o) => `<div class="r" style="--w:${(o.p * 100).toFixed(1)}%"><span>${esc(o.label)}</span><span>${pct(o.p)}</span><span>${o.p > 0.005 ? dec(1 / o.p) : '–'}</span></div>`).join('')}</div>`;
}

function render() {
  const m = state.list[state.i], input = toMatch(m), r = analyse(input);
  $('tabs').innerHTML = state.list.map((x, i) => `<button data-i="${i}" aria-pressed="${i === state.i}">${esc(x.home || 'Domicile')} – ${esc(x.away || 'Extérieur')}</button>`).join('');
  $('del').textContent = removed ? 'Annuler la suppression' : 'Supprimer';
  $('foot').hidden = m.sport !== 'Football'; $('score').hidden = !m.live;
  const result = r.markets.find((x) => x.name === 'Résultat'), p = result && r.summary.pick;
  $('verdict').textContent = !p ? 'Saisissez les cotes 1, N et 2' : p.label === 'Match nul' ? `Match nul, ${pct(p.p)}` : `${p.label} gagne, ${pct(p.p)}`;
  const s = r.summary.scorers[0], x = r.expected;
  $('facts').innerHTML = [r.summary.exact && ['Score le plus probable', r.summary.exact.label], x && ['Buts attendus', `${x.home.toFixed(1)} – ${x.away.toFixed(1)}`.replaceAll('.', ',')], s && ['Buteur n° 1', `${s.label}, ${pct(s.p)}`], result?.margin && ['Marge du bookmaker', `${(result.margin * 100).toFixed(1).replace('.', ',')} %`]]
    .filter(Boolean).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('');
  $('gridbox').hidden = !x;
  if (x) {
    const b = input.score ?? { h: 0, a: 0 }, g = scoreGrid(x.home - b.h, x.away - b.a, b), top = Math.max(...g.map((c) => c.p));
    const six = [0, 1, 2, 3, 4, 5], at = (h, a) => g.find((c) => c.h === h && c.a === a);
    $('axis').textContent = `Chances de chaque score, en %. Lignes : ${input.home}. Colonnes : ${input.away}.`;
    $('grid').innerHTML = `<span></span>${six.map((a) => `<span>${b.a + a}</span>`).join('')}` + six.map((h) => `<span>${b.h + h}</span>${six.map((a) => {
      const c = at(b.h + h, b.a + a), k = c.p / top;
      return `<span class="c${c.p === top ? ' best' : ''}" style="background:rgb(255 255 255/${(0.06 + 0.9 * k).toFixed(2)});color:${k > 0.42 ? '#0a3a20' : '#fff'}">${c.p < 0.005 ? '·' : Math.round(c.p * 100)}</span>`;
    }).join('')}`).join('');
  }
  $('warn').textContent = [input.bad.length && `Vérifiez les cotes : ${input.bad.join(', ')}. Leur total est inhabituel.`, x?.error > 0.04 && 'Les cotes saisies se contredisent : les calculs sont moins fiables.', m.sport === 'Football' && result && !x && 'Ajoutez la cote N pour calculer les scores et les buts.'].filter(Boolean).join(' ');
  const scorers = r.markets.filter((k) => k.type === 'scorer');
  $('out').innerHTML = [...scorers, ...(r.derived.length ? r.derived : r.markets.filter((k) => k.type !== 'scorer'))].map((k) => block(k.name, k.outcomes)).join('') || '<p class="note">Les pronostics apparaissent dès que les cotes du résultat sont saisies.</p>';
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* stockage indisponible */ }
}

function fill() {
  const m = state.list[state.i];
  for (const f of FIELDS) if (f === 'live') $(f).checked = !!m.live; else $(f).value = m[f] ?? '';
  render();
}

$('form').addEventListener('submit', (e) => e.preventDefault());
$('form').addEventListener('input', (e) => { const f = e.target; removed = null; state.list[state.i][f.id] = f.type === 'checkbox' ? f.checked : f.value; render(); });
$('tabs').addEventListener('click', (e) => { const i = e.target.dataset.i; if (i !== undefined) { state.i = +i; removed = null; fill(); } });
$('add').addEventListener('click', () => { removed = null; state.list.push(blank()); state.i = state.list.length - 1; fill(); $('home').focus(); });
$('del').addEventListener('click', () => {
  if (removed) { state = removed; removed = null; } else {
    removed = structuredClone(state); state.list.splice(state.i, 1);
    if (!state.list.length) state.list.push(blank());
    state.i = Math.min(state.i, state.list.length - 1);
  }
  fill();
});

function start(saved) {
  let s = saved?.list ? saved : null;
  if (!s) try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* stockage indisponible */ }
  if (s?.list?.length && s.list[s.i]) state = s;
  fill();
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => state);
if (hot?.ready) hot.ready(start); else start(hot?.data);
