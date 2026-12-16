import type { Scouting } from "../types";

export type ComfortLookup = (teamId: string, champion: string) => { player: string; n: number } | null;

/** Which player on a team plays this champion in the scouted era, and how often. */
export function comfortLookup(scoutings: Scouting[]): ComfortLookup {
  const index = new Map<string, { player: string; n: number }>();
  for (const s of scoutings) {
    for (const cell of Object.values(s.series_pool_stress_matrix.matrix)) {
      for (const c of cell.top_champions) {
        const key = `${s.team_id}|${c.champion}`;
        if ((index.get(key)?.n ?? 0) < c.n) index.set(key, { player: cell.name.trim(), n: c.n });
      }
    }
  }
  return (teamId, champion) => index.get(`${teamId}|${champion}`) ?? null;
}
