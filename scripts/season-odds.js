import { readFile, writeFile } from "node:fs/promises";
import { ODDS_FLOOR, SIMULATIONS, possibleOdds, round, seededRng } from "./lib/simulation.js";
import { mathStatus } from "./lib/clinch.js";

// Rest-of-season odds: simulates the remaining regular-season weeks to
// estimate each team's chance of making the playoffs, earning a bye, landing
// in the Ultimate Loser bracket, and winning the raffle. Runs with the live
// updates (after update-live-scoreboard.js) and in the daily update.
const readJson = async p => JSON.parse(await readFile(p, "utf8"));

const settings = await readJson("data/current/mSettings.json");
const teamData = await readJson("data/current/mTeam.json");
const matchupData = await readJson("data/current/mMatchup.json");
const scoreboard = await readJson("data/current/scoreboard.json").catch(() => null);
const playoffProjections = await readJson("data/current/playoff-projections.json").catch(() => null);

const schedule = settings.settings?.scheduleSettings || {};
const regularSeasonWeeks = Number(schedule.matchupPeriodCount || 14);
const playoffTeamCount = Number(schedule.playoffTeamCount || 6);
const byeCount = 2;
// Seeds go by record (H2H + median wins); ESPN's playoffSeedingRule (TOTAL_POINTS_SCORED) is the tiebreaker.
const bySeed = ([, a], [, b]) => b.wins - a.wins || b.pointsFor - a.pointsFor;
const currentWeek = Number(matchupData.scoringPeriodId || 1);

const teamIds = (teamData.teams || []).map(t => Number(t.id));
const teamName = new Map((teamData.teams || []).map(t => [Number(t.id), (t.name || "").trim()]));
const games = (matchupData.schedule || [])
  .filter(m => m.home?.teamId && m.away?.teamId && Number(m.matchupPeriodId) <= regularSeasonWeeks)
  .map(m => ({
    week: Number(m.matchupPeriodId),
    home: Number(m.home.teamId),
    away: Number(m.away.teamId),
    homeScore: Number(m.home.totalPoints || 0),
    awayScore: Number(m.away.totalPoints || 0),
    completed: m.winner === "HOME" || m.winner === "AWAY"
  }));
const weeks = [...new Set(games.map(g => g.week))].sort((a, b) => a - b);
const completedWeeks = weeks.filter(w => games.filter(g => g.week === w).every(g => g.completed));
const remainingWeeks = weeks.filter(w => !completedWeeks.includes(w));

// Scoring so far, for each team's expected weekly score. Averages are pulled
// toward the league average (as if the team had a few extra average weeks),
// since a few weeks of results say only so much.
const REGRESSION_WEEKS = 3;
const pastScores = new Map(teamIds.map(id => [id, []]));
for (const g of games.filter(g => g.completed)) {
  pastScores.get(g.home)?.push(g.homeScore);
  pastScores.get(g.away)?.push(g.awayScore);
}
const allScores = [...pastScores.values()].flat();
const leagueMean = allScores.length ? allScores.reduce((a, b) => a + b, 0) / allScores.length : 110;
const teamMean = id => {
  const scores = pastScores.get(id) || [];
  return (scores.reduce((a, b) => a + b, 0) + REGRESSION_WEEKS * leagueMean) / (scores.length + REGRESSION_WEEKS);
};
// Week-to-week spread around each team's own average, pooled across teams.
const residuals = [...pastScores.entries()].flatMap(([id, scores]) => {
  const avg = scores.reduce((a, b) => a + b, 0) / (scores.length || 1);
  return scores.map(s => s - avg);
});
const weeklySd = residuals.length > teamIds.length
  ? Math.max(15, Math.sqrt(residuals.reduce((a, r) => a + r * r, 0) / (residuals.length - teamIds.length)))
  : 25;

// Future weeks aren't just more of the same:
// - Rosters change. Each team's edge over (or gap below) the league average
//   shrinks the further ahead the week is, and fastest for teams with the best
//   waiver priority (usually the teams at the bottom, who can use the wire).
// - Byes and injuries add week-to-week variance beyond what's been observed.
// - In NFL weeks 17-18 many starters rest, so those weeks are much noisier.
const RETENTION_BEST_PRIORITY = 0.88;  // per week ahead, for waiver priority #1
const RETENTION_WORST_PRIORITY = 0.96; // per week ahead, for the last priority
const BYES_AND_INJURIES_SD = 1.15;
const RESTING_STARTERS_SD = 1.4;
const waiverRank = new Map((teamData.teams || []).map(t => [Number(t.id), Number(t.waiverRank) || teamIds.length]));
const retention = id => {
  const share = teamIds.length > 1 ? (waiverRank.get(id) - 1) / (teamIds.length - 1) : 1; // 0 = first priority
  return RETENTION_BEST_PRIORITY + (RETENTION_WORST_PRIORITY - RETENTION_BEST_PRIORITY) * Math.min(1, Math.max(0, share));
};
const formMean = (id, week) => leagueMean + (teamMean(id) - leagueMean) * retention(id) ** Math.max(0, week - currentWeek);
// Playoff weeks lean on rosters (Jim, 2026-12-09): each team's best lineup from ESPN's player projections for that
// week (fetch-playoff-projections.js: byes, matchups, injury returns), blended with its season form, which carries
// what projections miss (streaming, a manager's knack). Regular-season weeks use form alone.
const ROSTER_WEIGHT = 0.7;
const rosterPoints = (id, week) => {
  const p = week > regularSeasonWeeks && playoffProjections?.season === Number(settings.seasonId) ? playoffProjections.weeks?.[week]?.[id]?.points : null;
  return Number(p) > 0 ? Number(p) : null;
};
const weekMean = (id, week) => {
  const roster = rosterPoints(id, week);
  return roster == null ? formMean(id, week) : ROSTER_WEIGHT * roster + (1 - ROSTER_WEIGHT) * formMean(id, week);
};
const weekSd = week => weeklySd * BYES_AND_INJURIES_SD * (week >= 17 ? RESTING_STARTERS_SD : 1);
const simulateScore = (id, week) => weekMean(id, week) + weekSd(week) * normal();

// The week in progress uses the live scoreboard: each team's projected final
// and the spread from its own simulation.
const liveWeek = scoreboard && Number(scoreboard.week) === currentWeek && remainingWeeks.includes(currentWeek)
  ? new Map((scoreboard.scores || []).map(s => [Number(s.teamId), { mean: Number(s.projectionAverage ?? s.score), sd: Number(s.projectionSd || 0), floor: Number(s.score) }]))
  : null;

// Standing so far: points for, wins (head-to-head plus the weekly median win),
// and raffle tickets (each week's highest score).
const base = new Map(teamIds.map(id => [id, { pointsFor: 0, wins: 0, tickets: 0 }]));
for (const week of completedWeeks) {
  const weekGames = games.filter(g => g.week === week);
  const scores = weekGames.flatMap(g => [[g.home, g.homeScore], [g.away, g.awayScore]]);
  addWeek(base, weekGames, new Map(scores));
}
function addWeek(table, weekGames, scoreByTeam) {
  const sorted = [...scoreByTeam.values()].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
  let top = null;
  for (const [id, score] of scoreByTeam) {
    const row = table.get(id);
    if (!row) continue;
    row.pointsFor += score;
    if (score > median) row.wins += 1;
    if (!top || score > top[1]) top = [id, score];
  }
  for (const g of weekGames) {
    const h = scoreByTeam.get(g.home), a = scoreByTeam.get(g.away);
    if (h > a) table.get(g.home).wins += 1;
    else if (a > h) table.get(g.away).wins += 1;
  }
  if (top) table.get(top[0]).tickets += 1;
}

const rng = seededRng([currentWeek, [...base.values()], scoreboard?.lastUpdated || null]);
const normal = () => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-12))) * Math.cos(2 * Math.PI * rng());
const counts = new Map(teamIds.map(id => [id, { playoffs: 0, bye: 0, top: 0, last: 0, seedSum: 0, seeds: teamIds.map(() => 0), pointsSum: 0, raffle: 0, title: 0, second: 0, third: 0, ultimateLoser: 0, losersCup: 0 }]));

// Postseason, simulated in full each run. Championship: #3v#6 and #4v#5 in
// week 15, then #1 plays the 4/5 winner and #2 the 3/6 winner (no reseeding, Jim 2026-12-15), final in
// week 17. Ultimate Loser (lower score advances): non-playoff seeds 12..7 as
// #1-#6, the lower-ranked week-15 loser #7 and the higher-ranked #8; 1v8, 2v7,
// 3v6, 4v5 in week 16, reseeded semifinals in week 17, final in week 18.
// Losers' Cup ($100, Jim 2026-12-09): the week-16 winners play the same way, higher score advancing.
// Scores already played on ESPN are used as-is. Only for the league's shape:
// 12 teams, 6 in the playoffs.
const bracketFits = teamIds.length === 12 && playoffTeamCount === 6;
const actualScores = new Map();
for (const m of matchupData.schedule || []) {
  if (!(m.winner === "HOME" || m.winner === "AWAY")) continue;
  for (const side of [m.home, m.away]) if (side?.teamId) actualScores.set(`${m.matchupPeriodId}-${side.teamId}`, Number(side.totalPoints || 0));
}
// The losers' bracket games ESPN doesn't schedule (week 18 above all): their final scores from calculate-stats.js
// (playoffs.json, as of its last run), for the Roads to Redemption and Humiliation (Jim, 2026-12-15).
{
  const playoffsFile = await readJson("data/current/playoffs.json").catch(() => null);
  const idByTeamName = new Map([...teamName].map(([id, name]) => [name, id]));
  const ul = playoffsFile?.ultimateLoser;
  for (const g of [...(ul?.schedule || []), ...(ul?.losersCup?.schedule || [])]) {
    if (!g.winner || g.homeScore == null || g.awayScore == null) continue;
    for (const [team, score] of [[g.homeTeam, g.homeScore], [g.awayTeam, g.awayScore]]) {
      const id = idByTeamName.get(String(team || "").trim()), k = `${g.week}-${id}`;
      if (id != null && !actualScores.has(k)) actualScores.set(k, Number(score));
    }
  }
}
function simulatePostseason(seedOrder) {
  const seedOf = id => seedOrder.indexOf(id) + 1;
  const score = (id, week) => actualScores.get(`${week}-${id}`) ?? simulateScore(id, week);
  // Returns [advancing, eliminated]; ties go to the first (higher-seeded) team.
  const play = (a, b, week, lowerAdvances) => {
    const sa = score(a, week), sb = score(b, week);
    return (lowerAdvances ? sa <= sb : sa >= sb) ? [a, b] : [b, a];
  };
  const qfWeek = regularSeasonWeeks + 1;
  const [winner36, loser36] = play(seedOrder[2], seedOrder[5], qfWeek, false);
  const [winner45, loser45] = play(seedOrder[3], seedOrder[4], qfWeek, false);
  const [finalist1, semiLoser1] = play(seedOrder[0], winner45, qfWeek + 1, false);
  const [finalist2, semiLoser2] = play(seedOrder[1], winner36, qfWeek + 1, false);
  const [champion, runnerUp] = play(finalist1, finalist2, qfWeek + 2, false);
  const [third] = play(semiLoser1, semiLoser2, qfWeek + 2, false);   // third-place game, same week as the final

  // The Losers' Cup (Jim, 2026-12-17: Option A, mirrors the playoffs): 7th-12th; week 15 10th v 11th and 9th v
  // 12th, week 16 7th v the 10/11 winner and 8th v the 9/12 winner, week 17 the final; ties go to the better team.
  // The Ultimate Loser, "win once and you're safe" (Jim, 2026-12-22): from week 15 on, win any game and you're out of
  // it; the last team without a win is the Ultimate Loser. Each week reseeds by regular-season finish: week 16
  // the four week-15 losers, best v worst and the middle two (Jim, 2026-12-22); week 17 whoever's still winless (the two 0-2 teams, plus 7th and 8th if they
  // lost their Cup semis): two play, and that's it; three, the worst-ranked gets a free pass to the week 18 final (one
  // fewer chance to get safe: the losingest team all year, Jim 2026-12-22) and the other two play; four, best v worst
  // and the middle two, losers to week 18. Ties go against the worse regular-season team. bracketSim.js plays the same.
  const c = seedOrder.slice(6);
  const better = (a, b) => seedOf(a) < seedOf(b) ? [a, b] : [b, a], worse = (a, b) => better(a, b).reverse();
  const [w1011, l1011] = play(c[3], c[4], qfWeek, false), [w912, l912] = play(c[2], c[5], qfWeek, false);
  const [cupF1, cupSl1] = play(c[0], w1011, qfWeek + 1, false), [cupF2, cupSl2] = play(c[1], w912, qfWeek + 1, false);
  const [losersCup] = play(...better(cupF1, cupF2), qfWeek + 2, false);
  const ulLose = (a, b, week) => play(...worse(a, b), week, true)[0];
  const v = [l1011, l912, loser45, loser36].sort((a, b) => seedOf(a) - seedOf(b));   // best first
  const down1 = ulLose(v[0], v[3], qfWeek + 1), down2 = ulLose(v[1], v[2], qfWeek + 1);
  const byeLosers = [[c[0], cupSl1], [c[1], cupSl2]].filter(([bye, lost]) => bye === lost).map(([bye]) => bye);
  const w = [down1, down2, ...byeLosers].sort((a, b) => seedOf(a) - seedOf(b));   // best first
  const ultimateLoser = w.length === 2 ? ulLose(w[0], w[1], qfWeek + 2)
    : w.length === 3 ? ulLose(ulLose(w[0], w[1], qfWeek + 2), w[2], qfWeek + 3)
    : ulLose(ulLose(w[0], w[3], qfWeek + 2), ulLose(w[1], w[2], qfWeek + 2), qfWeek + 3);
  return { champion, runnerUp, third, ultimateLoser, losersCup };
}

// This week's matchups, for the League Wire's PLAYOFF SWING: each team's
// playoff odds in the simulations where the home team wins vs loses.
const thisWeekGames = remainingWeeks.includes(currentWeek) ? games.filter(g => g.week === currentWeek) : [];
// Also the #1 and last seeds, for CLINCH WATCH.
const bucket = () => ({ n: 0, home: 0, away: 0, homeTop: 0, awayTop: 0, homeLast: 0, awayLast: 0, homeBye: 0, awayBye: 0 });
const cond = thisWeekGames.map(() => [bucket(), bucket()]);   // [away won, home won]
// Each team's odds by its wins this week (0, 1 or 2: head-to-head + the median), Jim 2026-10-26: "what would 2 wins do?"
const byWins = new Map(teamIds.map(id => [id, [0, 1, 2].map(() => ({ n: 0, playoffs: 0, bye: 0 }))]));

for (let sim = 0; sim < SIMULATIONS; sim++) {
  const table = new Map([...base].map(([id, row]) => [id, { ...row }]));
  let thisWeek = null;
  for (const week of remainingWeeks) {
    const weekGames = games.filter(g => g.week === week);
    const scores = new Map();
    for (const id of teamIds) {
      const live = week === currentWeek ? liveWeek?.get(id) : null;
      scores.set(id, live ? Math.max(live.floor - 10, live.mean + live.sd * normal()) : simulateScore(id, week));
    }
    addWeek(table, weekGames, scores);
    if (week === currentWeek) thisWeek = scores;
  }
  const order = [...table.entries()].sort(bySeed);
  order.forEach(([id, row], index) => {
    const c = counts.get(id);
    if (index < playoffTeamCount) c.playoffs++;
    if (index < byeCount) c.bye++;
    if (index === 0) c.top++;
    if (index === order.length - 1) c.last++;
    c.seedSum += index + 1;
    c.seeds[index]++;
    c.pointsSum += row.pointsFor;
  });
  if (thisWeek) {
    const inPlayoffs = new Set(order.slice(0, playoffTeamCount).map(([id]) => id));
    const top = order[0][0], last = order[order.length - 1][0];
    const inBye = new Set(order.slice(0, byeCount).map(([id]) => id));
    const sorted = [...thisWeek.values()].sort((a, b) => a - b), mid = sorted.length / 2;
    const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
    const h2h = new Map(thisWeekGames.flatMap(g => [[g.home, thisWeek.get(g.home) > thisWeek.get(g.away)], [g.away, thisWeek.get(g.away) > thisWeek.get(g.home)]]));
    for (const id of teamIds) {
      const b = byWins.get(id)[(h2h.get(id) ? 1 : 0) + (thisWeek.get(id) > median ? 1 : 0)];
      b.n++;
      if (inPlayoffs.has(id)) b.playoffs++;
      if (inBye.has(id)) b.bye++;
    }
    thisWeekGames.forEach((g, i) => {
      const c = cond[i][thisWeek.get(g.home) > thisWeek.get(g.away) ? 1 : 0];
      c.n++;
      if (inPlayoffs.has(g.home)) c.home++;
      if (inPlayoffs.has(g.away)) c.away++;
      if (top === g.home) c.homeTop++;
      if (top === g.away) c.awayTop++;
      if (last === g.home) c.homeLast++;
      if (last === g.away) c.awayLast++;
      if (inBye.has(g.home)) c.homeBye++;
      if (inBye.has(g.away)) c.awayBye++;
    });
  }
  const totalTickets = [...table.values()].reduce((a, r) => a + r.tickets, 0);
  if (totalTickets) for (const [id, row] of table) counts.get(id).raffle += row.tickets / totalTickets;
  if (bracketFits) {
    const { champion, runnerUp, third, ultimateLoser, losersCup } = simulatePostseason(order.map(([id]) => id));
    counts.get(champion).title++;
    counts.get(runnerUp).second++;
    counts.get(third).third++;
    counts.get(ultimateLoser).ultimateLoser++;
    counts.get(losersCup).losersCup++;
  }
}

// As it stands (Jim, 2026-10-26): the same simulation with this week frozen at
// the points scored so far, as if the week ended now. Standings' "As it stands"
// view shows these odds; "Live" shows the ones above (projected finals).
let standsCounts = null;
if (liveWeek) {
  standsCounts = new Map(teamIds.map(id => [id, { playoffs: 0, bye: 0, title: 0, ultimateLoser: 0, losersCup: 0, raffle: 0, seedSum: 0, pointsSum: 0 }]));
  for (let sim = 0; sim < SIMULATIONS; sim++) {
    const table = new Map([...base].map(([id, row]) => [id, { ...row }]));
    for (const week of remainingWeeks) {
      const scores = new Map(teamIds.map(id => [id, week === currentWeek ? liveWeek.get(id)?.floor ?? 0 : simulateScore(id, week)]));
      addWeek(table, games.filter(g => g.week === week), scores);
    }
    const order = [...table.entries()].sort(bySeed);
    order.forEach(([id, row], index) => {
      const c = standsCounts.get(id);
      if (index < playoffTeamCount) c.playoffs++;
      if (index < byeCount) c.bye++;
      c.seedSum += index + 1;
      c.pointsSum += row.pointsFor;
    });
    const totalTickets = [...table.values()].reduce((a, r) => a + r.tickets, 0);
    if (totalTickets) for (const [id, row] of table) standsCounts.get(id).raffle += row.tickets / totalTickets;
    if (bracketFits) {
      const { champion, ultimateLoser, losersCup } = simulatePostseason(order.map(([id]) => id));
      standsCounts.get(champion).title++;
      standsCounts.get(ultimateLoser).ultimateLoser++;
      standsCounts.get(losersCup).losersCup++;
    }
  }
}

// Once the regular season is over, results are exact.
const odds = count => remainingWeeks.length ? possibleOdds(count) : round(count / SIMULATIONS * 100);
// Sure things read 100 or 0 (Jim, 2026-12-03: "these can be 100 / 0 once we're mathematically in / eliminated"):
// the smoothing above keeps open odds inside 0.5–99.5, so a math clinch or elimination (lib/clinch.js, from the
// results locked so far) overrides it, for a playoff spot and for a bye.
const sureOf = spots => mathStatus({ teams: teamIds.map(id => ({ teamId: id, wins: base.get(id).wins, open: 0 })), gamesLeft: 2 * remainingWeeks.length, spots });
const sure = { playoffs: sureOf(playoffTeamCount), bye: sureOf(byeCount) };
const settled = (kind, id, pct) => sure[kind].get(id)?.clinched ? 100 : sure[kind].get(id)?.eliminated ? 0 : pct;
const teams = teamIds.map(id => {
  const c = counts.get(id);
  return {
    teamId: id,
    team: teamName.get(id) || `Team ${id}`,
    pointsFor: round(base.get(id).pointsFor),
    projectedPointsFor: round(c.pointsSum / SIMULATIONS),
    averageSeed: round(c.seedSum / SIMULATIONS),
    // Share of simulations at each seed, #1 first, for Seeds in Play (Jim, 2026-12-06); 0 = never came up.
    seedOdds: c.seeds.map(n => round(n / SIMULATIONS * 100)),
    playoffOdds: settled("playoffs", id, odds(c.playoffs)),
    byeOdds: settled("bye", id, odds(c.bye)),
    topSeedOdds: odds(c.top),
    lastSeedOdds: odds(c.last),
    // Share of simulations each team ends as champion / Ultimate Loser; each
    // column sums to 100%.
    titleOdds: bracketFits ? round(c.title / SIMULATIONS * 100) : null,
    // 2nd and 3rd place (payouts, for Expected winnings on the pinned card)
    secondOdds: bracketFits ? round(c.second / SIMULATIONS * 100) : null,
    thirdOdds: bracketFits ? round(c.third / SIMULATIONS * 100) : null,
    ultimateLoserOdds: bracketFits ? round(c.ultimateLoser / SIMULATIONS * 100) : null,
    losersCupOdds: bracketFits ? round(c.losersCup / SIMULATIONS * 100) : null,
    raffleOdds: round(c.raffle / SIMULATIONS * 100)
  };
}).sort((a, b) => b.playoffOdds - a.playoffOdds || a.averageSeed - b.averageSeed);

// Odds snapshots for the League Wire's STOCK REPORT: each team's odds at the
// start of this week (carried through the week), and last week's start and
// end (saved when the week rolls over).
const snapshotOf = list => Object.fromEntries(list.map(t => [String(t.teamId), { playoffOdds: t.playoffOdds, titleOdds: t.titleOdds, ultimateLoserOdds: t.ultimateLoserOdds, losersCupOdds: t.losersCupOdds, byeOdds: t.byeOdds,
  raffleOdds: t.raffleOdds, projectedPointsFor: t.projectedPointsFor, averageSeed: t.averageSeed }]));
const previousOdds = await readFile("data/current/season-odds.json", "utf8").then(JSON.parse).catch(() => null);
let weekStart, lastWeek = previousOdds?.lastWeek || null;
if (previousOdds && Number(previousOdds.week) === currentWeek) {
  weekStart = previousOdds.weekStart || snapshotOf(teams);
} else {
  if (previousOdds?.teams?.length && previousOdds.weekStart) {
    lastWeek = { week: Number(previousOdds.week), start: previousOdds.weekStart, end: snapshotOf(previousOdds.teams) };
  }
  weekStart = snapshotOf(teams);
}

// The 100-Yard Rush (Jim, 2026-11-24: "track their surges or setbacks", with replays of the week and the season).
// Clinched / eliminated, mathematically, from the results locked so far: the field's touchdown and safety.
const mathOf = (wins, weeksLeft) => {
  const status = mathStatus({ teams: teamIds.map(id => ({ teamId: id, wins: wins.get(id), open: 0 })), gamesLeft: 2 * weeksLeft, spots: playoffTeamCount });
  return Object.fromEntries([...status].filter(([, s]) => s.clinched || s.eliminated).map(([id, s]) => [String(id), s.clinched ? "clinched" : "eliminated"]));
};
const math = mathOf(new Map([...base].map(([id, row]) => [id, row.wins])), remainingWeeks.length);

// Week trail: each team's playoff odds every time someone's moved half a point or more this week (from the restored
// copy, so it carries across live runs), [time, odds in `ids` order]. Thinned past TRAIL_MAX, keeping the ends.
const TRAIL_MAX = 300;
const pathRound = n => Math.round(Number(n) * 10) / 10;
const oddsById = new Map(teams.map(t => [t.teamId, t.playoffOdds]));
const nowOdds = teamIds.map(id => pathRound(oddsById.get(id)));
const prevTrail = previousOdds && Number(previousOdds.week) === currentWeek && String(previousOdds.weekTrail?.ids) === String(teamIds) ? previousOdds.weekTrail : null;
const trailPoints = prevTrail ? [...prevTrail.points]
  : [[null, ...teamIds.map(id => pathRound(weekStart[String(id)]?.playoffOdds ?? oddsById.get(id)))]];
// Only live game action (Jim, 2026-11-24: "replay the entire stream of live game action", not roster moves between
// games): points are added only while a game is on, and none before the week's first kickoff.
const firstKickoff = Math.min(...(scoreboard?.nflGames || []).map(g => Date.parse(g.kickoff)).filter(Number.isFinite));
const gameOn = (scoreboard?.nflGames || []).some(g => g.state === "in");
for (let i = trailPoints.length - 1; i > 0; i--) if (!(Date.parse(trailPoints[i][0]) >= firstKickoff)) trailPoints.splice(i, 1);
const lastPoint = trailPoints[trailPoints.length - 1];
if (gameOn && nowOdds.some((p, i) => Math.abs(p - lastPoint[i + 1]) >= 0.5)) trailPoints.push([scoreboard?.lastUpdated || new Date().toISOString(), ...nowOdds]);
while (trailPoints.length > TRAIL_MAX) trailPoints.splice(1, trailPoints.length - 2, ...trailPoints.slice(1, -1).filter((_, i) => i % 2));
const weekTrail = { ids: teamIds, points: trailPoints };

// Season path: playoff odds after each finished week (0 = before Week 1), each simulated knowing only the results
// up to then, with the same model. Rebuilt only when another week finishes.
const PATH_SIMULATIONS = 4000;
const lastDone = completedWeeks.length ? Math.max(...completedWeeks) : 0;
// Playoff odds knowing only weeks 1..w. With `next` ({ homeWin(game), above(id) }, in %), week w + 1 is in progress at
// those odds instead of simulated from scratch: how a past week's replay is rebuilt from its archived win and median odds.
function pathOdds(w, sims, seed, next = null) {
  const done = games.filter(g => g.completed && g.week <= w);
  const scores = new Map(teamIds.map(id => [id, []]));
  for (const g of done) { scores.get(g.home)?.push(g.homeScore); scores.get(g.away)?.push(g.awayScore); }
  const all = [...scores.values()].flat();
  const mean = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 110;
  const avg = id => (scores.get(id).reduce((a, b) => a + b, 0) + REGRESSION_WEEKS * mean) / (scores.get(id).length + REGRESSION_WEEKS);
  const res = [...scores.values()].flatMap(list => { const m = list.reduce((a, b) => a + b, 0) / (list.length || 1); return list.map(s => s - m); });
  const sd = (res.length > teamIds.length ? Math.max(15, Math.sqrt(res.reduce((a, r) => a + r * r, 0) / (res.length - teamIds.length))) : 25) * BYES_AND_INJURIES_SD;
  const start = new Map(teamIds.map(id => [id, { pointsFor: 0, wins: 0, tickets: 0 }]));
  for (const week of weeks.filter(x => x <= w)) {
    const weekGames = games.filter(g => g.week === week);
    addWeek(start, weekGames, new Map(weekGames.flatMap(g => [[g.home, g.homeScore], [g.away, g.awayScore]])));
  }
  const nextGames = next ? games.filter(g => g.week === w + 1) : [];
  const left = weeks.filter(x => x > (next ? w + 1 : w));
  const r = seededRng(seed);
  const z = () => Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
  const made = new Map(teamIds.map(id => [id, 0]));
  for (let sim = 0; sim < sims; sim++) {
    const table = new Map([...start].map(([id, row]) => [id, { ...row }]));
    if (next) {
      for (const id of teamIds) { const row = table.get(id); row.pointsFor += next.points ? next.points(id, avg(id)) : avg(id); if (r() * 100 < next.above(id)) row.wins++; }
      for (const g of nextGames) table.get(r() * 100 < next.homeWin(g) ? g.home : g.away).wins++;
    }
    for (const week of left) {
      addWeek(table, games.filter(g => g.week === week),
        new Map(teamIds.map(id => [id, mean + (avg(id) - mean) * retention(id) ** (week - w - 1) + sd * z()])));
    }
    [...table.entries()].sort(bySeed).slice(0, playoffTeamCount).forEach(([id]) => made.set(id, made.get(id) + 1));
  }
  const pct = c => left.length || next ? pathRound(ODDS_FLOOR + (100 - 2 * ODDS_FLOOR) * (c + 1) / (sims + 2)) : pathRound(c / sims * 100);
  return { odds: teamIds.map(id => pct(made.get(id))), wins: new Map([...start].map(([id, row]) => [id, row.wins])), left: left.length };
}
function pathFrame(w) {
  const { odds, wins } = pathOdds(w, PATH_SIMULATIONS, ["rush", w, lastDone]);
  return { week: w, odds, math: mathOf(wins, weeks.filter(x => x > w).length) };
}
const prevPath = previousOdds?.seasonPath;
const seasonPath = prevPath && prevPath.through === lastDone && String(prevPath.ids) === String(teamIds) ? prevPath
  : { through: lastDone, ids: teamIds, frames: Array.from({ length: lastDone + 1 }, (_, w) => pathFrame(w)) };

// Last week's trail (Jim, 2026-11-24: "replay last week" until this week's first game starts): the live trail
// saved when the week rolled over, or, for a week without one, rebuilt from the week archive: at each saved moment,
// the season simulated with that week's head-to-head odds (winHistory) and median odds (the Thursday forecast, then
// each swing play's), from the start of the week (the season path's frame) to its final.
const REBUILD_POINTS = 200, REBUILD_SIMULATIONS = 2000, REBUILD_VERSION = 7;
const weekArchive = await readJson("data/current/week-archive.json").catch(() => null);
// A finished week's live stream from the week archive: the state (each team's head-to-head and median odds) after
// every event, and the playoff odds at any of those states. null for a week the archive doesn't cover.
function weekStream(w) {
  const saved = weekArchive?.weeks?.[String(w)];
  const history = saved?.winHistory || [];
  if (!history.length || !seasonPath.frames[w - 1] || !seasonPath.frames[w]) return null;
  const idByName = new Map([...teamName].map(([id, name]) => [name, id]));
  const above = new Map(teamIds.map(id => [id, Number(saved.forecasts?.thu?.teams?.[String(id)]?.above ?? 50)]));
  const win = new Map(teamIds.map(id => [id, Number(saved.forecasts?.thu?.teams?.[String(id)]?.win ?? 50)]));
  const opponent = new Map(games.filter(g => g.week === w).flatMap(g => [[g.home, g.away], [g.away, g.home]]));
  // The whole stream of live game action (Jim, 2026-11-24): every swing play (its team's win and median odds after
  // the play) and every saved win-odds moment, from the first kickoff (the Thursday forecast is saved when the first
  // game starts). The saved moments thin out as a week goes on; the plays don't.
  const kickoff = Date.parse(saved.forecasts?.thu?.at || "") || 0;
  const events = [
    ...(saved.plays || []).filter(p => p.wallclock).map(p => ({ t: p.wallclock, play: p })),
    ...history.map(h => ({ t: h.t, p: h.p }))
  ].filter(e => Date.parse(e.t) >= kickoff).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const snaps = events.map(e => {
    if (e.p) for (const id of teamIds) if (e.p[String(id)] != null) win.set(id, Number(e.p[String(id)]));
    // Plays move the odds by their shifts (the plays' own after-odds can be stale: they're walked back from the odds
    // when they were fetched); the saved moments re-anchor the head-to-head odds.
    const m = e.play?.momentum, md = e.play?.median, clamp = x => Math.min(99.5, Math.max(0.5, x));
    if (m?.towardTeamId && m.shift && win.has(m.towardTeamId)) {
      win.set(m.towardTeamId, clamp(win.get(m.towardTeamId) + Number(m.shift)));
      if (opponent.has(m.towardTeamId)) win.set(opponent.get(m.towardTeamId), 100 - win.get(m.towardTeamId));
    }
    if (md?.team && md.shift && idByName.has(md.team)) above.set(idByName.get(md.team), clamp(above.get(idByName.get(md.team)) + Number(md.shift)));
    return { t: e.t, win: new Map(win), above: new Map(above) };
  });
  if (!snaps.length) return null;
  // The shifts drift (the median odds have no saved moments to re-anchor them), so each team's miss at the end, against
  // how its week actually went, is spread back over the week: the stream lands on the real results.
  const end = snaps[snaps.length - 1], t0 = Date.parse(snaps[0].t), t1 = Date.parse(end.t);
  const final = saved.finals || {};
  const miss = (key, flag) => new Map(teamIds.map(id => [id, final[String(id)] ? (final[String(id)][flag] ? 99.5 : 0.5) - end[key].get(id) : 0]));
  const winMiss = miss("win", "won"), aboveMiss = miss("above", "above");
  const actual = new Map(games.filter(g => g.week === w && g.completed).flatMap(g => [[g.home, g.homeScore], [g.away, g.awayScore]]));
  const oddsAt = sn => {
    const f = t1 > t0 ? (Date.parse(sn.t) - t0) / (t1 - t0) : 1;
    const fix = (map, missBy) => id => Math.min(99.5, Math.max(0.5, map.get(id) + missBy.get(id) * f));
    const homeWin = fix(sn.win, winMiss), aboveOf = fix(sn.above, aboveMiss);
    // Points for (the tiebreaker) moves from the team's average toward what it really scored.
    const pointsFor = (id, avg) => avg + f * ((actual.get(id) ?? avg) - avg);
    return pathOdds(w - 1, REBUILD_SIMULATIONS, ["rush-week", w, sn.t], { homeWin: g => homeWin(g.home), above: aboveOf, points: pointsFor }).odds;
  };
  return { snaps, oddsAt, end: end.t };
}
function rebuildWeek(w) {
  const stream = weekStream(w);
  if (!stream) return null;
  const { snaps, oddsAt } = stream;
  const step = Math.max(1, snaps.length / REBUILD_POINTS);
  const picked = [...new Set(Array.from({ length: Math.min(snaps.length, REBUILD_POINTS) }, (_, i) => Math.floor(i * step)).concat(snaps.length - 1))];
  const points = [[null, ...seasonPath.frames[w - 1].odds], ...picked.map(i => [snaps[i].t, ...oddsAt(snaps[i])])];
  points.push([stream.end, ...seasonPath.frames[w].odds]);
  return { week: w, rebuilt: REBUILD_VERSION, ids: teamIds, points };
}

// Checkpoints within each archived week, for the season replay (Jim, 2026-11-24: "odds at start, after TNF, after
// Sunday morning slate, after Sunday afternoon slate, after SNF and after MNF"): the stream's state at fixed Eastern
// times (Sunday 9 AM, 4:20 PM, 8 PM, Monday 8 AM); the start and the final are the season path's own frames.
const SLOTS_VERSION = 1;
const SLOTS = [["TNF", 0, 9, 0], ["Sunday early games", 0, 16, 20], ["Sunday late games", 0, 20, 0], ["SNF", 1, 8, 0]];
const etParts = t => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hour12: false })
  .formatToParts(new Date(t)).map(p => [p.type, p.value]));
const etTime = (y, m, d, hh, mm) => [4, 5].map(off => Date.UTC(y, m - 1, d, hh + off, mm)).find(t => Number(etParts(t).hour) % 24 === hh) ?? Date.UTC(y, m - 1, d, hh + 5, mm);
function weekSlots(w) {
  const stream = weekStream(w);
  if (!stream) return null;
  // The Sunday on or after the first kickoff, in Eastern time.
  const first = Date.parse(stream.snaps[0].t);
  let day = first;
  for (let i = 0; i < 7 && etParts(day).weekday !== "Sun"; i++) day += 86400000;
  const sun = etParts(day);
  const out = [];
  let last = -1;
  for (const [label, plus, hh, mm] of SLOTS) {
    const at = etTime(Number(sun.year), Number(sun.month), Number(sun.day) + plus, hh, mm);
    if (at >= Date.parse(stream.end)) break;
    let i = last;
    while (i + 1 < stream.snaps.length && Date.parse(stream.snaps[i + 1].t) <= at) i++;
    if (i === last || i < 0) continue;   // nothing happened in this slot
    last = i;
    out.push({ slot: label, t: new Date(at).toISOString(), odds: stream.oddsAt(stream.snaps[i]) });
  }
  return out;
}
if (seasonPath.slotsVersion !== SLOTS_VERSION) {
  seasonPath.slots = Object.fromEntries(seasonPath.frames.filter(f => f.week > 0).map(f => [String(f.week), weekSlots(f.week)]).filter(([, x]) => x?.length));
  seasonPath.slotsVersion = SLOTS_VERSION;
}
const finished = previousOdds && Number(previousOdds.week) === currentWeek - 1 && previousOdds.weekTrail?.points?.length > 2 ? previousOdds.weekTrail : null;
const lastWeekTrail = finished ? { week: currentWeek - 1, ids: finished.ids, points: finished.points }
  : Number(previousOdds?.lastWeekTrail?.week) === currentWeek - 1 && [undefined, REBUILD_VERSION].includes(previousOdds.lastWeekTrail.rebuilt) ? previousOdds.lastWeekTrail
  : currentWeek > 1 && completedWeeks.includes(currentWeek - 1) ? rebuildWeek(currentWeek - 1) : null;

await writeFile("data/current/season-odds.json", JSON.stringify({
  week: currentWeek,
  lastUpdated: new Date().toISOString(),
  simulations: SIMULATIONS,
  remainingWeeks,
  seeding: "record, points for breaks ties",
  playoffTeamCount,
  teams,
  weekStart,
  lastWeek,
  // The 100-Yard Rush: math clinches, this week's trail, and the season's path (each with odds in `ids` order).
  math,
  weekTrail,
  lastWeekTrail,
  seasonPath,
  // Playoff weeks by roster (Jim, 2026-12-09), for Path to the Title: per week, each team's best-lineup projection
  // from ESPN's player projections and its top three starters ([name, points]). The sims use weekMean (blended).
  rosterProjections: playoffProjections?.season === Number(settings.seasonId) ? {
    updatedAt: playoffProjections.updatedAt,
    weeks: Object.fromEntries(Object.entries(playoffProjections.weeks || {}).map(([w, teams]) => [w, Object.fromEntries(Object.entries(teams)
      .map(([id, t]) => [id, { points: round(t.points), top: (t.starters || []).slice(0, 3).map(([n, , pts]) => [n, round(pts)]) }]))]))
  } : null,
  // The model in small, for the field's dice (Jim, 2026-11-24): each press rolls one more remaining week in the browser.
  // Per team (in `ids` order): wins and points so far; each week's expected score; this week's live [mean, sd, floor].
  dice: {
    ids: teamIds, spots: playoffTeamCount, played: completedWeeks.length, weeks: remainingWeeks,
    games: remainingWeeks.map(w => games.filter(g => g.week === w).map(g => [g.home, g.away])),
    base: teamIds.map(id => [base.get(id).wins, round(base.get(id).pointsFor)]),
    mean: remainingWeeks.map(w => teamIds.map(id => round(weekMean(id, w)))),
    sd: remainingWeeks.map(w => round(weekSd(w))),
    live: liveWeek ? teamIds.map(id => { const l = liveWeek.get(id); return l ? [round(l.mean), round(l.sd), round(l.floor)] : null; }) : null,
    // The playoff weeks, for the what-if bracket (Jim, 2026-12-03): each week's expected score and spread, scores
    // already final on ESPN, and the week in progress live ([mean, sd, floor], as above).
    post: bracketFits ? (() => {
      // Week 18 too (Jim, 2026-12-15): the losers' brackets' final, for the Roads to Redemption and Humiliation.
      const pw = [1, 2, 3, 4].map(k => regularSeasonWeeks + k);
      const postLive = scoreboard && Number(scoreboard.week) === currentWeek && pw.includes(currentWeek)
        ? new Map((scoreboard.scores || []).map(s => [Number(s.teamId), [round(Number(s.projectionAverage ?? s.score)), round(Number(s.projectionSd || 0)), round(Number(s.score))]])) : null;
      return { weeks: pw, mean: pw.map(w => teamIds.map(id => round(weekMean(id, w)))), sd: pw.map(w => round(weekSd(w))),
        actual: pw.map(w => teamIds.map(id => actualScores.get(`${w}-${id}`) ?? null)),
        live: pw.map(w => w === currentWeek && postLive ? teamIds.map(id => postLive.get(id) || null) : null) };
    })() : null
  },
  // Odds by wins this week: [0, 1, 2] wins → {playoffOdds, byeOdds, chance}; null where the sims rarely land (<1%).
  byWins: thisWeekGames.length ? Object.fromEntries([...byWins].map(([id, list]) => [String(id), list.map(b => b.n >= SIMULATIONS / 100
    ? { chance: round(b.n / SIMULATIONS * 100), playoffOdds: round(b.playoffs / b.n * 100), byeOdds: round(b.bye / b.n * 100) } : null)])) : null,
  // This week frozen at the points so far (null between weeks).
  asItStands: standsCounts ? Object.fromEntries([...standsCounts].map(([id, c]) => [String(id), {
    playoffOdds: settled("playoffs", id, odds(c.playoffs)), byeOdds: settled("bye", id, odds(c.bye)), averageSeed: round(c.seedSum / SIMULATIONS), projectedPointsFor: round(c.pointsSum / SIMULATIONS),
    titleOdds: bracketFits ? round(c.title / SIMULATIONS * 100) : null, ultimateLoserOdds: bracketFits ? round(c.ultimateLoser / SIMULATIONS * 100) : null,
    losersCupOdds: bracketFits ? round(c.losersCup / SIMULATIONS * 100) : null,
    raffleOdds: round(c.raffle / SIMULATIONS * 100) }])) : null,
  // Playoff odds for both teams in each of this week's games, by who wins.
  matchupLeverage: thisWeekGames.map((g, i) => {
    const [lost, won] = cond[i];
    const pct = (x, n) => n ? round(x / n * 100) : null;
    return { home: g.home, away: g.away, homeWins: round(won.n / SIMULATIONS * 100),
      ifHomeWins: { home: pct(won.home, won.n), away: pct(won.away, won.n) },
      ifAwayWins: { home: pct(lost.home, lost.n), away: pct(lost.away, lost.n) },
      // #1 seed and last seed by who wins
      top: { ifHomeWins: { home: pct(won.homeTop, won.n), away: pct(won.awayTop, won.n) }, ifAwayWins: { home: pct(lost.homeTop, lost.n), away: pct(lost.awayTop, lost.n) } },
      last: { ifHomeWins: { home: pct(won.homeLast, won.n), away: pct(won.awayLast, won.n) }, ifAwayWins: { home: pct(lost.homeLast, lost.n), away: pct(lost.awayLast, lost.n) } },
      bye: { ifHomeWins: { home: pct(won.homeBye, won.n), away: pct(won.awayBye, won.n) }, ifAwayWins: { home: pct(lost.homeBye, lost.n), away: pct(lost.awayBye, lost.n) } } };
  })
}, null, 2) + "\n");

console.log(`Season odds: ${remainingWeeks.length} weeks left; playoff odds ${teams.map(t => `${t.team.split(" ")[0]} ${t.playoffOdds}%`).join(", ")}.`);
