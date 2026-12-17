import { eraLabel } from "../domain";
import { shortName } from "../names";
import type { View } from "../snapshot";
import type { WarRoom } from "../useWarRoom";
import { ChevronDown, DocIcon, Shield } from "./Icons";

interface Props {
  room: WarRoom;
  onBrief: () => void;
}

const VIEWS: { id: View; label: string }[] = [
  { id: "warroom", label: "War Room" },
  { id: "branch", label: "Plan A vs B" },
  { id: "macro", label: "Macro" },
  { id: "bench", label: "Bench Proof" },
];

export function TopBar({ room, onBrief }: Props) {
  const { snap, state, teams, eras, actions, busy } = room;
  if (!snap || !state) return <header className="topbar topbar--loading" />;
  const ours = state.team_a.id === snap.team ? state.team_a : state.team_b;
  const theirs = ours === state.team_a ? state.team_b : state.team_a;
  const game = state.games[state.games.length - 1];
  const activeEra = snap.era ?? eras[eras.length - 1]?.series_pool_stress_matrix.era_id;
  const liveDotClass = state.next_slot?.side === "blue" ? "live-dot--blue" : "live-dot--red";

  return (
    <header className="topbar">
      <div className="topbar__left">
        <div className="brand">
          <span className="brand__icon">
            <Shield size={20} />
          </span>
          <span className="brand__name">FearlessRoom</span>
        </div>

        <label className="matchup" title="Opponent (every team in the GRID corpus)">
          <span className="matchup__display">
            <span>{ours.name} vs {theirs.name} · Bo{state.best_of}</span>
            <ChevronDown size={15} className="matchup__chev" />
          </span>
          <select
            className="matchup__native"
            aria-label="Select opponent"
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
        </label>

        <div className="pill-seg era-switch" role="tablist" aria-label="Split selector">
          {[...eras].reverse().map((e) => {
            const m = e.series_pool_stress_matrix;
            return (
              <button
                key={m.era_id}
                role="tab"
                type="button"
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
      </div>

      <div className="topbar__right">
        <nav className="series-step" aria-label="Series games">
          {state.games.map((g, i) => {
            const winner = g.winner_side && (g.winner_side === "blue" ? g.blue_team : g.red_team);
            const winnerName = winner === ours.id ? ours.name : winner ? theirs.name : null;
            return (
              <span key={g.game_number} className="series-step__item">
                {i > 0 && <span className="series-step__sep">·</span>}
                {winnerName ? (
                  <span className="series-step__done" title={`${winnerName} won game ${g.game_number}`}>
                    G{g.game_number} {shortName(winnerName)}
                  </span>
                ) : (
                  <span className={`series-step__live ${g === game ? "is-live" : ""}`}>
                    <span className={`live-dot ${liveDotClass}`} />
                    G{g.game_number} Live
                  </span>
                )}
              </span>
            );
          })}
        </nav>

        <nav className="pill-seg view-tabs" role="tablist" aria-label="Primary navigation">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              type="button"
              data-testid={`view-${v.id}`}
              aria-selected={snap.view === v.id}
              className={snap.view === v.id ? "on" : ""}
              onClick={() => actions.setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </nav>

        <button className="btn-quiet brief-btn" type="button" data-testid="open-brief" onClick={onBrief}>
          <DocIcon size={15} />
          <span>1-Page Prep Brief</span>
        </button>
      </div>
    </header>
  );
}
