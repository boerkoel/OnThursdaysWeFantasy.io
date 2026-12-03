import React from "react";
import managerLinks from "../data/manager-links.json";

const INK = "#0b0b0b";
const logo = team => `https://a.espncdn.com/i/teamlogos/nfl/500/${team === "WAS" ? "wsh" : String(team).toLowerCase()}.png`;

// The survivor pool's last entry standing, as a comic-book shield in the Guillotine card's style (ink outlines,
// halftone, a burst behind it).
function Shield({ handle, entry, record }) {
  return (
    <svg viewBox="0 0 360 400" className="reveal-art" aria-hidden="true">
      <defs>
        <radialGradient id="sv-burst" cx="50%" cy="45%" r="70%">
          <stop offset="0" stopColor="#3d6b8f" />
          <stop offset=".6" stopColor="#1d3550" />
          <stop offset="1" stopColor="#0c1622" />
        </radialGradient>
        <pattern id="sv-dots" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="4.5" cy="4.5" r="1.8" fill="#000" opacity=".3" />
        </pattern>
        <linearGradient id="sv-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe48a" />
          <stop offset=".55" stopColor="#e6c85c" />
          <stop offset="1" stopColor="#a9822a" />
        </linearGradient>
      </defs>
      <rect width="360" height="400" fill="url(#sv-burst)" />
      <g fill="#ffffff" opacity=".07">
        {Array.from({ length: 16 }, (_, i) => <path key={i} d={`M 180 180 L ${180 + 400 * Math.cos(i * Math.PI / 8)} ${180 + 400 * Math.sin(i * Math.PI / 8)} L ${180 + 400 * Math.cos((i + 0.45) * Math.PI / 8)} ${180 + 400 * Math.sin((i + 0.45) * Math.PI / 8)} Z`} />)}
      </g>
      <rect width="360" height="400" fill="url(#sv-dots)" />
      <g strokeLinejoin="round" strokeLinecap="round">
        <path d="M 180 40 L 296 82 C 296 200 262 280 180 330 C 98 280 64 200 64 82 Z" fill="url(#sv-gold)" stroke={INK} strokeWidth="6" />
        <path d="M 180 62 L 276 96 C 274 196 246 262 180 306 C 114 262 86 196 84 96 Z" fill="#1d3550" stroke={INK} strokeWidth="3" />
        <path d="M 100 104 C 104 92 130 82 160 76" stroke="#ffe48a" strokeWidth="4" fill="none" opacity=".8" />
        <text x="180" y="148" textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="30" letterSpacing="1" fill="#e6c85c">LAST ONE</text>
        <text x="180" y="184" textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="34" letterSpacing="1" fill="#e6c85c">STANDING</text>
        <path d="M 124 202 L 236 202" stroke="#e6c85c" strokeWidth="3" />
        <text x="180" y="240" textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize={handle.length > 9 ? 26 : 36} fill="#fff" stroke={INK} strokeWidth="1">{handle.toUpperCase()}</text>
        <text x="180" y="270" textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="18" letterSpacing="1" fill="#cfe0ee">ENTRY #{entry} · {record}</text>
      </g>
      <text x="180" y="376" textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="20" letterSpacing="2" fill="#e6c85c" stroke={INK} strokeWidth=".8">SURVIVOR · 2026</text>
    </svg>
  );
}

// The winning path: one logo a week, in a grid, on the same dark board.
function Path({ picks, total }) {
  const cols = 3, rows = Math.ceil(picks.length / cols), cell = 96, top = 36;
  const h = Math.max(top + rows * cell + 6, 300);
  return (
    <svg viewBox={`0 0 360 ${h + 64}`} className="reveal-art" aria-hidden="true">
      <defs>
        <pattern id="sv-path-dots" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="4.5" cy="4.5" r="1.8" fill="#fff" opacity=".05" />
        </pattern>
      </defs>
      <rect width="360" height={h + 64} fill="#10151c" />
      <rect width="360" height={h + 64} fill="url(#sv-path-dots)" />
      <text x="180" y="26" textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="22" letterSpacing="2" fill="#e6c85c">THE PATH</text>
      {picks.map(([week, p], i) => {
        const x = 36 + (i % cols) * cell, y = top + Math.floor(i / cols) * cell;
        return <g key={week}>
          <rect x={x} y={y + 4} width={cell - 12} height={cell - 12} rx="12" fill="#1b2633" stroke={INK} strokeWidth="3" />
          <image href={logo(p.team)} x={x + 14} y={y + 10} width={cell - 40} height={cell - 40} />
          <text x={x + (cell - 12) / 2} y={y + cell - 14} textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="14" letterSpacing="1" fill="#cfe0ee">WK {week}</text>
        </g>;
      })}
      <text x="180" y={h + 44} textAnchor="middle" fontFamily="Bangers, Impact, sans-serif" fontSize="18" letterSpacing="1" fill="#cfe0ee">{total} ENTRIES · {total - 1} DOWN</text>
    </svg>
  );
}

// The survivor pool's card on the League tab once it's down to one entry (Jim, 2026-12-03: "move it to a hero under
// league like we did for the chopped league"): the shield opens the archived Survivor tab, the path its picks.
export default function SurvivorArchive({ feed, teams = [] }) {
  const entries = feed?.entries || [];
  const alive = entries.filter(e => e.alive);
  if (!entries.length || alive.length !== 1) return null;
  const winner = alive[0];
  const picks = Object.entries(winner.picks || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  const won = picks.filter(([, p]) => p.result === "won").length;
  const teamId = Object.entries(managerLinks).find(([, l]) => (l.splash || []).some(h => h.toLowerCase() === String(winner.user).toLowerCase()))?.[0];
  const team = teams.find(t => String(t.id ?? t.teamId) === String(teamId));
  const total = Number(feed.contest?.totalEntries) || entries.length;
  return (
    <section id="survivor-archive" className="section">
      <div className="section-heading">
        <div><span className="section-kicker">{(feed.contest?.name || "Survivor pool").toUpperCase()} · 2026</span><h2>Survivor</h2></div>
      </div>
      <div className="ga-links">
        <a className="ga-link" href="#survivor">
          <span className="reveal-mini"><Shield handle={winner.user} entry={winner.entry} record={`${won}-0`} /></span>
          <span><b>{team?.name || winner.user}</b> · last of {total} entries</span>
        </a>
        <a className="ga-link" href="#survivor-picks">
          <span className="reveal-mini"><Path picks={picks} total={total} /></span>
          <span><b>{won} for {won}</b> · every pick, week by week</span>
        </a>
      </div>
    </section>
  );
}
