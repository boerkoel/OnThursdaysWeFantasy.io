import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import metadata from "../data/current/metadata.json";
import standingsData from "../data/current/standings.json";
import awards from "../data/current/awards.json";
import raffle from "../data/current/raffle.json";
import playoffs from "../data/current/playoffs.json";
import teamsData from "../data/current/teams.json";
import weekly from "../data/current/weekly.json";
import { fetchData, fetchWeekArchive, gameState, money, pct, useLiveData } from "./lib/data.js";
import { Explain, ShareButton, ShareLink, TeamLogo, UpdatedAgo, useChangedScores } from "./components/LiveBits.jsx";
import LeagueWire from "./components/LeagueWire.jsx";
import { useRefresh } from "./components/PullToRefresh.jsx";
import TeamCards from "./components/TeamCards.jsx";
import TopTrades from "./components/TopTrades.jsx";
import ReportCards from "./components/ReportCards.jsx";
import reportCards from "../data/current/report-cards.json";
import { DeathWatch } from "./components/DeathWatch.jsx";
import SwingChart, { tippingPoint } from "./components/SwingChart.jsx";
import MatchupLineup, { LiveToggle, VsLineups, useLiveOnly } from "./components/MatchupLineup.jsx";
import RafflePodium from "./components/RafflePodium.jsx";
import WhatIfBracket from "./components/WhatIfBracket.jsx";
import SeedGrid from "./components/SeedGrid.jsx";
import PlayoffPath from "./components/PlayoffPath.jsx";
import TitlePath from "./components/TitlePath.jsx";
import PrimetimeWatch, { loneNightGame, nightPeeks, nightStakes, syncPeeks } from "./components/PrimetimeWatch.jsx";
import Sheet from "./components/Sheet.jsx";
import SurvivorTab, { survivorModel, useSurvivorFeed } from "./components/SurvivorTab.jsx";
import GamesTab from "./components/GamesTab.jsx";
import RecordBook from "./components/RecordBook.jsx";
import Notifications, { useFollowedTeams } from "./components/Notifications.jsx";
import { seriesLine } from "./lib/recordBook.js";
import { cupHolder, cupImage, isCupGame } from "./lib/glassboroCup.js";
import GuillotineArchive from "./components/GuillotineArchive.jsx";
import SurvivorArchive from "./components/SurvivorArchive.jsx";
import { useMyTeam, useTabs } from "./lib/tabs.js";
import managerLinks from "./data/manager-links.json";
import { BackToTop, SectionNav, TabBar } from "./components/Navigation.jsx";
import { AccuracyScorecard, OutcomeBar, RaceChart, outcomeScale } from "./components/OutcomeBar.jsx";
import { LOCKED, MiniNeedle, Needle, NeedleRace } from "./components/Needle.jsx";
import { driveRooting, driveScenarios } from "./lib/rooting.js";
import { useDriveAdjusted } from "./lib/liveDrives.js";
import { useWakeLock } from "./lib/wakeLock.js";
import { forkFor } from "./lib/injuryForks.js";
import { drivePeeks, medianEchoes, tdPeeks } from "./lib/tdPeeks.js";
import TvView, { SurvivorLive } from "./components/TvView.jsx";
import RushField from "./components/RushField.jsx";
import RoadToTitle, { Road } from "./components/RoadToTitle.jsx";
import { CatchUpCard, useCatchUp } from "./components/CatchUp.jsx";
import { oddsMove, shortPlay } from "./lib/playText.js";
import { pingTab, titleTap } from "./lib/usage.js";

// Standings and rest-of-season odds in one sortable table: current seed and
// record (standings.json, playoffs.json) plus simulated odds (season-odds.js).
const wl = x => Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(1);   // whole once decided
const STANDINGS_COLUMNS = [
  { key: "seed", label: "Seed", value: r => r.seed, ascending: true },
  { key: "team", label: "Team" },
  { key: "record", label: "W-L", value: r => r.winPct, show: r => r.weekWins != null
    ? <>{wl(r.wins)}-{wl(r.losses)}<small className="week-wins"> +{wl(r.weekWins)}</small></>
    : `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}` },
  { key: "pointsFor", label: "PF", value: r => r.pointsFor, show: r => money(r.pointsFor) },
  { key: "projected", label: "Proj. PF", value: r => r.projectedPointsFor, show: r => r.projectedPointsFor != null ? money(r.projectedPointsFor) : "—" },
  { key: "playoffs", label: "Playoffs", value: r => r.playoffOdds, odds: true, highlight: true },
  { key: "bye", label: "Bye", value: r => r.byeOdds, odds: true },
  { key: "title", label: "Title", value: r => r.titleOdds, odds: true, tip: "Chance of winning the championship" },
  // Back on with "win once and you're safe" (Jim, 2026-12-22).
  { key: "ultimateLoser", label: "Ult. Loser", value: r => r.ultimateLoserOdds, odds: true, bad: true, tip: "Chance of finishing as the Ultimate Loser: the last team without a postseason win" },
  { key: "losersCup", label: "L. Cup", value: r => r.losersCupOdds, odds: true, tip: "Chance of winning the Losers' Cup ($100): winning all the way through the losers' bracket" },
  { key: "raffle", label: "Raffle", value: r => r.raffleOdds, odds: true, tip: "Chance of winning the end-of-season raffle" }
];

// Prize money (Playoffs bracket, Losers' Cup and raffle).
const PAYOUTS = { first: 375, second: 225, third: 100, losersCup: 100, raffle: 100 };
const LOCKED_PCT = 99.9;   // a result this sure counts as decided (open odds stop at 99.5: simulation.js ODDS_FLOOR)

function StandingsTable({ seasonOdds, logos, liveScores = [], week }) {
  const [sortKey, setSortKey] = useState("seed");
  // Live (Jim, 2026-10-25): this week counted as it stands, with expected wins
  // (H2H win odds + above-median odds) and points so far; seeds re-ranked by
  // record (points break ties). Only while the week is in progress and not yet in standings.json.
  const scoreById = new Map(liveScores.map(s => [Number(s.teamId), s]));
  const weekInStandings = (standingsData.standings || []).some(t => Number(t.games) >= Number(week));
  const canLive = !weekInStandings && liveScores.some(s => Number(s.score) > 0);
  const [liveMode, setLiveMode] = useState("live");   // live | stands | before
  const isLive = canLive && liveMode !== "before", stands = liveMode === "stands";
  const oddsById = new Map((seasonOdds?.teams || []).map(t => [t.teamId, t]));
  const seedById = new Map([...(playoffs.seeds || []), ...(playoffs.nonPlayoffTeams || [])].map(s => [s.teamId, s.seed]));
  let rows = (standingsData.standings || []).map(t => {
    const s = scoreById.get(Number(t.id));
    // A result counts as decided once it's settled (open odds stop at 99.49 since the smoothing, Jim 2026-11-15). Live adds the
    // odds of whatever is still open; As it stands counts decided results only.
    const games = s && s.winProbability != null && s.aboveMedianProbability != null ? [Number(s.winProbability), Number(s.aboveMedianProbability)] : null;
    const locked = p => p >= LOCKED_PCT ? 1 : p <= 100 - LOCKED_PCT ? 0 : null;
    const ew = games ? games.reduce((a, p) => a + (locked(p) ?? (stands ? 0 : p / 100)), 0) : null;
    const decided = games ? (stands ? games.filter(p => locked(p) != null).length : 2) : 0;
    const live = isLive && ew != null;
    // Odds by view (Jim, 2026-10-26): Live = projected finals, As it stands = the week frozen now,
    // Before this week = the start-of-week snapshot (fields it lacks show —).
    const view = liveMode === "before" && canLive ? seasonOdds?.weekStart?.[String(t.id)]
      : isLive && stands ? seasonOdds?.asItStands?.[String(t.id)] : null;
    const viewOdds = view ? Object.fromEntries(["playoffOdds", "byeOdds", "titleOdds", "ultimateLoserOdds", "losersCupOdds", "raffleOdds", "projectedPointsFor"].map(k => [k, view[k] ?? null])) : {};
    return {
      ...(oddsById.get(t.id) || {}),
      ...viewOdds,
      teamId: t.id,
      team: t.name,
      seed: seedById.get(t.id) ?? 99,
      wins: live ? t.wins + ew : t.wins, losses: live ? t.losses + decided - ew : t.losses, ties: t.ties,
      winPct: live ? (t.wins + ew) / Math.max(1, t.wins + t.losses + decided) : t.winPct,
      pointsFor: live ? t.pointsFor + Number(s.score || 0) : t.pointsFor,
      weekWins: live ? ew : null,
      // Where the odds stood before this week (Live and As it stands), for the ▲▼ beside each.
      start: isLive ? seasonOdds?.weekStart?.[String(t.id)] || null : null
    };
  });
  if (isLive) {   // seeds go by record (H2H + median wins), points for breaks ties
    const order = [...rows].sort((a, b) => b.wins - a.wins || b.pointsFor - a.pointsFor);
    rows = rows.map(r => ({ ...r, liveSeed: order.indexOf(r) + 1, seed: order.indexOf(r) + 1, oldSeed: r.seed }));
  }
  // Each column's move this week (Jim, 2026-11-08 for the playoffs; 2026-11-09 every odds column and Proj. PF): ▲▼
  // since the start of the week, with the start (and for the playoffs, the odds by wins this week) in the tooltip.
  // Ult. Loser going up is bad news, so it's red.
  const FIELDS = { playoffs: "playoffOdds", bye: "byeOdds", title: "titleOdds", ultimateLoser: "ultimateLoserOdds", losersCup: "losersCupOdds", raffle: "raffleOdds", projected: "projectedPointsFor" };
  const weekMove = (r, c) => {
    const field = FIELDS[c.key], from = r.start?.[field], now = r[field];
    if (from == null || now == null) return null;
    const d = Math.round(Number(now) - Number(from));
    const list = c.key === "playoffs" && !stands ? seasonOdds?.byWins?.[String(r.teamId)] : null;
    const byWins = list ? " · By wins this week: " + list.map((x, k) => x ? `${k} (${pct(x.chance)} likely) ${pct(x.playoffOdds)}` : null).filter(Boolean).join(", ") : "";
    const good = c.bad ? d < 0 : d > 0;
    return <small className={"week-move" + (d === 0 ? "" : good ? " up" : " down")} title={`${c.odds ? pct(from) : money(from)} before this week${byWins}`}>
      {d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : "—"}{c.highlight ? " this wk" : ""}</small>;
  };
  const column = STANDINGS_COLUMNS.find(c => c.key === sortKey);
  const sorted = [...rows].sort((a, b) => {
    const diff = (column.value(a) ?? -1) - (column.value(b) ?? -1);
    return (column.ascending ? diff : -diff) || a.seed - b.seed;
  });
  return (
    <div className="odds-block" id="standings">
      <h3 className="survival-heading">Standings &amp; odds
        {canLive ? <span className="standings-live-toggle">
          {[["live", "Live"], ["stands", "As it stands"], ["before", "Before this week"]].map(([k, label]) =>
            <button type="button" key={k} className={liveMode === k ? "active" : ""} onClick={() => setLiveMode(k)}>{label}</button>)}
        </span> : null}</h3>
      {isLive && !stands ? <Explain lead={<><b>Live:</b> Week {week} counted as it goes. Records add this week's expected wins (+0.7), and every odds column moves with them (▲▼ since the week began). ▲▼ by a seed = seed change.</>}>W-L adds each team's expected wins this week (head-to-head and beating the median, out of 2): a result counts in full once it's decided, the rest at its odds. PF adds points so far, and seeds are re-ranked by that record (points break ties).</Explain> : null}
      {isLive && stands ? <Explain lead={<><b>As it stands:</b> only locked results count. ▲▼ = seed change this week.</>}>W-L adds only this week's results that are decided (head-to-head or the median); open games don't count yet. PF adds points so far, and seeds are re-ranked by that record (points break ties).</Explain> : null}
      <Explain lead={<>Top {playoffs.playoffTeamCount || 6} make the playoffs. Odds from {Number(seasonOdds?.simulations || 0).toLocaleString()} season simulations; click a column to sort.</>}>Seeds go by record (head-to-head + median wins), with total points breaking ties; the top {playoffs.playoffTeamCount || 6} make the playoffs and the top 2 get byes. Odds come from {Number(seasonOdds?.simulations || 0).toLocaleString()} simulations of the rest of the season, including both postseason brackets, using each team's scoring so far and, for the week in progress, live projections (Live), the points so far as if the week ended now (As it stands), or nothing from this week (Before this week). Title and Ultimate Loser odds each add up to 100%.</Explain>
      <div className="survival-table odds-table">
        <div className="odds-row survival-header">
          {STANDINGS_COLUMNS.map(c => c.value
            ? <button key={c.key} type="button" title={c.tip} className={sortKey === c.key ? "active" : ""} onClick={() => setSortKey(c.key)}>{c.label}</button>
            : <span key={c.key}>{c.label}</span>)}
        </div>
        {sorted.map(r => <div className={r.seed <= (playoffs.playoffTeamCount || 6) ? "odds-row in-playoffs" : "odds-row"} key={r.teamId}>
          <span>{r.seed === 99 ? "—" : r.seed}{r.seed <= 2 ? <em className="bye-badge">BYE</em> : null}{r.oldSeed && r.oldSeed !== 99 && r.oldSeed !== r.seed ? <small className={r.oldSeed > r.seed ? "seed-up" : "seed-down"}>{r.oldSeed > r.seed ? "▲" : "▼"}{Math.abs(r.oldSeed - r.seed)}</small> : null}</span>
          <strong><TeamLogo src={logos[r.teamId]} /><span className="odds-team"><span>{r.team}{Number(r.teamId) === cupHolder() ? <img className="cup-mini" src={cupImage} alt="Holds the Glassboro Just the Tip Trophy" title="Holds the Glassboro &quot;Just the Tip&quot; Trophy" /> : null}</span>{r.weekWins != null ? <small className="live-record">{wl(r.wins)}–{wl(r.losses)} (+{wl(r.weekWins)})</small> : null}</span></strong>
          {STANDINGS_COLUMNS.slice(2).map(c => c.highlight
            ? <b key={c.key}>{pct(c.value(r))}{weekMove(r, c)}</b>
            : <span key={c.key}>{c.odds ? pct(c.value(r)) : c.show(r)}{FIELDS[c.key] ? weekMove(r, c) : null}</span>)}
        </div>)}
      </div>
    </div>
  );
}

// A one-time hint for iPhone/iPad Safari users on how to add the home-screen
// app. Hidden once added (standalone) or dismissed.
function InstallHint() {
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.navigator.standalone || window.matchMedia?.("(display-mode: standalone)").matches;
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem("installHintDismissed") === "1"; } catch { return false; }
  });
  if (!isIos || standalone || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem("installHintDismissed", "1"); } catch {}
  };
  return (
    <div className="install-hint" role="note">
      <span>📲 Get the app: tap <b>Share</b> then <b>Add to Home Screen</b>.</span>
      <button type="button" onClick={dismiss} aria-label="Dismiss">×</button>
    </div>
  );
}

// One matchup box in a bracket.
function BracketGame({ top, bottom, note, className = "" }) {
  return (
    <div className={("bracket-game " + className).trim()}>
      <div><small>{top.label}</small><strong>{top.team}</strong></div>
      <div><small>{bottom.label}</small><strong>{bottom.team}</strong></div>
      {note ? <p className="bracket-note">{note}</p> : null}
    </div>
  );
}
// The games behind each road, for its compact bracket (Jim, 2026-12-23). The title games come from ESPN's bracket
// (who moves on: whoever shows up in the next round); the Cup and Ultimate Loser games are the site's own.
function roadBracket(kind, playoffs, scores, week) {
  const ul = playoffs?.ultimateLoser || {};
  const list = kind === "title" ? (playoffs?.schedule || []).filter(g => g.id !== "third") : kind === "redemption" ? ul.losersCup?.schedule || [] : ul.schedule || [];
  if (!list.length) return null;
  const live = new Map(scores.map(s => [s.team, s.score]));
  const later = wk => new Set(list.filter(g => g.week > wk).flatMap(g => [g.homeTeam, g.awayTeam]));
  const games = list.map(g => {
    const now = Number(g.week) === Number(week);
    const next = kind === "humiliation" ? g.loser : g.winner || (kind === "title" ? [g.homeTeam, g.awayTeam].find(t => t && later(g.week).has(t)) : null);
    return { id: g.id, week: g.week, a: g.homeTeam, b: g.awayTeam, as: g.homeScore ?? (now ? live.get(g.homeTeam) : null), bs: g.awayScore ?? (now ? live.get(g.awayTeam) : null), next };
  });
  return { games, pass: kind === "humiliation" && ul.freePass ? { week: 17, team: ul.freePass } : null };
}
const pairs = list => list.reduce((out, item, i) => (i % 2 ? out[out.length - 1].push(item) : out.push([item]), out), []);

// One side of a live matchup card.
function MatchupTeam({ team, opponent, logo, projected, flashing, dotClass }) {
  const trend = team.projectionTrend === "up" ? <span className="projection-trend up" aria-label="Projection trending up">↑</span>
    : team.projectionTrend === "down" ? <span className="projection-trend down" aria-label="Projection trending down">↓</span> : null;
  return (
    <div className={team.score >= opponent.score ? "team winning" : "team"}>
      <span className="matchup-team-name"><TeamLogo src={logo} />{team.team}</span>
      <strong className={["score-value", projected ? "projected-score" : "", flashing ? "score-flash" : ""].join(" ").trim()}>
        <span className={dotClass} aria-hidden="true"></span>{money(projected ? team.projectionAverage : team.score)}
      </strong>
      {projected ? <span className="actual-score-muted">{money(team.score)} ACT</span> : null}
      <small>PROJ {trend}{team.projectionAverage != null ? money(team.projectionAverage) : "—"}{team.winProbability != null ? <em className="matchup-probability">WIN {pct(team.winProbability)}</em> : null}</small>
    </div>
  );
}

function App() {
  const live = useDriveAdjusted(useLiveData());   // odds move with each drive between live runs
  const { scoreboard, guillotine } = live;
  const livePlayFeed = live.livePlays;
  const scores = scoreboard.scores || [];
  const [scoreSort, setScoreSort] = useState("current");
  const [medianVs, setMedianVs] = useState(false);   // the median race, head to head
  const status = gameState(scoreboard);
  const refresher = useRefresh(live.refresh, scoreboard.lastUpdated);
  const flashingScores = useChangedScores(scores);
  const [tab, goToTab] = useTabs();
  useEffect(() => { pingTab(tab); }, [tab]);   // anonymous usage counts (lib/usage.js)
  const { feed: survivorFeed } = useSurvivorFeed(scoreboard.nflGames || []);   // for the pinned team's survivor line
  const [myTeamId, setMyTeamId] = useMyTeam();
  const matchupIds = [...new Set(scores.map(s => s.matchupId))];
  const myScore = scores.find(s => Number(s.teamId) === Number(myTeamId)) || null;
  // While you were away (CatchUp.jsx; Jim, 2026-11-26): on the Dashboard, the Live tab and Watch mode.
  const catchup = useCatchUp({ week: scoreboard.week, scores, seasonOdds: live.seasonOdds });
  const myMatchupId = myScore?.matchupId ?? null;
  const seasonOddsWeeksLeft = live.seasonOdds?.remainingWeeks?.length ?? 0;
  // A matchup's key plays: the 3 that moved the odds most (win or median odds; Jim, 2026-11-02) always lead,
  // then its 5 most recent from the last 5 hours (4+ point swings, or plays that moved the odds 3%+), then the
  // week's next-biggest swings, up to 10 in all, newest first after the top 3. The win-odds swings are also
  // the 🏈 markers on the odds chart.
  // Once a matchup is decided (final, or settled), its two moments, from the week's win-odds history (Jim,
  // 2026-11-02): ✊ CLINCHED, when the winner became a heavy favorite (90%+) for good, the play that put it out of
  // reach ("Never in doubt" if they were from kickoff); and ↗ AHEAD FOR GOOD, when they went over 50% for good,
  // when that's a different play. The list runs newest first, the game's story in order, with those and the ⚡
  // three biggest swings badged rather than pulled to the top; Primetime's short list and the share card take
  // the highlights first (highlightsFor).
  const KEY_PLAY_MAX_AGE_MS = 5 * 60 * 60 * 1000;
  const KEY_PLAYS_TOP = 3;
  const KEY_PLAYS_RECENT = 5;
  const KEY_PLAYS_MAX = 10;
  const KEY_NEWS_MAX = 3;
  const BIG_SWING = 3;
  const MEDIAN_SWING_SHOWN = 2;
  const swingOf = p => Math.max(p.momentum?.shift || 0, Math.abs(p.median?.shift || 0));
  const newestFirst = (a, b) => Date.parse(b.wallclock) - Date.parse(a.wallclock);
  // When the winner's odds crossed a line for good (50: ahead; 90: out of reach), as a key play flagged with
  // flag, or with no play to point to, a note in its place.
  const CLINCH_SLACK_MS = 15 * 60 * 1000;   // a run's odds snapshot comes a few minutes after its plays
  const MOMENTS = {
    50: { flag: "goAhead", never: p => `Never trailed (${p}% before kickoff)`, at: t => `Went ahead for good ${t}` },
    90: { flag: "decider", never: p => `Never in doubt (${p}% before kickoff)`, at: t => `Put it out of reach ${t}` }
  };
  const momentOf = (winner, plays, line) => {
    const { flag, never, at } = MOMENTS[line];
    const crossed = p => p.momentum?.toward === winner.team && p.momentum.winProbability >= line && p.momentum.winProbability - p.momentum.shift < line;
    const history = scoreboard.winHistory?.week === scoreboard.week ? (scoreboard.winHistory.points || []).filter(x => Number.isFinite(Number(x.p?.[winner.teamId]))) : [];
    if (!history.length) { const p = plays.filter(crossed).sort(newestFirst)[0]; return p ? { ...p, [flag]: true } : null; }
    const below = history.findLastIndex(x => Number(x.p[winner.teamId]) < line);
    if (below < 0) return { id: `${flag}-${winner.teamId}`, [flag]: true, wallclock: history[0].t, clinchNote: never(Math.round(Number(history[0].p[winner.teamId]))) };
    const from = Date.parse(history[below].t) - CLINCH_SLACK_MS, to = Date.parse(history[below + 1]?.t || Date.now());
    const inWindow = p => Date.parse(p.wallclock) >= from && Date.parse(p.wallclock) <= to;
    const p = plays.filter(p => crossed(p) && inWindow(p)).sort(newestFirst)[0]
      || plays.filter(p => p.momentum?.toward === winner.team && inWindow(p)).sort((a, b) => b.momentum.shift - a.momentum.shift)[0];
    if (p) return { ...p, [flag]: true };
    return { id: `${flag}-${winner.teamId}`, [flag]: true, wallclock: new Date(to).toISOString(),
      clinchNote: at(new Date(to).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })) };
  };
  const keyPlaySet = matchupId => {
    const plays = (Number(livePlayFeed.week) === Number(scoreboard.week) ? livePlayFeed.plays || [] : [])
      .filter(p => Number(p.matchupId) === Number(matchupId) && p.wallclock);
    const bySwing = plays.filter(p => swingOf(p) >= 0.5).sort((a, b) => swingOf(b) - swingOf(a));
    const sides = scores.filter(x => Number(x.matchupId) === Number(matchupId));
    const winner = sides.find(x => Number(x.winProbability) >= LOCKED_PCT || (x.status === "FINAL" && sides.every(y => Number(x.score) >= Number(y.score))));
    const decider = winner ? momentOf(winner, plays, 90) : null;
    const ahead = winner ? momentOf(winner, plays, 50) : null;
    // One badge set per play: the go-ahead folds into the clinch when it's the same play (or both are notes).
    const goAhead = ahead && decider && (ahead.id === decider.id || (ahead.clinchNote && decider.clinchNote)) ? null : ahead;
    if (decider && ahead && ahead.id === decider.id) decider.goAhead = true;
    const swings = bySwing.filter(p => p.id !== decider?.id && p.id !== goAhead?.id).slice(0, KEY_PLAYS_TOP).map(p => ({ ...p, bigSwing: true }));
    const top = [...(decider ? [decider] : []), ...(goAhead ? [goAhead] : []), ...swings], topIds = new Set(top.map(p => p.id));
    const recent = plays
      .filter(p => !topIds.has(p.id) && (Math.abs(Number(p.points)) >= 4 || swingOf(p) >= BIG_SWING) && Date.now() - Date.parse(p.wallclock) <= KEY_PLAY_MAX_AGE_MS)
      .sort(newestFirst)
      .slice(0, KEY_PLAYS_RECENT);
    const chosen = new Map(recent.map(p => [p.id, p]));
    for (const p of bySwing.filter(p => !topIds.has(p.id) && swingOf(p) >= BIG_SWING)) {
      if (top.length + chosen.size >= KEY_PLAYS_MAX) break;
      chosen.set(p.id, p);
    }
    // Pregame news (📰 headlines and late scratches about this matchup's
    // starters), the newest few, kept by the League Wire in marquee.json.
    const news = (Number(live.marquee?.week) === Number(scoreboard.week) ? live.marquee.pregameNews || [] : [])
      .filter(n => Number(n.matchupId) === Number(matchupId) && n.wallclock)
      .sort(newestFirst)
      .slice(0, KEY_NEWS_MAX);
    return { top, rest: [...chosen.values(), ...news] };
  };
  // The whole list, newest first; and the highlights (clinch, go-ahead, biggest swings) for the short lists.
  const keyPlaysFor = matchupId => { const { top, rest } = keyPlaySet(matchupId); return [...top, ...rest].sort(newestFirst); };
  const highlightsFor = matchupId => { const { top, rest } = keyPlaySet(matchupId); return [...top, ...rest.sort(newestFirst)]; };
  // A key play's line: news has no points (📰 instead) and a headline already names the player.
  const playLabel = play => play.clinchNote ? (play.decider ? "✊" : "↗") : play.news ? "📰" : `${play.points > 0 ? "+" : ""}${money(play.points)}`;
  const playText = play => play.clinchNote ? (play.decider ? "Clinched: " : "Ahead for good: ") + play.clinchNote
    : (play.decider ? "✊ " : play.goAhead ? "↗ " : "") + (play.news === "headline" ? play.text : `${play.player} ${shortPlay(play)}`);
  // "X 52→58%": the play's team and its win odds before → after, for plays that moved the odds at least half a point,
  // plus its median odds when they moved 2+ ("X 52→58%, median 40→47%"; the team named when it's the other one).
  const momentumLine = play => {
    const win = play.momentum?.shift >= 0.5 ? `${play.momentum.toward} ${oddsMove(play.momentum.winProbability, play.momentum.shift)}` : null;
    const median = Math.abs(play.median?.shift || 0) >= MEDIAN_SWING_SHOWN
      ? `${win && play.median.team === play.momentum.toward ? "" : play.median.team + " "}median ${oddsMove(play.median.aboveMedianProbability, play.median.shift)}` : null;
    return [win, median].filter(Boolean).join(", ") || null;
  };

  // Standings, teams, awards, etc. are bundled and only change with the daily
  // ESPN update, so reload the page when that update's timestamp changes.
  // New code (a push) is noticed from version.json: in the background the
  // app reloads quietly; on screen it offers a refresh instead of jumping.
  const [newVersion, setNewVersion] = useState(false);
  const reloadKeepingScroll = () => {
    try { sessionStorage.setItem("preserveScrollY", String(window.scrollY)); } catch {}
    window.location.reload();
  };
  useEffect(() => {
    const checkForUpdates = async () => {
      try {
        const latest = await fetchData("metadata.json");
        if (metadata.fetchedAt && latest.fetchedAt && latest.fetchedAt !== metadata.fetchedAt) return reloadKeepingScroll();
      } catch {}
      try {
        const response = await fetch(import.meta.env.BASE_URL + "version.json?ts=" + Date.now(), { cache: "no-store" });
        const { build, time } = response.ok ? await response.json() : {};
        if (build && build !== __BUILD_ID__ && Number(time) > Number(__BUILD_TIME__) && !String(__BUILD_ID__).startsWith("dev-")) {
          if (document.hidden) reloadKeepingScroll();
          else setNewVersion(true);
        }
      } catch {}
    };
    const timer = setInterval(checkForUpdates, 60000);
    document.addEventListener("visibilitychange", checkForUpdates);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", checkForUpdates); };
  }, []);
  useEffect(() => {
    const y = sessionStorage.getItem("preserveScrollY");
    if (y != null) {
      sessionStorage.removeItem("preserveScrollY");
      requestAnimationFrame(() => window.scrollTo(0, Number(y)));
    }
  }, []);
  const sortedScores = [...scores].sort((a, b) => Number(b.score) - Number(a.score));
  const projectedSortScores = [...scores].sort((a, b) => {
    const aProjection = Number(a.projectionAverage);
    const bProjection = Number(b.projectionAverage);
    if (Number.isFinite(aProjection) && Number.isFinite(bProjection)) return bProjection - aProjection;
    if (Number.isFinite(aProjection)) return -1;
    if (Number.isFinite(bProjection)) return 1;
    return Number(b.score) - Number(a.score);
  });
  const oddsSortScores = [...scores].sort((a, b) => Number(b.aboveMedianProbability ?? -1) - Number(a.aboveMedianProbability ?? -1) || Number(b.score) - Number(a.score));
  // Expected wins this week: one for the head-to-head game, one for beating the
  // median, so win odds + above-median odds (0-2; actual wins once final).
  const expectedWins = s => s.winProbability == null || s.aboveMedianProbability == null ? null
    : (Number(s.winProbability) + Number(s.aboveMedianProbability)) / 100;
  const winsSortScores = [...scores].sort((a, b) => (expectedWins(b) ?? -1) - (expectedWins(a) ?? -1) || Number(b.score) - Number(a.score));
  const displayScores = scoreSort === "projected" ? projectedSortScores : scoreSort === "odds" ? oddsSortScores : scoreSort === "wins" ? winsSortScores : sortedScores;
  const preGame = scores.length > 0 && scores.every(s => Number(s.score) === 0 && Number(s.opponentScore) === 0);
  const currentWeekComplete = raffle.completedWeeks?.includes(scoreboard.week);
  const teamLogos = Object.fromEntries((teamsData.teams || []).map(t => [t.id, t.logo]));
  const totalRaffleTickets = (raffle.tickets || []).reduce((sum, t) => sum + Number(t.tickets || 0), 0);
  const completedHistoryWeeks = weekly.weeks || [];
  const [historyWeek, setHistoryWeek] = useState(completedHistoryWeeks.length ? completedHistoryWeeks[completedHistoryWeeks.length - 1].week : null);
  const history = completedHistoryWeeks.find(w => w.week === historyWeek);
  // Week archive (odds history and swing plays) for the recaps: loaded the
  // first time the League tab opens.
  const [weekArchive, setWeekArchive] = useState(null);
  useEffect(() => {
    if (tab !== "league" || weekArchive) return;
    fetchWeekArchive().then(setWeekArchive).catch(() => setWeekArchive({ weeks: {} }));
  }, [tab, weekArchive]);
  const historyTeamNames = Object.fromEntries((teamsData.teams || []).map(t => [t.id, t.name.trim()]));
  const historyMatchups = history?.matchups || [];
  const historyScores = historyMatchups.flatMap(m => [Number(m.homeScore || 0), Number(m.awayScore || 0)]).sort((a, b) => a - b);
  const historyAverage = historyScores.length ? historyScores.reduce((sum, score) => sum + score, 0) / historyScores.length : null;
  const historyMedian = historyScores.length ? (historyScores.length % 2 ? historyScores[Math.floor(historyScores.length / 2)] : (historyScores[historyScores.length / 2 - 1] + historyScores[historyScores.length / 2]) / 2) : null;

  // "Near median" comes from the scoreboard data: the teams just above and just
  // below the projected median, plus any with 30-70% odds of finishing above it.
  const NEAR_MEDIAN_MIN = 30;
  const NEAR_MEDIAN_MAX = 70;
  const aboveMedianOdds = s => s.aboveMedianProbability == null ? null : Number(s.aboveMedianProbability);
  // Older snapshots predate the nearMedian flag; fall back to the odds band.
  const hasNearMedianFlag = scores.some(s => "nearMedian" in s);
  const projectedMedianEdgeTeams = new Set(scores
    .filter(s => hasNearMedianFlag ? s.nearMedian : aboveMedianOdds(s) >= NEAR_MEDIAN_MIN && aboveMedianOdds(s) <= NEAR_MEDIAN_MAX)
    .map(s => s.teamId));
  const medianDotClass = s => {
    const odds = aboveMedianOdds(s);
    if (odds == null || medianOver) return "";
    if (projectedMedianEdgeTeams.has(s.teamId)) return "projection-dot yellow";
    return odds > 50 ? "projection-dot green" : "projection-dot red";
  };

  // The whole median scoreboard as one share card, in the order on screen,
  // with the projected median where the page draws it. Colors match the
  // median dots: green likely above, yellow near the median, red likely below.
  const shareScoreboard = () => {
    const sortLabel = { current: "current score", projected: "projected score", odds: "odds of beating the median", wins: "expected wins" }[scoreSort];
    const asOf = new Date(scoreboard.lastUpdated || Date.now()).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const mid = Math.floor(displayScores.length / 2);
    const colorFor = s => projectedMedianEdgeTeams.has(s.teamId) ? "#e6c85c" : Number(s.aboveMedianProbability) > 50 ? "#8fd087" : "#ef9a96";
    const lines = [];
    displayScores.forEach((s, i) => {
      if (i === mid) lines.push({ text: `— projected median ${scoreboard.projectedMedian != null ? money(scoreboard.projectedMedian) : "—"} —`, size: 24, color: "accent", weight: 800, gap: 14 });
      const text = scoreSort === "wins"
        ? `${i + 1}. ${s.team} · ${expectedWins(s) != null ? expectedWins(s).toFixed(2) : "—"} exp. wins (H2H ${pct(s.winProbability)}, median ${pct(s.aboveMedianProbability)})`
        : `${i + 1}. ${s.team} · ${scoreSort === "projected" ? `${money(s.projectionAverage)} proj (${money(s.score)} now)` : `${money(s.score)} (proj ${s.projectionAverage != null ? money(s.projectionAverage) : "—"})`} · ${pct(s.aboveMedianProbability)} above median`;
      lines.push({ text, size: 25, weight: 700, color: colorFor(s), gap: i === 0 ? 24 : i === mid ? 14 : 6 });
    });
    lines.push({ text: `Sorted by ${sortLabel}.${scoreSort === "wins" ? " Exp. wins = H2H win odds + above-median odds (2 wins available each week)." : ""} Green: likely above the median · Yellow: near it · Red: likely below.`, size: 20, color: "faint", gap: 24 });
    return { kicker: `Week ${scoreboard.week} · ${status === "FINAL" ? "Final" : "As of " + asOf}`, title: "Median scoreboard", lines };
  };

  // Matchups: a compact row each (yours first, then teams you follow). Tap a
  // row for the detail sheet, which shows either the odds & plays or the
  // lineups (the choice sticks) and swipes through every matchup.
  const followedTeams = useFollowedTeams();
  const [openMatchup, setOpenMatchup] = useState(null);
  const [statSheet, setStatSheet] = useState(null);   // "median" | "ticket": the Dashboard needles' pop-ups
  // No median wins or raffle tickets in the playoffs (Jim, 2026-12-17): their panels and needles go once the playoff model is in.
  const medianOver = Boolean(live.seasonOdds?.dice?.post);
  const noRaces = t => medianOver ? { ...t, aboveMedianProbability: null, topScoreProbability: null } : t;   // for the night-game stakes
  const [detailView, setDetailView] = useState("odds");
  const pairOf = matchupId => { const pair = scores.filter(s => s.matchupId === matchupId); return pair.length === 2 ? pair : null; };
  const isFollowed = matchupId => Boolean(pairOf(matchupId)?.some(t => followedTeams.includes(Number(t.teamId))));
  // League Wire: tapping a story opens the card it's about. A main-league team
  // named in it opens that team's matchup; guillotine stories go to that team's
  // Death Watch card (or RIP); otherwise the story type picks a section.
  const openWireStory = story => {
    const type = String(story?.type || "").toUpperCase(), text = String(story?.text || "");
    const named = list => list.filter(t => t.name && text.includes(t.name)).sort((a, b) => b.name.length - a.name.length)[0];
    const go = id => { window.location.hash = id; };
    if (/OBITUARY|CHOPPED/.test(type)) return go("rip");
    const gTeam = named((guillotine.teams || []).map(t => ({ name: t.team, id: t.teamId })));
    if (/DEATH WATCH|FAAB|SHOPPING SPREE|TUG-OF-WAR|GREAT ESCAPE|THIN ICE/.test(type) || (gTeam && !named(scores.map(x => ({ name: x.team }))))) return go(gTeam ? `dw-${gTeam.id}` : "death-watch");
    if (/TRADE|SWAP|LONG-TERM REGRET/.test(type)) return go("trades");
    if (/RAFFLE/.test(type)) return go("raffle");
    if (/YARD RUSH/.test(type)) return go("rush");
    if (/TITLE ODDS|TOILET BOWL|PLAYOFF SWING|CLINCH|ELIMINAT|MAGIC NUMBER|BYE WATCH|TWO WINS|STOCK|STANDINGS/.test(type)) return go("standings-odds");
    if (/REPORT CARD/.test(type)) return go("report-cards");
    if (/LINE MOVE|MUST-WATCH/.test(type)) return go("games");
    if (/SURVIVOR SCARE/.test(type)) return go("survivor-games");
    if (/SURVIVOR/.test(type)) return go("survivor-picks");
    if (/MEDIAN/.test(type)) return go("scoreboard");
    const team = named(scores.map(x => ({ name: x.team, matchupId: x.matchupId })));
    if (team && pairOf(team.matchupId)) { go("live"); setOpenMatchup(team.matchupId); return; }
    if (/TO WATCH|ALL EYES|HEAVYWEIGHT|KEY MATCHUP|MATCHUPS THAT MATTER/.test(type)) return go("primetime");
    go("scores");
  };
  const leagueScale = outcomeScale(scores.filter(x => x.projection?.dist && x.projection.dist.p90 > x.projection.dist.p10));
  // Primetime view: each matchup row expands to its live players and key plays.
  const [primetimeView, setPrimetimeView] = useState(() => { try { return localStorage.getItem("primetimeView") === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("primetimeView", primetimeView ? "1" : "0"); } catch {} }, [primetimeView]);
  const [liveOnly, setLiveOnly] = useLiveOnly();
  // Two futures when a starter is hurt mid-game (injuryForks.js): the forks for a matchup, the median, the ticket.
  const injuryFeed = Number(livePlayFeed.week) === Number(scoreboard.week) ? livePlayFeed : null;
  const sdOfTeam = t => Number(t.projectionSd) || 0;
  const typicalSd = (() => { const v = scores.map(sdOfTeam).sort((x, y) => x - y); return v[Math.floor(v.length / 2)] || 0; })();
  const winFork = (a, b) => forkFor({ p: Number(b.winProbability), right: [b], left: [a], sd: Math.hypot(sdOfTeam(a), sdOfTeam(b)), livePlays: injuryFeed, games: scoreboard.nflGames || [] });
  const medianFork = t => forkFor({ p: Number(t.aboveMedianProbability), right: [t], sd: Math.hypot(sdOfTeam(t), 0.4 * typicalSd), livePlays: injuryFeed, games: scoreboard.nflGames || [] });
  // And the touchdowns that could swing them (tdPeeks.js), which the needles visit now and then.
  // Before a night game, they also visit its big and quiet nights and game scripts (nightPeeks; Jim, 2026-11-09).
  // During a lone night game they all dance together (syncPeeks).
  const lone = loneNightGame(scoreboard.nflGames);
  // Live, a lone game's needles sync to how the current drive could end instead (drivePeeks): each play's points
  // go to whoever starts the players in it, and the median line rises with every team's share.
  const leagueStarters = scores.flatMap(s => (s.lineup?.starters || []).map(p => ({ ...p, owner: s.teamId })));
  const liveGame = lone ? (scoreboard.nflGames || []).find(g => g.state === "in") : null;
  const drivePlays = (liveGame && driveScenarios({ game: liveGame, starters: leagueStarters }))?.scenarios || [];
  // Watch mode syncs every needle to every live game's drive at once (Jim, 2026-11-12), not only a lone night game's.
  const allDrivePlays = (scoreboard.nflGames || []).filter(g => g.state === "in").flatMap(g => (driveScenarios({ game: g, starters: leagueStarters })?.scenarios || []).map(sc => ({ ...sc, gameId: g.id })));
  // And the last league play (Jim, 2026-11-12: "show the last play, and as it's displayed show needles jumped in
  // response"): a replay whose points are taken back out, so each needle it moved starts at its odds before the
  // play and swings to now. One play can score for several starters (a QB and his receiver); grouped by play.
  const lastPlay = (() => {
    const fresh = (Number(livePlayFeed?.week) === Number(scoreboard.week) ? livePlayFeed.plays || [] : [])
      .filter(p => p.wallclock && Date.now() - Date.parse(p.wallclock) < 10 * 60 * 1000 && Number(p.points));
    if (!fresh.length) return [];
    const newest = fresh.reduce((x, y) => Date.parse(y.wallclock) > Date.parse(x.wallclock) ? y : x);
    const group = String(newest.id).split("-").slice(0, 2).join("-");
    const same = fresh.filter(p => String(p.id).split("-").slice(0, 2).join("-") === group).sort((x, y) => Math.abs(y.points) - Math.abs(x.points));
    const ownerOf = id => scores.find(s => Number(s.teamId) === Number(id))?.teamId;
    return [{ label: `${same[0].player} ${shortPlay(same[0])}`, key: `play:${group}`, chance: 1, replay: true, gameId: String(newest.eventId), at: newest.wallclock,
      pts: same.map(p => [{ owner: ownerOf(p.fantasyTeamId) }, -Number(p.points)]) }];
  })();
  const ptsOf = (sc, t) => sc.pts.reduce((sum, [pl, v]) => sum + (pl.owner === t.teamId ? v : 0), 0);
  const lineRise = sc => sc.pts.reduce((sum, [pl, v]) => {
    const q = Number(scores.find(x => x.teamId === pl.owner)?.aboveMedianProbability) / 100 || 0;
    return sum + v * 4 * q * (1 - q) / scores.length;
  }, 0);
  // plays: the drive outcomes the needles visit (none: touchdowns and night-game stakes instead); synced: all at once.
  // driveOnly (Watch mode while a game is live; Jim, 2026-11-12: "if Likely scores" came up with Washington's ball):
  // only this drive's outcomes, so a drive with no league players on it has no what-ifs rather than whole-game ones.
  const buildPeeks = (plays, synced, driveOnly = false) => {
    const onDrive = plays.length > 0 || driveOnly;
    const win = (a, b) => onDrive ? syncPeeks(drivePeeks({ p: Number(b.winProbability), sd: Math.hypot(sdOfTeam(a), sdOfTeam(b)), scenarios: plays,
      delta: sc => ptsOf(sc, b) - ptsOf(sc, a), own: sc => Boolean(ptsOf(sc, a) || ptsOf(sc, b)) }), true) : syncPeeks([...tdPeeks({ p: Number(b.winProbability), right: [b], left: [a], sd: Math.hypot(sdOfTeam(a), sdOfTeam(b)), games: scoreboard.nflGames || [] }),
      ...nightPeeks({ scores, nflGames: scoreboard.nflGames, team: b, kind: "win" })], synced);
    const ownMedian = t => onDrive ? drivePeeks({ p: Number(t.aboveMedianProbability), sd: medianSd(t), scenarios: plays,
      delta: sc => ptsOf(sc, t) - lineRise(sc), own: sc => Boolean(ptsOf(sc, t)) }) : [...tdPeeks({ p: Number(t.aboveMedianProbability), right: [t], sd: medianSd(t), games: scoreboard.nflGames || [] }),
      ...nightPeeks({ scores, nflGames: scoreboard.nflGames, team: t, kind: "median" })];
    // While they dance together, every median needle also bounces (silently) with the other teams' moments, which
    // move the median line (medianEchoes; Jim, 2026-11-09).
    const events = synced && !onDrive ? scores.flatMap(j => ownMedian(j).map(pk => ({ ...pk, from: j }))) : [];
    const median = t => syncPeeks([...ownMedian(t), ...medianEchoes(t, events, scores.length, medianSd(t))], synced || onDrive);
    const ticket = t => syncPeeks(onDrive ? drivePeeks({ p: Number(t.topScoreProbability), sd: Math.hypot(sdOfTeam(t), typicalSd), scenarios: plays,
      delta: sc => ptsOf(sc, t), own: sc => Boolean(ptsOf(sc, t)) }) : tdPeeks({ p: Number(t.topScoreProbability), right: [t], sd: Math.hypot(sdOfTeam(t), typicalSd), games: scoreboard.nflGames || [] }), synced || onDrive);
    return { win, median, ticket };
  };
  const medianSd = t => Math.hypot(sdOfTeam(t), 0.4 * typicalSd);
  const { win: winPeeks, median: medianPeeks, ticket: ticketPeeks } = buildPeeks(drivePlays, lone);
  const watchPeeks = buildPeeks([...allDrivePlays, ...lastPlay], true, (scoreboard.nflGames || []).some(g => g.state === "in"));
  const ticketFork = t => forkFor({ p: Number(t.topScoreProbability), right: [t], sd: Math.hypot(sdOfTeam(t), typicalSd), livePlays: injuryFeed, games: scoreboard.nflGames || [] });
  // between: shown right under the needle (the Manager view's median and ticket needles, Jim 2026-11-21).
  const renderPrimetime = (matchupId, { between = null } = {}) => {
    const pair = pairOf(matchupId);
    if (!pair) return null;
    const [a, b] = pair;
    const plays = highlightsFor(matchupId).slice(0, 3);
    const open = [a, b].every(t => Number(t.winProbability) > 100 - LOCKED_PCT && Number(t.winProbability) < LOCKED_PCT);
    return <div className="primetime-expand">
      {open ? <Needle a={a} b={b} fork={winFork(a, b)} peeks={winPeeks(a, b)} games={scoreboard.nflGames || []} history={scoreboard.winHistory?.week === scoreboard.week ? scoreboard.winHistory.points : []} /> : null}
      {between}
      {open ? (scoreboard.nflGames || []).map(g => ({ g, r: driveRooting({ game: g, a, b }) })).filter(x => x.r).slice(0, 2).map(({ g, r }) =>
        <div className="rooting" key={g.id}>
          <small>🏈 {r.offense} BALL{r.toGo != null ? ` · ${r.toGo} YDS TO GO` : ""} · ROOT FOR</small>
          {r.hopes.map(h => <p key={h.team}><b>{h.team}:</b>{" "}
            {h.likely ? <>{h.likely.label} <em>{h.likely.from}→{h.likely.to}%</em></> : null}
            {h.likely && h.dream ? " · " : null}
            {h.dream ? <span title={`About a ${Math.max(1, Math.round(h.dream.chance * 100))}% chance on any drive`}>{h.likely ? "dream: " : "long shot: "}{h.dream.label} <em>{h.dream.from}→{h.dream.to}%</em></span> : null}</p>)}
        </div>) : null}
      <MatchupLineup a={a} b={b} nflGames={scoreboard.nflGames || []} liveOnly />
      {plays.length ? <ul className="primetime-plays">{plays.map((play, i) => <li key={i}><b>{playLabel(play)}</b> {playText(play)}{momentumLine(play) ? <em> ⚡ {momentumLine(play)}</em> : null}</li>)}</ul> : null}
    </div>;
  };
  // What's at stake tonight for each side, right under the matchup (nightStakes; Jim, 2026-11-09).
  const renderStakes = matchupId => {
    const items = (pairOf(matchupId) || []).map(t => nightStakes({ scores: scores.map(noRaces), nflGames: scoreboard.nflGames, team: noRaces(t) })).filter(Boolean);
    return items.length ? <div className="matchup-stakes">{items.map(x => <div key={x.team}>
      <p><b>{x.label} · {x.team}:</b> {x.play}</p>
      <ul>{x.bullets.map(b => <li key={b.label}><span>{b.label}</span> {b.text}</li>)}</ul>
    </div>)}</div> : null;
  };
  const orderedMatchups = [...matchupIds].sort((x, y) => (y === myMatchupId) - (x === myMatchupId) || isFollowed(y) - isFollowed(x));
  const renderMatchupRow = (matchupId, mine = false) => {
    const pair = pairOf(matchupId);
    if (!pair) return null;
    const [a, b] = pair;
    const side = (t, o) => <div className={"mr-team" + (Number(t.score) >= Number(o.score) ? " winning" : "")}>
      <span className="mr-name"><TeamLogo src={teamLogos[t.teamId]} />{t.team}</span>
      <em className="mr-odds">{t.winProbability != null ? pct(t.winProbability) : ""}</em>
      <strong className={["mr-score", flashingScores.has(t.teamId) ? "score-flash" : ""].join(" ").trim()}><span className={medianDotClass(t)} aria-hidden="true"></span>{money(t.score)}</strong>
    </div>;
    return <React.Fragment key={matchupId}><button type="button" className={["matchup-row", mine ? "mine" : "", !mine && isFollowed(matchupId) ? "followed" : ""].join(" ").trim()}
      onClick={() => setOpenMatchup(matchupId)} aria-label={`${a.team} vs ${b.team}: open the matchup`}>
      {side(a, b)}{side(b, a)}
      <span className="mr-open" aria-hidden="true">›</span>
    </button>{isCupGame(a.teamId, b.teamId) ? <div className="cup-strip"><img src={cupImage} alt="" />
      <span><b>The Glassboro &ldquo;Just the Tip&rdquo; Trophy</b> is on the line · {(Number(a.score) >= Number(b.score) ? a : b).team} {status === "FINAL" ? "takes it" : "leads"}</span></div> : null}{renderStakes(matchupId)}</React.Fragment>;
  };
  const renderMatchupDetail = matchupId => {
    const pair = pairOf(matchupId);
    if (!pair) return null;
    const [a, b] = pair;
    const keyPlays = keyPlaysFor(matchupId);
    const hasLineups = Boolean(a.lineup && b.lineup);
    const view = detailView === "lineup" && hasLineups ? "lineup" : "odds";
    return <>
      <div className="matchup sheet-head">
        <MatchupTeam team={a} opponent={b} logo={teamLogos[a.teamId]} projected={false} flashing={flashingScores.has(a.teamId)} dotClass={medianDotClass(a)} />
        <div className="versus">vs</div>
        <MatchupTeam team={b} opponent={a} logo={teamLogos[b.teamId]} projected={false} flashing={flashingScores.has(b.teamId)} dotClass={medianDotClass(b)} />
      </div>
      {[a, b].some(t => t.projection?.dist && t.projection.dist.p90 > t.projection.dist.p10) ? <RaceChart oddsLabel="to win" total
        rows={[a, b].map(t => ({ key: t.teamId, name: t.team, score: t.score, dist: t.projection?.dist, odds: t.winProbability, espn: Number(t.projection?.espn) }))} /> : null}
      {renderStakes(matchupId)}
      {/* Joe v. Billy's own trophy (Jim, 2026-11-15): the Glassboro "Just the Tip" Trophy, to each meeting's winner. */}
      {isCupGame(a.teamId, b.teamId) ? <div className="cup-banner"><img src={cupImage} alt="The Glassboro Just the Tip Trophy" />
        <div><small>THE GLASSBORO &ldquo;JUST THE TIP&rdquo; TROPHY</small><strong>Winner takes the tip.</strong>
          <p>{cupHolder() ? `Held by ${scores.find(t => Number(t.teamId) === cupHolder())?.team || "the last winner"} · ` : "First time on the line · "}{(Number(a.score) >= Number(b.score) ? a : b).team} {status === "FINAL" ? "takes it" : "leads right now"}.</p></div></div> : null}
      <div className="sheet-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === "odds"} className={view === "odds" ? "active" : ""} onClick={() => setDetailView("odds")}>Odds & plays</button>
        {hasLineups ? <button type="button" role="tab" aria-selected={view === "lineup"} className={view === "lineup" ? "active" : ""} onClick={() => setDetailView("lineup")}>Lineups</button> : null}
        <ShareButton iconOnly section="scores" label="Share this matchup" filename={`week-${scoreboard.week}-${a.team}-vs-${b.team}`.replace(/[^\w-]+/g, "-")} build={() => ({
          kicker: `Week ${scoreboard.week} · ${status === "FINAL" ? "Final" : status === "LIVE" ? "Live" : "Matchup"}`,
          teams: [a, b].map(t => ({
            name: t.team,
            score: money(t.score),
            logo: teamLogos[t.teamId],
            highlight: t.score >= (t === a ? b : a).score,
            note: `Proj ${t.projectionAverage != null ? money(t.projectionAverage) : "—"}${t.winProbability != null ? ` · ${pct(t.winProbability)} to win` : ""}`
          })),
          lines: [
            seriesLine(a.teamId, b.teamId) ? { text: "⚔️ " + seriesLine(a.teamId, b.teamId), size: 28, color: "accent", weight: 800, gap: 36 } : null,
            ...highlightsFor(matchupId).slice(0, 2).map((play, i) => ({ text: `${playLabel(play)} · ${playText(play)}${momentumLine(play) ? ` ⚡ ${momentumLine(play)}` : ""}`, size: 26, gap: i ? 8 : 30 }))
          ].filter(Boolean)
        })} />
      </div>
      {view === "lineup" ? <><LiveToggle liveOnly={liveOnly} onChange={setLiveOnly} /><MatchupLineup a={a} b={b} nflGames={scoreboard.nflGames || []} liveOnly={liveOnly} /></> : <div className="sheet-details">
        {seriesLine(a.teamId, b.teamId) ? <p className="rivalry-line">⚔️ {seriesLine(a.teamId, b.teamId)}</p> : null}
        <SwingChart kickoffs={(scoreboard.nflGames || []).map(g => Date.parse(g.kickoff))} points={scoreboard.winHistory?.week === scoreboard.week ? scoreboard.winHistory.points : []} teamId={a.teamId} teamName={a.team} opponentName={b.team}
          plays={keyPlays.filter(p => p.momentum?.shift >= BIG_SWING)} crossings />
        {keyPlays.length ? (
          <div className="key-plays" aria-label="Key plays">
            <div className="key-plays-heading"><span>KEY PLAYS</span><em>BIGGEST SWINGS, THEN LATEST</em></div>
            <div className="key-play-list">
              {keyPlays.map(play => (
                <div className="key-play" key={play.id}>
                  <strong className={play.points < 0 ? "negative" : ""}>{playLabel(play)}</strong>
                  <span title={play.news ? undefined : play.text}>{play.decider ? <em className="key-play-decider" title="Made the winner a heavy favorite (90%+) for good">{play.clinchNote ? "CLINCHED: " : "✊ CLINCHED "}</em> : null}{play.goAhead ? <em className="key-play-decider ahead" title="Put the winner over 50% for good">{play.clinchNote && !play.decider ? "AHEAD FOR GOOD: " : "↗ AHEAD FOR GOOD "}</em> : null}{play.bigSwing ? <em className="key-play-decider swing" title="One of this matchup's three biggest odds swings">⚡ BIG SWING </em> : null}{play.clinchNote ? play.clinchNote : play.news === "headline" ? play.text : <><b>{play.player}</b> {shortPlay(play)}</>}{momentumLine(play) ? <em className="key-play-momentum">⚡ {momentumLine(play)}</em> : null}</span>
                </div>
              ))}
            </div>
          </div>
        ) : <p className="median-note">No key plays yet: they show up once games are underway.</p>}
      </div>}
    </>;
  };
  const sheetIndex = openMatchup != null ? orderedMatchups.indexOf(openMatchup) : -1;
  const stepMatchup = delta => setOpenMatchup(orderedMatchups[(sheetIndex + delta + orderedMatchups.length) % orderedMatchups.length]);

  // Notification settings live in a sheet behind the header's bell.
  const [notifyOpen, setNotifyOpen] = useState(false);

  // Your needles (Jim, 2026-11-02): every race your pinned team is still in, at a glance on its card: the
  // matchup, the median line, the ticket and your guillotine team's chop, each as a mini needle.
  const RED = "#d98a86", GREEN = "#8fd087";
  // The median's needles in the scoreboard's colors: red below, yellow near the line (30–70%), green above.
  const MEDIAN_COLORS = ["#d96b67", "#e6c85c", "#72b96a"];
  // quiet: no what-ifs or play bounces of their own (the card's play feed carries them), no label.
  const renderMyNeedles = (s, { skipWin = false, quiet = false } = {}) => {
    const games = scoreboard.nflGames || [];
    const opp = scores.find(x => Number(x.teamId) === Number(s.opponentId));
    // Settled races keep their needles (Jim, 2026-11-02: we like the needles), pinned at the end with the result
    // as the caption and the night's ride still drawn; live ones carry forks and peeks.
    const open = p => Number(p) > 100 - LOCKED && Number(p) < LOCKED;
    const result = (p, yes, no, live) => Number(p) >= LOCKED ? yes : Number(p) <= 100 - LOCKED ? no : live;
    const thisWeek = h => Number(h?.week) === Number(scoreboard.week) ? h.points || [] : [];
    const needles = [];
    // The head-to-head is left out only where the full needle shows it (Primetime and the game-day view draw it
    // while the matchup is open; a decided one keeps its mini needle here).
    if (opp && !(skipWin && open(s.winProbability))) needles.push(<MiniNeedle key="win" team={s} stakes={[s, opp]} fork={open(s.winProbability) ? winFork(opp, s) : null} peeks={open(s.winProbability) ? winPeeks(opp, s) : []}
      p={Number(s.winProbability)} from={s.liveWinFrom} sides={["lose", "win"]} colors={[RED, GREEN]}
      caption={result(s.winProbability, `✅ Beat ${opp.team}`, `❌ Lost to ${opp.team}`, `vs ${opp.team}`)} history={thisWeek(scoreboard.winHistory)} games={games} />);
    if (!medianOver && s.aboveMedianProbability != null) needles.push(<MiniNeedle key="median" team={s} stakes={scores} fork={open(s.aboveMedianProbability) ? medianFork(s) : null} peeks={open(s.aboveMedianProbability) ? medianPeeks(s) : []}
      p={Number(s.aboveMedianProbability)} from={s.liveAboveFrom} sides={["below", "above"]} colors={MEDIAN_COLORS} band={[NEAR_MEDIAN_MIN, NEAR_MEDIAN_MAX]}
      caption={result(s.aboveMedianProbability, "✅ Above the median", "❌ Below the median", "median line")} history={thisWeek(scoreboard.medianHistory)} games={games} />);
    // The ticket while it's a real shot, or was one at any point this week (its ride stays).
    const ticketPeak = Math.max(Number(s.topScoreProbability) || 0, ...thisWeek(scoreboard.raffleHistory).map(x => Number(x.p?.[s.teamId]) || 0));
    if (!medianOver && ticketPeak >= 3) needles.push(<MiniNeedle key="ticket" team={s} stakes={scores} fork={open(s.topScoreProbability) ? ticketFork(s) : null} peeks={open(s.topScoreProbability) ? ticketPeeks(s) : []}
      p={Number(s.topScoreProbability)} from={s.liveTopFrom} fixed sides={["no ticket", "ticket"]} colors={["#8b8e86", "#e6c85c"]}
      caption={result(s.topScoreProbability, "🎟️ Ticket locked", "🎟️ top score", "🎟️ top score")} history={thisWeek(scoreboard.raffleHistory)} games={games} />);
    const gid = managerLinks[String(s.teamId)]?.guillotine;
    const g = gid != null && Number(guillotine.week) === Number(scoreboard.week) ? (guillotine.teams || []).find(t => Number(t.teamId) === Number(gid)) : null;
    if (g) needles.push(<MiniNeedle key="chop" team={{ ...g, lineup: { starters: g.lineup || [] } }} p={Number(g.chopProbability)} from={g.liveChopFrom}
      sides={["safe", "chopped"]} colors={[GREEN, RED]} caption={result(g.chopProbability, `🪓 ${g.team} chopped`, `✅ ${g.team} safe`, `🪓 ${g.team}`)} history={thisWeek(guillotine.chopHistory)} games={games} />);
    if (!needles.length) return null;
    if (quiet) return <div className="mini-needles">{needles.map(n => React.cloneElement(n, { fork: null, peeks: [] }))}</div>;
    return <><small className="mini-needles-label">YOUR NEEDLES</small><div className="mini-needles">{needles}</div></>;
  };

  // The same manager's other contests, at a glance: guillotine team and survivor entries.
  // Links live in src/data/manager-links.json (main-league team id -> guillotine team, Splash handles).
  const renderOtherContests = teamId => {
    const link = managerLinks[String(teamId)];
    if (!link) return null;
    const lines = [];
    if (link.guillotine != null) {
      const gid = Number(link.guillotine);
      const chopped = (guillotine.chopped || []).find(c => Number(c.teamId) === gid);
      const alive = (guillotine.teams || []).filter(t => t.projected != null).sort((a, b) => b.projected - a.projected);
      const k = alive.findIndex(t => Number(t.teamId) === gid);
      if (chopped) lines.push({ key: "g", icon: "🪓", go: "death-watch", text: <><b>{chopped.team}</b> · chopped Week {chopped.week}</> });
      else if (k >= 0) {
        const t = alive[k], odds = Number(t.chopProbability) || 0;
        lines.push({ key: "g", icon: "🪓", go: "death-watch", text: <><b>{t.team}</b> · {k + 1} of {alive.length} this week · {odds >= LOCKED_PCT ? "doomed" : odds <= 100 - LOCKED_PCT ? "safe" : `${Math.round(odds)}% chop odds`}</> });
      }
    }
    if (link.splash?.length && survivorFeed) {
      const n = survivorFeed.contest?.currentWeek;
      const mine = (survivorFeed.entries || []).filter(e => link.splash.includes(e.user));
      if (mine.length) {
        const games = scoreboard.nflGames || [];
        const ESPN = { WAS: "WSH", JAX: "JAX" };
        const gameOf = team => games.find(g => (g.teams || []).some(t => t.abbrev === (ESPN[team] || team)));
        const counts = {};
        for (const e of mine) { const p = e.picks?.[n]; if (p) (counts[p.team] ||= { team: p.team, n: 0, result: p.result }).n++; }
        const picks = Object.values(counts).map(p => {
          const g = gameOf(p.team), me = g?.teams?.find(t => t.abbrev === (ESPN[p.team] || p.team)), opp = g?.teams?.find(t => t !== me);
          const final = g?.completed;
          const mark = p.result === "won" && final !== false ? "✓" : p.result === "lost" && final ? "✗"
            : g?.state === "in" && me && opp && Number(me.score) < Number(opp.score) ? `⏳ down ${me.score}–${opp.score}` : "⏳";
          return `${p.team}${p.n > 1 ? " ×" + p.n : ""}\u00a0${mark}`;   // the mark stays with its team (it wrapped alone)
        });
        const aliveN = mine.filter(e => e.alive).length;
        lines.push({ key: "s", icon: "🛡️", go: "survivor", text: <><b>Survivor</b> · {aliveN} of {mine.length} {mine.length === 1 ? "entry" : "entries"} alive{picks.length ? <> · Week {n}: {picks.join(", ")}</> : null}</> });
      }
    }
    if (!lines.length) return null;
    return <div className="my-others">{lines.map(l => <button type="button" key={l.key} className="my-other" onClick={() => goToTab(l.go)}>
      <span className="my-other-icon">{l.icon}</span><span>{l.text}</span><span className="my-other-go">›</span></button>)}</div>;
  };

  // Expected winnings (Jim, 2026-10-25): league payouts × finish odds, the raffle prize × raffle odds, and the
  // manager's Splash entries' live share of the survivor pot. One pill each, plus the total.
  const renderExpectedWinnings = (teamId, odds) => {
    const pills = [];
    if (odds?.titleOdds != null) {
      const v = PAYOUTS.first * odds.titleOdds / 100 + PAYOUTS.second * (odds.secondOdds || 0) / 100 + PAYOUTS.third * (odds.thirdOdds || 0) / 100;
      pills.push({ key: "league", label: "🏆 League", v, tip: `$${PAYOUTS.first} × ${pct(odds.titleOdds)} title + $${PAYOUTS.second} × ${pct(odds.secondOdds)} 2nd + $${PAYOUTS.third} × ${pct(odds.thirdOdds)} 3rd` });
    }
    if (odds?.losersCupOdds) pills.push({ key: "cup", label: "🥄 Losers' Cup", v: PAYOUTS.losersCup * odds.losersCupOdds / 100, tip: `$${PAYOUTS.losersCup} × ${pct(odds.losersCupOdds)} Losers' Cup odds` });
    if (odds?.raffleOdds != null) pills.push({ key: "raffle", label: "🎟️ Raffle", v: PAYOUTS.raffle * odds.raffleOdds / 100, tip: `$${PAYOUTS.raffle} × ${pct(odds.raffleOdds)} raffle odds` });
    const handles = managerLinks[String(teamId)]?.splash || [];
    if (handles.length && survivorFeed) {
      const m = survivorModel(survivorFeed, scoreboard.nflGames || [], Number(scoreboard.week));
      const live = m.sim && !m.sim.final, value = live ? m.sim.value : m.stands;
      const mine = (survivorFeed.entries || []).filter(e => handles.includes(e.user));
      const v = m.sim ? handles.reduce((a, h) => a + (value[h] || 0), 0)
        : mine.filter(e => e.alive).length * m.pot / Math.max(1, Number(survivorFeed.contest?.alive) || 1);
      pills.push({ key: "survivor", label: "🛡️ Survivor", v, tip: `Share of the $${Math.round(m.pot)} pot: every live entry gets an equal share${live ? ", averaged over simulations of this week's games" : ""}` });
    }
    if (!pills.length) return null;
    const usd = v => `$${v >= 100 ? Math.round(v) : v.toFixed(2)}`;
    return <div className="my-winnings" title="Expected winnings: each prize × your chance of winning it">
      <span className="my-winnings-total"><small>EXP. WINNINGS</small><b>{usd(pills.reduce((a, p) => a + p.v, 0))}</b></span>
      {pills.map(p => <span className="my-winnings-pill" key={p.key} title={p.tip}>{p.label} <b>{usd(p.v)}</b></span>)}
    </div>;
  };

  // "My team": pinned at the top of Live with the key odds and the matchup card.
  // Game-day view (Jim, 2026-11-02): everything the pinned manager is in on one full screen that stays awake:
  // the matchup with its needle, drives to root for, live lineups and key plays, the other needles, the
  // guillotine and survivor lines. Over the app (the matchup sheet still opens on top), at #gameday.
  // Watch mode (#watch; #tv still works): the whole league on one screen, replacing the page while open.
  const isWatch = () => ["#watch", "#tv"].includes(window.location.hash);
  const [tv, setTv] = useState(() => { try { return isWatch(); } catch { return false; } });
  useEffect(() => {
    const onHash = () => setTv(isWatch());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const closeTv = () => {
    setTv(false);
    try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch {}
    try { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch {}
  };
  // Dashboard view: opens on League, inline (Jim, 2026-11-23: "the opening page is the league dashboard, not the full
  // screen version"); Manager is a tap away for the visit.
  const [dashMode, setDashView] = useState("league");
  // #rush (the 100-Yard Rush's link, Jim 2026-11-24) is on the League view.
  useEffect(() => {
    const toRush = () => { if (["#rush", "#road-redemption", "#road-humiliation"].includes(window.location.hash)) setDashView("league"); };
    window.addEventListener("hashchange", toRush);
    return () => window.removeEventListener("hashchange", toRush);
  }, []);
  const [gameday, setGameday] = useState(() => { try { return window.location.hash === "#gameday"; } catch { return false; } });
  const awake = useWakeLock(gameday && Boolean(myScore));
  const openGameday = () => {
    setGameday(true);
    try { window.history.replaceState(null, "", "#gameday"); } catch {}
    // A real full screen where the browser allows it (iPad, Android, desktop); the iPhone home-screen app already is.
    try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch {}
  };
  const closeGameday = () => {
    setGameday(false);
    try { if (window.location.hash === "#gameday") window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch {}
    try { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch {}
  };
  useEffect(() => {
    if (!gameday) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [gameday]);
  const renderGameday = () => !gameday || !myScore ? null : (
    <div className="gameday" role="dialog" aria-label="Game day view">
      <div className="gameday-head">
        <span className="section-kicker">📌 {myScore.team.toUpperCase()} · GAME DAY</span>
        <button type="button" className="gameday-close" onClick={closeGameday} aria-label="Close the game-day view">✕</button>
      </div>
      <p className="gameday-awake">{awake ? "☀️ Screen stays on while this is open" : "To keep this on, set Auto-Lock to Never (Settings → Display & Brightness)"}</p>
      <div className="matchup-list">{renderMatchupRow(myMatchupId, true)}{renderPrimetime(myMatchupId)}</div>
      {renderMyNeedles(myScore, { skipWin: true })}
      {renderOtherContests(myScore.teamId)}
    </div>
  );

  const renderMyTeam = ({ gamedayButton = true } = {}) => {
    const picker = <select value={myTeamId || ""} onChange={e => setMyTeamId(Number(e.target.value) || null)} aria-label="Your team">
      <option value="">{myScore ? "Change team…" : "Pick your team…"}</option>
      {(teamsData.teams || []).map(t => <option key={t.id} value={t.id}>{t.name.trim()}</option>)}
    </select>;
    if (!myScore) {
      return <section className="my-team empty" id="my-team"><span>📌 Pin your team to see your matchup and odds first.</span>{picker}</section>;
    }
    const odds = (live.seasonOdds?.teams || []).find(t => Number(t.teamId) === Number(myScore.teamId));
    const chip = (label, value) => value == null ? null : <span className="my-chip"><small>{label}</small><b>{pct(value)}</b></span>;
    return (
      <section className="my-team" id="my-team">
        <div className="my-team-head"><span className="section-kicker">📌 YOUR MATCHUP</span>
          {gamedayButton ? <button type="button" className="gameday-open" onClick={openGameday} title="Everything your team is in, on one screen that stays on">⛶ Game day</button> : null}{picker}</div>
        {/* Stats folded away so the needles and live feed lead (Jim, 2026-11-21). */}
        <details className="my-stats"><summary>📊 Record, odds and winnings</summary>
        <div className="my-chips">
          {(() => {   // record and place (H2H + median wins), same order as Standings
            const rows = (teamsData.teams || []).map(t => t.standings).filter(Boolean)
              .sort((a, b) => b.wins - a.wins || b.pointsFor - a.pointsFor);
            const i = rows.findIndex(r => Number(r.id) === Number(myScore.teamId));
            return i < 0 ? null : <span className="my-chip" title="H2H + median record"><small>RECORD</small><b>{rows[i].wins}-{rows[i].losses} · {i + 1}{["st", "nd", "rd"][i] || "th"}</b></span>;
          })()}
          {chip("TO WIN", myScore.winProbability)}
          {chip("ABOVE MEDIAN", myScore.aboveMedianProbability)}
          {chip("RAFFLE TICKET", myScore.topScoreProbability)}
          {chip("PLAYOFFS", odds?.playoffOdds)}
          {chip("TITLE", odds?.titleOdds)}
        </div>
        {renderExpectedWinnings(myScore.teamId, odds)}
        {renderOtherContests(myScore.teamId)}
        </details>
        {/* Order (Jim, 2026-11-21): scoreboard and needles in one card, survivor last. */}
        {/* One card (Jim, 2026-11-21): the matchup needle, median | ticket under it, then the key plays and what-ifs. */}
        <div className="my-needle-card">
          <div className="matchup-list">{renderMatchupRow(myMatchupId, true)}</div>
          {renderPrimetime(myMatchupId, { between: renderMyNeedles(myScore, { skipWin: true, quiet: true }) })}
        </div>
        <a className="my-games-link" href="#games">🏟️ See all my players, game by game →</a>
        {/* The survivor panel from Watch mode, last, for managers still in the pool (Jim, 2026-11-21). */}
        {(() => {
          const handles = new Set((managerLinks[String(myScore.teamId)]?.splash || []).map(h => h.toLowerCase()));
          const alive = (survivorFeed?.entries || []).some(e => e.alive && handles.has(String(e.user).toLowerCase()));
          return alive ? <div className="tv my-surv"><SurvivorLive feed={survivorFeed} games={scoreboard.nflGames || []} week={Number(scoreboard.week)} logos={teamLogos} /></div> : null;
        })()}
      </section>
    );
  };

  // The Ticket race and Median scoreboard: on Live, and as pop-ups from the Dashboard's needles (Jim, 2026-11-22).
  const renderRaffle = () => (
      <RafflePodium ticketFork={ticketFork} ticketPeeks={ticketPeeks} scores={scores} logos={teamLogos} week={scoreboard.week} final={Boolean(currentWeekComplete)}
        history={Number(scoreboard.raffleHistory?.week) === Number(scoreboard.week) ? scoreboard.raffleHistory.points : []}
        plays={Number(livePlayFeed.week) === Number(scoreboard.week) ? livePlayFeed.plays || [] : []} nflGames={scoreboard.nflGames || []} />
  );
  const renderMedian = () => (
      <section id="scoreboard" className="section">
        <div className="section-heading"><div><span className="section-kicker">MEDIAN SCORING</span><h2>Week {scoreboard.week} Scoreboard <ShareLink section="scoreboard" /></h2></div>
          {displayScores.length ? <ShareButton section="scoreboard" iconOnly label="Share the scoreboard" filename={`week-${scoreboard.week}-scoreboard`} build={shareScoreboard} /> : null}</div>
        <div className="score-list">
          <div className="score-sort-controls" role="group" aria-label="Sort scoreboard">
          <button className={scoreSort === "current" ? "active" : ""} onClick={() => setScoreSort("current")}>CURRENT SCORE</button>
          <button className={scoreSort === "projected" ? "active" : ""} onClick={() => setScoreSort("projected")}>PROJECTED SCORE</button>
          <button className={scoreSort === "odds" ? "active" : ""} onClick={() => setScoreSort("odds")}>ODDS</button>
          <button className={scoreSort === "wins" ? "active" : ""} onClick={() => setScoreSort("wins")} title="H2H win odds + above-median odds: expected wins out of the 2 available this week">EXPECTED WINS</button>
        </div>
        {displayScores.map((s, i) => <React.Fragment key={s.teamId}>
            {i === Math.floor(displayScores.length / 2) && <div className="median-line"><span>PROJECTED MEDIAN {scoreboard.projectedMedian != null ? money(scoreboard.projectedMedian) : "—"}</span></div>}
            <div className={"score-row " + (projectedMedianEdgeTeams.has(s.teamId) ? "median-near" : Number(s.aboveMedianProbability) > 50 ? "median-above" : s.aboveMedianProbability != null ? "median-below" : "")}><span className="rank">{i + 1}</span><span className="score-team"><TeamLogo src={teamLogos[s.teamId]} />{s.team}{projectedMedianEdgeTeams.has(s.teamId) ? <em className="median-near-label">NEAR MEDIAN</em> : null}</span><span className="score-opponent">vs {s.opponent}</span><strong className={["score-primary", scoreSort === "projected" ? "projected-score" : "", flashingScores.has(s.teamId) ? "score-flash" : ""].join(" ").trim()}>{scoreSort === "wins" ? (expectedWins(s) != null ? expectedWins(s).toFixed(2) : "—") : scoreSort === "odds" ? (s.aboveMedianProbability != null ? pct(s.aboveMedianProbability) : "—") : money(scoreSort === "projected" ? s.projectionAverage : s.score)}</strong>{scoreSort === "wins" ? <span className="score-projection">H2H {pct(s.winProbability)}<em className="score-probability">ABOVE MEDIAN {pct(s.aboveMedianProbability)}</em></span>
              : scoreSort === "odds" ? <span className="score-projection">ABOVE MEDIAN · {money(s.score)} NOW · PROJ {s.projectionAverage != null ? money(s.projectionAverage) : "—"}</span> : <span className="score-projection">{scoreSort === "projected" ? "ACT " + money(s.score) : "PROJ "}{scoreSort === "projected" ? "" : (s.projectionTrend === "up" ? "↑ " : s.projectionTrend === "down" ? "↓ " : "")}{scoreSort === "projected" ? "" : (s.projectionAverage != null ? money(s.projectionAverage) : "—")}</span>}{leagueScale ? <span className="score-dist"><OutcomeBar dist={s.projection?.dist} espn={Number(s.projection?.espn)} lo={leagueScale.lo} hi={leagueScale.hi} width={110} /></span> : null}</div>
          </React.Fragment>)}
        </div>
        {(() => {   // the median race: the two with the most at stake, head to head (Jim, 2026-11-02): the team
          // favored to finish above the median with the lowest odds, and the one favored below with the highest
          // (odds rather than projected points, so how much each still has in play counts)
          const racing = scores.filter(s => s.aboveMedianProbability != null && s.lineup?.starters?.length);
          const above = racing.filter(s => Number(s.aboveMedianProbability) >= 50).sort((x, y) => Number(x.aboveMedianProbability) - Number(y.aboveMedianProbability))[0];
          const below = racing.filter(s => Number(s.aboveMedianProbability) < 50).sort((x, y) => Number(y.aboveMedianProbability) - Number(x.aboveMedianProbability))[0];
          if (!above || !below || scores.every(s => Number(s.aboveMedianProbability) === 0 || Number(s.aboveMedianProbability) === 100)) return null;
          // Every team on the median line (Jim, 2026-11-02): needles for those 10–90% to finish above (teams whose
          // games are over included: the line still moves with everyone else's), chips for the likely, ✅/❌ for the
          // settled; quaking with the whole league's live action.
          return <>
            <NeedleRace label="MEDIAN LINE · WHO CLEARS IT" items={scores.map(s => ({ team: s, p: Number(s.aboveMedianProbability), from: s.liveAboveFrom, fork: medianFork(s), peeks: medianPeeks(s) }))}
              sides={["below", "above"]} colors={MEDIAN_COLORS} band={[NEAR_MEDIAN_MIN, NEAR_MEDIAN_MAX]} words={{ likely: ["likely below", "likely above"], locked: ["❌ below", "✅ above"] }}
              stakes={scores} history={Number(scoreboard.medianHistory?.week) === Number(scoreboard.week) ? scoreboard.medianHistory.points || [] : []} games={scoreboard.nflGames || []} mine={myTeamId} />
            <button type="button" className="section-toggle" aria-expanded={medianVs} onClick={() => setMedianVs(v => !v)}>{medianVs ? "Hide the median race ▴" : "Who's on the median line ▾"}</button>
            {medianVs ? <VsLineups a={above} b={below} nflGames={scoreboard.nflGames || []}
              note={<>Likeliest to slip below the median: <b>{above.team}</b> ({money(above.projectionAverage)}, {pct(above.aboveMedianProbability)} to finish above). Likeliest to climb above it: <b>{below.team}</b> ({money(below.projectionAverage)}, {pct(below.aboveMedianProbability)}).</>} /> : null}
          </>;
        })()}
        <Explain lead={<>Projections blend ESPN, Sleeper and FantasyPros. Yellow = teams near the median.</>}>Projections are ours: ESPN, Sleeper (RotoWire) and FantasyPros averaged, with injuries and likely lineup moves simulated (the bar on wide screens: band = middle half of outcomes, line = 80%, ◆ = ESPN). The projected median is the median of those projections. Odds of finishing above the median come from simulating the rest of the week, where the league median moves with every team’s result. Highlighted in yellow: the teams projected just above and just below the median, plus any team with a {NEAR_MEDIAN_MIN}–{NEAR_MEDIAN_MAX}% chance.</Explain>
      </section>
  );
  const catchCard = catchup.from ? <CatchUpCard from={catchup.from} scores={scores} plays={Number(livePlayFeed?.week) === Number(scoreboard.week) ? livePlayFeed.plays || [] : []}
    seasonOdds={live.seasonOdds} logos={teamLogos} myTeamId={myTeamId} onClose={catchup.dismiss} /> : null;
  if (tv) return <TvView forks={{ win: winFork, median: medianFork, ticket: ticketFork }} peeks={watchPeeks} scoreboard={scoreboard} guillotine={guillotine} livePlays={livePlayFeed} marquee={live.marquee} survivorFeed={survivorFeed} seasonOdds={live.seasonOdds} logos={teamLogos} onClose={closeTv} catchup={catchup} overlay={catchCard} />;
  return (
    <main className="site">
      {refresher.view}
      <header className="topbar">
        <div>
          <p className="eyebrow">ON THURSDAYS WE WATCH FOOTBALL</p>
          <h1 onClick={() => { const on = titleTap(); if (on != null) window.alert(on ? "This device is marked as yours: not counted in usage stats." : "This device counts in usage stats again."); }}>On Thursdays We Fantasy</h1>
          <p className="subtitle">The Officially Unofficial League Record Book</p>
        </div>
        <button type="button" className="header-bell" onClick={() => setNotifyOpen(true)} aria-label="Notification settings" title="Notifications">🔔</button>
      </header>
      <TabBar tab={tab} onSelect={goToTab} />
      <SectionNav tab={tab} />
      <InstallHint />
      <div className="data-timestamp">LAST REFRESHED <strong>{scoreboard.lastUpdated ? new Date(scoreboard.lastUpdated).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—"}</strong> <UpdatedAgo iso={scoreboard.lastUpdated} /></div>

      {tab === "dashboard" || tab === "live" ? catchCard : null}
      {tab === "dashboard" ? <section className="section dashboard">
        <div className="dash-toggle" role="tablist">
          {[["manager", "📌 Manager"], ["league", "📺 League"]].map(([v, label]) =>
            <button key={v} type="button" role="tab" aria-selected={dashMode === v} className={dashMode === v ? "active" : ""} onClick={() => setDashView(v)}>{label}</button>)}
          <ShareLink section="dashboard" />
          <button type="button" className="dash-full" onClick={() => dashMode === "league" ? setTv(true) : openGameday()} disabled={dashMode === "manager" && !myScore} title="Full screen">⛶</button>
        </div>
        {dashMode === "manager" ? <>{renderMyTeam({ gamedayButton: false })}{myScore ? <PlayoffPath key={myTeamId} seasonOdds={live.seasonOdds} myTeamId={myTeamId} /> : null}{myTeamId ? <TitlePath key={`t${myTeamId}`} seasonOdds={live.seasonOdds} myTeamId={myTeamId} /> : null}{renderGameday()}</>
          : <TvView forks={{ win: winFork, median: medianFork, ticket: ticketFork }} peeks={watchPeeks} scoreboard={scoreboard} guillotine={guillotine} livePlays={livePlayFeed} marquee={live.marquee} survivorFeed={survivorFeed} logos={teamLogos} inline playoffs={medianOver} onOpenMatchup={setOpenMatchup} onOpenStat={setStatSheet} catchup={catchup} />}
        {dashMode === "league" ? <div className="rush-dash" id="rush">
          {/* The Road to the Title takes the Rush's place once the playoff model is there (Jim, 2026-12-15). */}
          {live.seasonOdds?.dice?.post ? <>
          <div className="section-heading"><div><span className="section-kicker">PLAYOFFS</span><h2>The Road to the Title <ShareLink section="rush" /></h2></div></div>
          <RoadToTitle bracket={roadBracket("title", playoffs, scores, scoreboard.week)} seasonOdds={live.seasonOdds} logos={teamLogos} scores={scores} games={scoreboard.nflGames || []} week={scoreboard.week} myTeamId={myTeamId} />
          {/* The losers' bracket's two roads (Jim, 2026-12-15). */}
          <div id="road-redemption"><h3 className="survival-heading">🥄 The Road to Redemption <ShareLink section="redemption" /></h3>
          <Road kind="redemption" bracket={roadBracket("redemption", playoffs, scores, scoreboard.week)} seasonOdds={live.seasonOdds} logos={teamLogos} scores={scores} games={scoreboard.nflGames || []} week={scoreboard.week} myTeamId={myTeamId} /></div>
          {/* Back on with "win once and you're safe" (Jim, 2026-12-22). */}
          <div id="road-humiliation"><h3 className="survival-heading">🪦 The Road to Humiliation <ShareLink section="humiliation" /></h3>
          <Road kind="humiliation" bracket={roadBracket("humiliation", playoffs, scores, scoreboard.week)} seasonOdds={live.seasonOdds} logos={teamLogos} scores={scores} games={scoreboard.nflGames || []} week={scoreboard.week} myTeamId={myTeamId} /></div>
          </> : <>
          <div className="section-heading"><div><span className="section-kicker">RACE TO THE PLAYOFFS</span><h2>The 100-Yard Rush <ShareLink section="rush" /></h2></div></div>
          <RushField seasonOdds={live.seasonOdds} logos={teamLogos} weekStarted={(scoreboard.nflGames || []).some(g => g.state !== "pre")} />
          </>}
        </div> : null}
        {/* The survivor panel last on the League view too (Jim, 2026-11-26), for everyone, while the pool is down to its last few. */}
        {/* Off once the pool is down to one entry (Jim, 2026-12-03): it lives on the League tab's Survivor card. */}
        {dashMode === "league" && (survivorFeed?.entries || []).filter(e => e.alive).length > 1 ? <div className="tv my-surv dash-surv"><SurvivorLive feed={survivorFeed} games={scoreboard.nflGames || []} week={Number(scoreboard.week)} logos={teamLogos} /></div> : null}
      </section> : null}

      {tab === "live" ? <>
      <section className="hero-strip">
        <div className="hero-main"><span className="section-kicker">2026 SEASON</span><h2>Week {scoreboard.week} <ShareLink section="live" /></h2><p>{status === "NOT STARTED" ? "The week is set. Scores will appear here once the games begin."
          : status === "LIVE" ? "The league is live. Here’s how everyone is doing."
          : status === "FINAL" ? "Every game is final. Here’s how the week shook out."
          : "Between games. Here’s where everyone stands."}</p></div>
        {medianOver ? null : <div className="hero-stat"><strong>{scoreboard.projectedMedian != null ? money(scoreboard.projectedMedian) : "—"}</strong><span>Projected median</span></div>}
      </section>
      <LeagueWire stories={live.marquee.stories || []} status={status} week={live.marquee.week ?? scoreboard.week} onOpen={openWireStory} />
      <PrimetimeWatch scores={scores.map(noRaces)} nflGames={scoreboard.nflGames || []} guillotine={Number(guillotine.week) === Number(scoreboard.week) ? guillotine : null} logos={teamLogos} week={scoreboard.week} />
      <section id="scores" className="section">
        <div className="section-heading"><div><span className="section-kicker">RIGHT NOW</span><h2>Week {scoreboard.week} Scores <ShareLink section="scores" /></h2></div>
          <span className="scores-actions">
            <button type="button" className={primetimeView ? "primetime-toggle on" : "primetime-toggle"} aria-pressed={primetimeView} onClick={() => setPrimetimeView(!primetimeView)} title="Expand each matchup to the players live right now and its key plays">📺 Primetime view</button>
            <a className="primetime-toggle tv-link" href="#watch" title="The whole league on one screen: put it up on a TV or laptop at a watch party">👀 Watch mode</a>
            <button type="button" className={status === "LIVE" ? "live-pill is-live" : "live-pill"} onClick={refresher.run} title="Refresh now">● {status} ↻</button>
          </span></div>
        <div className="matchup-list">
          {/* Your matchup first (Jim, 2026-11-21: the pinned card moved to the Dashboard). */}
          {(myMatchupId != null ? [myMatchupId, ...orderedMatchups.filter(id => id !== myMatchupId)] : orderedMatchups).map(id => primetimeView ? <React.Fragment key={id}>{renderMatchupRow(id)}{renderPrimetime(id)}</React.Fragment> : renderMatchupRow(id))}
        </div>
      </section>
      {medianOver ? null : <>{renderRaffle()}{renderMedian()}</>}
      <AccuracyScorecard scorecard={scoreboard.scorecard} />
      </> : null}

      {tab === "standings" ? <>
      <section id="standings-odds" className="section">
        <div className="section-heading"><div><span className="section-kicker">WEEK {scoreboard.week} · {seasonOddsWeeksLeft} WEEKS LEFT</span><h2>Standings <ShareLink section="standings-odds" /></h2></div></div>
        {live.seasonOdds?.dice?.post ? <>
        <h3 className="survival-heading">The Road to the Title</h3>
        <RoadToTitle bracket={roadBracket("title", playoffs, scores, scoreboard.week)} seasonOdds={live.seasonOdds} logos={teamLogos} scores={scores} games={scoreboard.nflGames || []} week={scoreboard.week} myTeamId={myTeamId} />
        </> : <>
        <h3 className="survival-heading">The 100-Yard Rush</h3>
        <RushField seasonOdds={live.seasonOdds} logos={teamLogos} weekStarted={(scoreboard.nflGames || []).some(g => g.state !== "pre")} />
        </>}
        <StandingsTable seasonOdds={live.seasonOdds} logos={teamLogos} liveScores={scores} week={scoreboard.week} />
        <SeedGrid seasonOdds={live.seasonOdds} myTeamId={myTeamId} />
      </section>
      <section id="playoffs" className="section">
        <div className="section-heading">
          <div><span className="section-kicker">ROAD TO THE TITLE</span><h2>2026 Playoffs <ShareLink section="playoffs" /></h2></div>
          <span className="record-count">{playoffs.status === "ACTIVE" ? "PLAYOFFS ACTIVE" : live.seasonOdds?.dice?.post ? "WHAT IF · TAP TO PENCIL IN" : "PROJECTED FROM CURRENT STANDINGS"}</span>
        </div>
        <Explain className="playoff-intro" lead="Six teams qualify; the top two get byes.">Seeding goes by record (head-to-head plus median wins), with total points breaking ties. No reseeding: #1 plays the 4/5 winner and #2 the 3/6 winner.</Explain>
        {/* The what-if bracket (Jim, 2026-12-03); the plain projected bracket if the model isn't there. */}
        {live.seasonOdds?.dice?.post ? <WhatIfBracket seasonOdds={live.seasonOdds} logos={teamLogos} myTeamId={myTeamId} /> : <>
        <div className="bracket">
          <div className="bracket-round">
            <div className="bracket-round-title">WEEK 15 · QUARTERFINALS</div>
            <div className="bracket-games">
              {playoffs.schedule.filter(g => g.round === "Quarterfinal").map(g => {
                const home = playoffs.seeds.find(s => s.seed === g.homeSeed);
                const away = playoffs.seeds.find(s => s.seed === g.awaySeed);
                return <BracketGame key={g.id} note="WINNER ADVANCES ▸"
                  top={{ label: home ? "#" + home.seed : "TBD", team: home?.team || "TBD" }}
                  bottom={{ label: away ? "#" + away.seed : "TBD", team: away?.team || "TBD" }} />;
              })}
            </div>
          </div>
          <div className="bracket-round">
            <div className="bracket-round-title">WEEK 16 · SEMIFINALS</div>
            <div className="bracket-games">
              <div className="bracket-pair">
                {playoffs.schedule.filter(g => g.round === "Semifinal").map(g => <BracketGame key={g.id} note="WINNER ADVANCES ▸"
                  top={{ label: "#" + g.homeSeed + " · BYE", team: g.homeTeam || "TBD" }}
                  bottom={g.awayTeam
                    ? { label: "#" + g.awaySeed, team: g.awayTeam }
                    : { label: "QF WINNER", team: g.homeSeed === 1 ? "#4/#5 winner" : "#3/#6 winner" }} />)}
              </div>
            </div>
          </div>
          <div className="bracket-round">
            <div className="bracket-round-title">WEEK 17 · CHAMPIONSHIP</div>
            <div className="bracket-games">
              <BracketGame className="championship-game" note="🏆 WINNER TAKES THE TITLE" top={{ label: "SF WINNER", team: "Semifinal winner" }} bottom={{ label: "SF WINNER", team: "Semifinal winner" }} />
            </div>
          </div>
        </div>
        </>}
        <div className="bracket-footer">
          <div>
            <div className="bracket-round-title">WEEK 17 · THIRD PLACE</div>
            <BracketGame note="WINNER TAKES 3RD" top={{ label: "SF LOSER", team: "Semifinal loser" }} bottom={{ label: "SF LOSER", team: "Semifinal loser" }} />
          </div>
          <div className="championship-payouts">
            <strong>1st: ${PAYOUTS.first}</strong>
            <strong>2nd: ${PAYOUTS.second}</strong>
            <strong>3rd: ${PAYOUTS.third}</strong>
          </div>
        </div>
      </section>
      {/* The Losers' Cup (Option A, Jim 2026-12-17) and the Ultimate Loser, "win once and you're safe" (Jim,
          2026-12-22): the site runs the UL games itself off each team's weekly score, so they aren't ESPN's matchups. */}
      <section id="ultimate-loser" className="section">
        <div className="section-heading">
          <div><span className="section-kicker">THE OTHER ROAD</span><h2>Losers' Cup & Ultimate Loser <ShareLink section="ultimate-loser" /></h2></div>
          <span className="record-count">WEEKS 15–18</span>
        </div>
        <Explain className="playoff-intro" lead={<>The six teams that missed the playoffs play for ${PAYOUTS.losersCup}. Win once and you're safe from Ultimate Loser.</>}>Cup: 10th v 11th and 9th v 12th in Week 15, 7th and 8th meet the winners in Week 16, final in Week 17. Ultimate Loser: lose before you've won and you're in; winless teams play each other on that week's score (not ESPN's matchups). If three are left in Week 17, the worst-ranked gets a free pass to the final: one fewer chance to get safe. Ties go against the worse regular-season team.</Explain>
        {live.seasonOdds?.dice?.post ? <>
        <h3 className="survival-heading">🥄 The Road to Redemption <ShareLink section="redemption" /></h3>
        <Road kind="redemption" bracket={roadBracket("redemption", playoffs, scores, scoreboard.week)} seasonOdds={live.seasonOdds} logos={teamLogos} scores={scores} games={scoreboard.nflGames || []} week={scoreboard.week} myTeamId={myTeamId} />
        <h3 className="survival-heading">🪦 The Road to Humiliation <ShareLink section="humiliation" /></h3>
        <Road kind="humiliation" bracket={roadBracket("humiliation", playoffs, scores, scoreboard.week)} seasonOdds={live.seasonOdds} logos={teamLogos} scores={scores} games={scoreboard.nflGames || []} week={scoreboard.week} myTeamId={myTeamId} />
        </> : null}
        {/* The bracket, seeded as before (Jim, 2026-12-22): #1-#6 the non-playoff teams, worst first, then the
            quarterfinal losers, the lower-ranked one #7. Cup and Ultimate Loser games side by side, week by week. */}
        {(playoffs.ultimateLoser?.schedule || []).length ? <details className="collapsible ul-details" open>
        <summary>Show the bracket <span>SEEDS #1–#8</span></summary>
        {(() => {
          const ul = playoffs.ultimateLoser, cupGames = ul.losersCup?.schedule || [];
          const seedOf = team => (ul.entrants || []).find(e => e.team === team)?.seed;
          const slot = (g, home) => {
            const team = home ? g.homeTeam : g.awayTeam, score = home ? g.homeScore : g.awayScore, seed = seedOf(team);
            return { label: seed ? `#${seed}` + (g.winner ? (g.winner === team ? " · WON" : " · LOST") : "") : "TBD",
              team: <>{team}{score != null ? <small> {money(score)}</small> : null}</> };
          };
          const game = (g, note, className) => <BracketGame key={g.id} className={className} note={note} top={slot(g, true)} bottom={slot(g, false)} />;
          const cup = wk => cupGames.filter(g => g.week === wk), down = wk => ul.schedule.filter(g => g.week === wk);
          const rounds = [
            [15, [...cup(15).map(g => game(g, "WIN ↑ SAFE · LOSE ↓ UL"))]],
            [16, [...cup(16).map(g => game(g, "🥄 CUP SEMI · 7TH/8TH LOSE ↓ UL")), ...down(16).map(g => game(g, "🪦 UL · LOSER IS 0–2"))]],
            [17, [...cup(17).map(g => game(g, `🥄 HIGHER SCORE WINS $${PAYOUTS.losersCup}`, "championship-game")), ...down(17).map(g => game(g, "🪦 UL · LOSER STAYS IN")),
              // Three still winless: the worst-ranked skips to the final, one fewer chance to get safe (Jim, 2026-12-22).
              ...(ul.freePass ? [<BracketGame key="pass" note="🎟️ FREE PASS TO THE FINAL · WORST RECORD LEFT" top={{ label: `#${seedOf(ul.freePass)}`, team: ul.freePass }} bottom={{ label: "", team: "No game" }} />] : [])]],
            [18, down(18).map(g => game(g, "🪦 LOWER SCORE IS THE ULTIMATE LOSER", "championship-game"))]
          ].filter(([, games]) => games.length);
          return <div className="bracket ul-bracket" style={{ gridTemplateColumns: `repeat(${rounds.length},minmax(0,1fr))` }}>
            {rounds.map(([wk, games]) => <div className="bracket-round" key={wk}>
              <div className="bracket-round-title">WEEK {wk}</div>
              <div className="bracket-games">{games}</div>
            </div>)}
          </div>;
        })()}
        {playoffs.ultimateLoser.ultimateLoserTeam ? <p className="playoff-intro">🪦 Ultimate Loser: <strong>{playoffs.ultimateLoser.ultimateLoserTeam}</strong></p> : null}
        <div className="seed-board ul-seeds">
          {(() => {
            const ul = playoffs.ultimateLoser, all = [...(ul.losersCup?.schedule || []), ...ul.schedule].filter(g => g.winner);
            // Win once and you're safe; a loss with no win yet puts a team in.
            const qfLost = new Set((ul.playoffLosers || []).map(l => l.team));
            const status = team => all.some(g => g.winner === team) ? "SAFE" : team === ul.ultimateLoserTeam ? "🪦"
              : qfLost.has(team) || all.some(g => g.loser === team) ? "IN" : "";
            return (ul.entrants || []).map(s => <div className="seed-row" key={s.seed}>
              <span>{"#" + s.seed}</span>
              <strong>{s.team}</strong>
              <span>{s.source === "REGULAR_SEASON" ? `${s.regularSeasonSeed}TH` : `QF #${s.playoffSeed}`}</span>
              <span>{s.pointsFor != null ? Math.round(s.pointsFor) + " PF" : ""}</span>
              {status(s.team) ? <em>{status(s.team)}</em> : <span />}
            </div>);
          })()}
        </div>
        </details> : null}
      </section>
      <section className="section" id="raffle">
        <div className="section-heading">
          <div><span className="section-kicker">SEASON RAFFLE</span><h2>Raffle Tickets</h2></div>
          <span className="record-count">{raffle.winners?.length || 0} TICKET WEEKS COMPLETE</span>
        </div>
        <p className="raffle-intro">Each regular-season week's highest-scoring team earns one entry into the end-of-season raffle for the $100 prize!</p>
        <div className="raffle-board">
          {raffle.tickets?.map((t, i) => <div className="raffle-row" key={t.teamId}>
            <span className="rank">{i + 1}</span>
            <span className="score-team">{t.team}</span>
            <span className="raffle-weeks">{t.winningWeeks?.length ? ("Won Week" + (t.winningWeeks.length > 1 ? "s " : " ") + t.winningWeeks.join(", ")) : "No tickets yet"}</span>
            <strong>{t.tickets} {t.tickets === 1 ? "ticket" : "tickets"}{totalRaffleTickets > 0 ? <em className="raffle-odds">{pct((Number(t.tickets) / totalRaffleTickets) * 100)} odds</em> : null}</strong>
          </div>)}
        </div>
      </section>
      </> : null}

      {tab === "death-watch" ? <>
      <DeathWatch guillotine={guillotine} nflGames={Number(scoreboard.week) === Number(guillotine.week) ? scoreboard.nflGames || [] : []} livePlays={livePlayFeed} />
      </> : null}

      {tab === "league" ? <>
      <GuillotineArchive guillotine={guillotine} />
      <SurvivorArchive feed={survivorFeed} teams={teamsData.teams || []} />
      <ReportCards cards={reportCards} logos={teamLogos} />
      <section id="history" className="section">
        <div className="section-heading">
          <div><span className="section-kicker">THE SEASON SO FAR</span><h2>Weekly History <ShareLink section="history" /></h2></div>
          <span className="record-count">{completedHistoryWeeks.length} WEEKS COMPLETE</span>
        </div>
        <div className="history-week-tabs" role="tablist" aria-label="Select completed week">
          {completedHistoryWeeks.map(w => <button key={w.week} className={historyWeek === w.week ? "active" : ""} type="button" onClick={() => setHistoryWeek(w.week)}>WEEK {w.week}</button>)}
        </div>
        {history ? <>
          {history.recap?.length ? <div className="weekly-recap">
            <div className="weekly-recap-heading"><span className="section-kicker">WEEKLY RECAP</span><strong>The stories that mattered</strong></div>
            <div className="weekly-recap-grid">
              {history.recap.map((story, i) => <article className="weekly-recap-tile" key={story.type + i}>
                <small>{story.type}</small>
                <p>{story.text}</p>
              </article>)}
            </div>
          </div> : null}
          <div className="history-summary">
            <div><small>LEAGUE AVERAGE</small><strong>{money(historyAverage)}</strong></div>
            <div><small>LEAGUE MEDIAN</small><strong>{money(historyMedian)}</strong></div>
            <div><small>HIGH SCORE</small><strong>{history.highestScore ? money(history.highestScore.score) + " · " + history.highestScore.team : "—"}</strong></div>
            <div><small>LARGEST BLOWOUT</small><strong>{history.largestBlowout ? money(history.largestBlowout.margin) + " pts" : "—"}</strong></div>
          </div>
          <div className="history-matchups">
            {historyMatchups.map(m => {
              const homeWon = m.winner === "HOME";
              const awayWon = m.winner === "AWAY";
              const homeScore = Number(m.homeScore);
              const awayScore = Number(m.awayScore);
              const homeMedianClass = homeScore > Number(historyMedian) ? "above-median" : homeScore < Number(historyMedian) ? "below-median" : "at-median";
              const awayMedianClass = awayScore > Number(historyMedian) ? "above-median" : awayScore < Number(historyMedian) ? "below-median" : "at-median";
              return <article className="history-matchup" key={m.id}>
                <div className={homeWon ? "history-team winner" : "history-team"}>
                  <span className="history-team-name"><TeamLogo src={teamLogos[m.homeTeamId]} />{historyTeamNames[m.homeTeamId] || "Unknown team"}</span>
                  <div className="history-score-block"><strong className={`history-score ${homeMedianClass}`}>{money(m.homeScore)}</strong><em className="median-badge">{homeMedianClass === "above-median" ? "ABOVE MEDIAN" : homeMedianClass === "below-median" ? "BELOW MEDIAN" : "AT MEDIAN"}</em>{homeWon ? <em className="winner-badge">WINNER</em> : null}</div>
                </div>
                <span className="history-vs">FINAL</span>
                <div className={awayWon ? "history-team winner" : "history-team"}>
                  <span className="history-team-name"><TeamLogo src={teamLogos[m.awayTeamId]} />{historyTeamNames[m.awayTeamId] || "Unknown team"}</span>
                  <div className="history-score-block"><strong className={`history-score ${awayMedianClass}`}>{money(m.awayScore)}</strong><em className="median-badge">{awayMedianClass === "above-median" ? "ABOVE MEDIAN" : awayMedianClass === "below-median" ? "BELOW MEDIAN" : "AT MEDIAN"}</em>{awayWon ? <em className="winner-badge">WINNER</em> : null}</div>
                </div>
                {(() => {
                  // The week's odds chart (from the week archive), with 💥 at
                  // each lead change and the tipping point.
                  const arch = weekArchive?.weeks?.[history.week];
                  if (!arch?.winHistory?.length) return null;
                  const plays = (arch.plays || []).filter(p => Number(p.matchupId) === Number(m.id));
                  const winnerId = homeWon ? m.homeTeamId : awayWon ? m.awayTeamId : null;
                  const tip = winnerId != null ? tippingPoint(arch.winHistory, winnerId, historyTeamNames[winnerId], plays) : null;
                  return <>
                    <SwingChart points={arch.winHistory} teamId={m.homeTeamId} teamName={historyTeamNames[m.homeTeamId]} opponentName={historyTeamNames[m.awayTeamId]} plays={plays} crossings />
                    {tip ? <p className="tipping-point"><b>🎯 TIPPING POINT</b> {tip}</p> : null}
                  </>;
                })()}
                {(history.regrets || []).filter(r => r.matchupId === m.id).map(r => <p className="instant-regret" key={r.teamId}>
                  <b>🤦 INSTANT REGRET</b> {r.team} would have {r.flips.includes("win") && r.flips.includes("median") ? "won and cleared the median" : r.flips.includes("win") ? "won" : "cleared the median"} starting {r.benchPlayer} ({money(r.benchPoints)}) over {r.starter} ({money(r.starterPoints)}).
                </p>)}
              </article>;
            })}
          </div>
        </> : <p className="median-note">No completed weeks yet.</p>}
      </section>
      <section id="awards" className="section">
        <div className="section-heading">
          <div><span className="section-kicker">THE GOOD STUFF</span><h2>League Awards <ShareLink section="awards" /></h2></div>
          <span className="record-count">THROUGH WEEK {awards.currentWeek}</span>
        </div>
        <div className="award-grid">
          <article className="award-card"><span>💔</span><small>HEARTBREAK AWARD</small><strong>{awards.awards?.highestScoringLoser?.team || "—"}</strong><p>{awards.awards?.highestScoringLoser ? `${money(awards.awards.highestScoringLoser.score)} points in a loss · Week ${awards.awards.highestScoringLoser.week}` : "—"}</p></article>
          <article className="award-card"><span>💥</span><small>BLOWOUT KING</small><strong>{awards.awards?.blowoutKing?.winner || "—"}</strong><p>{awards.awards?.blowoutKing ? `${money(awards.awards.blowoutKing.margin)}-point margin · Week ${awards.awards.blowoutKing.week}` : "—"}</p></article>
          <article className="award-card"><span>🪑</span><small>BENCH WARMER CHAMPION</small><strong>{awards.awards?.benchWarmerChampion?.team || "—"}</strong><p>{awards.awards?.benchWarmerChampion ? `${money(awards.awards.benchWarmerChampion.points)} points on the bench · Season total` : "—"}</p></article>
          <article className="award-card"><span>🔥</span><small>HIGHEST SCORE</small><strong>{awards.awards?.highestScore?.team || "—"}</strong><p>{awards.awards?.highestScore ? `${money(awards.awards.highestScore.score)} points · Week ${awards.awards.highestScore.week}` : "—"}</p></article>
          <article className="award-card"><span>🫠</span><small>LOWEST SCORE</small><strong>{awards.awards?.lowestScore?.team || "—"}</strong><p>{awards.awards?.lowestScore ? `${money(awards.awards.lowestScore.score)} points · Week ${awards.awards.lowestScore.week}` : "—"}</p></article>
          <article className="award-card"><span>🥴</span><small>BAD BEAT</small><strong>{awards.awards?.narrowestLoss?.loser || "—"}</strong><p>{awards.awards?.narrowestLoss ? `Lost to ${awards.awards.narrowestLoss.winner} by ${money(awards.awards.narrowestLoss.margin)} · Week ${awards.awards.narrowestLoss.week}` : "—"}</p></article>
          <article className="award-card"><span>🤝</span><small>THE NEGOTIATOR</small><strong>{awards.awards?.negotiator?.team || "—"}</strong><p>{awards.awards?.negotiator?.trades ? awards.awards.negotiator.trades + " trades" : "No completed trades yet"}</p></article>
          <article className="award-card"><span>🛒</span><small>GET A LIFE</small><strong>{awards.awards?.getALife?.team || "—"}</strong><p>{awards.awards?.getALife?.moves ? awards.awards.getALife.moves + " roster moves" : "No roster activity yet"}</p></article>
          <article className="award-card"><span>🔥</span><small>HEATING UP</small><strong>{awards.awards?.heatingUp?.team || "—"}</strong><p>{awards.awards?.heatingUp ? "Trend +" + money(awards.awards.heatingUp.slope) + " pts/week" : "Need more completed weeks"}</p></article>
          <article className="award-card"><span>🧊</span><small>COOLING OFF</small><strong>{awards.awards?.coolingOff?.team || "—"}</strong><p>{awards.awards?.coolingOff ? "Trend " + money(awards.awards.coolingOff.slope) + " pts/week" : "Need more completed weeks"}</p></article>
          <article className="award-card"><span>🍀</span><small>THE LUCK BOX</small><strong>{awards.awards?.luckBox?.team || "—"}</strong><p>{awards.awards?.luckBox ? "+" + money(awards.awards.luckBox.luck) + " wins vs expected" : "Need more completed weeks"}</p></article>
          <article className="award-card"><span>😭</span><small>UNLUCKIEST</small><strong>{awards.awards?.unluckiest?.team || "—"}</strong><p>{awards.awards?.unluckiest ? money(awards.awards.unluckiest.luck) + " wins vs expected" : "Need more completed weeks"}</p></article>
        </div>
      </section>
      <RecordBook />
      </> : null}

      {tab === "teams" ? <>
      <TopTrades teams={teamsData.teams || []} week={metadata.currentWeek || scoreboard.week} />
      <section id="teams" className="section">
        <div className="section-heading">
          <div><span className="section-kicker">THE ROSTER ROOM</span><h2>Team Cards <ShareLink section="teams" /></h2></div>
          <span className="record-count">{(teamsData.teams || []).length} TEAMS · 2026</span>
        </div>
        <p className="team-cards-intro">Every manager gets a baseball-card-style snapshot of the season. Click a card to open the full team profile.</p>
        <TeamCards teams={teamsData.teams || []} />
      </section>
      </> : null}

      {tab === "games" ? <GamesTab scoreboard={scoreboard} guillotine={guillotine} livePlays={livePlayFeed} survivorFeed={survivorFeed} teams={teamsData.teams || []} logos={teamLogos} managerLinks={managerLinks} myTeamId={myTeamId} /> : null}
      {tab === "survivor" ? <SurvivorTab nflGames={scoreboard.nflGames || []} nflWeek={Number(scoreboard.week)} /> : null}

      <footer>On Thursdays We Fantasy · 2026 · Officially unofficial.</footer>
      {newVersion ? <button type="button" className="new-version-bar" onClick={reloadKeepingScroll}>✨ New version of the site — tap to refresh</button> : null}
      {sheetIndex >= 0 ? <Sheet title={`Week ${scoreboard.week} matchup`} position={`${sheetIndex + 1} of ${orderedMatchups.length}`}
        onClose={() => setOpenMatchup(null)} onPrev={() => stepMatchup(-1)} onNext={() => stepMatchup(1)}>{renderMatchupDetail(openMatchup)}</Sheet> : null}
      {statSheet ? <Sheet title={statSheet === "median" ? "Median scoreboard" : "Ticket race"} onClose={() => setStatSheet(null)}>{statSheet === "median" ? renderMedian() : renderRaffle()}</Sheet> : null}
      {notifyOpen ? <Sheet title="Notifications" onClose={() => setNotifyOpen(false)}><Notifications teams={teamsData.teams || []} asPanel /></Sheet> : null}
      <BackToTop />
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);

// Home-screen app: register the service worker (production builds only).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => {}));
}