import { champStatus, cliffSummary, gold, lockedIn, ROLE_LABEL, signed, worstCliff } from "../domain";
import type { Role, SeriesState, Squeeze, StressMatrix as Matrix } from "../types";
import { ROLES } from "../types";
import { Alert, RoleIcon } from "./Icons";

interface Props {
  matrix: Matrix;
  state: SeriesState;
  teamName: string;
  squeeze?: Squeeze;
  self: boolean;
  oppName: string;
  ourName: string;
  onToggle: (self: boolean) => void;
  compact?: boolean;
}

export function StressMatrix({ matrix, state, teamName, squeeze, self, oppName, ourName, onToggle, compact }: Props) {
  const worst = worstCliff(matrix);
  const w = worst ? matrix.matrix[worst] : null;
  const g = state.games.length;
  return (
    <section className="panel stress" data-testid="stress-matrix">
      <div className="stress__head">
        <h2 className="micro t-blue" title={g > 1 ? `G1-G${g - 1} Fearless locks applied` : undefined}>
          SERIES POOL STRESS MATRIX
        </h2>
        <div className="seg seg--sm" role="tablist" aria-label="Scouting side">
          <button className={!self ? "on" : ""} data-testid="matrix-opp" onClick={() => onToggle(false)}>
            OPP · {oppName}
          </button>
          <button className={self ? "on" : ""} data-testid="matrix-self" onClick={() => onToggle(true)}>
            SELF · {ourName}
          </button>
        </div>
        {w && worst && (
          <span className="cliff-pill mono" data-testid="cliff-alert">
            <Alert size={13} /> POOL CLIFF {ROLE_LABEL[worst]} GD@15 · {cliffSummary(w.pool_cliff)}
          </span>
        )}
      </div>
      <div className="stress__grid">
        {ROLES.map((role) => (
          <RoleCard
            key={role}
            role={role}
            matrix={matrix}
            state={state}
            squeeze={squeeze}
            cliff={role === worst}
            teamName={teamName}
            compact={compact}
          />
        ))}
      </div>
    </section>
  );
}

function RoleCard({
  role,
  matrix,
  state,
  squeeze,
  cliff,
  teamName,
  compact,
}: {
  role: Role;
  matrix: Matrix;
  state: SeriesState;
  squeeze?: Squeeze;
  cliff: boolean;
  teamName: string;
  compact?: boolean;
}) {
  const cell = matrix.matrix[role];
  const locks = lockedIn(state);
  const statuses = cell.top_champions.map((c) => ({ c, s: champStatus(state, c.champion, locks) }));
  const open = statuses.filter((x) => x.s.kind === "open").length;
  const locked = statuses.filter((x) => x.s.kind === "locked").length;
  const banned = statuses.filter((x) => x.s.kind === "banned").length;
  const pc = cell.pool_cliff;
  const live = squeeze?.roles[role];
  const livePct = live && live.player_id === cell.player_id ? live.remaining_pool_pct : null;
  const lowSample = pc.low_sample || pc.g3_g5.n < 5;
  return (
    <article className={`role-card ${cliff ? "role-card--cliff" : ""}`} data-testid={`role-${role}`}>
      <header className="role-card__head">
        <span className="role-card__role">
          <RoleIcon role={role} size={13} />
          {ROLE_LABEL[role]}
        </span>
        <span className="role-card__open mono" title="Comfort champions still open this game">
          <b>{open}</b>/{statuses.length} OPEN
        </span>
      </header>
      <div className="role-card__player" data-testid="player-name" title={`${teamName} ${ROLE_LABEL[role]}`}>
        <span>
          {cell.name.trim()}
          <span className="mono muted"> n={cell.games}</span>
        </span>
        {livePct != null && (
          <span className="mono t-blue role-card__pool" title="Comfort pool still open (pool squeeze)">
            {livePct.toFixed(0)}%
          </span>
        )}
      </div>
      <div className="heat" aria-label="Comfort pool heat strip">
        {statuses.map(({ c, s }) => (
          <span
            key={c.champion}
            className={`heat__cell heat__cell--${s.kind}${s.kind === "picked" ? `-${s.side}` : ""}`}
            title={`${c.champion} · ${c.n} games · ${
              s.kind === "locked" ? `locked G${s.game}` : s.kind === "picked" ? "picked this game" : s.kind
            }`}
          >
            {s.kind === "locked" ? `G${s.game}` : c.champion.slice(0, 3)}
          </span>
        ))}
      </div>
      <div className="role-card__counts mono">
        <span>Locked: {locked}</span>
        <span>Bans: {banned}</span>
      </div>
      {!compact && (
        <div className="role-card__cliff mono">
          <span className={cliff ? "t-amber" : ""}>
            {cliff ? "CLIFF " : "Δ "}
            {gold(pc.cliff_lane_gd15)} GD@15
          </span>
          <span className="muted">
            G3-5 {signed(pc.g3_g5.lane_gd15.mean)} · n={pc.g3_g5.lane_gd15.n}
          </span>
        </div>
      )}
      {lowSample && <span className="badge badge--amber">Low Sample (n&lt;5) · Empirical Bayes</span>}
    </article>
  );
}
