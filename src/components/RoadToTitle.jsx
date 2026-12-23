import { useEffect, useMemo, useRef, useState } from "react";
import { Explain, TeamLogo } from "./LiveBits.jsx";
import { MiniNeedle } from "./Needle.jsx";
import { pct } from "../lib/data.js";
import { cachedBrackets, loserReach, reach } from "../lib/bracketSim.js";

// The Road to the Title (Jim, 2026-12-15: "replace the 100 yard dash with a cool road to the playoffs"): the 100-Yard
// Rush's field, once the six are set, becomes a road. Each team drives its own lane through the rounds; the car sits
// at how far it's expected to go (the chances of reaching each stop, added up), the road behind it lights up, and each
// stop glows with the chance of getting there. The hollow marker is where the week started. A team knocked out
// crashes (💥) and goes gray. Under it, needles for the top two in its race.
// The same road for the losers' bracket (Jim, same day): the Road to Redemption (the Losers' Cup side) and the Road
// to Humiliation (the Ultimate Loser side), where getting off the road means you're safe.
// The chances come from the what-if bracket's simulations (bracketSim.js), live during games.
const xOf = s => 5 + 90 * s / 3;                  // stage (0 first round … 3 the end) to % across the lane
const BURST_PTS = 3;                              // a move this big at the end of the road flashes the lane

const ROADS = {
  title: {
    stops: [["QF", 15], ["SEMIS", 16], ["FINAL", 17], ["🏆"]], icon: "🏆", done: "🏆 CHAMPION", off: "OUT", crash: "💥", lanes: 6,
    rows: B => reach(B, Array.from({ length: B.sims }, (_, s) => s)).map(r => ({ j: r.j, in: r.playoffs, s1: r.semis, s2: r.final, end: r.title })),
    detail: ["Semis", "Final", "Title"], races: ["titleOdds"],
    lead: "Each playoff team drives its own lane to the title. The car sits at how far it's expected to go; hollow marker: where the week started.",
    more: "Week 15 quarterfinals (the top two have byes), Week 16 semifinals, Week 17 final."
  },
  // Option A (Jim, 2026-12-17): the six non-playoff teams, mirroring the playoffs: Weeks 15-17, byes for 7th and 8th.
  redemption: {
    stops: [["RD 1", 15], ["SEMIS", 16], ["FINAL", 17], ["🥄"]], icon: "🥄", done: "🥄 CUP WINNER", off: "OUT", crash: "💥", lanes: 6, sure: true,
    rows: B => loserReach(B).map(r => ({ j: r.j, in: r.cup, s1: r.cupSemi, s2: r.cupFinal, end: r.losersCup })),
    detail: ["Cup semis", "Cup final", "Cup"], races: ["losersCupOdds"],
    lead: "The Losers' Cup: the six teams that missed the playoffs, playing for $100 and a little redemption.",
    more: "It mirrors the playoffs: Week 15 is 10th v 11th and 9th v 12th, 7th and 8th have byes and meet the winners in Week 16, and the Week 17 final takes the $100."
  },
  // Win once and you're safe (Jim, 2026-12-22): every loss outside the title race with no win yet puts a team on it;
  // 7th and 8th (Cup byes) ride along starred until their Cup semis.
  humiliation: {
    stops: [["RD 1", 16], ["RD 2", 17], ["FINAL", 18], ["🪦"]], icon: "🪦", done: "🪦 ULTIMATE LOSER", off: "SAFE", crash: "😮‍💨", lanes: 8,
    rows: B => loserReach(B).map(r => ({ j: r.j, in: r.entrant, s1: r.ulSemi, s2: r.ulFinal, end: r.ultimateLoser })),
    detail: ["Winless in Wk 17", "Last game", "Ultimate Loser"], races: ["ultimateLoserOdds"], maybe: "lose their Cup semi",
    lead: "Win once and you're safe. The last team without a win is the Ultimate Loser.",
    more: "Each week reseeds by regular-season finish, best v worst: Week 15's four losers play in Week 16. Week 17: whoever's still winless. If that's three, the worst-ranked gets a free pass to the Week 18 final, one fewer chance to get safe; if just two, Week 17's loser is the Ultimate Loser."
  }
};

// The model as it stood when the week began: no live scores, and only the rounds before this week played.
function weekStartModel(m, week) {
  const post = m.post;
  return { ...m, live: null, post: { ...post, live: post.weeks.map(() => null), actual: post.actual.map((a, k) => post.weeks[k] < week ? a : null) } };
}

const RACES = [
  { key: "titleOdds", label: "🏆 TITLE", sides: ["no title", "title"], colors: ["#8b8e86", "#e6c85c"] },
  { key: "losersCupOdds", label: "🥄 LOSERS' CUP", sides: ["no Cup", "Cup"], colors: ["#8b8e86", "#8fd087"] },
  { key: "ultimateLoserOdds", label: "🪦 ULTIMATE LOSER", sides: ["safe", "Ult. Loser"], colors: ["#8b8e86", "#d98a86"] }
];

// Top two in each race, as mini needles. scores: this week's scoreboard rows, so a needle quakes with its team's
// players on the field. races: which ones (all three by default).
export function RaceNeedles({ seasonOdds, scores = [], games = [], myTeamId = null, compact = false, races = null }) {
  const teams = seasonOdds?.teams || [];
  const byId = new Map(scores.map(s => [Number(s.teamId), s]));
  const groups = RACES.filter(r => !races || races.includes(r.key))
    .map(r => ({ ...r, top: teams.filter(t => Number(t[r.key]) >= 0.5).sort((a, b) => b[r.key] - a[r.key]).slice(0, 2) })).filter(r => r.top.length);
  if (!groups.length) return null;
  return <div className={"road-races" + (compact ? " compact" : "") + (groups.length === 1 ? " one" : "")}>
    {groups.map(r => <div key={r.key} className="road-race">
      <small className="mini-needles-label">{r.label}</small>
      <div className="mini-needles road-pair">{r.top.map(t => {
        const team = byId.get(Number(t.teamId)) || { teamId: t.teamId, team: t.team };
        const from = seasonOdds?.weekStart?.[String(t.teamId)]?.[r.key];
        return <MiniNeedle key={t.teamId} team={team} p={Number(t[r.key])} from={from ?? null} sides={r.sides} colors={r.colors} fixed games={games}
          mine={myTeamId != null && Number(t.teamId) === Number(myTeamId)} short={compact} />;
      })}</div>
    </div>)}
  </div>;
}

// kind: title, redemption or humiliation. needles: which races' needles go under it (its own by default).
// A super-compact bracket under each road (Jim, 2026-12-23): a column a week, each game two names, the team that moves
// on in this bracket in bold (on the Road to Humiliation, the loser), with the score, live during the week.
// games: [{ id, week, a, b, as, bs, next }] with next the team that moves on; a name that isn't a team is a placeholder.
export function RoadBracket({ games = [], weeks, teams = new Set(), pass = null }) {
  if (!games.length) return null;
  const n = v => !Number(v) ? "" : Number(v).toFixed(1);   // no 0.0 before kickoff
  const side = (g, t, sc) => <div className={"rb-team" + (!teams.has(t) ? " tbd" : g.next ? (g.next === t ? " next" : " done") : "")}>
    <span>{t || "TBD"}</span><small>{n(sc)}</small></div>;
  return <div className="road-bracket" style={{ gridTemplateColumns: `repeat(${weeks.length},minmax(0,1fr))` }}>
    {weeks.map(wk => <div key={wk} className="rb-week">
      <small className="rb-head">WK {wk}</small>
      {games.filter(g => g.week === wk).map(g => <div key={g.id} className="rb-game">{side(g, g.a, g.as)}{side(g, g.b, g.bs)}</div>)}
      {pass && pass.week === wk ? <div className="rb-game rb-pass"><div className="rb-team next"><span>🎟️ {pass.team}</span><small>PASS</small></div></div> : null}
    </div>)}
  </div>;
}

export function Road({ kind = "title", seasonOdds, logos = {}, scores = [], games = [], week, myTeamId = null, compact = false, needles = null, bracket = null }) {
  const road = ROADS[kind];
  const m = seasonOdds?.dice;
  const ok = Boolean(m?.post && Number(m.spots) === 6);
  const key = ok ? JSON.stringify(m) : "";
  const now = useMemo(() => {
    if (!key) return null;
    const B = cachedBrackets(m);
    return { ids: B.ids, rows: road.rows(B) };
  }, [key, kind]);   // eslint-disable-line react-hooks/exhaustive-deps
  const startKey = ok ? `${week}|${JSON.stringify(m.base)}|${JSON.stringify(m.post.actual)}` : "";
  const start = useMemo(() => (startKey ? road.rows(cachedBrackets(weekStartModel(m, Number(week)))) : null), [startKey, kind]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(null);
  // A flash on a big swing, as on the Rush.
  const prev = useRef(null);
  const [bursts, setBursts] = useState({});
  useEffect(() => {
    if (!now) return;
    const before = prev.current;
    prev.current = Object.fromEntries(now.rows.map(r => [now.ids[r.j], r.end]));
    if (!before) return;
    const hits = Object.fromEntries(now.rows.map(r => [now.ids[r.j], Math.round(100 * (r.end - (before[now.ids[r.j]] ?? r.end)))])
      .filter(([, d]) => Math.abs(d) >= BURST_PTS).map(([id, d]) => [id, { d, key: Date.now() }]));
    if (Object.keys(hits).length) setBursts(b => ({ ...b, ...hits }));
  }, [now]);
  if (!now) return null;

  const names = new Map((seasonOdds.teams || []).map(t => [Number(t.teamId), t.team]));
  const stage = r => r.s1 + r.s2 + r.end;
  // The title road: the six. The losers' roads: everyone who could still be in that bracket (until Week 15 is
  // over, the four quarterfinalists who might drop into it ride along, dimmed).
  // sure: only teams already in the bracket, no Week 15 maybes (Jim, 2026-12-15)
  const lanes = now.rows.filter(r => r.in >= (road.sure ? 0.999 : kind === "title" ? 0.5 : 0.01)).sort((a, b) => b.end - a.end || stage(b) - stage(a) || b.in - a.in).slice(0, road.lanes);
  if (!lanes.length) return null;
  // Where a team left the road: the last stop it was sure to reach.
  const leftAt = r => r.s2 >= 0.999 ? 2 : r.s1 >= 0.999 ? 1 : 0;
  const reachOf = (r, k) => k === 0 ? r.in : [r.s1, r.s2, r.end][k - 1];

  return (
    <div className={`road road-${kind}` + (compact ? " compact" : "")}>
      <div className="road-board">
        <div className="road-row road-stops" aria-hidden="true">
          <span className="road-name" />
          <span className="road-track">{road.stops.map(([s, wk], k) => <b key={s} style={{ left: `${xOf(k)}%` }}>{s}{wk ? <small> WK {wk}</small> : null}</b>)}</span>
        </div>
        {lanes.map(r => {
          const id = now.ids[r.j], s0 = start?.[r.j] || null, off = r.end <= 0 && r.in >= 0.999, maybe = r.in < 0.999;
          const x = xOf(off ? leftAt(r) : stage(r)), x0 = s0 ? xOf(stage(s0)) : null;
          const d = s0 ? Math.round(100 * (r.end - s0.end)) : 0;
          const burst = bursts[id];
          return <div key={id} className={"road-lane" + (off ? " out" : "") + (maybe ? " maybe" : "") + (open === id ? " open" : "") + (Number(id) === Number(myTeamId) ? " mine" : "")}>
            <button type="button" className="road-row" onClick={compact ? undefined : () => setOpen(open === id ? null : id)}>
              <span className="road-name" title={maybe && !off ? `Only if they ${road.maybe || "lose in Week 15"} (${pct(100 * r.in)})` : undefined}><b>{maybe && !off ? "* " : ""}{names.get(Number(id)) || `Team ${id}`}</b>
                <small>{off ? road.off : r.end >= 0.999 ? road.done : `${road.icon} ${pct(100 * r.end)}`}
                  {d && !off ? <em className={(kind === "humiliation" ? -d : d) > 0 ? "up" : "down"}>{d > 0 ? ` ▲${d}` : ` ▼${-d}`}</em> : null}</small></span>
              <span className="road-track">
                <i className="road-lit" style={{ width: `${x}%` }} />
                {road.stops.map(([s], k) => <i key={s} className={"road-stop" + (k === 3 ? " end" : "")} style={{ left: `${xOf(k)}%`, opacity: off && k > leftAt(r) ? 0.15 : 0.25 + 0.75 * reachOf(r, k) }}
                  title={`${s}: ${pct(100 * reachOf(r, k))}`} />)}
                {x0 != null && !off ? <i className="road-ghost" style={{ left: `${x0}%` }} title="Where the week started" /> : null}
                {burst ? <i key={burst.key} className="rush-flash" /> : null}
                <span className={"road-car" + (off ? " out" : r.end >= 0.999 ? " champ" : "")} style={{ left: `${x}%` }}>
                  <TeamLogo src={logos[id]} />{off ? <em>{road.crash}</em> : null}
                  {burst ? <b key={burst.key} className={"rush-burst " + ((kind === "humiliation" ? -burst.d : burst.d) > 0 ? "up" : "down")}><span>{burst.d > 0 ? `+${burst.d}` : burst.d}</span></b> : null}
                </span>
              </span>
            </button>
            {open === id ? <p className="road-detail">{maybe ? `In this bracket ${pct(100 * r.in)} · ` : ""}{road.detail.map((label, k) => `${label} ${pct(100 * [r.s1, r.s2, r.end][k])}`).join(" · ")}
              {s0 ? `. At the start of the week: ${road.detail.map((label, k) => `${label.toLowerCase()} ${pct(100 * [s0.s1, s0.s2, s0.end][k])}`).join(", ")}.` : "."}</p> : null}
          </div>;
        })}
      </div>
      {bracket ? <RoadBracket {...bracket} teams={new Set(names.values())} weeks={road.stops.slice(0, 3).map(([, wk]) => wk)} /> : null}
      <RaceNeedles seasonOdds={seasonOdds} scores={scores} games={games} myTeamId={myTeamId} compact={compact} races={needles || road.races} />
      {compact ? null : <Explain lead={road.lead}>{kind !== "title" && lanes.some(r => r.in < 0.999) ? `* Only if they ${road.maybe || "lose their Week 15 quarterfinal"}. ` : ""}Each stop glows with the chance of reaching it, from 10,000 simulated playoffs, updated during games. {road.more} Lanes run by the odds of reaching the end, with the change since the week began. Tap a lane for its chances at each stop.</Explain>}
    </div>
  );
}

export default function RoadToTitle(props) {
  return <Road kind="title" {...props} />;
}
