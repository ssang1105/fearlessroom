import { useEffect, useState } from "react";
import { api } from "../api";
import type { AcceptanceRow, Bench } from "../types";
import { Check, Gauge } from "./Icons";

type Slots = Record<string, Record<string, number>>;

const SYSTEMS: { key: string; label: string; tone: string }[] = [
  { key: "baseline_global_pick_rate", label: "B0 global pick rate", tone: "base" },
  { key: "baseline_single_game_team", label: "B1 single-game team", tone: "base" },
  { key: "ablation_global_pick_rate_fearless_filtered", label: "B0 + Fearless filter (ablation)", tone: "abl" },
  { key: "fearlessroom_engine", label: "FearlessRoom engine", tone: "eng" },
];

/** Renders bench/results.json verbatim: every number carries a data-bench path the UI verifier checks 1:1. */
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
  if (error)
    return (
      <section className="panel bench-error" role="alert" data-testid="bench-error">
        <b>Bench results could not be loaded</b>
        <span className="mono muted small">{error}</span>
        <span className="muted small">Run make bench to rebuild bench/results.json, then retry.</span>
        <button className="btn btn--sm" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </button>
      </section>
    );
  if (!bench) return <div className="skeleton bench-skel" />;
  const h = bench.headline;
  const slots = bench.walk_forward_all_g3_plus.slots;
  const accept = Object.entries(bench.acceptance).filter((e): e is [string, AcceptanceRow] => typeof e[1] === "object");
  const V = ({ path, value }: { path: string; value: unknown }) => (
    <b className="mono" data-bench={path}>
      {String(value)}
    </b>
  );
  return (
    <div className="bench" data-testid="bench-view">
      <header className="bench__head">
        <Gauge size={20} className="t-blue" />
        <h1>Bench Proof · walk-forward backtest on {bench.corpus.total_valid_games} real pro games</h1>
        <span className={`tag ${bench.acceptance.all_passed ? "tag--emerald" : "tag--red"}`} data-bench="acceptance.all_passed">
          {String(bench.acceptance.all_passed)}
        </span>
        <span className="muted mono small">Source: bench/results.json, rebuilt by make bench</span>
      </header>

      <div className="bench__grid">
        <section className="panel bench-card">
          <span className="micro muted">TOP-5 RECALL · GAMES 3-5 · {h.walk_forward_g3_plus_games} GAMES</span>
          {(["top5_pick_recall_g3_plus", "top5_ban_recall_g3_plus"] as const).map((metric) => (
            <div key={metric} className="bars">
              <span className="micro">{metric.includes("pick") ? "PICKS" : "BANS"}</span>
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
          <p className="muted small">
            Baselines B0 and B1 ignore Fearless locks; the ablation row adds that filter so the gap above it is
            what the engine adds beyond legality.
          </p>
        </section>

        <section className="panel bench-card bench-kpis">
          <div className="kpi">
            <span className="micro muted">G3+ PICK GAIN VS B0</span>
            <span className="kpi__v t-emerald">
              +<V path="headline.g3_plus_recall5_gain_pp_vs_b0" value={h.g3_plus_recall5_gain_pp_vs_b0} />
              <small>pp</small>
            </span>
          </div>
          <div className="kpi">
            <span className="micro muted">G3+ PICK GAIN VS B1</span>
            <span className="kpi__v t-emerald">
              +<V path="headline.g3_plus_recall5_gain_pp_vs_b1" value={h.g3_plus_recall5_gain_pp_vs_b1} />
              <small>pp</small>
            </span>
          </div>
          <div className="kpi">
            <span className="micro muted">2026 HOLDOUT · <V path="headline.holdout_2026_g3_plus_games" value={h.holdout_2026_g3_plus_games} /> G3+ GAMES</span>
            <span className="kpi__v">
              +<V path="headline.holdout_2026_g3_plus_recall5_gain_pp_vs_b0" value={h.holdout_2026_g3_plus_recall5_gain_pp_vs_b0} />
              <small>pp vs B0 · </small>+
              <V path="headline.holdout_2026_g3_plus_recall5_gain_pp_vs_b1" value={h.holdout_2026_g3_plus_recall5_gain_pp_vs_b1} />
              <small>pp vs B1</small>
            </span>
          </div>
          <div className="kpi">
            <span className="micro muted">CALIBRATION · BRIER (LOWER IS BETTER)</span>
            <span className="kpi__v">
              <V path="headline.win_prob_brier.fearlessroom_engine" value={h.win_prob_brier.fearlessroom_engine} />
              <small> engine · </small>
              <V path="headline.win_prob_brier.b2_side_baseline" value={h.win_prob_brier.b2_side_baseline} />
              <small> side only · </small>
              <V path="headline.win_prob_brier.baseline_single_game_team" value={h.win_prob_brier.baseline_single_game_team} />
              <small> team form</small>
            </span>
          </div>
          <div className="kpi">
            <span className="micro muted">EXPECTED CALIBRATION ERROR</span>
            <span className="kpi__v">
              <V path="headline.win_prob_ece" value={h.win_prob_ece} />
            </span>
          </div>
        </section>

        <section className="panel bench-card bench-accept">
          <span className="micro muted">ACCEPTANCE GATES</span>
          <table className="mono accept">
            <tbody>
              {accept.map(([k, row]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>
                    <V path={`acceptance.${k}.value`} value={row.value} />
                  </td>
                  <td className="muted">{row.threshold}</td>
                  <td>
                    <span className={`badge ${row.passed ? "badge--emerald" : "badge--red"}`}>
                      {row.passed && <Check size={11} />} {row.passed ? "PASS" : "FAIL"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel bench-card bench-corpus">
          <span className="micro muted">CORPUS (GRID, OFFICIAL HACKATHON FEED)</span>
          <dl className="mono">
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
