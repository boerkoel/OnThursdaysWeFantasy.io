import { readFile, writeFile } from "node:fs/promises";
import { POSITION, bestLineup } from "./lib/playoff-lineups.js";

// Playoff projections (Jim, 2026-12-09): ESPN's projection for every rostered player in each playoff week (byes,
// matchups and injury returns included), and each team's best lineup from them. Nightly (update-espn.yml);
// season-odds.js reads data/current/playoff-projections.json.
const season = process.env.ESPN_SEASON || "2026";
const leagueId = process.env.ESPN_LEAGUE_ID || "998599827";
const base = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${season}/segments/0/leagues/${leagueId}`;
const { ESPN_S2: espnS2, ESPN_SWID: swid } = process.env;
if (!espnS2 || !swid) throw new Error("Missing ESPN_S2 or ESPN_SWID.");

const settings = JSON.parse(await readFile("data/current/mSettings.json", "utf8"));
const regularSeasonWeeks = Number(settings.settings?.scheduleSettings?.matchupPeriodCount || 14);
const slotCounts = settings.settings?.rosterSettings?.lineupSlotCounts || {};
const currentWeek = Number(settings.scoringPeriodId || 1);
// The three playoff weeks plus week 18 (the losers' brackets), from this week on.
const weeks = [1, 2, 3, 4].map(k => regularSeasonWeeks + k).filter(w => w >= currentWeek);

async function playersFor(week) {
  const url = `${base}?view=kona_player_info&scoringPeriodId=${week}`;
  const filter = { players: { filterStatus: { value: ["ONTEAM"] }, limit: 400, sortPercOwned: { sortPriority: 1, sortAsc: false } } };
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "OnThursdaysWeFantasy/1.0",
    Cookie: `espn_s2=${espnS2}; SWID=${swid}`, "X-Fantasy-Filter": JSON.stringify(filter) } });
  if (!response.ok) throw new Error(`ESPN projections for week ${week}: ${response.status}`);
  return (await response.json()).players || [];
}

const out = { season: Number(season), updatedAt: new Date().toISOString(), weeks: {} };
for (const week of weeks) {
  const byTeam = new Map();
  for (const x of await playersFor(week)) {
    const p = x.player || {};
    const stat = (p.stats || []).find(s => s.id === `11${season}${week}`);   // ESPN's projection for that week
    if (!x.onTeamId) continue;
    const list = byTeam.get(x.onTeamId) || [];
    list.push({ name: p.fullName, pos: POSITION[p.defaultPositionId] || "?", slots: p.eligibleSlots || [], points: Math.round((stat?.appliedTotal || 0) * 100) / 100 });
    byTeam.set(x.onTeamId, list);
  }
  out.weeks[week] = Object.fromEntries([...byTeam].map(([teamId, players]) => {
    const { points, starters } = bestLineup(players, slotCounts);
    return [teamId, { points, starters: starters.map(s => [s.name, s.pos, s.points]) }];
  }));
}
await writeFile("data/current/playoff-projections.json", JSON.stringify(out, null, 2) + "\n");
console.log(`Playoff projections: weeks ${weeks.join(", ") || "none left"}`);
