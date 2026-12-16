import { eraLabel } from "../domain";
import { shortName } from "../names";
import type { View } from "../snapshot";
import type { WarRoom } from "../useWarRoom";
import { Gauge, Printer, Shield } from "./Icons";

interface Props {
  room: WarRoom;
  onBrief: () => void;
}

const VIEWS: { id: View; label: string }[] = [
  { id: "warroom", label: "War Room" },
  { id: "branch", label: "Plan A vs B" },
  { id: "bench", label: "Bench Proof" },
];

export function TopBar({ room, onBrief }: Props) {
  const { snap, state, teams, eras, actions, busy } = room;
  if (!snap || !state) return <header className="topbar topbar--loading" />;
  const ours = state.team_a.id === snap.team ? state.team_a : state.team_b;
  const theirs = ours === state.team_a ? state.team_b : state.team_a;
  const game = state.games[state.games.length - 1];
  const activeEra = snap.era ?? eras[eras.length - 1]?.series_pool_stress_matrix.era_id;

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand__mark">
          <Shield size={18} />
        </span>
        <span className="brand__name">FearlessRoom</span>
      </div>

      <label className="matchup" title="Opponent (every team in the GRID corpus)">
        <span className="live-dot" />
        <span className="matchup__us">{ours.name} vs</span>
        <select
          data-testid="opponent-select"
          value={theirs.id}
          disabled={busy}
          onChange={(e) => void actions.setOpponent(e.target.value)}
        >
          {teams
            .filter((t) => t.team_id !== ours.id)
            .map((t) => (
              <option key={t.team_id} value={t.team_id}>
                {t.name}
              </option>
            ))}
        </select>
        <span className="matchup__fmt mono">Bo{state.best_of}</span>
      </label>

      <div className="seg era-switch" role="tablist" aria-label="Roster era">
        {[...eras].reverse().map((e) => {
          const m = e.series_pool_stress_matrix;
          return (
            <button
              key={m.era_id}
              role="tab"
              data-testid={`era-${m.era_id}`}
              aria-selected={m.era_id === activeEra}
              className={m.era_id === activeEra ? "on" : ""}
              title={m.lineup.map((p) => p.name.trim()).join(" / ")}
              onClick={() => actions.setEra(m.era_id)}
            >
              {eraLabel(m)}
            </button>
          );
        })}
      </div>

      <nav className="games" aria-label="Series games">
        {state.games.map((g, i) => {
          const winner = g.winner_side && (g.winner_side === "blue" ? g.blue_team : g.red_team);
          const winnerName = winner === ours.id ? ours.name : winner ? theirs.name : null;
          return (
            <span key={i} className={`games__tab mono ${g === game ? "games__tab--live" : ""}`}>
              G{g.game_number}{" "}
              {winnerName ? (
                <em className={winner === ours.id ? "t-blue" : "t-red"} title={`${winnerName} won game ${g.game_number}`}>
                  {shortName(winnerName)} W
                </em>
              ) : (
                <em className="t-blue">LIVE</em>
              )}
            </span>
          );
        })}
      </nav>

      <div className="seg view-tabs" role="tablist" aria-label="View">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            role="tab"
            data-testid={`view-${v.id}`}
            aria-selected={snap.view === v.id}
            className={snap.view === v.id ? "on" : ""}
            onClick={() => actions.setView(v.id)}
          >
            {v.id === "bench" && <Gauge size={14} />}
            {v.label}
          </button>
        ))}
      </div>

      <button className="btn btn--primary brief-btn" data-testid="open-brief" onClick={onBrief}>
        <Printer size={16} />
        1-Page Match Prep Brief
      </button>
    </header>
  );
}
