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

interface SessionOut {
  session_id: string;
  branch: BranchName;
  state: SeriesState;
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
  }) => post<SessionOut>("/api/draft/session", body),
  pick: (session_id: string, branch: BranchName, champion: string) =>
    post<SessionOut>("/api/draft/action", { session_id, branch, champion }),
  undo: (session_id: string, branch: BranchName) =>
    post<SessionOut>("/api/draft/action", { session_id, branch, undo: true }),
  finishGame: (session_id: string, branch: BranchName, winner: string) =>
    post<SessionOut>("/api/draft/action", { session_id, branch, finish_game_winner: winner }),
  fork: (session_id: string) =>
    post<SessionOut>("/api/draft/branch", { session_id, from_branch: "A", new_branch: "B" }),
  recommend: (session_id: string, branch: BranchName) =>
    post<RecommendResponse>("/api/draft/recommend", { session_id, branch, top_k: 5 }),
  compare: (session_id: string) => call<Compare>(`/api/draft/compare?session_id=${q(session_id)}`),
};
