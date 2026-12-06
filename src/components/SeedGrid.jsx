import { useState } from "react";
import { Explain } from "./LiveBits.jsx";

// Seeds in Play (Jim, 2026-12-06: "see what playoff seeds are still in play for each team"): a row per team, a column
// per seed, shaded by how often season-odds.js's simulations land there. Tap a team for its numbers.
const share = p => p >= 100 ? "100%" : p < 1 ? "<1%" : p > 99 ? ">99%" : `${Math.round(p)}%`;
const BYES = 2;
// Any seed that came up shows at least a faint tint; the square root keeps the 5–20% cells apart.
const shade = p => p > 0 ? { background: `rgba(184,198,155,${(0.1 + 0.9 * Math.sqrt(p / 100)).toFixed(2)})` } : undefined;

export default function SeedGrid({ seasonOdds, myTeamId }) {
  const [open, setOpen] = useState(null);         // tapped team
  const teams = (seasonOdds?.teams || []).filter(t => t.seedOdds?.length);
  if (!teams.length || !seasonOdds.remainingWeeks?.length) return null;
  const n = teams[0].seedOdds.length, spots = Number(seasonOdds.playoffTeamCount);
  const rows = [...teams].sort((a, b) => a.averageSeed - b.averageSeed);
  const line = i => i === BYES || i === spots ? " cut" : "";
  return (
    <div className="seeds" id="seeds" style={{ "--seeds": n }}>
      <h3 className="survival-heading">Seeds in Play</h3>
      <Explain lead="Where each team could finish. Brighter = likelier; tap a team for odds.">From {Number(seasonOdds.simulations).toLocaleString()} simulated finishes, in order of average seed. Blank means it never came up, not that it’s mathematically impossible.</Explain>
      <div className="seeds-row seeds-zones" aria-hidden="true">
        <span />
        <b style={{ gridColumn: `span ${BYES}` }}>BYE</b>
        <b className="cut" style={{ gridColumn: `span ${spots - BYES}` }}>PLAYOFFS</b>
        <b className="cut" style={{ gridColumn: `span ${n - spots}` }}>OUT</b>
      </div>
      <div className="seeds-row seeds-nums" aria-hidden="true"><span />{teams[0].seedOdds.map((_, i) => <b key={i} className={line(i)}>{i + 1}</b>)}</div>
      {rows.map(t => {
        const list = t.seedOdds.map((p, i) => [i + 1, p]).filter(([, p]) => p > 0);
        const isOpen = open === t.teamId;
        return <div key={t.teamId} className={"seeds-team" + (Number(t.teamId) === Number(myTeamId) ? " me" : "")}>
          <button type="button" className="seeds-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : t.teamId)}>
            <span className="seeds-name">{t.team}</span>
            {t.seedOdds.map((p, i) => <span key={i} className={"seeds-cell" + line(i)} title={p > 0 ? `${t.team} · #${i + 1}: ${share(p)}` : undefined}><i style={shade(p)} /></span>)}
          </button>
          {isOpen ? <p>{list.map(([s, p]) => <span key={s}>#{s} <b>{share(p)}</b></span>)}</p> : null}
        </div>;
      })}
    </div>
  );
}
