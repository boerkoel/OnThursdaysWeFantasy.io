import { useMemo, useState } from "react";
import { Explain } from "./LiveBits.jsx";
import { pct } from "../lib/data.js";
import { PATH_SIMS, pathCells, pathRoots, simulatePaths } from "../lib/pathSim.js";

// Playoff Path (Jim, 2026-12-06: "a clean way to illustrate teams' paths ... factor in what they need to root
// for"), on the Manager dashboard: your odds by how many wins you take each week left, then the other results that
// help most. Tap a square to see who to root for if your weeks go that way.
const share = p => p < 0.005 ? "<1%" : p > 0.995 ? ">99%" : `${Math.round(p * 100)}%`;
const WINS = [2, 1, 0], LABEL = ["Lose both", "Split", "Win both"];
const shade = p => ({ background: `rgba(184,198,155,${(0.04 + 0.5 * p).toFixed(2)})` });

export default function PlayoffPath({ seasonOdds, myTeamId }) {
  const m = seasonOdds?.dice;
  const [other, setOther] = useState(null);       // another team, without changing the pinned one
  const [pick, setPick] = useState(null);         // tapped square
  // The last two weeks only: more would need more than a grid. Re-simulate only when the model changes.
  const fits = m?.weeks?.length > 0 && m.weeks.length <= 2 && m.ids.length <= 16;
  const key = fits ? JSON.stringify([m.ids, m.weeks, m.games, m.base, m.mean, m.sd, m.live]) : "";
  const P = useMemo(() => key ? simulatePaths(m) : null, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const teamId = Number(other ?? myTeamId);
  const j = P ? P.ids.findIndex(id => Number(id) === teamId) : -1;
  const path = useMemo(() => j >= 0 ? pathCells(P, j) : null, [P, j]);
  const picked = pick && path?.cells[pick]?.odds != null ? pick : null;
  const roots = useMemo(() => path ? pathRoots(P, j, path, picked) : [], [P, j, path, picked]);
  if (!path) return null;

  const teams = seasonOdds.teams || [];
  const team = teams.find(t => Number(t.teamId) === teamId);
  const names = new Map(teams.map(t => [Number(t.teamId), t.team.trim()]));
  const name = k => names.get(Number(P.ids[k])) || `Team ${P.ids[k]}`;
  const status = seasonOdds.math?.[String(teamId)];
  const [w1, w2] = P.weeks;
  const say = k => k.split("-").map((n, i) => `${LABEL[n].toLowerCase()} in Week ${P.weeks[i]}`).join(", ");
  const cell = k => {
    const c = path.cells[k];
    if (c?.odds == null) return <span key={k} className="path-cell rare" title="Too unlikely to say">–</span>;
    return <button key={k} type="button" className={"path-cell" + (picked === k ? " picked" : "")} aria-pressed={picked === k} style={shade(c.odds)}
      title={say(k)} onClick={() => setPick(picked === k ? null : k)}><b>{share(c.odds)}</b><small>{share(c.chance)} likely</small></button>;
  };
  const anyRoot = roots.some(r => r.list.length);
  return (
    <section className="path" id="path">
      <div className="path-head"><span className="section-kicker">🛣️ PLAYOFF PATH</span>
        <select value={teamId} aria-label="Team to look at" onChange={e => { setOther(Number(e.target.value)); setPick(null); }}>
          {[...teams].sort((a, b) => a.team.localeCompare(b.team)).map(t => <option key={t.teamId} value={t.teamId}>{t.team.trim()}</option>)}
        </select></div>
      {status ? <p className="path-done">{status === "clinched" ? `✅ ${team?.team.trim()} is in.` : `❌ ${team?.team.trim()} is out.`}</p> : <>
        <p className="path-lead"><b>{pct(team?.playoffOdds)}</b> to make it. {path.made / P.sims >= 0.95 ? "In almost however it goes." : path.best ? <>Likeliest way in: {say(path.best.key)} ({share(path.best.share)} of the ways in).</> : "Almost no simulated finish gets there."}</p>
        <div className="path-grid" role="group" aria-label="Playoff odds by wins each week">
          <span className="path-corner">{w2 ? <>Wk {w2} →<br />Wk {w1} ↓</> : `Wk ${w1}`}</span>
          {WINS.map(b => <span key={b} className="path-col">{LABEL[b]}</span>)}
          {w2 ? WINS.flatMap(a => [<span key={`r${a}`} className="path-rowlabel">{LABEL[a]}</span>, ...WINS.map(b => cell(`${a}-${b}`))])
            : [<span key="r" className="path-rowlabel">Odds</span>, ...WINS.map(b => cell(String(b)))]}
        </div>
        <div className="path-roots">
          <h3>Root for{picked ? <button type="button" onClick={() => setPick(null)}>if: {say(picked)} ✕</button> : null}</h3>
          {anyRoot ? roots.filter(r => r.list.length).map(r => <div key={r.week}>
            <div className="path-week"><span>WEEK {r.week}</span><span>IF SO / IF NOT</span></div>
            {r.list.map(x => <p key={`${x.kind}${x.team}`}><span><b>{name(x.team)}</b> {x.kind === "game" ? `over ${name(x.over)}` : x.good ? "to beat the median" : "to miss the median"}</span><em><b>{share(x.hit)}</b> / {share(x.miss)}</em></p>)}
          </div>) : <p>No other result moves this much.</p>}
        </div>
        <Explain lead="Two wins a week: the matchup and the median.">Each square is the chance of making the playoffs if the weeks go that way, with how likely that is below it. Tap one to see who to root for then. From {PATH_SIMS.toLocaleString()} simulated finishes; a root-for pair is the odds if it happens and if it doesn’t, with the team’s own results held the same.</Explain>
      </>}
    </section>
  );
}
