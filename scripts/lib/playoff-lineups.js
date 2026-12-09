// Each team's best lineup for a future week from ESPN's player projections (Jim, 2026-12-09: "build out this
// simulation ... odds of advancing and an expected projected score for each team"). Used by
// fetch-playoff-projections.js; season-odds.js blends the result into its playoff-week scores.
export const POSITION = { 1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "D/ST" };
const BENCH = 20, IR = 21;

// players: [{ name, pos, slots: [eligible lineup slot ids], points }]; slotCounts: mSettings' lineupSlotCounts.
// The narrowest slots fill first (QB before FLEX), each with the best projected player still free.
export function bestLineup(players, slotCounts) {
  const open = Object.entries(slotCounts || {})
    .filter(([slot, n]) => Number(n) > 0 && ![BENCH, IR].includes(Number(slot)))
    .flatMap(([slot, n]) => Array(Number(n)).fill(Number(slot)));
  const fits = slot => players.filter(p => p.slots.includes(slot)).length;
  open.sort((a, b) => fits(a) - fits(b));
  const ranked = [...players].sort((a, b) => b.points - a.points);
  const used = new Set(), starters = [];
  for (const slot of open) {
    const p = ranked.find(x => !used.has(x) && x.slots.includes(slot));
    if (!p) continue;
    used.add(p);
    starters.push(p);
  }
  starters.sort((a, b) => b.points - a.points);
  return { points: Math.round(starters.reduce((a, p) => a + p.points, 0) * 100) / 100, starters };
}
