// Playoff Path (Jim, 2026-12-06): the rest of the regular season simulated in the browser from
// season-odds.js's model (dice), keeping who won each game, who beat the median and who got in, so any team's path can
// be read off the same finishes. Bit j of a mask = team index j (games: bit g = the home team won game g).
import { seeded } from "./bracketSim.js";
export const PATH_SIMS = 30000;
const RARE = 100;                  // fewer finishes than this is too few to quote odds from

export function simulatePaths(m, sims = PATH_SIMS) {
  const T = m.ids.length, W = m.weeks.length;
  const r = seeded(20261206);
  const z = () => Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
  const at = new Map(m.ids.map((id, j) => [id, j]));
  const games = m.games.map(list => list.map(([h, a]) => [at.get(h), at.get(a)]));
  const above = m.weeks.map(() => new Uint16Array(sims)), home = m.weeks.map(() => new Uint16Array(sims)), made = new Uint16Array(sims);
  const wins = new Float64Array(T), pf = new Float64Array(T), scores = new Float64Array(T), sorted = new Float64Array(T);
  const order = Array.from({ length: T }, (_, j) => j);
  for (let s = 0; s < sims; s++) {
    for (let j = 0; j < T; j++) { wins[j] = m.base[j][0]; pf[j] = m.base[j][1]; }
    for (let i = 0; i < W; i++) {
      for (let j = 0; j < T; j++) {
        const live = i === 0 ? m.live?.[j] : null;
        scores[j] = live ? Math.max(live[2] - 10, live[0] + live[1] * z()) : m.mean[i][j] + m.sd[i] * z();
      }
      sorted.set(scores); sorted.sort();
      const mid = T / 2, median = T % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
      for (let j = 0; j < T; j++) { pf[j] += scores[j]; if (scores[j] > median) { wins[j]++; above[i][s] |= 1 << j; } }
      games[i].forEach(([h, a], g) => {
        if (scores[h] > scores[a]) { wins[h]++; home[i][s] |= 1 << g; } else if (scores[a] > scores[h]) wins[a]++;
      });
    }
    order.sort((a, b) => wins[b] - wins[a] || pf[b] - pf[a]);
    for (let k = 0; k < m.spots; k++) made[s] |= 1 << order[k];
  }
  return { sims, ids: m.ids, weeks: m.weeks, games, above, home, made };
}

// Team j's results in one finish, 2 bits a week: its matchup and the median.
function ownResults(P, j) {
  const mine = P.games.map(list => { const g = list.findIndex(x => x.includes(j)); return g < 0 ? null : [g, list[g][0] === j]; });
  const own = new Uint16Array(P.sims);
  for (let s = 0; s < P.sims; s++) P.weeks.forEach((_, i) => {
    const won = mine[i] && ((P.home[i][s] >> mine[i][0]) & 1) === (mine[i][1] ? 1 : 0) ? 1 : 0;
    own[s] |= (won | ((P.above[i][s] >> j) & 1) << 1) << (2 * i);
  });
  return own;
}
const winsIn = (own, i) => ((own >> (2 * i)) & 1) + ((own >> (2 * i + 1)) & 1);

// The grid: a cell for each number of wins (2, 1, 0) in each week left. key = wins by week, e.g. "2-1".
export function pathCells(P, j) {
  const own = ownResults(P, j), cells = {};
  const keys = new Array(P.sims);
  let made = 0;
  for (let s = 0; s < P.sims; s++) {
    const key = keys[s] = P.weeks.map((_, i) => winsIn(own[s], i)).join("-"), ok = (P.made[s] >> j) & 1;
    const c = cells[key] ||= { n: 0, made: 0 };
    c.n++; c.made += ok; made += ok;
  }
  for (const c of Object.values(cells)) { c.chance = c.n / P.sims; c.odds = c.n >= RARE ? c.made / c.n : null; }
  const best = Object.entries(cells).sort((a, b) => b[1].made - a[1].made)[0];
  return { own, keys, cells, made, best: made >= RARE ? { key: best[0], share: best[1].made / made } : null };
}

// Who to root for, by week: the other games and medians that move team j's odds most, within the picked cell if any.
// Compared among finishes where j's own results are the same: otherwise an opponent missing the median looks like
// help only because j tends to have beaten it.
export function pathRoots(P, j, path, pick = null, top = 3) {
  const S = 1 << (2 * P.weeks.length);
  const keep = [];
  for (let s = 0; s < P.sims; s++) if (!pick || path.keys[s] === pick) keep.push(s);
  return P.weeks.map((week, i) => {
    const events = [
      ...P.games[i].flatMap(([h, a], g) => h === j || a === j ? [] : [{ kind: "game", yes: h, no: a, mask: P.home[i], bit: g }]),
      ...P.ids.flatMap((_, k) => k === j ? [] : [{ kind: "median", yes: k, no: k, mask: P.above[i], bit: k }])
    ];
    const list = events.map(e => {
      const n = [new Uint32Array(S), new Uint32Array(S)], hit = [new Uint32Array(S), new Uint32Array(S)];
      for (const s of keep) { const v = (e.mask[s] >> e.bit) & 1, o = path.own[s]; n[v][o]++; hit[v][o] += (P.made[s] >> j) & 1; }
      let ifYes = 0, ifNo = 0, variance = 0, yes = 0;
      for (let o = 0; o < S; o++) {
        const all = n[0][o] + n[1][o];
        if (!all) continue;
        yes += n[1][o];
        const w = all / keep.length, p = (hit[0][o] + hit[1][o]) / all;
        const enough = n[0][o] >= 20 && n[1][o] >= 20;
        ifYes += w * (enough ? hit[1][o] / n[1][o] : p);
        ifNo += w * (enough ? hit[0][o] / n[0][o] : p);
        if (enough) variance += w * w * p * (1 - p) * (1 / n[0][o] + 1 / n[1][o]);
      }
      const chance = yes / (keep.length || 1), swing = Math.abs(ifYes - ifNo), good = ifYes >= ifNo;
      return { kind: e.kind, good, team: good ? e.yes : e.no, over: good ? e.no : e.yes, chance: good ? chance : 1 - chance,
        hit: Math.max(ifYes, ifNo), miss: Math.min(ifYes, ifNo), swing, clear: swing >= Math.max(0.02, 3 * Math.sqrt(variance)) };
    });
    // Skip the all-but-settled ones, and swings too small to tell from chance. One line per team: its game or its
    // median, whichever matters more.
    const seen = new Set();
    return { week, list: list.filter(x => x.clear && x.chance > 0.03 && x.chance < 0.97).sort((a, b) => b.swing - a.swing)
      .filter(x => { const fresh = !seen.has(x.team) && !seen.has(x.over); if (fresh) { seen.add(x.team); seen.add(x.over); } return fresh; }).slice(0, top) };
  });
}
