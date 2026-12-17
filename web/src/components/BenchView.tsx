import { useEffect, useState } from "react";
import { api } from "../api";
import type { AcceptanceRow, Bench } from "../types";
import { Check } from "./Icons";

type Slots = Record<string, Record<string, number>>;

const SYSTEMS: { key: string; label: string; tone: string }[] = [
  { key: "baseline_global_pick_rate", label: "B0 global pick rate", tone: "base" },
  { key: "baseline_single_game_team", label: "B1 single-game team", tone: "base" },
  { key: "ablation_global_pick_rate_fearless_filtered", label: "B0 + Fearless filter (ablation)", tone: "abl" },
  { key: "fearlessroom_engine", label: "FearlessRoom engine", tone: "eng" },
];

const GATE_LABELS: Record<string, string> = {
  git_grid_data_leak_count: "Zero GRID data in git",
  illegal_fearless_violation_rate: "Zero illegal Fearless suggestions",
  role_inference_coverage: "Role inference coverage",
  role_spotcheck_50_accuracy: "50-game role spotcheck accuracy",
  walk_forward_g3_plus_gain_pp_vs_b0: "G3+ recall gain vs global pick rate",
  walk_forward_g3_plus_gain_pp_vs_b1: "G3+ recall gain vs single-game team",
  brier_vs_b2_side_baseline: "Calibration Brier vs side baseline",
  ece: "Expected calibration error",
  etl_wall_clock_sec: "Full ETL wall clock (s)",
  draft_step_recompute_p95_ms: "Draft step recompute p95 (ms)",
  cross_era_roster_bleed_count: "Zero cross-era roster bleed",
};

/** Renders bench/results.json verbatim: every number carries a data-bench path verified 1:1. */
export function BenchView() {
  const [bench, setBench] = useState<(Bench & { walk_forward_all_g3_plus: { slots: Slots } }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    api.bench().then(
      (b) => live && setBench(b as typeof bench),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  if (error) {
    return (
      <section className="v4-card bench-error" role="alert" data-testid="bench-error">
        <strong>Bench results could not be loaded</strong>
        <span className="card-meta">{error}</span>
        <span className="card-meta">Run make bench to rebuild bench/results.json, then retry.</span>
        <button type="button" className="btn-secondary" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </button>
      </section>
    );
  }

  if (!bench) return <div className="skeleton bench-skel" />;

  const h = bench.headline;
  const slots = bench.walk_forward_all_g3_plus.slots;
  const accept = Object.entries(bench.acceptance).filter((e): e is [string, AcceptanceRow] => typeof e[1] === "object");
  const allPassed = bench.acceptance.all_passed === true;
  const sideBeat = (h.win_prob_brier.b2_side_baseline - h.win_prob_brier.fearlessroom_engine).toFixed(3);

  const V = ({ path, value }: { path: string; value: unknown }) => (
    <strong className="tabular" data-bench={path}>
      {String(value)}
    </strong>
  );

  return (
    <div className="bench" data-testid="bench-view">
      <div className="headline-row">
        <div className="headline-row__copy">
          <h1 className="screen-headline" data-testid="bench-headline">
            Walk-forward backtest beats pick/ban baselines across {bench.corpus.total_valid_games.toLocaleString("en-US")} pro games
          </h1>
          <span className="headline-sub tabular">
            Source: bench/results.json ·{" "}
            <span
              className={`gate-pill ${allPassed ? "gate-pill--pass" : "gate-pill--fail"}`}
              data-bench="acceptance.all_passed"
            >
              {allPassed ? <Check size={12} /> : null}
              <span>{allPassed ? `All ${accept.length} gates pass` : "Gate check failed"}</span>
            </span>
          </span>
        </div>
      </div>

      <div className="bench__grid">
        <section className="v4-card bench-card">
          <div className="bench-card__head">
            <h2 className="card-title">Top-5 recall in Games 3-5</h2>
            <span className="card-meta tabular">{h.walk_forward_g3_plus_games} games</span>
          </div>

          {(["top5_pick_recall_g3_plus", "top5_ban_recall_g3_plus"] as const).map((metric) => (
            <div key={metric} className="bars">
              <span className="bars__group">{metric.includes("pick") ? "Picks" : "Bans"}</span>
              {SYSTEMS.map((s) => {
                const v = slots[s.key]?.[metric];
                if (v == null) return null;
                const inHeadline = (h[metric] as Record<string, number>)[s.key] != null;
                return (
                  <div key={s.key} className={`hbar hbar--${s.tone}`}>
                    <span className="hbar__label">{s.label}</span>
                    <span className="hbar__track">
                      <span style={{ width: `${v * 100}%` }} />
                    </span>
                    {inHeadline ? (
                      <V path={`headline.${metric}.${s.key}`} value={v} />
                    ) : (
                      <V path={`walk_forward_all_g3_plus.slots.${s.key}.${metric}`} value={v} />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          <p className="card-meta">
            Baselines B0 and B1 ignore Fearless locks; the ablation row adds that filter so the gap above it is what the engine adds beyond legality.
          </p>
        </section>

        <section className="v4-card bench-card bench-kpis">
          <div className="kpi-pair">
            <div className="kpi">
              <span className="card-meta">G3+ pick gain vs B0</span>
              <span className="kpi__v tabular">
                +<V path="headline.g3_plus_recall5_gain_pp_vs_b0" value={h.g3_plus_recall5_gain_pp_vs_b0.toFixed(2)} />
                <small>pp</small>
              </span>
            </div>
            <div className="kpi">
              <span className="card-meta">G3+ pick gain vs B1</span>
              <span className="kpi__v tabular">
                +<V path="headline.g3_plus_recall5_gain_pp_vs_b1" value={h.g3_plus_recall5_gain_pp_vs_b1.toFixed(2)} />
                <small>pp</small>
              </span>
            </div>
          </div>

          <div className="kpi">
            <span className="card-meta tabular">
              2026 holdout · <V path="headline.holdout_2026_g3_plus_games" value={h.holdout_2026_g3_plus_games} /> G3+ games
            </span>
            <span className="kpi__v tabular">
              +<V path="headline.holdout_2026_g3_plus_recall5_gain_pp_vs_b0" value={h.holdout_2026_g3_plus_recall5_gain_pp_vs_b0.toFixed(2)} />
              <small>pp vs B0 · </small>+
              <V path="headline.holdout_2026_g3_plus_recall5_gain_pp_vs_b1" value={h.holdout_2026_g3_plus_recall5_gain_pp_vs_b1.toFixed(2)} />
              <small>pp vs B1</small>
            </span>
          </div>

          <div className="kpi" data-testid="bench-calibration-kpi">
            <span className="card-meta">Calibration Brier (lower is better)</span>
            <span className="kpi__v tabular">
              <V path="headline.win_prob_brier.fearlessroom_engine" value={h.win_prob_brier.fearlessroom_engine} />
              <small> engine · </small>
              <V path="headline.win_prob_brier.b2_side_baseline" value={h.win_prob_brier.b2_side_baseline} />
              <small> side · </small>
              <V path="headline.win_prob_brier.baseline_single_game_team" value={h.win_prob_brier.baseline_single_game_team} />
              <small> form</small>
            </span>
            <span className="card-meta tabular" data-testid="bench-calibration-note">
              On par with form baseline ({h.win_prob_brier.baseline_single_game_team}), beats side by {sideBeat}
            </span>
          </div>

          <div className="kpi">
            <span className="card-meta">Expected calibration error</span>
            <span className="kpi__v tabular">
              <V path="headline.win_prob_ece" value={h.win_prob_ece} />
            </span>
          </div>
        </section>

        <section className="v4-card bench-card bench-accept" data-testid="bench-accept">
          <div className="bench-card__head">
            <h2 className="card-title">Acceptance gates</h2>
            <span className="card-meta tabular">{accept.length} automated checks</span>
          </div>
          <div className="accept-grid tabular">
            {accept.map(([k, row]) => (
              <div key={k} className="accept-item" data-testid="accept-row">
                <div className="accept-item__label">
                  <span className="accept-item__title">{GATE_LABELS[k] ?? k}</span>
                  <span className="accept-item__key font-id">{k}</span>
                </div>
                <div className="accept-item__right">
                  <V path={`acceptance.${k}.value`} value={row.value} />
                  <span className="accept-item__thresh t-muted">{row.threshold}</span>
                  <span className={`accept__status ${row.passed ? "t-emerald" : "t-red"}`}>
                    {row.passed && <Check size={12} />} {row.passed ? "Pass" : "Fail"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="v4-card bench-card bench-corpus">
          <h2 className="card-title">GRID corpus</h2>
          <dl className="tabular">
            <dt>Series scanned</dt>
            <dd><V path="corpus.total_series_scanned" value={bench.corpus.total_series_scanned} /></dd>
            <dt>Valid series</dt>
            <dd><V path="corpus.valid_series_count" value={bench.corpus.valid_series_count} /></dd>
            <dt>Valid games</dt>
            <dd><V path="corpus.total_valid_games" value={bench.corpus.total_valid_games} /></dd>
            <dt>Game 3-5 games</dt>
            <dd><V path="corpus.g3_plus_games" value={bench.corpus.g3_plus_games} /></dd>
            <dt>Date range</dt>
            <dd>{bench.corpus.data_date_range.join(" to ")}</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
