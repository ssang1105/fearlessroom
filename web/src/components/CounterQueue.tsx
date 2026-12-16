import { champStatus, lockedIn, ROLE_LABEL, signed } from "../domain";
import type { Role, SeriesState, StressMatrix } from "../types";
import { ROLES } from "../types";

export interface QueueRow {
  champion: string;
  action: "DENY BAN" | "FLEX PICK";
  role: Role;
  player: string;
  n: number;
  gd15: number | null;
  gdN: number;
}

/** Next-turn priorities: the opponent's most played open champions in its stressed roles, then shared flex picks. */
export function counterQueue(opp: StressMatrix, ours: StressMatrix, state: SeriesState): QueueRow[] {
  const locks = lockedIn(state);
  const open = (c: string) => champStatus(state, c, locks).kind === "open";
  const byStress = [...ROLES].sort(
    (a, b) => (opp.matrix[a].pool_cliff.cliff_lane_gd15 ?? 0) - (opp.matrix[b].pool_cliff.cliff_lane_gd15 ?? 0),
  );
  const deny: QueueRow[] = [];
  for (const role of byStress) {
    const cell = opp.matrix[role];
    const champ = cell.top_champions.find((c) => open(c.champion));
    if (champ)
      deny.push({
        champion: champ.champion,
        action: "DENY BAN",
        role,
        player: cell.name.trim(),
        n: champ.n,
        gd15: cell.pool_cliff.g3_g5.lane_gd15.mean,
        gdN: cell.pool_cliff.g3_g5.lane_gd15.n,
      });
  }
  const theirs = new Set(ROLES.flatMap((r) => opp.matrix[r].top_champions.map((c) => c.champion)));
  const flex: QueueRow[] = [];
  for (const role of ROLES) {
    const cell = ours.matrix[role];
    for (const c of cell.top_champions) {
      if (theirs.has(c.champion) && open(c.champion) && !deny.some((d) => d.champion === c.champion))
        flex.push({
          champion: c.champion,
          action: "FLEX PICK",
          role,
          player: cell.name.trim(),
          n: c.n,
          gd15: cell.pool_cliff.g3_g5.lane_gd15.mean,
          gdN: cell.pool_cliff.g3_g5.lane_gd15.n,
        });
    }
  }
  flex.sort((a, b) => b.n - a.n);
  return [...deny.slice(0, 3), ...flex.slice(0, 2)];
}

interface Props {
  rows: QueueRow[];
  gameNumber: number;
  kind: "ban" | "pick" | null;
  busy: boolean;
  onApply: (champion: string) => void;
}

export function CounterQueue({ rows, gameNumber, kind, busy, onApply }: Props) {
  return (
    <section className="card queue" data-testid="counter-queue">
      <span className="micro">G{gameNumber} COUNTER QUEUE · NEXT ACTIONS</span>
      {rows.length === 0 && <span className="muted">Every scouted comfort champion is already locked or used.</span>}
      {rows.map((r) => {
        const fits = (r.action === "DENY BAN" && kind === "ban") || (r.action === "FLEX PICK" && kind === "pick");
        return (
          <div key={`${r.action}-${r.champion}`} className="queue__row">
            <span className="queue__champ">{r.champion}</span>
            <span className={`badge ${r.action === "DENY BAN" ? "badge--red" : "badge--blue"}`}>{r.action}</span>
            <span className="queue__ev mono muted">
              {r.player} {ROLE_LABEL[r.role]} · n={r.n} on it · G3-5 GD@15 {signed(r.gd15)} (n={r.gdN})
            </span>
            <button className="btn btn--sm" disabled={!fits || busy} onClick={() => onApply(r.champion)}>
              {fits ? (r.action === "DENY BAN" ? "Ban now" : "Pick now") : r.action === "DENY BAN" ? "Ban turn" : "Pick turn"}
            </button>
          </div>
        );
      })}
    </section>
  );
}
