import { useEffect, useMemo, useRef, useState } from "react";
import { Explain, TeamLogo } from "./LiveBits.jsx";
import { MiniNeedle } from "./Needle.jsx";
import { pct } from "../lib/data.js";
import { reach, simulateBrackets } from "../lib/bracketSim.js";

// The Road to the Title (Jim, 2026-12-15: "replace the 100 yard dash with a cool road to the playoffs"): the 100-Yard
// Rush's field, once the six are set, becomes a road. Each playoff team drives its own lane through the rounds
// (QF → Semis → Final → 🏆); the car sits at how far it's expected to go (the chances of reaching each stop, added up),
// the road behind it lights up, and each stop glows with the chance of getting there. The hollow marker is where the
// week started. A team knocked out crashes (💥) and goes gray. Under it, needles for the top two in each race: the
// title, the Losers' Cup and the Ultimate Loser (Jim, same day).
// The chances come from the what-if bracket's simulations (bracketSim.js), live during games.
const STOPS = ["QF", "SEMIS", "FINAL", "🏆"];
const xOf = s => 5 + 90 * s / 3;                  // stage (0 QF … 3 title) to % across the lane
const BURST_PTS = 3;                              // a title-odds move this big flashes the lane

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
// players on the field.
export function RaceNeedles({ seasonOdds, scores = [], games = [], myTeamId = null, compact = false }) {
  const teams = seasonOdds?.teams || [];
  const byId = new Map(scores.map(s => [Number(s.teamId), s]));
  const groups = RACES.map(r => ({ ...r, top: teams.filter(t => Number(t[r.key]) >= 0.5).sort((a, b) => b[r.key] - a[r.key]).slice(0, 2) })).filter(r => r.top.length);
  if (!groups.length) return null;
  return <div className={"road-races" + (compact ? " compact" : "")}>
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

export default function RoadToTitle({ seasonOdds, logos = {}, scores = [], games = [], week, myTeamId = null, compact = false }) {
  const m = seasonOdds?.dice;
  const key = m?.post && Number(m.spots) === 6 ? JSON.stringify(m) : "";
  const now = useMemo(() => {
    if (!key) return null;
    const B = simulateBrackets(m), all = Array.from({ length: B.sims }, (_, s) => s);
    return { ids: B.ids, rows: reach(B, all) };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const startKey = key ? `${week}|${JSON.stringify(m.base)}|${JSON.stringify(m.post.actual)}` : "";
  const start = useMemo(() => {
    if (!startKey) return null;
    const B = simulateBrackets(weekStartModel(m, Number(week))), all = Array.from({ length: B.sims }, (_, s) => s);
    return reach(B, all);
  }, [startKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(null);
  // A flash on a big swing, as on the Rush.
  const prev = useRef(null);
  const [bursts, setBursts] = useState({});
  useEffect(() => {
    if (!now) return;
    const before = prev.current;
    prev.current = Object.fromEntries(now.rows.map(r => [now.ids[r.j], r.title]));
    if (!before) return;
    const hits = Object.fromEntries(now.rows.map(r => [now.ids[r.j], Math.round(100 * (r.title - (before[now.ids[r.j]] ?? r.title)))])
      .filter(([, d]) => Math.abs(d) >= BURST_PTS).map(([id, d]) => [id, { d, key: Date.now() }]));
    if (Object.keys(hits).length) setBursts(b => ({ ...b, ...hits }));
  }, [now]);
  if (!now) return null;

  const names = new Map((seasonOdds.teams || []).map(t => [Number(t.teamId), t.team]));
  const stage = r => r.semis + r.final + r.title;
  const lanes = now.rows.filter(r => r.playoffs >= 0.5).sort((a, b) => b.title - a.title || stage(b) - stage(a)).slice(0, 6);
  if (!lanes.length) return null;
  const startOf = j => start?.[j] || null;
  // Where a knocked-out team crashed: the last stop it was sure to reach.
  const crashAt = r => r.final >= 0.999 ? 2 : r.semis >= 0.999 ? 1 : 0;

  return (
    <div className={"road" + (compact ? " compact" : "")}>
      <div className="road-board">
        <div className="road-row road-stops" aria-hidden="true">
          <span className="road-name" />
          <span className="road-track">{STOPS.map((s, k) => <b key={s} style={{ left: `${xOf(k)}%` }}>{s}{k < 3 ? <small> WK {15 + k}</small> : null}</b>)}</span>
        </div>
        {lanes.map(r => {
          const id = now.ids[r.j], s0 = startOf(r.j), out = r.title <= 0;
          const x = xOf(out ? crashAt(r) : stage(r)), x0 = s0 ? xOf(stage(s0)) : null;
          const d = s0 ? Math.round(100 * (r.title - s0.title)) : 0;
          const burst = bursts[id];
          const reachOf = k => k === 0 ? 1 : [r.semis, r.final, r.title][k - 1];
          return <div key={id} className={"road-lane" + (out ? " out" : "") + (open === id ? " open" : "") + (Number(id) === Number(myTeamId) ? " mine" : "")}>
            <button type="button" className="road-row" onClick={compact ? undefined : () => setOpen(open === id ? null : id)}>
              <span className="road-name"><b>{names.get(Number(id)) || `Team ${id}`}</b>
                <small>{out ? "OUT" : r.title >= 0.999 ? "🏆 CHAMPION" : `🏆 ${pct(100 * r.title)}`}
                  {d && !out ? <em className={d > 0 ? "up" : "down"}>{d > 0 ? ` ▲${d}` : ` ▼${-d}`}</em> : null}</small></span>
              <span className="road-track">
                <i className="road-lit" style={{ width: `${x}%` }} />
                {STOPS.map((s, k) => <i key={s} className={"road-stop" + (k === 3 ? " trophy" : "")} style={{ left: `${xOf(k)}%`, opacity: out && k > crashAt(r) ? 0.15 : 0.25 + 0.75 * reachOf(k) }}
                  title={`${s}: ${pct(100 * reachOf(k))}`} />)}
                {x0 != null && !out ? <i className="road-ghost" style={{ left: `${x0}%` }} title="Where the week started" /> : null}
                {burst ? <i key={burst.key} className="rush-flash" /> : null}
                <span className={"road-car" + (out ? " out" : r.title >= 0.999 ? " champ" : "")} style={{ left: `${x}%` }}>
                  <TeamLogo src={logos[id]} />{out ? <em>💥</em> : null}
                  {burst ? <b key={burst.key} className={"rush-burst " + (burst.d > 0 ? "up" : "down")}><span>{burst.d > 0 ? `+${burst.d}` : burst.d}</span></b> : null}
                </span>
              </span>
            </button>
            {open === id ? <p className="road-detail">Semis {pct(100 * r.semis)} · Final {pct(100 * r.final)} · Title {pct(100 * r.title)}
              {s0 ? `. At the start of the week: semis ${pct(100 * s0.semis)}, final ${pct(100 * s0.final)}, title ${pct(100 * s0.title)}.` : "."}</p> : null}
          </div>;
        })}
      </div>
      <RaceNeedles seasonOdds={seasonOdds} scores={scores} games={games} myTeamId={myTeamId} compact={compact} />
      {compact ? null : <Explain lead="Each playoff team drives its own lane to the title. The car sits at how far it's expected to go; hollow marker: where the week started.">Each stop glows with the chance of reaching it, from 10,000 simulated playoffs, updated during games: Week 15 quarterfinals (the top two have byes), Week 16 semifinals, Week 17 final. Lanes run by title odds, with the change since the week began. A team knocked out crashes. Tap a lane for its chances at each stop. Below, the two likeliest in each race: the title, the Losers' Cup and Ultimate Loser.</Explain>}
    </div>
  );
}
