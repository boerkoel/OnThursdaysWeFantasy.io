import { useEffect, useState } from "react";

// The site's tabs (short: the phone tab bar's label, where space is tight). The address hash picks the tab (#standings, #league,
// ...), so links, the Back button and the home-screen app all work. Older
// section links (#playoffs, #rip, ...) open the tab that holds that section
// and scroll to it.
export const TABS = [
  // Dashboard (Jim, 2026-11-21): the default page; Manager = the pinned card, League = Watch mode full screen.
  { id: "dashboard", label: "Dashboard", short: "Dash", icon: "📺" },
  { id: "live", label: "Live", icon: "🏈" },
  { id: "games", label: "Games", icon: "🏟️" },
  { id: "standings", label: "Standings", icon: "🏆" },
  // Archived (Jim, 2026-11-19): off the tab bar, but #death-watch, #rip and dw-<id> links still open it (League card).
  { id: "death-watch", label: "Death Watch", short: "Chop", icon: "🪓", archived: true },
  { id: "league", label: "League", icon: "📚" },
  { id: "teams", label: "Teams", icon: "👥" },
  // Archived (Jim, 2026-12-03): the pool is down to one entry; #survivor and its section links open it (League card).
  { id: "survivor", label: "Survivor", icon: "🛡️", archived: true }
];
// Sections within each tab, for the phone section strip (ids on the page).
export const TAB_SECTIONS = {
  dashboard: [],
  games: [],
  live: [["primetime", "Tonight"], ["scores", "Scores"], ["ticket-race", "Ticket race"], ["scoreboard", "Median"], ["accuracy", "Accuracy"]],
  standings: [["standings-odds", "Standings"], ["playoffs", "Playoffs"], ["ultimate-loser", "Losers"], ["raffle", "Raffle"]],
  "death-watch": [["death-watch", "At risk"], ["survival", "Survival odds"], ["rip", "RIP"]],
  league: [["report-cards", "Report cards"], ["history", "History"], ["awards", "Awards"], ["record-book", "Record Book"], ["rivalries", "Rivalries"]],
  teams: [["trades", "Trades"], ["teams", "Team cards"]],
  survivor: [["survivor", "Pool"], ["survivor-games", "Games"], ["survivor-picks", "Picks"], ["survivor-managers", "Managers"], ["survivor-teams", "Teams left"], ["survivor-standings", "Entries"]]
};
export const SECTION_TAB = {
  scores: "live", accuracy: "live", primetime: "live", "ticket-race": "live", scoreboard: "live", "my-team": "dashboard", rush: "dashboard", "road-redemption": "dashboard", "road-humiliation": "dashboard",
  "standings-odds": "standings", playoffs: "standings", "ultimate-loser": "standings", raffle: "standings",
  rip: "death-watch", survival: "death-watch",
  "report-cards": "league", history: "league", awards: "league", "record-book": "league", rivalries: "league",
  trades: "teams",
  "survivor-games": "survivor", "survivor-picks": "survivor", "survivor-managers": "survivor", "survivor-teams": "survivor", "survivor-standings": "survivor"
};
const isTab = id => TABS.some(t => t.id === id);
// Card ids (League Wire links): dw-<teamId> on Death Watch, team-<teamId> on Teams.
const CARD_TAB = [["dw-", "death-watch"], ["team-", "teams"]];
const tabFor = hash => {
  const id = hash.replace(/^#/, "");
  return isTab(id) ? id : SECTION_TAB[id] || CARD_TAB.find(([prefix]) => id.startsWith(prefix))?.[1] || "dashboard";
};

export function useTabs() {
  const [tab, setTab] = useState(() => tabFor(window.location.hash));
  useEffect(() => {
    const show = () => {
      const id = window.location.hash.slice(1);
      setTab(tabFor(window.location.hash));
      // Wait for the tab to render, then jump to the linked section or the top.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const target = id && !isTab(id) ? document.getElementById(id) : null;
        if (target) {
          if (target.tagName === "DETAILS") target.open = true;
          target.scrollIntoView();
        } else {
          window.scrollTo(0, 0);
        }
      }));
    };
    window.addEventListener("hashchange", show);
    if (window.location.hash && !isTab(window.location.hash.slice(1))) show();
    return () => window.removeEventListener("hashchange", show);
  }, []);
  // Tapping the current tab scrolls back to the top.
  const go = id => {
    if (id === tab) window.scrollTo({ top: 0, behavior: "smooth" });
    else window.location.hash = id;
  };
  return [tab, go];
}

// The team this phone/browser follows ("my team"), remembered locally.
export function useMyTeam() {
  const [teamId, setTeamId] = useState(() => {
    try { return Number(localStorage.getItem("myTeam")) || null; } catch { return null; }
  });
  const choose = id => {
    setTeamId(id || null);
    try { id ? localStorage.setItem("myTeam", String(id)) : localStorage.removeItem("myTeam"); } catch {}
  };
  return [teamId, choose];
}
