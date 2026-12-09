import React, { useMemo, useState } from "react";
import { Explain } from "./LiveBits.jsx";
import { SIMS, matching, reach, rootFor, simulateBrackets, slotOdds } from "../lib/bracketSim.js";

// The what-if bracket (Jim, 2026-12-03): each slot shows the teams most likely to land there; tap one to pencil it
// in, and the rest of the bracket, the how-far table and the root-for list update to the seasons where it happens.
const share = p => p <= 0 ? "–" : p >= 1 ? "100%" : p < 0.005 ? "<1%" : p > 0.995 ? ">99%" : `${Math.round(p * 100)}%`;
const SLOT_LABEL = { seed1: "#1 · BYE", seed2: "#2 · BYE", seed3: "#3", seed4: "#4", seed5: "#5", seed6: "#6",
  semiA: "Lowest seed left", semiB: "Other QF winner", finalA: "#1's side", finalB: "#2's side", champion: "🏆 Champion" };

function Slot({ k, odds, picks, onPick, name, logo, me, proj }) {
  const picked = picks[k];
  const all = odds[k] || [];
  const list = picked != null ? all.filter(([j]) => j === picked) : all.slice(0, 3);
  const rest = picked != null ? 0 : all.slice(3).reduce((a, [, p]) => a + p, 0);
  return (
    <div className="wi-slot">
      <small>{SLOT_LABEL[k]}</small>
      {list.length ? list.map(([j, p]) => (
        <button key={j} type="button" className={"wi-opt" + (picked === j ? " picked" : "") + (j === me ? " me" : "")}
          style={picked === j ? undefined : { "--p": `${Math.round(p * 100)}%` }}
          title={picked === j ? "Tap to erase" : `Pencil in ${name(j)}`} onClick={() => onPick(k, j)}>
          {logo(j) ? <img src={logo(j)} alt="" /> : null}<span>{name(j)}</span>{proj(k, j) != null ? <i title="Projected score that week">{Math.round(proj(k, j))}</i> : null}<b>{picked === j ? "✏️" : share(p)}</b>
        </button>
      )) : <em>no season gets here</em>}
      {rest >= 0.005 ? <em>others {share(rest)}</em> : null}
    </div>
  );
}

export default function WhatIfBracket({ seasonOdds, logos = {}, myTeamId }) {
  const m = seasonOdds?.dice;
  // Re-simulate only when the model changes (a live poll brings a new object, often with the same numbers).
  const key = m?.post ? JSON.stringify(m) : "";
  const B = useMemo(() => (key && Number(m.spots) === 6 ? simulateBrackets(m) : null), [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [picks, setPicks] = useState({});
  const keep = useMemo(() => (B ? matching(B, picks) : []), [B, picks]);
  const odds = useMemo(() => (B ? slotOdds(B, keep) : {}), [B, keep]);
  const rows = useMemo(() => (B ? reach(B, keep).sort((a, b) => b.title - a.title || b.final - a.final || b.playoffs - a.playoffs) : []), [B, keep]);
  const me = B ? B.ids.findIndex(id => Number(id) === Number(myTeamId)) : -1;
  const picked = Object.keys(picks).length > 0;
  // Root for: with picks, the chance the whole penciled bracket happens; without, your title odds.
  const root = useMemo(() => {
    if (!B || !B.games.length || (!picked && me < 0)) return [];
    const all = Array.from({ length: B.sims }, (_, s) => s);
    const keys = Object.keys(picks);
    const hit = picked ? s => keys.every(k => B.slots[k][s] === picks[k]) : s => B.slots.champion[s] === me;
    return rootFor(B, all, hit).filter(r => r.swing >= 0.005).slice(0, 4);
  }, [B, picks, picked, me]);
  if (!B) return null;

  const names = new Map((seasonOdds.teams || []).map(t => [Number(t.teamId), t.team]));
  const name = j => names.get(Number(B.ids[j])) || `Team ${B.ids[j]}`;
  const logo = j => logos[B.ids[j]];
  const at = new Map(B.ids.map((id, j) => [Number(id), j]));
  const onPick = (k, j) => setPicks(p => {
    const next = { ...p };
    if (next[k] === j) delete next[k];
    else {
      // A team holds one seed: penciling it at #3 erases it at #1.
      if (k.startsWith("seed")) for (const x of Object.keys(next)) if (x.startsWith("seed") && next[x] === j) delete next[x];
      next[k] = j;
    }
    return next;
  });
  // Each team's projected score in the week it would play from that slot (Jim, 2026-12-09): final if played, live
  // if under way, else the sims' projection (roster-based for playoff weeks).
  const ROUND_OF = { seed3: 0, seed4: 0, seed5: 0, seed6: 0, seed1: 1, seed2: 1, semiA: 1, semiB: 1, finalA: 2, finalB: 2 };
  const post = m.post;
  const proj = (k, j) => { const r = ROUND_OF[k]; return r == null ? null : post.actual[r]?.[j] ?? post.live[r]?.[j]?.[0] ?? post.mean[r]?.[j] ?? null; };
  const slot = k => <Slot k={k} odds={odds} picks={picks} onPick={onPick} name={name} logo={logo} me={me} proj={proj} />;
  const game = (a, b) => <div className="bracket-game wi-game">{slot(a)}{slot(b)}</div>;
  const n = keep.length;

  return (
    <div className="wi">
      <Explain className="playoff-intro" lead={`${SIMS.toLocaleString()} simulated seasons, played to the final.`}>Each slot lists the teams most likely to land there, with each one's projected score that week. Tap a team to pencil it in: everything else updates to only the seasons where that happens. Tap it again to erase. The shaded bar is the chance.</Explain>
      {picked ? (
        <div className="wi-picks">
          {Object.entries(picks).map(([k, j]) => <button key={k} type="button" className="wi-chip" onClick={() => onPick(k, j)}>✏️ {name(j)} · {SLOT_LABEL[k]} ✕</button>)}
          <button type="button" className="wi-chip clear" onClick={() => setPicks({})}>Erase all</button>
          <span className="wi-count">{n ? `${share(n / B.sims)} of seasons go this way` : "No simulated season goes this way"}{n && n < 100 ? " · a long shot, so the numbers are rough" : ""}</span>
        </div>
      ) : null}
      {n ? <>
        <div className="bracket">
          <div className="bracket-round reseed-next">
            <div className="bracket-round-title">WEEK 15 · QUARTERFINALS</div>
            <div className="bracket-games">{game("seed3", "seed6")}{game("seed4", "seed5")}</div>
          </div>
          <div className="bracket-round">
            <div className="bracket-round-title">WEEK 16 · SEMIFINALS</div>
            <div className="bracket-games"><div className="bracket-pair">{game("seed1", "semiA")}{game("seed2", "semiB")}</div></div>
          </div>
          <div className="bracket-round">
            <div className="bracket-round-title">WEEK 17 · CHAMPIONSHIP</div>
            <div className="bracket-games">{game("finalA", "finalB")}<div className="wi-champ">{slot("champion")}</div></div>
          </div>
        </div>
        {root.length ? (
          <div className="wi-root">
            <div className="bracket-round-title">WEEK {B.week} · ROOT FOR</div>
            {root.map(r => {
              const h = at.get(Number(r.home)), a = at.get(Number(r.away));
              const homeBetter = r.ifHome >= r.ifAway;
              const [w, l] = homeBetter ? [h, a] : [a, h];
              return <p key={`${r.home}-${r.away}`}><b>{name(w)}</b> over {name(l)} <span>{picked ? "your bracket" : "your title odds"} {share(homeBetter ? r.ifHome : r.ifAway)} vs {share(homeBetter ? r.ifAway : r.ifHome)}</span></p>;
            })}
          </div>
        ) : null}
        <div className="wi-reach">
          <div className="bracket-round-title">HOW FAR EACH TEAM GOES</div>
          <table>
            <thead><tr><th>Team</th><th>Playoffs</th><th>Semis</th><th>Final</th><th>Title</th></tr></thead>
            <tbody>{rows.filter(r => r.playoffs > 0).map(r => (
              <tr key={r.j} className={r.j === me ? "me" : ""}><td>{name(r.j)}</td><td>{share(r.playoffs)}</td><td>{share(r.semis)}</td><td>{share(r.final)}</td><td><b>{share(r.title)}</b></td></tr>
            ))}</tbody>
          </table>
        </div>
      </> : null}
    </div>
  );
}
