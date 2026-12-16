import type { EraSummary, GameState, Role, SeriesState, Side, StressMatrix } from "./types";

export const ROLE_LABEL: Record<Role, string> = { TOP: "TOP", JNG: "JGL", MID: "MID", BOT: "BOT", SUP: "SUP" };

// ---------------------------------------------------------------- numbers

const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function signed(n: number | null | undefined, digits = 0): string {
  if (n == null) return "n/a";
  const s = digits ? Math.abs(n).toFixed(digits) : int.format(Math.abs(Math.round(n)));
  return `${n < 0 ? "-" : "+"}${s}`;
}

export const gold = (n: number | null | undefined) => (n == null ? "n/a" : `${signed(n)}g`);
export const pct = (x: number, digits = 0) => `${(100 * x).toFixed(digits)}%`;
export const ci = (c: [number, number] | null) => (c ? `[${signed(c[0])}, ${signed(c[1])}]` : "n/a");

export function initials(champion: string): string {
  const words = champion.replace(/[^A-Za-z ]/g, " ").trim().split(/\s+/);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  const w = words[0] ?? "?";
  const cap = w.slice(1).search(/[A-Z]/);
  return (w[0] + (cap >= 0 ? w[cap + 1] : w[1] ?? "")).toUpperCase();
}

// ---------------------------------------------------------------- roster eras

/** "LCS - Split 3 2026" -> "2026 Split 3"; a full-season era (splits 1-3) is named by its league. */
export function eraLabel(m: Pick<StressMatrix, "events" | "start">): string {
  const year = m.start.slice(0, 4);
  const splits = [...new Set(m.events.flatMap((e) => [...e.matchAll(/Split (\d)/g)].map((x) => Number(x[1]))))].sort();
  const league = (m.events[0] ?? "").split(" - ")[0].split(" ")[0];
  if (!splits.length) return `${year} ${league}`;
  if (splits.length >= 3) return `${year} ${league}`;
  const lo = splits[0];
  const hi = splits[splits.length - 1];
  return `${year} Split ${lo === hi ? lo : `${lo}-${hi}`}`;
}

/** Opponent era that overlaps ours the most, so both sides of the matrix describe the same months. */
export function matchingEra(ours: { start: string; end: string }, theirs: EraSummary[]): EraSummary | null {
  const day = (s: string) => Date.parse(s.slice(0, 10));
  const [a0, a1] = [day(ours.start), day(ours.end)];
  let best: EraSummary | null = null;
  let bestOverlap = 0;
  for (const e of theirs) {
    const overlap = Math.min(a1, day(e.end)) - Math.max(a0, day(e.start));
    if (overlap >= 0 && (best === null || overlap > bestOverlap)) {
      best = e;
      bestOverlap = overlap;
    }
  }
  return best ?? [...theirs].reverse().find((e) => day(e.start) <= a1) ?? theirs[theirs.length - 1] ?? null;
}

// ---------------------------------------------------------------- series state views

export const current = (s: SeriesState): GameState => s.games[s.games.length - 1];

/** Champion -> game number it was picked in, for every Fearless-locked champion. */
export function lockedIn(s: SeriesState): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of s.games.slice(0, -1)) for (const a of g.actions) if (a.kind === "pick") out.set(a.champion, g.game_number);
  return out;
}

export function teamOnSide(s: SeriesState, g: GameState, side: Side) {
  const id = side === "blue" ? g.blue_team : g.red_team;
  return s.team_a.id === id ? s.team_a : s.team_b;
}

export type ChampStatus =
  | { kind: "open" }
  | { kind: "locked"; game: number }
  | { kind: "banned" }
  | { kind: "picked"; side: Side };

export function champStatus(s: SeriesState, champion: string, locks = lockedIn(s)): ChampStatus {
  const game = locks.get(champion);
  if (game) return { kind: "locked", game };
  const a = current(s).actions.find((x) => x.champion === champion);
  if (!a) return { kind: "open" };
  return a.kind === "ban" ? { kind: "banned" } : { kind: "picked", side: a.side };
}

/** Pool Cliff headline: the G3-5 mean with its own 95% CI, then the cliff delta vs G1-2, then n. */
export function cliffSummary(pc: StressMatrix["matrix"][Role]["pool_cliff"]): string {
  const late = pc.g3_g5.lane_gd15;
  return `G3-5 ${gold(late.mean)} (95% CI ${ci(late.ci95)}), cliff ${gold(pc.cliff_lane_gd15)} vs G1-2 · n=${late.n}`;
}

/** Role whose G3-5 lane GD@15 falls furthest below its G1-2 value: the Pool Cliff headline. */
export function worstCliff(m: StressMatrix): Role | null {
  let worst: Role | null = null;
  for (const [role, cell] of Object.entries(m.matrix) as [Role, StressMatrix["matrix"][Role]][]) {
    const c = cell.pool_cliff.cliff_lane_gd15;
    if (c != null && c < 0 && (worst === null || c < (m.matrix[worst].pool_cliff.cliff_lane_gd15 ?? 0))) worst = role;
  }
  return worst;
}
