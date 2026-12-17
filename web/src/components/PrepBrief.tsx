import { useEffect, useState } from "react";
import { api } from "../api";
import { ci, current, gold, pct, ROLE_LABEL, signed, worstCliff } from "../domain";
import type { BranchName, Brief, Compare, StressMatrix } from "../types";
import { ROLES } from "../types";
import { Close, LinkIcon, Printer } from "./Icons";

interface Props {
  ourId: string;
  oppId: string;
  bestOf: number;
  compare: Compare;
  active: BranchName;
  copied: boolean;
  disclaimer: string;
  onCopy: () => void;
  onClose: () => void;
}

/** Print-ready 1-page brief: GET /api/teams/{team}/brief plus the live Plan A / Plan B board. */
export function PrepBrief({ ourId, oppId, bestOf, compare, active, copied, disclaimer, onCopy, onClose }: Props) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.brief(ourId, oppId, bestOf).then(setBrief, (e) => setError(String(e)));
  }, [ourId, oppId, bestOf]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const a = compare.A?.state;
  const ourName = a ? (a.team_a.id === ourId ? a.team_a : a.team_b).name : "";
  const oppName = a ? (a.team_a.id === oppId ? a.team_a : a.team_b).name : "";

  return (
    <div className="overlay overlay--brief" onClick={onClose}>
      <article className="brief" data-testid="prep-brief" onClick={(e) => e.stopPropagation()}>
        <div className="brief__tools no-print">
          <button type="button" className="brief__btn-primary" onClick={() => window.print()}>
            <Printer size={16} /> Print
          </button>
          <button
            type="button"
            className="brief__btn"
            data-testid="copy-snapshot"
            title="Draft sessions live in server memory and every request carries a replayable copy; the Snapshot URL rebuilds this exact board"
            onClick={onCopy}
          >
            <LinkIcon size={16} /> {copied ? "Snapshot URL copied" : "Copy Snapshot URL"}
          </button>
          <button type="button" className="brief__close" aria-label="Close brief" data-testid="close-brief" onClick={onClose}>
            <Close />
          </button>
        </div>

        <header className="brief__head">
          <span className="brief__kicker">1-Page Match Prep Brief · Fearless Bo{bestOf}</span>
          <h1>
            {ourName} vs {oppName}
          </h1>
          {brief && (
            <p className="tabular">
              Scouting window {brief.opponent.start.slice(0, 10)} to {brief.opponent.end.slice(0, 10)} ·{" "}
              {brief.opponent.games} {oppName} games · {brief.team.games} {ourName} games (latest roster eras)
            </p>
          )}
        </header>

        {error && <p className="t-red">{error}</p>}
        {!brief && !error && <div className="skeleton" style={{ height: 420 }} />}
        {brief && (
          <>
            <section>
              <h2>{oppName} pool stress by role</h2>
              <MatrixTable m={brief.opponent} />
            </section>

            <div className="brief__cols">
              <section>
                <h2>Game 1 target bans for {ourName}</h2>
                <table className="brief__table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Ban</th>
                      <th>Target</th>
                      <th>n</th>
                      <th>Pool hit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {brief.game1_target_bans_for_team.recommendations.map((r) => (
                      <tr key={r.champion}>
                        <td>{r.rank}</td>
                        <td>
                          <strong>{r.champion}</strong>
                        </td>
                        <td>
                          {r.evidence.player} {ROLE_LABEL[r.evidence.player_role]}
                        </td>
                        <td>{r.evidence.player_games_n}</td>
                        <td>{r.pinch ? `-${r.pinch.opp_pool_loss_pp.toFixed(1)}%p` : "n/a"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section>
                <h2>{oppName} 14m macro receipt</h2>
                <MacroList brief={brief} />
              </section>
            </div>

            <section>
              <h2>Live board · Plan {active} active</h2>
              <table className="brief__table">
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Game</th>
                    <th>Blue picks</th>
                    <th>Red picks</th>
                    <th>Bans</th>
                    <th>Locks</th>
                    <th>{oppName} tightest role</th>
                  </tr>
                </thead>
                <tbody>
                  {(["A", "B"] as const).map((n) => {
                    const plan = compare[n];
                    if (plan) {
                      const g = current(plan.state);
                      const sq = (plan.next_game_pool_squeeze ?? plan.pool_squeeze)[oppId];
                      const carried =
                        plan.locks_carried ??
                        plan.state.fearless_locked.length + g.actions.filter((x) => x.kind === "pick").length;
                      return (
                        <tr key={n} data-testid={`brief-plan-${n}`}>
                          <td>Plan {n}</td>
                          <td>G{g.game_number}</td>
                          <td>{g.actions.filter((x) => x.kind === "pick" && x.side === "blue").map((x) => x.champion).join(", ") || "none"}</td>
                          <td>{g.actions.filter((x) => x.kind === "pick" && x.side === "red").map((x) => x.champion).join(", ") || "none"}</td>
                          <td>{g.actions.filter((x) => x.kind === "ban").map((x) => x.champion).join(", ") || "none"}</td>
                          <td>{carried}</td>
                          <td>
                            {ROLE_LABEL[sq.tightest_role]} {sq.tightest_remaining_pct.toFixed(1)}% open
                          </td>
                        </tr>
                      );
                    }
                    const pv = n === "B" ? compare.A?.pinch_preview : undefined;
                    const planA = compare.A;
                    if (!pv || !planA) return null;
                    const g = current(planA.state);
                    const sq = pv.next_game_pool_squeeze[oppId];
                    const bluePicks = [
                      ...g.actions.filter((x) => x.kind === "pick" && x.side === "blue").map((x) => x.champion),
                      ...(pv.side === "blue" ? [pv.champion] : []),
                    ];
                    const redPicks = [
                      ...g.actions.filter((x) => x.kind === "pick" && x.side === "red").map((x) => x.champion),
                      ...(pv.side === "red" ? [pv.champion] : []),
                    ];
                    return (
                      <tr key={n} data-testid={`brief-plan-${n}`}>
                        <td>Plan {n} ({pv.label})</td>
                        <td>G{g.game_number}</td>
                        <td>{bluePicks.join(", ") || "none"}</td>
                        <td>{redPicks.join(", ") || "none"}</td>
                        <td>{g.actions.filter((x) => x.kind === "ban").map((x) => x.champion).join(", ") || "none"}</td>
                        <td>{pv.locks_carried}</td>
                        <td>
                          {ROLE_LABEL[sq.tightest_role]} {sq.tightest_remaining_pct.toFixed(1)}% open
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            <section>
              <h2>{ourName} self-scouting</h2>
              <MatrixTable m={brief.team} />
            </section>
            <footer className="brief__legal">{brief.disclaimer}</footer>
          </>
        )}

        <p className="brief__note no-print" data-testid="session-note">
          Live drafts sit in server memory and every request carries a replayable copy for fresh server instances.
          Copy Snapshot URL keeps this exact board: opening it replays every action into a new session.
        </p>
        <p className="brief__disclaimer tabular" data-testid="brief-disclaimer">
          {disclaimer}
        </p>
      </article>
    </div>
  );
}

function MatrixTable({ m }: { m: StressMatrix }) {
  const worst = worstCliff(m);
  return (
    <table className="brief__table">
      <thead>
        <tr>
          <th>Role</th>
          <th>Player</th>
          <th>Top comfort (n)</th>
          <th>G3-5 GD@15</th>
          <th>Cliff vs G1-2</th>
          <th>95% CI (G3-5)</th>
        </tr>
      </thead>
      <tbody>
        {ROLES.map((r) => {
          const c = m.matrix[r];
          const pc = c.pool_cliff;
          return (
            <tr key={r} className={r === worst ? "is-cliff" : ""}>
              <td>{ROLE_LABEL[r]}</td>
              <td>{c.name.trim()}</td>
              <td>{c.top_champions.slice(0, 4).map((x) => `${x.champion} (${x.n})`).join(", ")}</td>
              <td>
                {signed(pc.g3_g5.lane_gd15.mean)} · n={pc.g3_g5.lane_gd15.n}
              </td>
              <td>{gold(pc.cliff_lane_gd15)}</td>
              <td>
                {ci(pc.g3_g5.lane_gd15.ci95)}
                {(pc.low_sample || pc.g3_g5.n < 5) && " · Low sample n<5"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MacroList({ brief }: { brief: Brief }) {
  const m = brief.opponent_macro;
  const js = m.jungle_path_1m_4m.start_side;
  const starts = js.topside + js.botside;
  const ob = m.objectives_by_14m;
  return (
    <dl className="brief__dl">
      <dt>Jungle start topside</dt>
      <dd>
        {starts ? pct(js.topside / starts) : "n/a"} (n={starts})
      </dd>
      <dt>Void grubs by 14m</dt>
      <dd>
        {ob.void_grubs_avg_ours.toFixed(2)} vs {ob.void_grubs_avg_theirs.toFixed(2)}
      </dd>
      <dt>First dragon by 14m</dt>
      <dd>{pct(ob.first_dragon_by_14m_rate)}</dd>
      <dt>Turret plates by 14m</dt>
      <dd>
        {ob.turret_plates_avg_ours.toFixed(2)} vs {ob.turret_plates_avg_theirs.toFixed(2)}
      </dd>
      <dt>netWorth@15 diff</dt>
      <dd>
        {gold(m.networth_diff_15.mean)} · 95% CI {ci(m.networth_diff_15.ci95)} · n={m.networth_diff_15.n}
      </dd>
      <dt>Evidence</dt>
      <dd className="font-id">{m.evidence.series_ids.slice(-4).map((id) => `GRID #${id}`).join(", ")}</dd>
    </dl>
  );
}
