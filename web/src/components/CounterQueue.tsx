import { champStatus, lockedIn } from "../domain";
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
