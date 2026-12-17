import { useEffect, useState } from "react";
import { initials, ROLE_LABEL, ROLE_LANE_NAME, signed } from "../domain";
import { shortName } from "../names";
import type { RecommendResponse, Role } from "../types";
import type { QueueRow } from "./CounterQueue";

interface Props {
  rec: RecommendResponse | null;
  actingName: string;
  oppName: string;
  queue: QueueRow[];
  queueKind: "ban" | "pick" | null;
  roles: Record<string, Role>;
  busy: boolean;
  onApply: (champion: string) => void;
  onOpenPicker: () => void;
}

type DockTab = "ranked" | "deny";

/**
 * Unified Recommendation Dock (replaces separate PinchRail + CounterQueue).
 * Shows one focused recommendation + single solid Broadcast White primary CTA on the left,
 * and ranked alternatives (ranks 2-5) or Deny comfort rows on the right.
 */
export function PinchRail({ rec, actingName, oppName, queue, queueKind, busy, onApply, onOpenPicker }: Props) {
  const [tab, setTab] = useState<DockTab>("ranked");
  const [selectedChamp, setSelectedChamp] = useState<string | null>(null);

  // Reset selection to rank #1 whenever the draft step or recommendations change.
  const topKey = rec ? `${rec.game_number}-${rec.step}-${rec.recommendations[0]?.champion ?? ""}` : "empty";
  useEffect(() => {
    setSelectedChamp(null);
  }, [topKey]);

  if (!rec || rec.recommendations.length === 0) {
    return (
      <section className="dock dock--empty" data-testid="pinch-rail" aria-label="Recommended action dock">
        <div className="dock__empty-copy">
          <h2 className="dock__headline">
            {!rec ? "Draft complete" : `No safe ${rec.kind} left for this step`}
          </h2>
          <p className="dock__sub">
            {!rec
              ? "Record the game result in the board controls below to open the next game."
              : "Open the full champion pool to choose another champion manually."}
          </p>
        </div>
        {rec && (
          <button className="btn-secondary" type="button" data-testid="open-picker" onClick={onOpenPicker}>
            Pick another champion
          </button>
        )}
      </section>
    );
  }

  const recs = rec.recommendations;
  const focusedRec =
    tab === "ranked"
      ? recs.find((r) => r.champion === selectedChamp) ?? recs[0]
      : null;
  const focusedQueue =
    tab === "deny"
      ? queue.find((q) => q.champion === selectedChamp) ?? queue[0] ?? null
      : null;

  const isBan = rec.kind === "ban";
  const verb = isBan ? "Ban" : "Pick";

  // Build hero display values from whichever item is focused (Ranked recommendation or Deny comfort row)
  const heroChamp = focusedRec ? focusedRec.champion : focusedQueue?.champion ?? recs[0].champion;
  const heroAction = focusedRec ? verb : focusedQueue?.action === "DENY BAN" ? "Ban" : "Pick";
  const heroFits = focusedRec
    ? true
    : focusedQueue
      ? (focusedQueue.action === "DENY BAN" && queueKind === "ban") ||
        (focusedQueue.action === "FLEX PICK" && queueKind === "pick")
      : false;

  const pinch = focusedRec?.pinch;
  const ev = focusedRec?.evidence;
  const targetTeamTag = shortName(oppName);
  const heroMetric = focusedRec
    ? `${(focusedRec.model_share * 100).toFixed(1)}%`
    : focusedQueue
      ? `${signed(focusedQueue.gd15)}g`
      : "";
  const heroMetricLabel = focusedRec && pinch
    ? `Model share · -${pinch.opp_pool_loss_pp.toFixed(1)}%p ${targetTeamTag} ${ROLE_LABEL[pinch.opp_role_hit]}`
    : focusedRec
      ? "Model share"
      : focusedQueue
        ? `G3-5 GD@15`
        : "";

  const heroLine1 = focusedRec && pinch && ev
    ? isBan
      ? `Cuts ${ev.player}'s ${ROLE_LANE_NAME[pinch.opp_role_hit]} pool by ${pinch.opp_pool_loss_pp.toFixed(1)}%p`
      : `Cuts ${oppName}'s ${ROLE_LANE_NAME[pinch.opp_role_hit]} pool by ${pinch.opp_pool_loss_pp.toFixed(1)}%p`
    : focusedQueue
      ? `${focusedQueue.player} ${ROLE_LABEL[focusedQueue.role]} · ${focusedQueue.n} games on ${focusedQueue.champion}`
      : "";
  const heroLine2 = focusedRec && pinch && ev
    ? isBan
      ? `Costs ${actingName} ${pinch.our_pool_loss_pp.toFixed(1)}%p of its own pool · n=${ev.player_games_n}`
      : `${ev.player} ${ROLE_LABEL[ev.player_role]} · burns ${pinch.our_pool_loss_pp.toFixed(1)}%p of ${actingName} pool · n=${ev.player_games_n}`
    : focusedQueue
      ? `G3-5 GD@15 ${signed(focusedQueue.gd15)}g · n=${focusedQueue.gdN}`
      : "";
  const heroLowSample = focusedRec ? !!focusedRec.evidence.low_sample_warning : (focusedQueue?.n ?? 5) < 5;

  // Ranked rows 2..5 (or all non-focused rows in original rank order)
  const rankedRows = recs.filter((r) => r.champion !== (focusedRec?.champion ?? recs[0].champion));

  return (
    <section className="dock" data-testid="pinch-rail" aria-label="Recommended action dock">
      {/* Left: Focused recommendation + single Broadcast White CTA */}
      <div
        className="dock__hero"
        data-testid="pinch-candidate"
        data-champion={heroChamp}
        data-rank={focusedRec?.rank ?? 1}
      >
        <div className="dock__tile" aria-hidden="true">
          <span className="dock__tile-ini">{initials(heroChamp)}</span>
          <span className="dock__tile-kind">{heroAction}</span>
        </div>

        <div className="dock__copy">
          <div className="dock__title-row">
            <h2 className="dock__headline" data-testid="dock-headline">
              {heroAction} {heroChamp} now
            </h2>
            {heroLowSample && <span className="pill-amber">Low sample n&lt;5</span>}
          </div>
          <p className="dock__sub tabular">
            {heroLine1}
            <br />
            {heroLine2}
          </p>
        </div>

        <div className="dock__action">
          <div className="dock__metric-block">
            <div className="dock__metric tabular" data-testid="dock-metric">
              {heroMetric}
            </div>
            <div className="dock__metric-lbl">{heroMetricLabel}</div>
          </div>
          <button
            className="btn-primary dock__cta"
            type="button"
            data-testid="dock-primary-btn"
            disabled={busy || !heroFits}
            onClick={() => onApply(heroChamp)}
            title={heroFits ? `${heroAction} ${heroChamp} on step ${rec.step}` : `Available on ${heroAction.toLowerCase()} turn`}
          >
            {heroAction} {heroChamp}
          </button>
        </div>
      </div>

      {/* Right: Ranked alternatives / Deny comfort + Pick another champion */}
      <div className="dock__list-wrap">
        <div className="dock__list-head">
          <div className="dock__subtabs" role="tablist" aria-label="Recommendation list">
            <button
              type="button"
              role="tab"
              className={tab === "ranked" ? "on" : ""}
              aria-selected={tab === "ranked"}
              data-testid="dock-tab-ranked"
              onClick={() => {
                setTab("ranked");
                setSelectedChamp(null);
              }}
            >
              Ranked
            </button>
            <button
              type="button"
              role="tab"
              className={tab === "deny" ? "on" : ""}
              aria-selected={tab === "deny"}
              data-testid="dock-tab-deny"
              onClick={() => {
                setTab("deny");
                setSelectedChamp(null);
              }}
            >
              Deny comfort
            </button>
          </div>
          <button
            type="button"
            className="link-quiet"
            data-testid="open-picker"
            onClick={onOpenPicker}
          >
            Pick another
          </button>
        </div>

        {tab === "ranked" ? (
          <div className="dock__rows" data-testid="dock-ranked-rows">
            <div className="dock__sort-meta" data-testid="dock-sort-basis">
              <span>Ranked by model share</span>
              <span className="dock__sort-cols">Share · Pool hit</span>
            </div>
            {rankedRows.map((r) => {
              const p = r.pinch;
              const low = r.evidence.low_sample_warning || r.evidence.player_games_n < 5;
              return (
                <button
                  key={r.champion}
                  type="button"
                  className={`dock-row dock-row--ranked tabular ${low ? "dock-row--low" : ""}`}
                  data-testid="pinch-candidate"
                  data-champion={r.champion}
                  data-rank={r.rank}
                  disabled={busy}
                  onClick={() => setSelectedChamp(r.champion)}
                  title={`Preview ${verb.toLowerCase()} ${r.champion} (rank #${r.rank}, model share ${(r.model_share * 100).toFixed(1)}%)`}
                >
                  <span className="dock-row__name">
                    <span className="dock-row__rank">{r.rank}</span>
                    <span className="dock-row__champ-col">
                      <span className="dock-row__champ">{r.champion}</span>
                      {low && <span className="pill-amber">Low sample n&lt;5</span>}
                    </span>
                  </span>
                  <span className="dock-row__share" data-testid="row-model-share">
                    {(r.model_share * 100).toFixed(1)}%
                  </span>
                  <span className="dock-row__hit">
                    {p ? `-${p.opp_pool_loss_pp.toFixed(1)}%p` : "n/a"}
                  </span>
                  <span className="dock-row__target">
                    {targetTeamTag} {ROLE_LABEL[p?.opp_role_hit ?? r.evidence.player_role]}
                  </span>
                  <span className="dock-row__n">n={r.evidence.player_games_n}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="dock__rows" data-testid="counter-queue">
            {queue.length === 0 ? (
              <p className="dock__empty-list">Every scouted comfort champion is locked or used.</p>
            ) : (
              queue.slice(0, 4).map((q, i) => {
                const isSelected = focusedQueue?.champion === q.champion;
                const low = q.n < 5;
                return (
                  <button
                    key={`${q.action}-${q.champion}`}
                    type="button"
                    className={`dock-row tabular ${isSelected ? "dock-row--selected" : ""} ${low ? "dock-row--low" : ""}`}
                    data-testid="queue-row"
                    data-champion={q.champion}
                    disabled={busy}
                    onClick={() => setSelectedChamp(q.champion)}
                  >
                    <span className="dock-row__name">
                      <span className="dock-row__rank">{i + 1}</span>
                      <span className="dock-row__champ-col">
                        <span className="dock-row__champ">{q.champion}</span>
                        {low && <span className="pill-amber">Low sample n&lt;5</span>}
                      </span>
                    </span>
                    <span className="dock-row__delta">{signed(q.gd15)}g</span>
                    <span className="dock-row__target">
                      {q.player} {ROLE_LABEL[q.role]}
                    </span>
                    <span className="dock-row__n">n={q.n}</span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </section>
  );
}
