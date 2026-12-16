import type {
  Bench,
  BranchName,
  Brief,
  Compare,
  DraftErrorBody,
  Macro,
  Meta,
  Preset,
  RecommendResponse,
  Scouting,
  SeriesReceipt,
  SeriesState,
  TeamSummary,
} from "./types";

/** A 422 from the draft engine: the action broke a rule (Fearless lock, duplicate, wrong phase). */
export class DraftRuleError extends Error {
  constructor(readonly body: DraftErrorBody) {
    super(body.message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (res.status === 422) {
    const detail = (await res.json()).detail;
    if (detail && typeof detail === "object" && "code" in detail) throw new DraftRuleError(detail);
  }
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}`);
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });
const q = encodeURIComponent;

/** Server-built copy of a draft session (every branch's games and actions), opaque to the client. */
type SessionSnapshot = Record<string, unknown>;

interface SessionOut {
  session_id: string;
  branch: BranchName;
  state: SeriesState;
  session_snapshot: SessionSnapshot;
}

/**
 * Latest snapshot per session. Every draft call sends it back, so a cold or stale serverless
 * instance that lacks the session in memory replays it instead of answering 404.
 */
const snapshots = new Map<string, SessionSnapshot>();

async function draft<T>(path: string, session_id: string, body: object): Promise<T> {
  const out = await post<T>(path, { session_id, session_snapshot: snapshots.get(session_id), ...body });
  const snap = (out as Partial<SessionOut>).session_snapshot;
  if (snap) snapshots.set(session_id, snap);
  return out;
}

export const api = {
  meta: () => call<Meta>("/api/meta"),
  teams: () => call<TeamSummary[]>("/api/teams"),
  preset: (vs?: string) => call<Preset>(`/api/preset/default${vs ? `?vs=${q(vs)}` : ""}`),
  scouting: (team: string, era: string) => call<Scouting>(`/api/teams/${q(team)}/scouting?era=${q(era)}`),
  macro: (team: string, era: string) => call<Macro>(`/api/teams/${q(team)}/macro?era=${q(era)}`),
  brief: (team: string, vs: string, bestOf: number) =>
    call<Brief>(`/api/teams/${q(team)}/brief?vs=${q(vs)}&best_of=${bestOf}`),
  series: (id: string) => call<SeriesReceipt>(`/api/series/${q(id)}`),
  bench: () => call<Bench>("/api/bench"),
  newSession: (body: {
    team_a: string;
    team_b: string;
    best_of: number;
    seed_series_id?: string;
    seed_games?: number;
  }) =>
    post<SessionOut>("/api/draft/session", body).then((out) => {
      snapshots.set(out.session_id, out.session_snapshot);
      return out;
    }),
  pick: (sid: string, branch: BranchName, champion: string) =>
    draft<SessionOut>("/api/draft/action", sid, { branch, champion }),
  undo: (sid: string, branch: BranchName) => draft<SessionOut>("/api/draft/action", sid, { branch, undo: true }),
  finishGame: (sid: string, branch: BranchName, winner: string) =>
    draft<SessionOut>("/api/draft/action", sid, { branch, finish_game_winner: winner }),
  fork: (sid: string) => draft<SessionOut>("/api/draft/branch", sid, { from_branch: "A", new_branch: "B" }),
  recommend: (sid: string, branch: BranchName) =>
    draft<RecommendResponse>("/api/draft/recommend", sid, { branch, top_k: 5 }),
  compare: (sid: string) => draft<Compare>("/api/draft/compare", sid, {}),
};
