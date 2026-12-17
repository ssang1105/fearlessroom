import { useCallback, useEffect, useRef, useState } from "react";
import { api, DraftRuleError } from "./api";
import { current, lockedIn, matchingEra } from "./domain";
import { decodeSnapshot, encodeSnapshot, type Snapshot, type View } from "./snapshot";
import type { BranchName, Compare, Macro, Meta, RecommendResponse, Scouting, SeriesState, TeamSummary } from "./types";

export interface RuleBanner {
  champion: string;
  code: string;
  game?: number;
}

export interface Scout {
  ours: Scouting;
  opp: Scouting;
  oursMacro: Macro;
  oppMacro: Macro;
}

/** One live draft workspace: the server session, its Plan A/B branches and the scouting for the chosen era. */
export function useWarRoom() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [compare, setCompare] = useState<Compare>({});
  const [rec, setRec] = useState<RecommendResponse | null>(null);
  const [eras, setEras] = useState<Scouting[]>([]);
  const [scout, setScout] = useState<Scout | null>(null);
  const [banner, setBanner] = useState<RuleBanner | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const state: SeriesState | null = snap ? compare[snap.branch]?.state ?? null : null;

  const refresh = useCallback(async (sid: string, branch: BranchName) => {
    const board = await api.compare(sid);
    setCompare(board);
    const st = board[branch]?.state;
    setRec(st && st.next_slot && !st.finished ? await api.recommend(sid, branch) : null);
  }, []);

  /** Create the server session from a snapshot: real seed series first, then each branch's recorded actions. */
  const boot = useCallback(
    async (s: Snapshot) => {
      const out = await api.newSession({
        team_a: s.team,
        team_b: s.opp,
        best_of: s.bestOf,
        seed_series_id: s.seed?.id,
        seed_games: s.seed?.games ?? 0,
      });
      const sid = out.session_id;
      if (s.ops.B) await api.fork(sid);
      for (const branch of ["A", "B"] as const) {
        for (const op of s.ops[branch] ?? []) {
          if (op.startsWith("c:")) await api.pick(sid, branch, op.slice(2));
          else await api.finishGame(sid, branch, op.slice(2));
        }
      }
      setSessionId(sid);
      setSnap(s);
      setBanner(null);
      await refresh(sid, s.branch);
    },
    [refresh],
  );

  const fromPreset = useCallback(
    async (vs?: string, view: View = "warroom") => {
      const p = await api.preset(vs);
      const openingOps = (p.seed?.opening_bans ?? []).map((c) => `c:${c}`);
      await boot({
        v: 1,
        team: p.team.id,
        opp: p.opponent.id,
        era: p.era_id,
        bestOf: p.best_of,
        seed: p.seed ? { id: p.seed.series_id, games: p.seed.games_played } : null,
        branch: "A",
        view,
        ops: { A: openingOps },
      });
    },
    [boot],
  );

  // First load: a shared snapshot in the URL wins, otherwise the default preset (a real series).
  useEffect(() => {
    void (async () => {
      try {
        const [m, t] = await Promise.all([api.meta(), api.teams()]);
        setMeta(m);
        setTeams(t);
        const shared = decodeSnapshot(window.location.hash);
        if (shared) await boot(shared);
        else await fromPreset();
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [boot, fromPreset]);

  // Keep the URL restorable after every change.
  useEffect(() => {
    if (snap) window.history.replaceState(null, "", encodeSnapshot(snap));
  }, [snap]);

  // Roster eras of our team (labels + roster names for the switcher).
  const team = snap?.team;
  useEffect(() => {
    if (!team) return;
    void (async () => {
      const latest = await api.scouting(team, "latest");
      setEras(await Promise.all(latest.available_eras.map((e) => api.scouting(team, e.era_id))));
    })().catch((e) => setError(String(e)));
  }, [team]);

  // Scouting + macro for the chosen era; the opponent uses its own era covering the same months.
  const era = snap?.era;
  const opp = snap?.opp;
  useEffect(() => {
    if (!team || !opp || !eras.length) return;
    const ours = eras.find((e) => e.series_pool_stress_matrix.era_id === era) ?? eras[eras.length - 1];
    const ourEra = ours.series_pool_stress_matrix.era_id;
    let live = true;
    void (async () => {
      const oppLatest = await api.scouting(opp, "latest");
      const oppEra = matchingEra(ours.series_pool_stress_matrix, oppLatest.available_eras)?.era_id ?? "latest";
      const [o, om, m] = await Promise.all([
        oppEra === oppLatest.series_pool_stress_matrix.era_id ? oppLatest : api.scouting(opp, oppEra),
        api.macro(opp, oppEra),
        api.macro(team, ourEra),
      ]);
      if (live) setScout({ ours, opp: o, oursMacro: m, oppMacro: om });
    })().catch((e) => setError(String(e)));
    return () => {
      live = false;
    };
  }, [team, opp, era, eras]);

  /** Run one server mutation at a time and record it in the snapshot only when the server accepts it. */
  const mutate = useCallback(
    async (fn: (sid: string, s: Snapshot) => Promise<Snapshot | null>) => {
      if (!sessionId || !snap || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const next = await fn(sessionId, snap);
        if (next) {
          setSnap(next);
          await refresh(sessionId, next.branch);
        }
      } catch (e) {
        if (!(e instanceof DraftRuleError)) setError(String(e));
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [sessionId, snap, refresh],
  );

  const apply = useCallback(
    (champion: string) =>
      mutate(async (sid, s) => {
        try {
          await api.pick(sid, s.branch, champion);
        } catch (e) {
          if (e instanceof DraftRuleError && state) {
            setBanner({ champion, code: e.body.code, game: lockedIn(state).get(champion) });
          }
          throw e;
        }
        setBanner(null);
        return withOps(s, [...s.ops[s.branch]!, `c:${champion}`]);
      }),
    [mutate, state],
  );

  const undo = useCallback(
    () =>
      mutate(async (sid, s) => {
        const ops = s.ops[s.branch]!;
        if (!state || !current(state).actions.length || !ops.length || !ops[ops.length - 1].startsWith("c:")) return null;
        await api.undo(sid, s.branch);
        return withOps(s, ops.slice(0, -1));
      }),
    [mutate, state],
  );

  const finishGame = useCallback(
    (winner: string) =>
      mutate(async (sid, s) => {
        await api.finishGame(sid, s.branch, winner);
        return withOps(s, [...s.ops[s.branch]!, `w:${winner}`]);
      }),
    [mutate],
  );

  /** Plan B starts as a copy of Plan A at this exact point of the draft. */
  const forkPlanB = useCallback(
    () =>
      mutate(async (sid, s) => {
        if (s.ops.B) return { ...s, branch: "B" };
        await api.fork(sid);
        return { ...s, branch: "B", ops: { A: s.ops.A, B: [...s.ops.A] } };
      }),
    [mutate],
  );

  const setBranch = useCallback(
    (branch: BranchName) => mutate(async (_sid, s) => (branch === "B" && !s.ops.B ? null : { ...s, branch })),
    [mutate],
  );

  const setView = useCallback(
    (view: View) => {
      if (view === "branch" && sessionId && snap && !snap.ops.B && !busyRef.current) {
        const bestPinch =
          rec?.recommendations
            .filter((r) => r.pinch != null)
            .sort((a, b) => (b.pinch?.pinch_score ?? -Infinity) - (a.pinch?.pinch_score ?? -Infinity))[0] ??
          rec?.recommendations[0];
        if (bestPinch) {
          void mutate(async (sid, s) => {
            if (s.ops.B) return { ...s, view };
            await api.fork(sid);
            await api.pick(sid, "B", bestPinch.champion);
            return {
              ...s,
              view,
              ops: { A: s.ops.A, B: [...s.ops.A, `c:${bestPinch.champion}`] },
            };
          });
          return;
        }
      }
      setSnap((s) => (s ? { ...s, view } : s));
    },
    [sessionId, snap, rec, mutate],
  );
  const setEra = useCallback((eraId: string) => setSnap((s) => (s ? { ...s, era: eraId } : s)), []);

  const setOpponent = useCallback(
    async (vs: string) => {
      setBusy(true);
      try {
        await fromPreset(vs, snap?.view ?? "warroom");
      } catch (e) {
        setError(String(e));
      } finally {
        setBusy(false);
      }
    },
    [fromPreset, snap?.view],
  );

  return {
    sessionId,
    meta,
    teams,
    snap,
    state,
    compare,
    rec,
    eras,
    scout,
    banner,
    error,
    busy,
    actions: { apply, undo, finishGame, forkPlanB, setBranch, setView, setEra, setOpponent, dismissBanner: () => setBanner(null) },
  };
}

function withOps(s: Snapshot, ops: string[]): Snapshot {
  return { ...s, ops: { ...s.ops, [s.branch]: ops } };
}

export type WarRoom = ReturnType<typeof useWarRoom>;
