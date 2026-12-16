import { useState } from "react";
import { BoardControls, RuleBannerView, type ViewProps } from "../App";
import { champStatus, cliffSummary, current, eraLabel, lockedIn, ROLE_LABEL, signed, teamOnSide, worstCliff } from "../domain";
import { shortName } from "../names";
import type { Role } from "../types";
import { ROLES } from "../types";
import { counterQueue } from "./CounterQueue";
import { Crest } from "./Crest";
import { Footer } from "./Footer";
import { Alert, Branch, Printer, Share, Shield } from "./Icons";
import { LockRibbon } from "./LockRibbon";
import { MacroDrawer } from "./MacroDrawer";
import { StressMatrix } from "./StressMatrix";

type Tab = "stress" | "plans" | "pinch" | "macro";
const TABS: { id: Tab; label: string }[] = [
  { id: "stress", label: "Stress" },
  { id: "plans", label: "Plan A/B" },
  { id: "pinch", label: "Pinch" },
  { id: "macro", label: "14m Macro" },
];

/** 390px stage-side prep sheet: same live session, stacked for a phone between games. */
export function MobilePrep({ room, self, setSelf, onReceipt, onBrief, onCopy, copied }: ViewProps) {
  const [tab, setTab] = useState<Tab>("pinch");
  const { snap, state, meta, scout, rec, compare, eras, actions, busy, banner } = room;
  if (!snap || !state || !meta) return null;
  const g = current(state);
  const ourName = (state.team_a.id === snap.team ? state.team_a : state.team_b).name;
  const oppName = (state.team_a.id === snap.opp ? state.team_a : state.team_b).name;
  const activeEra = snap.era ?? eras[eras.length - 1]?.series_pool_stress_matrix.era_id;
  const ourEra = eras.find((e) => e.series_pool_stress_matrix.era_id === activeEra);
  const opp = scout?.opp.series_pool_stress_matrix;
  const worst = opp ? worstCliff(opp) : null;
  const locks = lockedIn(state);

  return (
    <div className="mobile" data-testid="mobile-prep">
      <header className="m-head">
        <span className="brand__mark">
          <Shield size={18} />
        </span>
        <div className="m-head__title">
          <b>
            {shortName(ourName)} vs {oppName} · G{g.game_number} LIVE
          </b>
          <span className="mono muted small">
            Bo{state.best_of} · score {state.score[snap.team]}-{state.score[snap.opp]}
          </span>
        </div>
        <button
          className={`m-plan ${snap.branch === "B" ? "m-plan--b" : ""}`}
          onClick={() => (compare.B ? actions.setBranch(snap.branch === "A" ? "B" : "A") : setTab("plans"))}
        >
          <span className="dot" /> Plan {snap.branch}
        </button>
        <button className="icon-btn icon-btn--lg" aria-label="Copy snapshot URL" data-testid="m-share" onClick={onCopy}>
          <Share />
        </button>
      </header>
      <div className="seg m-eras" role="tablist" aria-label="Roster era">
        {[...eras].reverse().map((e) => {
          const id = e.series_pool_stress_matrix.era_id;
          return (
            <button key={id} role="tab" data-testid={`m-era-${id}`} className={id === activeEra ? "on" : ""} onClick={() => actions.setEra(id)}>
              {eraLabel(e.series_pool_stress_matrix)}
            </button>
          );
        })}
      </div>
      <div className="m-roster" data-testid="m-roster">
        {ourEra?.series_pool_stress_matrix.lineup.map((p) => p.name.trim()).join(" · ")}
      </div>
      {copied && <div className="m-toast">Snapshot URL copied</div>}

      <LockRibbon state={state} roles={meta.champion_roles} onTry={actions.apply} />

      <main className="m-body">
        {opp && (
          <section className="panel m-hero" data-testid="m-hero">
            <header className="m-hero__head">
              <span className="micro">SERIES POOL STRESS · {shortName(oppName)}</span>
              <span className="mono muted small">{state.fearless_locked.length} locked</span>
            </header>
            <div className="m-hero__roles">
              {ROLES.map((r) => {
                const open = opp.matrix[r].top_champions.filter((c) => champStatus(state, c.champion, locks).kind === "open").length;
                return (
                  <div key={r} className={`m-role ${r === worst ? "m-role--cliff" : ""}`}>
                    <span className="micro">{ROLE_LABEL[r]}</span>
                    <b className="mono">{open}</b>
                  </div>
                );
              })}
            </div>
            {worst && (
              <div className="m-cliff">
                <Alert size={16} />
                <div>
                  <b className="mono">
                    {shortName(oppName)} {ROLE_LABEL[worst]} Pool Cliff · lane GD@15
                  </b>
                  <span className="mono small t-amber" data-testid="m-cliff-text">
                    {cliffSummary(opp.matrix[worst].pool_cliff)}
                  </span>
                </div>
              </div>
            )}
          </section>
        )}

        {banner && <RuleBannerView banner={banner} onClose={actions.dismissBanner} />}

        <nav className="m-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" data-testid={`m-tab-${t.id}`} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>

        {tab === "stress" && scout && (
          <StressMatrix
            matrix={(self ? scout.ours : scout.opp).series_pool_stress_matrix}
            state={state}
            teamName={self ? ourName : oppName}
            squeeze={rec?.pool_squeeze[self ? snap.team : snap.opp]}
            self={self}
            oppName={shortName(oppName)}
            ourName={shortName(ourName)}
            onToggle={setSelf}
          />
        )}

        {tab === "plans" && (
          <section className="panel m-plans" data-testid="m-plans">
            {!compare.B ? (
              <>
                <p className="muted">Fork the live board into Plan B, try a Pinch-Pick there, then compare.</p>
                <button className="btn btn--primary btn--block" disabled={busy} onClick={actions.forkPlanB}>
                  <Branch size={16} /> Create Plan B from this board
                </button>
              </>
            ) : (
              <table className="mono m-plan-table">
                <thead>
                  <tr>
                    <th>{shortName(oppName)} pool open</th>
                    <th>Plan A</th>
                    <th>Plan B</th>
                    <th>B - A</th>
                  </tr>
                </thead>
                <tbody>
                  {ROLES.map((r: Role) => {
                    const a = compare.A!.pool_squeeze[snap.opp].roles[r].remaining_pool_pct;
                    const b = compare.B!.pool_squeeze[snap.opp].roles[r].remaining_pool_pct;
                    return (
                      <tr key={r}>
                        <td>{ROLE_LABEL[r]}</td>
                        <td>{a.toFixed(1)}%</td>
                        <td>{b.toFixed(1)}%</td>
                        <td className={b < a ? "t-emerald" : b > a ? "t-red" : "muted"}>{signed(b - a, 1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <BoardControls room={room} />
          </section>
        )}

        {tab === "pinch" && (
          <>
            <section className="panel m-draft" data-testid="m-draft">
              {(["blue", "red"] as const).map((side) => (
                <div key={side} className="m-draft__side">
                  <span className={`micro t-${side}`}>{shortName(teamOnSide(state, g, side).name)}</span>
                  <div className="m-draft__chips">
                    {g.actions
                      .filter((a) => a.side === side)
                      .map((a) => (
                        <Crest key={a.step} champion={a.champion} size={24} side={side} banned={a.kind === "ban"} />
                      ))}
                    {state.next_slot?.side === side && <span className="m-next mono">{state.next_slot.kind.toUpperCase()}</span>}
                  </div>
                </div>
              ))}
            </section>
            <h2 className="m-h2">
              G{g.game_number} Priority Actions{rec ? ` · step ${rec.step}` : ""}
            </h2>
            {rec?.recommendations.map((r) => {
              const p = r.pinch;
              const acting = teamOnSide(state, g, rec.acting_side).name;
              const tag = rec.kind === "ban" ? "DENY BAN" : p && p.asymmetric_attrition_pp > 0 ? "PINCH-PICK" : "FLEX PICK";
              return (
                <article key={r.champion} className="panel m-card" data-testid="m-rec">
                  <div className="m-card__top">
                    <Crest champion={r.champion} size={40} role={meta.champion_roles[r.champion]} side={rec.acting_side} />
                    <div>
                      <div className="m-card__title">
                        <b>{r.champion}</b>
                        <span className={`badge ${rec.kind === "ban" ? "badge--red" : tag === "PINCH-PICK" ? "badge--emerald" : "badge--blue"}`}>{tag}</span>
                        {r.evidence.low_sample_warning && <span className="badge badge--amber">Low Sample (n&lt;5)</span>}
                      </div>
                      {p && (
                        <span className="mono small">
                          -{p.opp_pool_loss_pp.toFixed(1)}%p {shortName(oppName === acting ? ourName : oppName)} {ROLE_LABEL[p.opp_role_hit]} ·{" "}
                          {p.our_pool_loss_pp.toFixed(1)}%p {shortName(acting)} Burn · n={r.evidence.player_games_n}
                        </span>
                      )}
                    </div>
                  </div>
                  <button className="btn btn--primary btn--block" disabled={busy} onClick={() => actions.apply(r.champion)}>
                    {rec.kind === "ban" ? "Ban" : "Pick"} {r.champion} for {shortName(acting)}
                  </button>
                </article>
              );
            })}
            {scout && (
              <section className="panel m-queue">
                <span className="micro">
                  {shortName(oppName)} REMAINING COMFORT · DENY QUEUE
                </span>
                {counterQueue(scout.opp.series_pool_stress_matrix, scout.ours.series_pool_stress_matrix, state).map((q) => (
                  <div key={q.champion} className="m-queue__row mono">
                    <b>{q.champion}</b>
                    <span className="muted">
                      {q.action} · {q.player} n={q.n}
                    </span>
                  </div>
                ))}
              </section>
            )}
            <BoardControls room={room} />
          </>
        )}

        {tab === "macro" && scout && (
          <MacroDrawer
            teamName={self ? ourName : oppName}
            macro={(self ? scout.oursMacro : scout.oppMacro).macro_receipt}
            matrix={(self ? scout.ours : scout.opp).series_pool_stress_matrix}
            queue={counterQueue(scout.opp.series_pool_stress_matrix, scout.ours.series_pool_stress_matrix, state)}
            gameNumber={g.game_number}
            queueKind={state.next_slot?.kind ?? null}
            busy={busy}
            onReceipt={onReceipt}
            onQueue={actions.apply}
          />
        )}
        <Footer meta={meta} />
      </main>

      <div className="m-bottom">
        <button className="btn btn--primary btn--block btn--xl" data-testid="m-open-brief" onClick={onBrief}>
          <Printer size={18} /> 1-Page Match Prep Brief (Print / Link)
        </button>
        <p className="m-disclaimer" data-testid="m-disclaimer">
          Data: GRID · Not endorsed by Riot Games, Cloud9, or JetBrains
        </p>
      </div>
    </div>
  );
}
