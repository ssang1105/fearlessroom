import { current, gold, ci, pct, ROLE_LABEL, signed, worstCliff } from "../domain";
import { shortName, teamTag } from "../names";
import type { BranchName, Compare, MacroReceipt, Role, SeriesState, Squeeze, StressMatrix } from "../types";
import { ROLES } from "../types";
import { Crest } from "./Crest";
import { Alert, ArrowLeft, Branch, LinkIcon, Printer } from "./Icons";
import { Minimap } from "./Minimap";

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

/** Plan A vs Plan B: how each branch of the live draft leaves both teams' comfort pools for the rest of the series. */
export function BranchView(p: Props) {
  const a = p.compare.A;
  const b = p.compare.B;
  if (!a) return null;
  const g = current(a.state);
  const oppName = (a.state.team_a.id === p.oppId ? a.state.team_a : a.state.team_b).name;
  const ourName = (a.state.team_a.id === p.ourId ? a.state.team_a : a.state.team_b).name;
  const gain = b
    ? avg(a.pool_squeeze[p.oppId]) - avg(b.pool_squeeze[p.oppId]) - (avg(a.pool_squeeze[p.ourId]) - avg(b.pool_squeeze[p.ourId]))
    : 0;
  const recommended: BranchName | null = !b || Math.abs(gain) < 0.05 ? null : gain > 0 ? "B" : "A";
  const worst = worstCliff(p.oppMatrix);
  const nw = p.oppMacro.networth_diff_15;
  const ob = p.oppMacro.objectives_by_14m;
  const js = p.oppMacro.jungle_path_1m_4m.start_side;
  const starts = js.topside + js.botside;

  return (
    <div className="branch-view" data-testid="branch-view">
      <header className="branch-bar">
        <button className="btn btn--ghost" onClick={p.onBack}>
          <ArrowLeft size={16} /> Back to G{g.game_number} Live Board
        </button>
        <h1>
          Plan A vs Plan B · Bo{a.state.best_of} G{g.game_number}-G{a.state.best_of} Attrition Diff
        </h1>
        <span className="chip-stat mono">
          <span className="live-dot" /> {ourName} vs {oppName} ·{" "}
          <b className="t-amber">{a.state.fearless_locked.length} Champions Burned</b>
        </span>
        <button className="btn" data-testid="copy-snapshot-branch" onClick={p.onCopy}>
          <LinkIcon size={16} /> Copy Snapshot URL
        </button>
        <button className="btn btn--primary" onClick={p.onBrief}>
          <Printer size={16} /> Print 1-Page Prep Brief
        </button>
      </header>

      <div className="plans">
        <PlanColumn name="A" plan={a} other={b} recommended={recommended} {...p} />
        {b ? (
          <PlanColumn name="B" plan={b} other={a} recommended={recommended} {...p} />
        ) : (
          <section className="panel plan plan--empty" data-testid="plan-b-empty">
            <Branch size={28} className="t-emerald" />
            <h2>Plan B starts from this exact board</h2>
            <p className="muted">
              Fork the live draft, try a Pinch-Pick on the copy, and compare how many comfort picks each line
              leaves {oppName} for the rest of the series.
            </p>
            <button className="btn btn--primary btn--lg" data-testid="create-plan-b" disabled={p.busy} onClick={p.onFork}>
              <Branch size={16} /> Create Plan B
            </button>
          </section>
        )}
      </div>

      <div className="branch-evidence">
        {b ? (
          <section className="panel diff" data-testid="plan-diff">
            <header className="diff__head">
              <span className="micro">{shortName(oppName)} POOL STILL OPEN · PER ROLE</span>
              <span className="micro muted">
                COMFORT POOL IMPACT · G{g.game_number}-&gt;G{g.game_number + 1}
              </span>
            </header>
            <table className="diff__table mono">
              <thead>
                <tr>
                  <th>ROLE</th>
                  {ROLES.map((r) => (
                    <th key={r}>{ROLE_LABEL[r]}</th>
                  ))}
                  <th>AVG</th>
                  <th>{shortName(ourName)} AVG</th>
                </tr>
              </thead>
              <tbody>
                {(["A", "B"] as const).map((n) => {
                  const sq = p.compare[n]!.pool_squeeze;
                  return (
                    <tr key={n}>
                      <td>Plan {n}</td>
                      {ROLES.map((r) => (
                        <td key={r}>{sq[p.oppId].roles[r].remaining_pool_pct.toFixed(1)}%</td>
                      ))}
                      <td>{avg(sq[p.oppId]).toFixed(1)}%</td>
                      <td>{avg(sq[p.ourId]).toFixed(1)}%</td>
                    </tr>
                  );
                })}
                <tr className="diff__delta">
                  <td>B - A</td>
                  {ROLES.map((r) => {
                    const d = b.pool_squeeze[p.oppId].roles[r].remaining_pool_pct - a.pool_squeeze[p.oppId].roles[r].remaining_pool_pct;
                    return (
                      <td key={r} className={d < 0 ? "t-emerald" : d > 0 ? "t-red" : "muted"}>
                        {signed(d, 1)}%p
                      </td>
                    );
                  })}
                  <td>{signed(avg(b.pool_squeeze[p.oppId]) - avg(a.pool_squeeze[p.oppId]), 1)}%p</td>
                  <td>{signed(avg(b.pool_squeeze[p.ourId]) - avg(a.pool_squeeze[p.ourId]), 1)}%p</td>
                </tr>
              </tbody>
            </table>
          </section>
        ) : (
          <section className="panel diff diff--empty muted">Fork Plan B to compare comfort pools per role.</section>
        )}
        <section className="panel macro-receipt">
          <header className="macro-receipt__head">
            <h2>1-4m Jungle & 14m Receipt · {shortName(oppName)}</h2>
            <span className="mono small">
              <span className="t-blue">Top {starts ? pct(js.topside / starts) : "n/a"}</span>{" "}
              <span className="t-red">Bot {starts ? pct(js.botside / starts) : "n/a"}</span>
            </span>
          </header>
          <div className="macro-receipt__body">
            <Minimap macro={p.oppMacro} size={132} />
            <table className="mono metric-table">
              <tbody>
                <tr>
                  <td>Void grubs by 14m (avg)</td>
                  <td>{ob.void_grubs_avg_ours.toFixed(2)}</td>
                  <td className="muted">vs {ob.void_grubs_avg_theirs.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>First dragon by 14m</td>
                  <td>{pct(ob.first_dragon_by_14m_rate)}</td>
                  <td className="muted">n={p.oppMacro.games}</td>
                </tr>
                <tr>
                  <td>Turret plates by 14m (avg)</td>
                  <td>{ob.turret_plates_avg_ours.toFixed(2)}</td>
                  <td className="muted">vs {ob.turret_plates_avg_theirs.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>netWorth@15 diff</td>
                  <td className={(nw.mean ?? 0) >= 0 ? "t-emerald" : "t-red"}>{gold(nw.mean)}</td>
                  <td className="muted">
                    95% CI {ci(nw.ci95)} · n={nw.n}
                  </td>
                </tr>
                {worst && (
                  <tr>
                    <td>{ROLE_LABEL[worst]} pool cliff (G3-5 vs G1-2)</td>
                    <td className="t-amber">{gold(p.oppMatrix.matrix[worst].pool_cliff.cliff_lane_gd15)}</td>
                    <td className="muted">n={p.oppMatrix.matrix[worst].pool_cliff.g3_g5.lane_gd15.n} G3-5 games</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel proof">
          <header className="receipts__head">
            <h2>GRID Proof Receipts</h2>
            <span className="micro muted">VERIFIED SERIES_ID</span>
          </header>
          {p.oppMacro.evidence.series_ids
            .slice(-4)
            .reverse()
            .map((id) => (
              <button key={id} className="receipt" data-testid="receipt" onClick={() => p.onReceipt(id)}>
                <span className="mono">GRID #{id}</span>
                <span className="muted">{shortName(oppName)} sample</span>
                <span className="tag tag--blue">Inspect Draft</span>
              </button>
            ))}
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
  roles,
  busy,
  onBranch,
}: Props & {
  name: BranchName;
  plan: { state: SeriesState; pool_squeeze: Record<string, Squeeze> };
  other?: { state: SeriesState; pool_squeeze: Record<string, Squeeze> };
  recommended: BranchName | null;
}) {
  const g = current(plan.state);
  const og = other ? current(other.state) : null;
  const diverge = g.actions.findIndex((x, i) => og?.actions[i]?.champion !== x.champion);
  const key = diverge >= 0 ? g.actions[diverge] : null;
  const opp = plan.pool_squeeze[oppId];
  const ours = plan.pool_squeeze[ourId];
  const carried = plan.state.fearless_locked.length + g.actions.filter((x) => x.kind === "pick").length;
  const isRec = recommended === name;
  const oppName = (plan.state.team_a.id === oppId ? plan.state.team_a : plan.state.team_b).name;
  const ourName = (plan.state.team_a.id === ourId ? plan.state.team_a : plan.state.team_b).name;
  return (
    <section className={`panel plan ${isRec ? "plan--rec" : ""} ${active === name ? "plan--active" : ""}`} data-testid={`plan-${name}`}>
      <header className="plan__head">
        <span className={`tag ${isRec ? "tag--emerald" : "tag--ghost"}`}>{isRec ? "RECOMMENDED" : "BASELINE"}</span>
        <h2>Plan {name}</h2>
        {key && (
          <span className={`key-move mono ${isRec ? "key-move--rec" : ""}`}>
            Step {key.step} {key.label}: {key.champion}
          </span>
        )}
        <button className={`btn btn--sm ${active === name ? "btn--on" : ""}`} disabled={busy} onClick={() => onBranch(name)}>
          {active === name ? "Editing" : "Edit this plan"}
        </button>
      </header>
      <div className="plan__draft">
        {(["blue", "red"] as const).map((side) => (
          <div key={side} className="plan__side">
            <span className={`micro t-${side}`}>
              {teamTag((side === "blue" ? g.blue_team : g.red_team) === ourId ? ourName : oppName)} · {side.toUpperCase()}
            </span>
            <div className="plan__chips">
              {g.actions
                .filter((x) => x.side === side && x.kind === "pick")
                .map((x) => (
                  <span key={x.step} className="mini-pick">
                    <Crest champion={x.champion} size={24} side={side} role={roles[x.champion]} />
                    {x.champion}
                  </span>
                ))}
              {!g.actions.some((x) => x.side === side && x.kind === "pick") && <span className="muted small">No picks yet</span>}
            </div>
            <span className="plan__bans mono muted">
              Bans:{" "}
              {g.actions
                .filter((x) => x.side === side && x.kind === "ban")
                .map((x) => x.champion)
                .join(", ") || "none"}
            </span>
          </div>
        ))}
      </div>
      <div className="card stress-out">
        <header className="stress-out__head">
          <span className="micro">RESULTING POOL STRESS · {shortName(oppName)}</span>
          <span className={`tag ${opp.tightest_remaining_pct < 50 ? "tag--red" : "tag--ghost"}`}>
            TIGHTEST {ROLE_LABEL[opp.tightest_role]} {opp.tightest_remaining_pct.toFixed(0)}%
          </span>
        </header>
        {ROLES.map((r) => (
          <div key={r} className="pool-row">
            <span className="mono">{ROLE_LABEL[r]}</span>
            <span className="muted pool-row__name">{opp.roles[r].name}</span>
            <span className="pool-row__bar">
              <span
                className={r === opp.tightest_role ? "is-tight" : ""}
                style={{ width: `${Math.max(2, opp.roles[r].remaining_pool_pct)}%` }}
              />
            </span>
            <b className="mono" data-testid={`plan-${name}-opp-${r}`}>{opp.roles[r].remaining_pool_pct.toFixed(1)}%</b>
          </div>
        ))}
      </div>
      <div className="plan__foot mono">
        <span>
          Our pool open: <b>{avg(ours).toFixed(1)}%</b> avg
        </span>
        <span>
          Locks carried into G{g.game_number + 1}: <b className="t-amber">{carried}</b>
        </span>
      </div>
      {opp.tightest_remaining_pct < 50 && (
        <div className="low-sample">
          <Alert size={14} /> {ROLE_LABEL[opp.tightest_role]} has under half of its comfort pool left
        </div>
      )}
    </section>
  );
}
