// Données FICTIVES (équipes et joueurs inventés) pour essayer l'interface hors ligne.
import { scoreGrid } from '../public/saisie/model.js';

const TEAMS = [['Port-Azur', 'Valmont'], ['Rivebourg', 'Saint-Orme'], ['Hautecombe', 'Clairval'], ['Montrive', 'Beaulac']];
const o = (id, label, p, m = 1.07) => ({ id, key: id, label, odds: Math.max(1.01, Math.round(100 / (p * m)) / 100) });

function build(i, home, away, s) {
  const base = s.live ? { h: s.h, a: s.a } : undefined;
  const left = s.live ? (90 - s.min) / 90 : 1;
  const lh = Math.max(0.02, s.lh * left), la = Math.max(0.02, s.la * left);
  const g = scoreGrid(lh, la, base), P = (f) => g.reduce((t, c) => t + (f(c) ? c.p : 0), 0);
  const markets = [{ id: 'res', name: 'Résultat du match', type: '1x2', period: 'match', outcomes: [o('1', home, P((c) => c.h > c.a)), o('N', 'Match nul', P((c) => c.h === c.a)), o('2', away, P((c) => c.h < c.a))] }];
  const line = (s.live ? s.h + s.a : 1) + 1.5, over = P((c) => c.h + c.a > line);
  markets.push({ id: 'tot', name: 'Nombre de buts', type: 'total', line, period: 'match', outcomes: [o('over', `Plus de ${line}`, over), o('under', `Moins de ${line}`, 1 - over)] });
  const share = [0.34, 0.2, 0.12];
  markets.push({ id: 'but', name: 'Buteur', type: 'scorer', period: 'match', outcomes: [[home, lh], [away, la]].flatMap(([t, l], k) => share.map((q, j) => o(`${k}${j}`, `Joueur ${'ABC'[j]} (${t})`, 1 - Math.exp(-l * q), 1.12))) });
  return { id: `demo-${i}`, sport: 'Football', competition: 'Championnat fictif', home, away, start: s.start, live: s.live, minute: s.live ? s.min : null, score: s.live ? { h: s.h, a: s.a } : null, markets };
}

export function createSource() {
  const now = Date.now();
  const st = TEAMS.map((_, i) => ({ live: i < 2, min: 20 + i * 25, h: i, a: 0, lh: 1.7 - i * 0.2, la: 0.9 + i * 0.2, start: now + (i < 2 ? -30 : i * 90) * 60000 }));
  return {
    name: 'Démonstration (données fictives)',
    async fetchAll() {
      for (const s of st) {
        if (s.live) {
          s.min = Math.min(89, s.min + 1);
          if (Math.random() < s.lh / 90) s.h++;
          if (Math.random() < s.la / 90) s.a++;
        } else s.lh = Math.min(2.6, Math.max(0.6, s.lh + (Math.random() - 0.5) * 0.08));
      }
      return TEAMS.map(([h, a], i) => build(i, h, a, st[i]));
    },
  };
}
