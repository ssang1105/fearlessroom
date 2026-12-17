import { useState } from "react";
import type { ViewProps } from "../App";
import { champStatus, ci, current, eraLabel, gold, initials, lockedIn, pct, ROLE_LABEL, ROLE_LANE_NAME, signed, worstCliff } from "../domain";
import { shortName } from "../names";
import { ROLES } from "../types";
import { Close, Printer, Share, Shield } from "./Icons";
import { Minimap } from "./Minimap";

/**
 * 390x844 Mobile 1-Page Match Prep Brief (Stitch v4).
 * Single clean vertical scroll: sticky opaque 56px header, 1-line roster,
 * Hero card with finding + #1 ban above y=420, Other bans, Opponent pool by role,
 * 14m macro card with dynamic 96px minimap, and fixed bottom thumb-zone CTA + disclaimer.
 */
export function MobilePrep({ room, onBrief, onCopy, copied }: ViewProps) {
  const [splitSheet, setSplitSheet] = useState(false);
  const { snap, state, meta, scout, rec, eras, actions } = room;
  if (!snap || !state || !meta) return null;

  const g = current(state);
  const ourName = (state.team_a.id === snap.team ? state.team_a : state.team_b).name;
  const oppName = (state.team_a.id === snap.opp ? state.team_a : state.team_b).name;
  const activeEra = snap.era ?? eras[eras.length - 1]?.series_pool_stress_matrix.era_id;
  const ourEra = eras.find((e) => e.series_pool_stress_matrix.era_id === activeEra);
  const eraText = ourEra ? eraLabel(ourEra.series_pool_stress_matrix) : "Latest";

  const opp = scout?.opp.series_pool_stress_matrix;
  const oppMacro = scout?.oppMacro.macro_receipt;
  const worst = opp ? worstCliff(opp) : null;
  const heroRole = worst ?? "TOP";
  const heroCell = opp ? opp.matrix[heroRole] : null;
  const heroLate = heroCell?.pool_cliff.g3_g5.lane_gd15;
  const heroCliffDelta = heroCell?.pool_cliff.cliff_lane_gd15;
  const hasCliff = worst != null && heroCliffDelta != null && heroCliffDelta < 0;

  const locks = lockedIn(state);
  const recs = rec?.recommendations ?? [];
  const topRec = recs[0] ?? null;
  const otherRecs = recs.slice(1, 5);
  const recVerb = rec?.kind === "pick" ? "Pick" : "Ban";
  const recKindWord = rec?.kind === "pick" ? "pick" : "ban";
  const oppTag = shortName(oppName);

  const js = oppMacro?.jungle_path_1m_4m.start_side;
  const starts = js ? js.topside + js.botside : 0;
  const nw = oppMacro?.networth_diff_15;

  // Compute common G3-5 n for role pool footnote
  const roleNs = opp ? [...new Set(ROLES.map((r) => opp.matrix[r].pool_cliff.g3_g5.lane_gd15.n))] : [];
  const roleNText = roleNs.length === 1 ? `n=${roleNs[0]} each` : opp ? `n=${opp.games} games` : "";

  return (
    <div className="mobile" data-testid="mobile-prep">
      {/* 1. Sticky Opaque Header (56px) */}
      <header className="m-head">
        <div className="m-head__left">
          <div className="m-head__logo" aria-hidden="true">
            <Shield size={18} />
          </div>
          <button
            type="button"
            className="m-head__meta-btn"
            data-testid="m-split-trigger"
            onClick={() => setSplitSheet(true)}
            aria-label={`Change roster split, currently ${eraText}`}
          >
            <span className="m-head__title">
              {ourName} vs {oppName} · G{g.game_number} Live
            </span>
            <span className="m-head__sub tabular">
              Bo{state.best_of} · score {state.score[snap.team]}-{state.score[snap.opp]} · {eraText}
            </span>
          </button>
        </div>

        <button
          type="button"
          className="m-share-btn"
          aria-label="Copy brief link"
          data-testid="m-share"
          onClick={onCopy}
        >
          <Share size={20} />
        </button>
      </header>

      {copied && <div className="m-toast">Brief link copied to clipboard</div>}

      {/* 2. 1-line Roster */}
      <div className="m-roster" data-testid="m-roster">
        {ourName}
        {ourEra ? ` · ${ourEra.series_pool_stress_matrix.lineup.map((p) => p.name.trim()).join(" · ")}` : ""}
      </div>

      {/* 3. Main Vertical Content */}
      <main className="m-body">
        {/* Hero Card (ends above y=420) */}
        {opp && heroCell && heroLate && (
          <section className="m-hero" data-testid="m-hero">
            <div className="m-hero__eyebrow">
              <span>Prep brief · {oppName} scouting, {opp.games} games</span>
              {hasCliff && <span className="pill-amber">Pool cliff</span>}
            </div>

            <h1 className="m-hero__headline">
              {oppName} {ROLE_LANE_NAME[heroRole]} {hasCliff ? "fades late" : "pool watch"}
            </h1>

            <div className="m-hero__stat-row">
              <span className="m-hero__big tabular">{gold(heroLate.mean)}</span>
              <span className="m-hero__stat-lbl">{heroCell.name.trim()} G3-5 GD@15</span>
            </div>

            <p className="m-hero__ci tabular" data-testid="m-cliff-text">
              95% CI {ci(heroLate.ci95)} · n={heroLate.n}
              {heroCliffDelta != null ? ` · cliff ${gold(heroCliffDelta)} vs G1-2` : ""}
            </p>

            {topRec && (
              <div className="m-hero__action" data-testid="m-rec" data-champion={topRec.champion}>
                <div className="m-hero__action-left">
                  <div className="m-ini-tile" aria-hidden="true">
                    {initials(topRec.champion)}
                  </div>
                  <div className="m-hero__action-copy">
                    <span className="m-hero__action-kicker">#1 {recKindWord} · model share</span>
                    <strong className="m-hero__action-name">
                      {recVerb} {topRec.champion}
                    </strong>
                    <span className="m-hero__action-meta tabular">
                      {topRec.evidence.player} {ROLE_LABEL[topRec.evidence.player_role]} · n={topRec.evidence.player_games_n}
                    </span>
                  </div>
                </div>
                <div className="m-delta">
                  <strong className="m-delta__val tabular" data-testid="m-top-share">
                    {(topRec.model_share * 100).toFixed(1)}%
                  </strong>
                  {topRec.pinch && (
                    <span className="m-delta__lbl tabular">
                      -{topRec.pinch.opp_pool_loss_pp.toFixed(1)}%p · {oppTag} {ROLE_LABEL[topRec.pinch.opp_role_hit]}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 4. Other bans / picks */}
        {otherRecs.length > 0 && (
          <section className="m-section" aria-label={`Other ${recKindWord}s`}>
            <div className="m-section__head">
              <h2 className="m-section__title">Other {recKindWord}s</h2>
              <span className="m-section__meta" data-testid="m-sort-basis">
                Ranked by model share
              </span>
            </div>
            <div className="m-card-list">
              {otherRecs.map((r) => {
                const low = r.evidence.low_sample_warning || r.evidence.player_games_n < 5;
                return (
                  <div key={r.champion} className="m-list-row" data-testid="m-other-rec" data-champion={r.champion}>
                    <div className="m-list-row__left">
                      <div className="m-ini-tile" aria-hidden="true">
                        {initials(r.champion)}
                      </div>
                      <div className="m-list-row__copy">
                        <div className="m-list-row__title-wrap">
                          <span className="m-list-row__name">{r.champion}</span>
                          {low && <span className="pill-amber">Low sample n&lt;5</span>}
                        </div>
                        <span className="m-list-row__sub tabular">
                          {r.evidence.player} {ROLE_LABEL[r.evidence.player_role]} · n={r.evidence.player_games_n}
                        </span>
                      </div>
                    </div>
                    <div className="m-delta">
                      <strong className={`m-delta__val tabular ${low ? "t-secondary" : ""}`} data-testid="m-other-share">
                        {(r.model_share * 100).toFixed(1)}%
                      </strong>
                      {r.pinch && (
                        <span className="m-delta__lbl tabular">
                          -{r.pinch.opp_pool_loss_pp.toFixed(1)}%p · {oppTag} {ROLE_LABEL[r.pinch.opp_role_hit]}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 5. Opponent pool by role */}
        {opp && (
          <section className="m-section" aria-label={`${oppName} pool by role`}>
            <h2 className="m-section__title">{oppName} pool by role</h2>
            <div className="m-card-list m-role-list" data-testid="m-pool-roles">
              {ROLES.map((role) => {
                const cell = opp.matrix[role];
                const total = cell.top_champions.length || 1;
                const open = cell.top_champions.filter((c) => champStatus(state, c.champion, locks).kind === "open").length;
                const isCliff = role === worst;
                const gd = cell.pool_cliff.g3_g5.lane_gd15.mean;
                return (
                  <div key={role} className={`m-role-row ${isCliff ? "m-role-row--cliff" : ""}`}>
                    <div className="m-role-row__who">
                      <span className={`role-tag ${isCliff ? "t-amber" : ""}`}>{ROLE_LABEL[role]}</span>
                      <span className="m-role-row__name">{cell.name.trim()}</span>
                    </div>
                    <div className="m-role-row__meter">
                      <div className="m-role-row__track">
                        <div
                          className={`m-role-row__fill ${isCliff ? "m-role-row__fill--amber" : ""}`}
                          style={{ width: `${Math.round((open / total) * 100)}%` }}
                        />
                      </div>
                      <span className={`m-role-row__frac tabular ${isCliff ? "t-amber" : ""}`}>
                        {open}/{cell.top_champions.length}
                      </span>
                    </div>
                    <span className={`m-role-row__gd tabular ${isCliff ? "t-amber" : (gd ?? 0) >= 0 ? "t-primary" : "t-secondary"}`}>
                      {signed(gd)}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="m-section__caption tabular">G3-5 GD@15 · {roleNText}</p>
          </section>
        )}

        {/* 6. 14m macro */}
        {oppMacro && nw && (
          <section className="m-section" aria-label="14m macro">
            <h2 className="m-section__title">14m macro</h2>
            <div className="m-macro-card" data-testid="m-macro-card">
              <div className="m-macro-card__map">
                <Minimap macro={oppMacro} variant="compact" size={96} />
              </div>
              <div className="m-macro-card__copy">
                <span className="m-macro-card__lbl">Topside start</span>
                <span className="m-macro-card__big tabular" data-testid="m-topside-pct">
                  {starts ? pct(js!.topside / starts) : "n/a"}
                </span>
                <p className="m-macro-card__meta tabular">n={starts} first clears</p>
                <p className="m-macro-card__sub tabular">netWorth@15 {gold(nw.mean)}</p>
                <p className="m-macro-card__sub tabular">95% CI {ci(nw.ci95)}</p>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* 7. Fixed bottom thumb-zone CTA + disclaimer */}
      <footer className="m-bottom">
        <button
          type="button"
          className="btn-primary m-bottom__cta"
          data-testid="m-open-brief"
          onClick={onBrief}
        >
          <Printer size={18} />
          <span>Print 1-Page Prep Brief</span>
        </button>
        <p className="m-disclaimer" data-testid="m-disclaimer">
          Data: GRID · Not endorsed by Riot Games, Cloud9, or JetBrains
        </p>
      </footer>

      {/* Split toggle bottom sheet */}
      {splitSheet && (
        <div className="overlay overlay--bottom" onClick={() => setSplitSheet(false)}>
          <div className="m-sheet" role="dialog" aria-label="Select roster split" onClick={(e) => e.stopPropagation()}>
            <header className="m-sheet__head">
              <h2>Select split</h2>
              <button type="button" className="icon-btn icon-btn--lg" aria-label="Close split selector" onClick={() => setSplitSheet(false)}>
                <Close size={18} />
              </button>
            </header>
            <div className="m-sheet__opts">
              {[...eras].reverse().map((e) => {
                const m = e.series_pool_stress_matrix;
                const active = m.era_id === activeEra;
                return (
                  <button
                    key={m.era_id}
                    type="button"
                    data-testid={`m-era-${m.era_id}`}
                    className={`m-sheet__opt ${active ? "on" : ""}`}
                    onClick={() => {
                      actions.setEra(m.era_id);
                      setSplitSheet(false);
                    }}
                  >
                    <span>{eraLabel(m)}</span>
                    <span className="m-sheet__roster">{m.lineup.map((p) => p.name.trim()).join(" · ")}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
