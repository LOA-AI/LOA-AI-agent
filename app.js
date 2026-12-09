/*
 * LiveScore LOA : scores en direct, multi-sports.
 *
 * Principe "seulement quand je me connecte" :
 *  - les données sont chargées à l'ouverture de l'app ;
 *  - tant que l'onglet est visible et qu'il y a des matchs en cours, on
 *    rafraîchit toutes les REFRESH_MS ;
 *  - dès que l'app passe en arrière-plan ou est fermée, plus aucune requête
 *    (pas de service worker, pas de notifications, pas de tâche de fond).
 *
 * Source : API publique ESPN (sans clé), appelée directement depuis le navigateur.
 */
(() => {
  'use strict';

  const API = 'https://site.api.espn.com/apis/site/v2/sports';
  const REFRESH_MS = 30_000;

  const SPORTS = [
    {
      id: 'soccer', name: 'Football', icon: '⚽', homeFirst: true,
      leagues: [
        ['fra.1', 'Ligue 1'], ['fra.2', 'Ligue 2'], ['uefa.champions', 'Ligue des champions'],
        ['uefa.europa', 'Ligue Europa'], ['uefa.europa.conf', 'Conference League'],
        ['eng.1', 'Premier League'], ['esp.1', 'LaLiga'], ['ita.1', 'Serie A'],
        ['ger.1', 'Bundesliga'], ['fra.coupe_de_france', 'Coupe de France'],
        ['por.1', 'Liga Portugal'], ['ned.1', 'Eredivisie'], ['usa.1', 'MLS'],
      ],
    },
    { id: 'basketball', name: 'Basket', icon: '🏀', leagues: [['nba', 'NBA'], ['wnba', 'WNBA']] },
    { id: 'football', name: 'Foot US', icon: '🏈', leagues: [['nfl', 'NFL'], ['college-football', 'NCAA']] },
    { id: 'hockey', name: 'Hockey', icon: '🏒', leagues: [['nhl', 'NHL']] },
    { id: 'baseball', name: 'Baseball', icon: '⚾', leagues: [['mlb', 'MLB']] },
    { id: 'tennis', name: 'Tennis', icon: '🎾', homeFirst: true, leagues: [['atp', 'ATP'], ['wta', 'WTA']] },
  ];

  // ---------- State ----------
  const saved = JSON.parse(localStorage.getItem('livescore.prefs') || '{}');
  const state = {
    sport: SPORTS.some(s => s.id === saved.sport) ? saved.sport : 'soccer',
    league: saved.league || 'all',
    liveOnly: !!saved.liveOnly,
    date: new Date(),
    events: [],          // matchs normalisés du sport courant
    liveCount: {},       // sportId -> nb de matchs en direct (dernier chargement)
    open: null,          // match ouvert dans la fiche détail
    loading: false,
    error: null,
    lastUpdate: null,
  };
  let timer = null;
  let reqId = 0;

  const $ = sel => document.querySelector(sel);
  const sportDef = () => SPORTS.find(s => s.id === state.sport);

  function savePrefs() {
    localStorage.setItem('livescore.prefs', JSON.stringify({
      sport: state.sport, league: state.league, liveOnly: state.liveOnly,
    }));
  }

  // ---------- Utils ----------
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ymd = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const isToday = d => ymd(d) === ymd(new Date());
  const timeFr = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  async function getJSON(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function statusFr(type = {}, clock) {
    const name = type.name || '';
    const map = {
      STATUS_HALFTIME: 'Mi-temps', STATUS_FULL_TIME: 'Terminé', STATUS_FINAL: 'Terminé',
      STATUS_FINAL_AET: 'Terminé (a.p.)', STATUS_FINAL_PEN: 'Terminé (t.a.b.)',
      STATUS_POSTPONED: 'Reporté', STATUS_CANCELED: 'Annulé', STATUS_ABANDONED: 'Arrêté',
      STATUS_SUSPENDED: 'Suspendu', STATUS_DELAYED: 'Retardé', STATUS_END_PERIOD: 'Fin de période',
      STATUS_SHOOTOUT: 'Tirs au but', STATUS_OVERTIME: 'Prolongation', STATUS_EXTRA_TIME: 'Prolongation',
      STATUS_RAIN_DELAY: 'Pluie', STATUS_RETIRED: 'Abandon', STATUS_WALKOVER: 'Forfait',
    };
    if (map[name]) return map[name];
    if (type.state === 'post') return 'Terminé';
    if (type.state === 'in') return clock || type.shortDetail || 'En cours';
    return '';
  }

  // Horloge "en cours" en français selon le sport
  function liveClockFr(sport, st, clock) {
    const p = st.period || 0;
    const detail = st.type?.shortDetail || '';
    if (sport === 'soccer') return clock || detail;
    if (sport === 'baseball') {
      const m = detail.match(/(Top|Bot|Bottom|Mid|End)\s+(\d+)/i);
      if (!m) return detail;
      const half = { top: 'Haut', bot: 'Bas', bottom: 'Bas', mid: 'Mi', end: 'Fin' }[m[1].toLowerCase()];
      return `${half} ${m[2]}e man.`;
    }
    if (sport === 'tennis') return detail || 'En cours';
    if (!p) return clock || detail;
    const regular = sport === 'hockey' ? 3 : 4;
    const per = p > regular ? (p === regular + 1 ? 'Prol.' : `Prol.${p - regular}`) : (sport === 'hockey' ? `P${p}` : `Q${p}`);
    return clock ? `${per} · ${clock}` : per;
  }

  // ---------- Normalisation ----------
  function normCompetitor(c = {}) {
    const t = c.team || c.athlete || {};
    const name = t.displayName || c.roster?.displayName || t.shortDisplayName || t.name || '—';
    return {
      id: t.id || c.id,
      name,
      short: t.shortDisplayName || t.abbreviation || name,
      logo: t.logo || t.logos?.[0]?.href || t.flag?.href || '',
      score: c.score?.displayValue ?? c.score ?? '',
      winner: c.winner === true,
      homeAway: c.homeAway,
      sets: (c.linescores || []).map(l => ({ v: l.value ?? l.displayValue, won: !!l.winner })),
    };
  }

  function normEvent(ev, comp, sport, league, leagueName) {
    const st = comp.status || ev.status || {};
    const type = st.type || {};
    let comps = (comp.competitors || []).map(normCompetitor);
    const home = comps.find(c => c.homeAway === 'home') || comps[0] || normCompetitor();
    const away = comps.find(c => c.homeAway === 'away') || comps[1] || normCompetitor();

    // Buteurs / cartons rouges visibles directement sur la carte (football)
    const goals = [], reds = [];
    for (const d of comp.details || []) {
      const side = String(d.team?.id) === String(home.id) ? 'home' : 'away';
      const who = d.athletesInvolved?.[0]?.shortName || d.athletesInvolved?.[0]?.displayName || '';
      const minute = d.clock?.displayValue || '';
      if (d.scoringPlay) goals.push({ side, who, minute, pen: !!d.penaltyKick, og: !!d.ownGoal });
      else if (d.redCard) reds.push({ side, who, minute });
    }

    const clock = st.displayClock && st.displayClock !== '0:00' ? st.displayClock : '';
    const live = type.state === 'in' ? liveClockFr(sport, st, clock) : '';
    return {
      id: comp.id || ev.id,
      eventId: ev.id,
      sport, league, leagueName,
      title: ev.name,
      subtitle: comp.round?.displayName || comp.type?.text || '',
      date: comp.date || ev.date,
      state: type.state || 'pre',
      statusText: statusFr(type, live),
      detail: type.shortDetail || type.detail || '',
      home, away, goals, reds,
      venue: comp.venue?.fullName || ev.venue?.displayName || '',
    };
  }

  async function loadLeague(sport, league, leagueName, date) {
    const url = `${API}/${sport}/${league}/scoreboard?dates=${ymd(date)}&limit=200`;
    const data = await getJSON(url);
    const out = [];
    for (const ev of data.events || []) {
      if (ev.groupings) {
        // Tennis : un "event" = un tournoi, qui contient des groupes de matchs
        for (const g of ev.groupings) {
          const gName = g.grouping?.displayName || '';
          for (const comp of g.competitions || []) {
            const n = normEvent(ev, comp, sport, league, `${ev.name || leagueName}${gName ? ' · ' + gName : ''}`);
            n.date = comp.date || comp.startDate || n.date;
            out.push(n);
          }
        }
      } else {
        for (const comp of ev.competitions || []) {
          out.push(normEvent(ev, comp, sport, league, sport === 'tennis' ? (ev.name || leagueName) : leagueName));
        }
      }
    }
    return out;
  }

  // ---------- Chargement ----------
  async function load({ silent = false } = {}) {
    const my = ++reqId;
    const def = sportDef();
    const leagues = state.league === 'all'
      ? def.leagues
      : def.leagues.filter(([code]) => code === state.league);

    state.loading = true;
    if (!silent) { state.error = null; renderList(); }
    $('#refresh').classList.add('spin');

    const results = await Promise.allSettled(
      leagues.map(([code, name]) => loadLeague(def.id, code, name, state.date)));
    if (my !== reqId) return; // une requête plus récente a pris le relais

    const events = [];
    let failed = 0;
    results.forEach(r => (r.status === 'fulfilled' ? events.push(...r.value) : failed++));

    state.loading = false;
    state.error = failed === results.length && results.length > 0
      ? 'Impossible de récupérer les scores. Vérifiez votre connexion puis réessayez.'
      : null;
    if (!state.error) {
      state.events = events;
      state.lastUpdate = new Date();
      state.liveCount[def.id] = events.filter(e => e.state === 'in').length;
    }
    $('#refresh').classList.remove('spin');
    renderSports();
    renderList();
    renderUpdated();
    if (state.open && !$('#sheet').hidden) loadDetail(state.open, { silent: true });
    schedule();
  }

  // Rafraîchissement automatique : uniquement app visible + matchs en direct (ou à venir aujourd'hui)
  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (document.hidden) return;
    const now = Date.now();
    const needs = state.events.some(e => e.state === 'in'
      || (e.state === 'pre' && new Date(e.date).getTime() - now < 15 * 60_000 && isToday(state.date)));
    if (needs || state.error) timer = setTimeout(() => load({ silent: true }), REFRESH_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(timer); // l'app n'est plus à l'écran : on arrête tout
      timer = null;
    } else {
      load({ silent: true }); // retour sur l'app : on met à jour tout de suite
    }
  });

  // ---------- Rendu : liste ----------
  function renderSports() {
    $('#sports').innerHTML = SPORTS.map(s => `
      <button class="sport-tab ${s.id === state.sport ? 'active' : ''}" data-sport="${s.id}">
        <span class="ico">${s.icon}</span>
        <span class="lbl">${esc(s.name)}</span>
        <span class="badge">${state.liveCount[s.id] ? state.liveCount[s.id] + ' live' : ''}</span>
      </button>`).join('');
  }

  function renderLeagues() {
    const def = sportDef();
    const chips = [['all', 'Toutes'], ...def.leagues];
    $('#leagues').innerHTML = chips.map(([code, name]) =>
      `<button class="chip ${code === state.league ? 'active' : ''}" data-league="${esc(code)}">${esc(name)}</button>`).join('');
  }

  function renderDate() {
    const d = state.date;
    const label = isToday(d) ? "Aujourd'hui"
      : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
    $('#today').textContent = label;
    $('#liveOnly').checked = state.liveOnly;
  }

  function renderUpdated() {
    $('#updated').textContent = state.lastUpdate
      ? `MAJ ${state.lastUpdate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
      : '';
  }

  function teamRow(t, other, ev, tennis) {
    const done = ev.state === 'post';
    const cls = done && (t.winner ? 'winner' : other.winner ? 'loser' : '');
    const img = t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy">` : '<span class="ph"></span>';
    const reds = ev.reds.filter(r => (r.side === 'home') === (t === ev.home)).map(() => '<i class="red"></i>').join('');
    let right;
    if (tennis) {
      right = `<span class="sets">${t.sets.map(s => `<span class="${s.won ? 'won' : ''}">${esc(s.v)}</span>`).join('')}</span>`;
    } else {
      right = `<span class="score">${ev.state === 'pre' ? '' : esc(t.score)}</span>`;
    }
    return `<div class="team ${cls || ''}">${img}<span class="name">${esc(t.name)}${reds}</span>${right}</div>`;
  }

  function matchCard(ev) {
    const def = SPORTS.find(s => s.id === ev.sport);
    const tennis = ev.sport === 'tennis';
    const first = def.homeFirst ? ev.home : ev.away;
    const second = def.homeFirst ? ev.away : ev.home;
    let status;
    if (ev.state === 'in') {
      status = `<span class="live-dot">LIVE</span><span class="clock">${esc(ev.statusText)}</span>`;
    } else if (ev.state === 'post') {
      status = `<span>${esc(ev.statusText || 'Terminé')}</span>`;
    } else {
      const off = /postponed|canceled|delayed/i.test(ev.detail) ? ev.statusText || ev.detail : '';
      status = `<span class="clock">${esc(timeFr(ev.date))}</span>${off ? `<span>${esc(off)}</span>` : ''}`;
    }

    let scorers = '';
    if (ev.sport === 'soccer' && ev.goals.length) {
      const fmt = g => `${esc(g.who)} ${esc(g.minute)}${g.pen ? ' (pén.)' : ''}${g.og ? ' (csc)' : ''}`;
      const left = ev.goals.filter(g => g.side === (def.homeFirst ? 'home' : 'away')).map(fmt);
      const right = ev.goals.filter(g => g.side !== (def.homeFirst ? 'home' : 'away')).map(fmt);
      scorers = `<div class="scorers"><div>${left.map(x => `⚽ ${x}`).join('<br>')}</div><div class="away">${right.map(x => `${x} ⚽`).join('<br>')}</div></div>`;
    }

    return `
      <button class="match ${ev.state === 'in' ? 'is-live' : ''}" data-id="${esc(ev.id)}" data-league="${esc(ev.league)}">
        <div class="status">${status}</div>
        <div class="teams">
          ${teamRow(first, second, ev, tennis)}
          ${teamRow(second, first, ev, tennis)}
        </div>
        ${scorers}
      </button>`;
  }

  function renderList() {
    const el = $('#content');
    if (state.loading && !state.events.length) {
      el.innerHTML = '<div class="skeleton"></div>'.repeat(5);
      return;
    }
    if (state.error) {
      el.innerHTML = `<div class="error">${esc(state.error)}<br><br><button class="chip active" data-retry>Réessayer</button></div>`;
      return;
    }
    let events = state.events;
    if (state.liveOnly) events = events.filter(e => e.state === 'in');
    if (!events.length) {
      el.innerHTML = `<div class="empty">${state.liveOnly ? 'Aucun match en direct pour le moment.' : 'Aucun match ce jour-là pour cette sélection.'}</div>`;
      return;
    }
    // Ordre : en direct, puis à venir, puis terminés ; regroupés par compétition
    const rank = { in: 0, pre: 1, post: 2 };
    events = [...events].sort((a, b) => rank[a.state] - rank[b.state] || new Date(a.date) - new Date(b.date));
    const groups = new Map();
    for (const e of events) {
      if (!groups.has(e.leagueName)) groups.set(e.leagueName, []);
      groups.get(e.leagueName).push(e);
    }
    // les compétitions avec du direct en premier
    const ordered = [...groups.entries()].sort((a, b) =>
      (b[1].some(e => e.state === 'in') - a[1].some(e => e.state === 'in')));
    el.innerHTML = ordered.map(([name, list]) => {
      const live = list.filter(e => e.state === 'in').length;
      return `<section class="league-block">
        <h3>${esc(name)} ${live ? `<span class="count">● ${live} en direct</span>` : ''}</h3>
        <div class="matches">${list.map(matchCard).join('')}</div>
      </section>`;
    }).join('');
  }

  // ---------- Fiche détail ----------
  function openDetail(ev) {
    state.open = ev;
    $('#sheet').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#sheetTitle').textContent = ev.leagueName;
    $('#sheetBody').innerHTML = hero(ev) + '<div class="skeleton"></div><div class="skeleton"></div>';
    loadDetail(ev);
  }

  function closeDetail() {
    state.open = null;
    $('#sheet').hidden = true;
    document.body.style.overflow = '';
  }

  function hero(ev, header) {
    const def = SPORTS.find(s => s.id === ev.sport);
    const a = def.homeFirst ? ev.home : ev.away;
    const b = def.homeFirst ? ev.away : ev.home;
    const side = t => `<div class="side">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : ''}<span>${esc(t.name)}</span></div>`;
    const score = ev.state === 'pre' ? esc(timeFr(ev.date))
      : ev.sport === 'tennis' ? a.sets.map((s, i) => `${esc(s.v)}-${esc(b.sets[i]?.v ?? '')}`).join(' ')
        : `${esc(a.score)} - ${esc(b.score)}`;
    const st = ev.state === 'in' ? `<div class="st live">● ${esc(ev.statusText)}</div>`
      : `<div class="st">${esc(ev.state === 'pre'
        ? new Date(ev.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
        : ev.statusText)}</div>`;
    const venue = header?.venue || ev.venue;
    return `<div class="hero">${side(a)}<div><div class="big" style="${ev.sport === 'tennis' ? 'font-size:20px' : ''}">${score}</div>${st}</div>${side(b)}</div>
      ${venue ? `<div class="st" style="text-align:center;color:var(--muted);font-size:12px">📍 ${esc(venue)}</div>` : ''}`;
  }

  async function loadDetail(ev, { silent = false } = {}) {
    if (ev.sport === 'tennis') {
      // l'API ne fournit pas de fiche détaillée exploitable pour le tennis : on affiche les sets
      $('#sheetBody').innerHTML = hero(ev) + tennisSets(ev);
      return;
    }
    try {
      const data = await getJSON(`${API}/${ev.sport}/${ev.league}/summary?event=${encodeURIComponent(ev.eventId)}`);
      if (state.open !== ev && state.open?.id !== ev.id) return;
      // rafraîchit l'en-tête avec le dernier état connu dans la liste
      const fresh = state.events.find(e => e.id === ev.id) || ev;
      state.open = fresh;
      const body = ev.sport === 'soccer' ? soccerDetail(fresh, data) : usDetail(fresh, data);
      $('#sheetBody').innerHTML = hero(fresh, { venue: data.gameInfo?.venue?.fullName }) + body;
    } catch (e) {
      if (!silent) {
        $('#sheetBody').innerHTML = hero(ev) + soccerFallback(ev) +
          '<div class="error">Détails indisponibles pour ce match.</div>';
      }
    }
  }

  function tennisSets(ev) {
    const n = Math.max(ev.home.sets.length, ev.away.sets.length);
    if (!n) return '<div class="empty">Pas encore de score.</div>';
    const row = t => `<tr><td>${esc(t.name)}</td>${Array.from({ length: n }, (_, i) =>
      `<td class="${t.sets[i]?.won ? 'tot' : ''}">${esc(t.sets[i]?.v ?? '')}</td>`).join('')}</tr>`;
    return `<div class="section"><h4>Sets</h4><div class="card"><table class="lines">
      <tr><th>Joueur</th>${Array.from({ length: n }, (_, i) => `<th>S${i + 1}</th>`).join('')}</tr>
      ${row(ev.home)}${row(ev.away)}</table></div></div>`;
  }

  // ----- Football -----
  function parseAssist(text = '') {
    const m = text.match(/Assisted by ([^.]+?)(?:\s+(?:with|following|after)\b|\.|$)/i);
    return m ? m[1].trim() : '';
  }

  function soccerFallback(ev) {
    if (!ev.goals.length) return '';
    return `<div class="section"><h4>Buts</h4><div class="card timeline">${ev.goals.map(g => evRow(g.side, g.minute,
      `⚽ <span class="who">${esc(g.who)}</span>${g.pen ? '<span class="sub">Penalty</span>' : ''}${g.og ? '<span class="sub">Contre son camp</span>' : ''}`, 'goal')).join('')}</div></div>`;
  }

  function evRow(side, minute, html, cls = '') {
    return `<div class="ev ${cls}"><div class="h">${side === 'home' ? html : ''}</div><div class="min">${esc(minute)}</div><div>${side === 'away' ? html : ''}</div></div>`;
  }

  function soccerDetail(ev, data) {
    const homeId = String(ev.home.id);
    const sideOf = team => (String(team?.id) === homeId || team?.displayName === ev.home.name ? 'home' : 'away');
    const out = [];

    // Chronologie : buts (buteur + passeur), cartons, remplacements
    const rows = [];
    for (const k of data.keyEvents || []) {
      const type = (k.type?.text || '').toLowerCase();
      const typeId = k.type?.type || '';
      const minute = k.clock?.displayValue || '';
      const p = (k.participants || []).map(x => x.athlete?.displayName).filter(Boolean);
      const side = sideOf(k.team);
      if (k.scoringPlay || /goal|penalty - scored/.test(type)) {
        if (!k.scoringPlay && /missed|saved/.test(type)) continue;
        const og = /own goal/.test(type);
        const pen = /penalty/.test(type);
        const scorer = p[0] || '';
        const assist = og || pen ? '' : (p[1] || parseAssist(k.text));
        const extra = [pen && 'Penalty', og && 'Contre son camp', /header/.test(type) && 'Tête', /free-kick/.test(type) && 'Coup franc'].filter(Boolean).join(' · ');
        rows.push(evRow(side, minute,
          `⚽ <span class="who">${esc(scorer)}</span>${assist ? `<span class="sub">🅰️ Passe déc. : ${esc(assist)}</span>` : ''}${extra ? `<span class="sub">${extra}</span>` : ''}`, 'goal'));
      } else if (/yellow card/.test(type) || typeId === 'yellow-card') {
        rows.push(evRow(side, minute, `<i class="yel"></i> ${esc(p[0] || '')}`));
      } else if (/red card/.test(type) || typeId === 'red-card') {
        rows.push(evRow(side, minute, `<i class="red" style="margin:0"></i> ${esc(p[0] || '')}${/second yellow|2nd yellow/i.test(k.text || '') ? '<span class="sub">2e jaune</span>' : ''}`));
      } else if (/substitution/.test(type)) {
        const m = (k.text || '').match(/\.\s*(.+?) replaces (.+?)(?:\s+because.*)?\.?$/i);
        const inn = m ? m[1] : p[0] || '';
        const outt = m ? m[2] : p[1] || '';
        rows.push(evRow(side, minute, `🔁 <span>${esc(inn)}</span>${outt ? `<span class="sub">↓ ${esc(outt)}</span>` : ''}`));
      } else if (/penalty - missed|penalty - saved/.test(type)) {
        rows.push(evRow(side, minute, `❌ Penalty manqué <span class="sub">${esc(p[0] || '')}</span>`));
      } else if (/halftime/.test(type)) {
        rows.push('<div class="ev divider">Mi-temps</div>');
      } else if (/var/.test(type)) {
        rows.push(evRow(side, minute, `📺 VAR <span class="sub">${esc(k.text || '')}</span>`));
      }
    }
    if (rows.length) out.push(`<div class="section"><h4>Faits de match</h4><div class="card timeline">${rows.join('')}</div></div>`);
    else if (ev.state !== 'pre') out.push(soccerFallback(ev));

    // Statistiques
    const teams = data.boxscore?.teams || [];
    const hT = teams.find(t => String(t.team?.id) === homeId) || teams[0];
    const aT = teams.find(t => t !== hT);
    if (hT?.statistics?.length && aT?.statistics?.length) {
      const wanted = [
        ['possessionPct', 'Possession', '%'], ['totalShots', 'Tirs'], ['shotsOnTarget', 'Tirs cadrés'],
        ['wonCorners', 'Corners'], ['foulsCommitted', 'Fautes'], ['offsides', 'Hors-jeu'],
        ['yellowCards', 'Cartons jaunes'], ['redCards', 'Cartons rouges'], ['saves', 'Arrêts'],
        ['accuratePasses', 'Passes réussies'],
      ];
      const get = (t, n) => t.statistics.find(s => s.name === n)?.displayValue;
      const statsHtml = wanted.filter(([n]) => get(hT, n) != null && get(aT, n) != null).map(([n, label, unit = '']) => {
        const hv = parseFloat(get(hT, n)) || 0, av = parseFloat(get(aT, n)) || 0;
        const tot = hv + av || 1;
        return `<div class="stat"><span class="v">${esc(get(hT, n))}${unit}</span>
          <div class="mid">${label}<div class="bar"><i style="width:${(hv / tot) * 100}%"></i><i style="width:${(av / tot) * 100}%"></i></div></div>
          <span class="v r">${esc(get(aT, n))}${unit}</span></div>`;
      }).join('');
      if (statsHtml) out.push(`<div class="section"><h4>Statistiques</h4><div class="card">${statsHtml}</div></div>`);
    }

    // Compositions
    const rosters = data.rosters || [];
    if (rosters.length === 2 && rosters.some(r => r.roster?.length)) {
      const hR = rosters.find(r => r.homeAway === 'home') || rosters[0];
      const aR = rosters.find(r => r !== hR);
      const li = p => `<li><span class="num">${esc(p.jersey ?? '')}</span><span>${esc(p.athlete?.displayName || '')}${p.subbedOut ? ' ↓' : ''}${p.subbedIn ? ' ↑' : ''}</span><span class="pos">${esc(p.position?.abbreviation || '')}</span></li>`;
      const col = r => {
        const starters = (r.roster || []).filter(p => p.starter);
        const bench = (r.roster || []).filter(p => !p.starter);
        return `<div class="card"><h5>${esc(r.team?.displayName || '')}${r.formation ? ` · ${esc(r.formation)}` : ''}</h5>
          <ul>${starters.map(li).join('')}</ul>
          ${bench.length ? `<ul class="bench">${bench.map(li).join('')}</ul>` : ''}</div>`;
      };
      out.push(`<div class="section"><h4>Compositions</h4><div class="lineups">${col(hR)}${col(aR)}</div></div>`);
    }

    if (!out.length) out.push('<div class="empty">Les détails apparaîtront au coup d\'envoi.</div>');
    return out.join('');
  }

  // ----- Autres sports (basket, NFL, NHL, MLB) -----
  function usDetail(ev, data) {
    const out = [];
    const comp = data.header?.competitions?.[0];
    const comps = comp?.competitors || [];

    // Score par période
    if (comps.length === 2 && comps.some(c => c.linescores?.length)) {
      const order = [comps.find(c => c.homeAway === 'away') || comps[0], comps.find(c => c.homeAway === 'home') || comps[1]];
      const n = Math.max(...order.map(c => c.linescores?.length || 0));
      const lbl = ev.sport === 'baseball' ? i => i + 1 : i => (i < (ev.sport === 'hockey' ? 3 : 4) ? `${ev.sport === 'hockey' ? 'P' : 'Q'}${i + 1}` : 'Prol.');
      out.push(`<div class="section"><h4>Score par période</h4><div class="card" style="overflow-x:auto"><table class="lines">
        <tr><th>Équipe</th>${Array.from({ length: n }, (_, i) => `<th>${lbl(i)}</th>`).join('')}<th>T</th></tr>
        ${order.map(c => `<tr><td>${esc(c.team?.abbreviation || c.team?.displayName)}</td>${Array.from({ length: n }, (_, i) =>
        `<td>${esc(c.linescores?.[i]?.displayValue ?? c.linescores?.[i]?.value ?? '')}</td>`).join('')}<td class="tot">${esc(c.score ?? '')}</td></tr>`).join('')}
      </table></div></div>`);
    }

    // Actions décisives (buts NHL, touchdowns NFL, points MLB...)
    const plays = data.scoringPlays || [];
    if (plays.length) {
      const items = plays.map(p => `<div class="play">
        <span class="when">${esc(p.period?.number ? (ev.sport === 'baseball' ? `Man. ${p.period.number}` : `P${p.period.number}`) : '')} ${esc(p.clock?.displayValue || '')}</span>
        <span><b>${esc(p.team?.abbreviation || p.team?.displayName || '')}</b> ${esc(p.text || '')}</span>
        <span class="sc">${esc(p.awayScore ?? '')}-${esc(p.homeScore ?? '')}</span></div>`).join('');
      out.push(`<div class="section"><h4>${ev.sport === 'hockey' ? 'Buts' : 'Actions décisives'}</h4><div class="card plays">${items}</div></div>`);
    }

    // Meilleurs joueurs
    const leaders = data.leaders || [];
    const catFr = { points: 'Points', rebounds: 'Rebonds', assists: 'Passes', passingYards: 'Yards passe', rushingYards: 'Yards course', receivingYards: 'Yards réception', goals: 'Buts', saves: 'Arrêts' };
    const blocks = leaders.filter(t => t.leaders?.length).map(t => {
      const rowsHtml = t.leaders.slice(0, 4).map(cat => {
        const l = cat.leaders?.[0];
        if (!l) return '';
        return `<div class="leader"><span class="cat">${esc(catFr[cat.name] || cat.displayName || cat.name)}</span><span>${esc(l.athlete?.displayName || '')}</span><b>${esc(l.displayValue || '')}</b></div>`;
      }).join('');
      return rowsHtml ? `<div class="card"><h5 style="margin:0 0 6px">${esc(t.team?.displayName || '')}</h5><div class="leaders">${rowsHtml}</div></div>` : '';
    }).join('');
    if (blocks) out.push(`<div class="section"><h4>Meilleurs joueurs</h4><div style="display:grid;gap:8px">${blocks}</div></div>`);

    if (!out.length) out.push('<div class="empty">Les détails apparaîtront au début du match.</div>');
    return out.join('');
  }

  // ---------- Interactions ----------
  $('#sports').addEventListener('click', e => {
    const b = e.target.closest('[data-sport]');
    if (!b || b.dataset.sport === state.sport) return;
    state.sport = b.dataset.sport;
    state.league = 'all';
    state.events = [];
    savePrefs();
    renderSports(); renderLeagues(); load();
  });

  $('#leagues').addEventListener('click', e => {
    const b = e.target.closest('[data-league]');
    if (!b) return;
    state.league = b.dataset.league;
    state.events = [];
    savePrefs();
    renderLeagues(); load();
  });

  $('#content').addEventListener('click', e => {
    if (e.target.closest('[data-retry]')) return load();
    const b = e.target.closest('.match');
    if (!b) return;
    const ev = state.events.find(x => String(x.id) === b.dataset.id && x.league === b.dataset.league);
    if (ev) openDetail(ev);
  });

  $('#sheet').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeDetail(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeDetail(); });

  const shiftDay = n => {
    state.date = new Date(state.date.getFullYear(), state.date.getMonth(), state.date.getDate() + n);
    state.events = [];
    renderDate(); load();
  };
  $('#prevDay').addEventListener('click', () => shiftDay(-1));
  $('#nextDay').addEventListener('click', () => shiftDay(1));
  $('#today').addEventListener('click', () => { state.date = new Date(); state.events = []; renderDate(); load(); });
  $('#refresh').addEventListener('click', () => load({ silent: true }));
  $('#liveOnly').addEventListener('change', e => { state.liveOnly = e.target.checked; savePrefs(); renderList(); });

  // ---------- Démarrage ----------
  if (!SPORTS.find(s => s.id === state.sport).leagues.some(([c]) => c === state.league)) state.league = 'all';
  renderSports();
  renderLeagues();
  renderDate();
  load();
})();
