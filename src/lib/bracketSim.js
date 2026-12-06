// What-if bracket (Jim, 2026-12-03: "like some of the March Madness bracket tools ... shows you the top teams to
// make it to that level and you can select which team you want to pencil in"): whole seasons simulated in the
// browser from season-odds.js's model (dice, plus dice.post for the playoff weeks), the same rules as
// simulatePostseason there. Penciling a team into a slot keeps only the seasons where that happens.
//
// Slots (team index per simulated season): seed1..seed6; semiA / semiB = who #1 / #2 meet in the semifinals (#1
// plays the lowest remaining seed); finalA / finalB = the semifinal winners on #1's / #2's side; champion.
export const SLOTS = ["seed1", "seed2", "seed3", "seed4", "seed5", "seed6", "semiA", "semiB", "finalA", "finalB", "champion"];
export const SIMS = 10000;

// Seeded, so the same model gives the same bracket on every render and every phone.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function simulateBrackets(m, sims = SIMS) {
  const T = m.ids.length, post = m.post, W = m.weeks.length;
  const r = seeded(20261203);
  const z = () => Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
  const at = new Map(m.ids.map((id, j) => [id, j]));
  const games = W ? m.games[0].map(([h, a]) => [at.get(h), at.get(a)]) : [];
  const out = Object.fromEntries(SLOTS.map(k => [k, new Int8Array(sims)]));
  const homeWon = new Uint8Array(sims * games.length);   // this week's head-to-head games, for "root for"
  const wins = new Float64Array(T), pf = new Float64Array(T), scores = new Float64Array(T), order = Array.from({ length: T }, (_, j) => j);
  const postScore = (k, j) => {
    const fixed = post.actual[k]?.[j];
    if (fixed != null) return fixed;
    const live = post.live[k]?.[j];
    return live ? Math.max(live[2] - 10, live[0] + live[1] * z()) : post.mean[k][j] + post.sd[k] * z();
  };
  for (let s = 0; s < sims; s++) {
    for (let j = 0; j < T; j++) { wins[j] = m.base[j][0]; pf[j] = m.base[j][1]; }
    for (let i = 0; i < W; i++) {
      for (let j = 0; j < T; j++) {
        const live = i === 0 ? m.live?.[j] : null;
        scores[j] = live ? Math.max(live[2] - 10, live[0] + live[1] * z()) : m.mean[i][j] + m.sd[i] * z();
      }
      const sorted = Array.from(scores).sort((a, b) => a - b), mid = T / 2;
      const median = T % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
      for (let j = 0; j < T; j++) { pf[j] += scores[j]; if (scores[j] > median) wins[j]++; }
      m.games[i].forEach(([h, a], g) => {
        const hj = at.get(h), aj = at.get(a);
        if (scores[hj] > scores[aj]) wins[hj]++; else if (scores[aj] > scores[hj]) wins[aj]++;
        if (i === 0) homeWon[s * games.length + g] = scores[hj] > scores[aj] ? 1 : 0;
      });
    }
    order.sort((a, b) => wins[b] - wins[a] || pf[b] - pf[a]);
    const seed = order.slice(0, 6);
    seed.forEach((j, k) => { out[`seed${k + 1}`][s] = j; });
    const seedOf = j => seed.indexOf(j);
    // Ties go to the higher seed, as in season-odds.js.
    const play = (a, b, k) => { const sa = postScore(k, a), sb = postScore(k, b); return sa >= sb ? [a, b] : [b, a]; };
    const [w36] = play(seed[2], seed[5], 0), [w45] = play(seed[3], seed[4], 0);
    const [low, high] = seedOf(w36) > seedOf(w45) ? [w36, w45] : [w45, w36];
    out.semiA[s] = low; out.semiB[s] = high;
    const [fa] = play(seed[0], low, 1), [fb] = play(seed[1], high, 1);
    out.finalA[s] = fa; out.finalB[s] = fb;
    out.champion[s] = play(fa, fb, 2)[0];
  }
  return { sims, ids: m.ids, slots: out, games: W ? m.games[0] : [], week: W ? m.weeks[0] : null, homeWon };
}

// The seasons that match every penciled pick ({ slot: team index }).
export function matching(B, picks) {
  const keys = Object.keys(picks);
  const keep = [];
  for (let s = 0; s < B.sims; s++) if (keys.every(k => B.slots[k][s] === picks[k])) keep.push(s);
  return keep;
}

// Each slot's teams, most likely first: [[team index, share]].
export function slotOdds(B, keep) {
  const T = B.ids.length;
  return Object.fromEntries(SLOTS.map(k => {
    const c = new Float64Array(T);
    for (const s of keep) c[B.slots[k][s]]++;
    return [k, [...c].map((n, j) => [j, keep.length ? n / keep.length : 0]).filter(([, p]) => p > 0).sort((a, b) => b[1] - a[1])];
  }));
}

// How far each team goes: playoffs, semifinals (a bye or a quarterfinal win), final, title.
export function reach(B, keep) {
  const T = B.ids.length, n = keep.length || 1;
  const rows = Array.from({ length: T }, (_, j) => ({ j, playoffs: 0, semis: 0, final: 0, title: 0 }));
  for (const s of keep) {
    const sl = B.slots;
    for (let k = 1; k <= 6; k++) rows[sl[`seed${k}`][s]].playoffs++;
    for (const k of ["seed1", "seed2", "semiA", "semiB"]) rows[sl[k][s]].semis++;
    rows[sl.finalA[s]].final++; rows[sl.finalB[s]].final++;
    rows[sl.champion[s]].title++;
  }
  return rows.map(x => ({ ...x, playoffs: x.playoffs / n, semis: x.semis / n, final: x.final / n, title: x.title / n }));
}

// Root for: this week's games, each with the chance of `hit` (a season test) if the home team wins vs loses,
// within the matching seasons. Biggest swing first.
export function rootFor(B, keep, hit) {
  const G = B.games.length;
  return B.games.map(([h, a], g) => {
    let nh = 0, xh = 0, na = 0, xa = 0;
    for (const s of keep) {
      const ok = hit(s) ? 1 : 0;
      if (B.homeWon[s * G + g]) { nh++; xh += ok; } else { na++; xa += ok; }
    }
    const ifHome = nh ? xh / nh : null, ifAway = na ? xa / na : null;
    return { home: h, away: a, ifHome, ifAway, swing: ifHome != null && ifAway != null ? Math.abs(ifHome - ifAway) : 0 };
  }).sort((x, y) => y.swing - x.swing);
}
