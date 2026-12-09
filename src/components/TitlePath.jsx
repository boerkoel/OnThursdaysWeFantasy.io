import { useMemo, useState } from "react";
import { Explain } from "./LiveBits.jsx";
import { SIMS, simulateBrackets } from "../lib/bracketSim.js";

// Path to the Title (Jim, 2026-12-09: "odds of advancing and an expected projected score for each team"), on the
// Manager dashboard: for each playoff round, who a team is likely to face, its chance to beat each, and both
// teams' projected scores. From the what-if bracket's simulated seasons (bracketSim.js), whose playoff weeks lean
// on each team's best lineup from ESPN's player projections (season-odds.js weekMean).
const share = p => p < 0.005 ? "<1%" : p > 0.995 ? ">99%" : `${Math.round(p * 100)}%`;
const ROUNDS = ["QUARTERFINAL", "SEMIFINAL", "FINAL"];
const SHOWN = 4;   // opponents listed per round; the rest are "others"

// Each round's games for team j across the simulated seasons: how often it gets there, and per opponent how
// often it's them and how often j wins.
function rounds(B, j) {
  const sl = B.slots, out = ROUNDS.map(() => ({ n: 0, opp: new Map() }));
  let playoffs = 0, bye = 0, title = 0;
  const add = (k, o, won) => {
    const r = out[k], x = r.opp.get(o) || { n: 0, won: 0 };
    r.n++; x.n++; if (won) x.won++;
    r.opp.set(o, x);
  };
  for (let s = 0; s < B.sims; s++) {
    let seed = 0;
    for (let k = 1; k <= 6; k++) if (sl[`seed${k}`][s] === j) seed = k;
    if (!seed) continue;
    playoffs++;
    if (seed <= 2) bye++;
    else add(0, sl[`seed${9 - seed}`][s], sl.semiA[s] === j || sl.semiB[s] === j);   // 3v6, 4v5
    const semiOpp = seed === 1 ? sl.semiA[s] : seed === 2 ? sl.semiB[s] : sl.semiA[s] === j ? sl.seed1[s] : sl.semiB[s] === j ? sl.seed2[s] : -1;
    if (semiOpp >= 0) add(1, semiOpp, sl.finalA[s] === j || sl.finalB[s] === j);
    const finalOpp = sl.finalA[s] === j ? sl.finalB[s] : sl.finalB[s] === j ? sl.finalA[s] : -1;
    if (finalOpp >= 0) add(2, finalOpp, sl.champion[s] === j);
    if (sl.champion[s] === j) title++;
  }
  return { out, playoffs, bye, title };
}

export default function TitlePath({ seasonOdds, myTeamId }) {
  const m = seasonOdds?.dice;
  const [other, setOther] = useState(null);       // another team, without changing the pinned one
  const key = m?.post && Number(m.spots) === 6 ? JSON.stringify(m) : "";
  const B = useMemo(() => key ? simulateBrackets(m) : null, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const teamId = Number(other ?? myTeamId);
  const j = B ? B.ids.findIndex(id => Number(id) === teamId) : -1;
  const R = useMemo(() => j >= 0 ? rounds(B, j) : null, [B, j]);
  if (!R || !R.playoffs) return null;

  const teams = seasonOdds.teams || [];
  const names = new Map(teams.map(t => [Number(t.teamId), t.team.trim()]));
  const name = k => names.get(Number(B.ids[k])) || `Team ${B.ids[k]}`;
  const post = m.post;
  // A team's score that round: final if played, live if under way, else the projection the sims use.
  const points = (k, x) => post.actual[k]?.[x] ?? post.live[k]?.[x]?.[0] ?? post.mean[k][x];
  const top = (k, x) => (seasonOdds.rosterProjections?.weeks?.[post.weeks[k]]?.[B.ids[x]]?.top || [])
    .map(([n, p]) => `${n.split(" ").slice(-1)[0]} ${Math.round(p)}`).join(" · ");
  const sims = B.sims, reached = R.out.map(r => r.n / sims);
  return (
    <section className="path title-path" id="title-path">
      <div className="path-head"><span className="section-kicker">🏆 PATH TO THE TITLE</span>
        <select value={teamId} aria-label="Team to look at" onChange={e => setOther(Number(e.target.value))}>
          {[...teams].sort((a, b) => a.team.localeCompare(b.team)).map(t => <option key={t.teamId} value={t.teamId}>{t.team.trim()}</option>)}
        </select></div>
      <p className="path-lead"><b>{share(R.title / sims)}</b> to win it all · playoffs {share(R.playoffs / sims)}{R.bye ? <> · bye {share(R.bye / sims)}</> : null} · final {share(reached[2])}</p>
      {R.out.map((r, k) => {
        if (r.n / sims < 0.005) return null;
        const list = [...r.opp].sort((a, b) => b[1].n - a[1].n);
        const rest = list.slice(SHOWN).reduce((a, [, x]) => a + x.n, 0);
        const win = list.reduce((a, [, x]) => a + x.won, 0) / r.n;
        return <div className="tp-round" key={k}>
          <div className="path-week"><span>WEEK {post.weeks[k]} · {ROUNDS[k]}</span><span>THERE {share(r.n / sims)} · WIN {share(win)}</span></div>
          <p className="tp-me" title={top(k, j)}><span><b>{name(j)}</b> projects</span><em>{Math.round(points(k, j))}</em></p>
          <div className="tp-row tp-cols"><span>OPPONENT</span><span>FACE</span><span>PROJ</span><span>WIN</span></div>
          {list.slice(0, SHOWN).map(([o, x]) => <div className="tp-row" key={o} title={top(k, o)}>
            <span><b>{name(o)}</b>{top(k, o) ? <small>{top(k, o)}</small> : null}</span>
            <span>{share(x.n / r.n)}</span><span>{Math.round(points(k, o))}</span><span className={x.won / x.n >= 0.5 ? "good" : "bad"}>{share(x.won / x.n)}</span>
          </div>)}
          {rest / r.n >= 0.005 ? <div className="tp-row tp-others"><span>others</span><span>{share(rest / r.n)}</span><span /><span /></div> : null}
        </div>;
      })}
      <Explain lead="Who you'd face each round, and your chance to beat each.">FACE is the chance it's that team, if you get there; WIN is your chance to beat them. PROJ is each team's expected score that week: its best lineup from ESPN's player projections (byes and matchups included), blended with how it has scored this season. From {SIMS.toLocaleString()} simulated seasons, the same ones as the what-if bracket; updated nightly.</Explain>
    </section>
  );
}
