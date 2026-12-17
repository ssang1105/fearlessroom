import { current, initials, ROLE_LABEL, ROLE_LANE_NAME, signed } from "../domain";
import { shortName } from "../names";
import type { BranchName, Compare, CompareBranch, DraftAction, MacroReceipt, Role, Squeeze, StressMatrix } from "../types";
import { ROLES } from "../types";
import { ArrowLeft, Branch, LinkIcon, Printer } from "./Icons";

interface Props {
  compare: Compare;
  active: BranchName;
  ourId: string;
  oppId: string;
  oppMacro: MacroReceipt;
  oppMatrix: StressMatrix;
  roles: Record<string, Role>;
  busy: boolean;
  onFork: () => void;
  onBranch: (b: BranchName) => void;
  onBack: () => void;
  onReceipt: (id: string) => void;
  onCopy: () => void;
  onBrief: () => void;
}

const avg = (s: Squeeze) => ROLES.reduce((t, r) => t + s.roles[r].remaining_pool_pct, 0) / ROLES.length;
const carrySqueeze = (plan: CompareBranch) => plan.next_game_pool_squeeze ?? plan.pool_squeeze;
const carriedLocks = (plan: CompareBranch) =>
  plan.locks_carried ??
  plan.state.fearless_locked.length + current(plan.state).actions.filter((x) => x.kind === "pick").length;

/** Build a simulated Plan B branch from the backend's true Pinch-Pick preview when Plan B is not forked yet. */
function previewBranch(a: CompareBranch): CompareBranch | undefined {
  const pv = a.pinch_preview;
  if (!pv) return undefined;
  const games = a.state.games.map((gm, idx) =>
    idx === a.state.games.length - 1
      ? {
          ...gm,
          actions: [
            ...gm.actions,
            {
              step: pv.step,
              label: pv.label,
              kind: "pick" as const,
              side: pv.side,
              champion: pv.champion,
            },
          ],
        }
      : gm,
  );
  return {
    state: { ...a.state, games },
    pool_squeeze: pv.pool_squeeze,
    next_game_pool_squeeze: pv.next_game_pool_squeeze,
    locks_carried: pv.locks_carried,
  };
}

function actionTag(action: DraftAction): string {
  if (action.kind === "pick") return `${action.label} Pick: ${action.champion}`;
  return `Step ${action.step} ${action.label}: ${action.champion}`;
}

/** Plan A vs Plan B: side-by-side comparison of remaining comfort pools for the rest of the series. */
export function BranchView(p: Props) {
  const a = p.compare.A;
  if (!a) return null;
  const b = p.compare.B ?? previewBranch(a);
  const sqA = carrySqueeze(a);
  const sqB = b ? carrySqueeze(b) : undefined;
  const g = current(a.state);
  const oppName = (a.state.team_a.id === p.oppId ? a.state.team_a : a.state.team_b).name;
  const ourName = (a.state.team_a.id === p.ourId ? a.state.team_a : a.state.team_b).name;
  const gain = sqB
    ? avg(sqA[p.oppId]) - avg(sqB[p.oppId]) - (avg(sqA[p.ourId]) - avg(sqB[p.ourId]))
    : 0;
  const recommended: BranchName | null = !b || Math.abs(gain) < 0.05 ? null : gain > 0 ? "B" : "A";

  // Measured conclusion headline based on real Plan A vs Plan B Fearless carry-over role pool deltas
  let headline = `${oppName} tightest open pool sits at ${sqA[p.oppId].tightest_remaining_pct.toFixed(1)}% (${ROLE_LABEL[sqA[p.oppId].tightest_role]})`;
  if (b && sqB) {
    const bg = current(b.state);
    const divergeIdx = bg.actions.findIndex((x, i) => g.actions[i]?.champion !== x.champion || g.actions[i]?.kind !== x.kind);
    const divergeAction = divergeIdx >= 0 ? bg.actions[divergeIdx] : null;
    const roleDeltas = ROLES.map((r) => ({
      role: r,
      player: sqB[p.oppId].roles[r].name.trim(),
      bPct: sqB[p.oppId].roles[r].remaining_pool_pct,
      delta: sqB[p.oppId].roles[r].remaining_pool_pct - sqA[p.oppId].roles[r].remaining_pool_pct,
    })).sort((x, y) => x.delta - y.delta);
    const sharpest = roleDeltas[0];

    if (divergeAction && divergeAction.kind === "pick" && sharpest && sharpest.delta < -0.05) {
      headline = `Pinch-Pick ${divergeAction.champion} on ${sharpest.player} leaves ${oppName} ${ROLE_LANE_NAME[sharpest.role]} at ${sharpest.bPct.toFixed(1)}% (${signed(sharpest.delta, 1)}%p)`;
    } else if (recommended === "B") {
      headline = `Plan B squeezes ${oppName} harder by ${Math.abs(gain).toFixed(1)}%p net`;
    } else if (recommended === "A") {
      headline = `Plan A keeps a stronger pool edge by ${Math.abs(gain).toFixed(1)}%p net`;
    } else {
      headline = `Plan A and Plan B leave ${oppName} at ${avg(sqA[p.oppId]).toFixed(1)}% open pool for G${g.game_number + 1}`;
    }
  }

  return (
    <div className="branch-view" data-testid="branch-view">
      <div className="headline-row">
        <div className="headline-row__copy">
          <h1 className="screen-headline" data-testid="branch-headline">
            {headline}
          </h1>
          <span className="headline-sub tabular">
            {ourName} vs {oppName} · Bo{a.state.best_of} G{g.game_number}-G{a.state.best_of} · {a.state.fearless_locked.length} champions locked
          </span>
        </div>
        <div className="branch-bar__actions">
          <button type="button" className="btn-ghost" data-testid="copy-snapshot-branch" onClick={p.onCopy}>
            <LinkIcon size={15} />
            <span>Copy Snapshot URL</span>
          </button>
          <button type="button" className="btn-ghost" data-testid="branch-print-brief" onClick={p.onBrief}>
            <Printer size={15} />
            <span>Print 1-Page Prep Brief</span>
          </button>
          <button type="button" className="btn-primary" data-testid="compare-warroom-cta" onClick={p.onBack}>
            <ArrowLeft size={15} />
            <span>Compare in War Room</span>
          </button>
        </div>
      </div>

      <div className="plans">
        <PlanColumn name="A" plan={a} other={b} recommended={recommended} {...p} />
        {b ? (
          <PlanColumn name="B" plan={b} other={a} recommended={recommended} {...p} />
        ) : (
          <section className="v4-card plan plan--empty" data-testid="plan-b-empty">
            <Branch size={26} className="t-emerald" />
            <h2 className="card-title">Plan B starts from this exact board</h2>
            <p className="plan--empty__copy">
              Fork the live draft, try a Pinch-Pick on the copy, and compare how much comfort pool each line leaves {oppName} for the rest of the series.
            </p>
            <button type="button" className="btn-secondary" data-testid="create-plan-b" disabled={p.busy} onClick={p.onFork}>
              <Branch size={15} />
              <span>Create Plan B</span>
            </button>
          </section>
        )}
      </div>

      <div className="branch-bottom">
        {b && sqB ? (
          <section className="v4-card diff" data-testid="plan-diff">
            <header className="diff__head">
              <h2 className="card-title">
                {oppName} comfort pool impact · G{g.game_number}-&gt;G{g.game_number + 1}
              </h2>
              <span className="card-meta">Emerald shows extra squeeze gained by Plan B</span>
            </header>

            <div className="diff__bars" data-testid="plan-diff-bars">
              {ROLES.map((r) => {
                const pa = sqA[p.oppId].roles[r].remaining_pool_pct;
                const pb = sqB[p.oppId].roles[r].remaining_pool_pct;
                const d = pb - pa;
                const player = sqA[p.oppId].roles[r].name.trim();
                return (
                  <div key={r} className="diff-bar-row tabular">
                    <span className="role-tag">{ROLE_LABEL[r]}</span>
                    <span className="diff-bar-row__player">{player}</span>
                    <div className="diff-bar-row__tracks">
                      <div className="diff-bar-row__track" title={`Plan A: ${pa.toFixed(1)}%`}>
                        <span className="diff-bar-row__fill-a" style={{ width: `${Math.max(2, pa)}%` }} />
                      </div>
                      <div className="diff-bar-row__track" title={`Plan B: ${pb.toFixed(1)}%`}>
                        <span
                          className={`diff-bar-row__fill-b ${d < -0.05 ? "is-gain" : ""}`}
                          style={{ width: `${Math.max(2, pb)}%` }}
                        />
                      </div>
                    </div>
                    <span className="diff-bar-row__vals">
                      {pa.toFixed(1)}% -&gt; <strong>{pb.toFixed(1)}%</strong>
                    </span>
                    <span className={`diff-bar-row__delta ${d < -0.05 ? "t-emerald" : d > 0.05 ? "t-red" : "t-muted"}`}>
                      {signed(d, 1)}%p
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="diff__summary tabular">
              <span>
                {oppName} avg: <strong>{avg(sqA[p.oppId]).toFixed(1)}%</strong> -&gt;{" "}
                <strong>{avg(sqB[p.oppId]).toFixed(1)}%</strong>{" "}
                <span className={avg(sqB[p.oppId]) - avg(sqA[p.oppId]) < 0 ? "t-emerald" : "t-muted"}>
                  ({signed(avg(sqB[p.oppId]) - avg(sqA[p.oppId]), 1)}%p)
                </span>
              </span>
              <span>
                {ourName} avg: <strong>{avg(sqA[p.ourId]).toFixed(1)}%</strong> -&gt;{" "}
                <strong>{avg(sqB[p.ourId]).toFixed(1)}%</strong>{" "}
                <span className="t-muted">
                  ({signed(avg(sqB[p.ourId]) - avg(sqA[p.ourId]), 1)}%p)
                </span>
              </span>
            </div>
          </section>
        ) : (
          <section className="v4-card diff diff--empty">
            <span className="card-meta">Fork Plan B to compare comfort pools per role.</span>
          </section>
        )}

        <section className="v4-card proof">
          <header className="diff__head">
            <h2 className="card-title">Proof receipts</h2>
            <span className="card-meta">{shortName(oppName)} sample</span>
          </header>
          <div className="receipt-list">
            {p.oppMacro.evidence.series_ids
              .slice(-3)
              .reverse()
              .map((id) => (
                <div key={id} className="receipt-row" data-testid="receipt">
                  <div className="receipt-row__info">
                    <span className="font-id receipt-row__id">GRID #{id}</span>
                    <span className="receipt-row__why">· {shortName(oppName)} sample</span>
                  </div>
                  <button type="button" className="btn-ghost btn-ghost--sm" onClick={() => p.onReceipt(id)}>
                    Inspect draft
                  </button>
                </div>
              ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function PlanColumn({
  name,
  plan,
  other,
  recommended,
  active,
  ourId,
  oppId,
  busy,
  onBranch,
}: Props & {
  name: BranchName;
  plan: CompareBranch;
  other?: CompareBranch;
  recommended: BranchName | null;
}) {
  const g = current(plan.state);
  const og = other ? current(other.state) : null;
  const diverge = g.actions.findIndex((x, i) => og?.actions[i]?.champion !== x.champion || og?.actions[i]?.kind !== x.kind);
  const key = diverge >= 0 ? g.actions[diverge] : null;
  const sq = carrySqueeze(plan);
  const opp = sq[oppId];
  const ours = sq[ourId];
  const carried = carriedLocks(plan);
  const isRec = recommended === name;
  const oppName = (plan.state.team_a.id === oppId ? plan.state.team_a : plan.state.team_b).name;
  const ourName = (plan.state.team_a.id === ourId ? plan.state.team_a : plan.state.team_b).name;
  const nextGameLabel = `G${g.game_number + 1}`;

  return (
    <section className={`v4-card plan ${isRec ? "plan--rec" : ""}`} data-testid={`plan-${name}`}>
      <header className="plan__head">
        <div className="plan__title-group">
          <h2 className="card-title">Plan {name}</h2>
          {isRec && <span className="plan__badge t-emerald">Pinch gain</span>}
          {key && (
            <span className="plan__key tabular" data-testid={`plan-${name}-tag`}>
              {actionTag(key)}
            </span>
          )}
        </div>
        <button
          type="button"
          className={`btn-ghost btn-ghost--sm ${active === name ? "is-active" : ""}`}
          disabled={busy}
          onClick={() => onBranch(name)}
        >
          {active === name ? "Editing" : "Edit this plan"}
        </button>
      </header>

      <div className="plan__draft">
        {(["blue", "red"] as const).map((side) => {
          const sideTeamName = (side === "blue" ? g.blue_team : g.red_team) === ourId ? ourName : oppName;
          return (
            <div key={side} className="plan__side">
              <span className="plan__side-lbl">
                <span className="plan__team-name">{sideTeamName}</span>
                <span className={`side-badge side-badge--${side}`}>{side === "blue" ? "Blue" : "Red"}</span>
              </span>
              <div className="plan__chips" data-testid={`plan-${name}-picks-${side}`}>
                {g.actions
                  .filter((x) => x.side === side && x.kind === "pick")
                  .map((x) => (
                    <span key={`${x.step}-${x.champion}`} className="mini-pick">
                      <span className={`mini-pick__ini t-${side}`}>{initials(x.champion)}</span>
                      <span>{x.champion}</span>
                    </span>
                  ))}
                {!g.actions.some((x) => x.side === side && x.kind === "pick") && (
                  <span className="card-meta">No picks yet</span>
                )}
              </div>
              <span className="plan__bans">
                Bans:{" "}
                {g.actions
                  .filter((x) => x.side === side && x.kind === "ban")
                  .map((x) => x.champion)
                  .join(", ") || "none"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="stress-out">
        <header className="stress-out__head">
          <span className="card-meta">{oppName} {nextGameLabel} pool still open</span>
          <span className={`card-meta tabular ${opp.tightest_remaining_pct < 50 ? "t-amber" : ""}`}>
            Tightest {ROLE_LABEL[opp.tightest_role]} {opp.tightest_remaining_pct.toFixed(0)}%
          </span>
        </header>
        {ROLES.map((r) => (
          <div key={r} className="pool-row tabular">
            <span className="role-tag">{ROLE_LABEL[r]}</span>
            <span className="pool-row__name">{opp.roles[r].name}</span>
            <span className="pool-row__bar">
              <span
                className={r === opp.tightest_role ? "is-tight" : ""}
                style={{ width: `${Math.max(2, opp.roles[r].remaining_pool_pct)}%` }}
              />
            </span>
            <strong data-testid={`plan-${name}-opp-${r}`}>{opp.roles[r].remaining_pool_pct.toFixed(1)}%</strong>
          </div>
        ))}
      </div>

      <div className="plan__foot tabular">
        <span>
          {ourName} pool open: <strong>{avg(ours).toFixed(1)}%</strong> avg
        </span>
        <span>
          Locks carried into {nextGameLabel}:{" "}
          <strong className="t-amber" data-testid={`plan-${name}-locks`}>
            {carried}
          </strong>
        </span>
      </div>
    </section>
  );
}
