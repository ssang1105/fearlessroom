import { champStatus, ci, gold, lockedIn, ROLE_LABEL, ROLE_LANE_NAME, worstCliff } from "../domain";
import { shortName } from "../names";
import type { Role, SeriesState, Squeeze, StressMatrix as Matrix } from "../types";
import { ROLES } from "../types";

interface Props {
  matrix: Matrix;
  state: SeriesState;
  teamName: string;
  squeeze?: Squeeze;
  self: boolean;
  oppName: string;
  ourName: string;
  onToggle: (self: boolean) => void;
}

export function StressMatrix({ matrix, state, teamName, squeeze, self, oppName, ourName, onToggle }: Props) {
  const worst = worstCliff(matrix);
  const locks = lockedIn(state);

  // Determine tightest role dynamically from live pool squeeze (fallback to cliff role or lowest open count)
  const tightestRole: Role =
    squeeze?.tightest_role ??
    worst ??
    [...ROLES].sort((a, b) => {
      const oa = matrix.matrix[a].top_champions.filter((c) => champStatus(state, c.champion, locks).kind === "open").length;
      const ob = matrix.matrix[b].top_champions.filter((c) => champStatus(state, c.champion, locks).kind === "open").length;
      return oa - ob;
    })[0];

  const tightCell = matrix.matrix[tightestRole];
  const tightOpen = tightCell.top_champions.filter((c) => champStatus(state, c.champion, locks).kind === "open").length;
  const tightTotal = tightCell.top_champions.length;
  const cliffRole = worst ?? tightestRole;
  const cliffCell = matrix.matrix[cliffRole];
  const cliffDelta = cliffCell.pool_cliff.cliff_lane_gd15;
  const cliffN = cliffCell.pool_cliff.g3_g5.lane_gd15.n;

  const cliffPrefix = cliffRole !== tightestRole ? `${ROLE_LABEL[cliffRole]} pool cliff` : "pool cliff";
  const subline =
    cliffDelta != null && cliffDelta < 0
      ? `${tightOpen} of ${tightTotal} comfort picks open · ${cliffPrefix} ${gold(cliffDelta)} GD@15 vs G1-2 · n=${cliffN}`
      : `${tightOpen} of ${tightTotal} comfort picks open · ${matrix.games} games scouted`;

  return (
    <section className="stress-wrap" data-testid="stress-matrix">
      <div className="headline-row">
        <div className="headline-row__copy">
          <h1 className="screen-headline" data-testid="warroom-headline">
            {teamName} {ROLE_LANE_NAME[tightestRole]} has the tightest pool
          </h1>
          <span className="headline-sub tabular">{subline}</span>
        </div>
        <div className="pill-seg pill-seg--sm" role="tablist" aria-label="Scouting side">
          <button
            type="button"
            role="tab"
            className={!self ? "on" : ""}
            aria-selected={!self}
            data-testid="matrix-opp"
            onClick={() => onToggle(false)}
          >
            {shortName(oppName)}
          </button>
          <button
            type="button"
            role="tab"
            className={self ? "on" : ""}
            aria-selected={self}
            data-testid="matrix-self"
            onClick={() => onToggle(true)}
          >
            {shortName(ourName)}
          </button>
        </div>
      </div>

      <div className="stress-strip" aria-label={`${teamName} pool squeeze strip`}>
        {ROLES.map((role) => (
          <RoleTile
            key={role}
            role={role}
            matrix={matrix}
            state={state}
            locks={locks}
            cliff={role === worst}
            teamName={teamName}
          />
        ))}
      </div>
    </section>
  );
}

function RoleTile({
  role,
  matrix,
  state,
  locks,
  cliff,
  teamName,
}: {
  role: Role;
  matrix: Matrix;
  state: SeriesState;
  locks: Map<string, number>;
  cliff: boolean;
  teamName: string;
}) {
  const cell = matrix.matrix[role];
  const statuses = cell.top_champions.map((c) => ({ c, s: champStatus(state, c.champion, locks) }));
  const total = statuses.length || 1;
  const open = statuses.filter((x) => x.s.kind === "open").length;
  const locked = statuses.filter((x) => x.s.kind === "locked").length;
  const banned = statuses.filter((x) => x.s.kind === "banned").length;
  const pc = cell.pool_cliff;
  const late = pc.g3_g5.lane_gd15;
  const lowSample = pc.low_sample || pc.g3_g5.n < 5;
  const fillPct = Math.round((open / total) * 100);

  const champSummary = statuses
    .map(({ c, s }) => `${c.champion} (${s.kind === "locked" ? `G${s.game}` : s.kind}, n=${c.n})`)
    .join(", ");
  const tooltip = `${teamName} ${ROLE_LABEL[role]} · ${cell.name.trim()} (n=${cell.games})\nOpen: ${open}/${statuses.length} · Locked: ${locked} · Banned: ${banned}\nG3-5 GD@15: ${gold(late.mean)} (95% CI ${ci(late.ci95)}), cliff ${gold(pc.cliff_lane_gd15)} vs G1-2 (n=${late.n})\nPool: ${champSummary}`;

  return (
    <article
      className={`role-tile ${cliff ? "role-tile--cliff" : ""}`}
      data-testid={`role-${role}`}
      title={tooltip}
    >
      <div className="role-tile__top">
        <div className="role-tile__who">
          <span className="role-tag">{ROLE_LABEL[role]}</span>
          <span className="role-tile__player" data-testid="player-name">
            {cell.name.trim()}
          </span>
        </div>
        <span className={`role-tile__frac tabular ${cliff ? "t-amber" : ""}`}>
          {open}/{statuses.length}
        </span>
      </div>

      <div className="meter-track">
        <div
          className={`meter-fill ${cliff ? "meter-fill--amber" : ""}`}
          style={{ width: `${fillPct}%` }}
        />
      </div>

      {cliff ? (
        <p className="role-tile__meta t-amber tabular" data-testid="cliff-alert">
          G3-5 GD@15 {gold(late.mean)} · 95% CI {ci(late.ci95)} · n={late.n}
        </p>
      ) : (
        <div className="role-tile__meta-row">
          <p className="role-tile__meta">{open} comfort picks open</p>
          {lowSample && <span className="pill-amber">Low sample n&lt;5</span>}
        </div>
      )}
    </article>
  );
}
