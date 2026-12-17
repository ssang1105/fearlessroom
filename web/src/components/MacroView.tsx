import { ci, gold, pct, ratioPhrase, ROLE_LABEL, signed, worstCliff } from "../domain";
import { shortName } from "../names";
import type { MacroReceipt, StressMatrix } from "../types";
import { Printer } from "./Icons";
import { Minimap } from "./Minimap";

interface Props {
  teamName: string;
  self: boolean;
  oppName: string;
  ourName: string;
  macro: MacroReceipt;
  matrix: StressMatrix;
  onToggle: (self: boolean) => void;
  onReceipt: (seriesId: string) => void;
  onBrief: () => void;
  onBack: () => void;
}

/**
 * Dedicated Macro view tab (Stitch v4 desktop-macro-1440x900).
 * 55% Left: large dynamic 1-4m jungle pathing minimap + 2-split start meter + 1-line legend.
 * 45% Right: First neutral split meter, 2x2 large tabular metric tiles, Proof receipts (GRID IDs in mono),
 * and single solid Broadcast White primary CTA.
 */
export function MacroView({
  teamName,
  self,
  oppName,
  ourName,
  macro,
  matrix,
  onToggle,
  onReceipt,
  onBrief,
  onBack,
}: Props) {
  const js = macro.jungle_path_1m_4m.start_side;
  const starts = js.topside + js.botside;
  const topPct = starts ? Math.round((100 * js.topside) / starts) : 0;
  const botPct = starts ? 100 - topPct : 0;
  const ob = macro.objectives_by_14m;
  const fnp = ob.first_neutral_priority;
  const grubFirst = fnp.VoidGrub ?? 0;
  const drgFirst = fnp.Dragon ?? 0;
  const firstN = grubFirst + drgFirst;
  const grubPct = firstN ? Math.round((100 * grubFirst) / firstN) : 0;
  const drgPct = firstN ? 100 - grubPct : 0;
  const nw = macro.networth_diff_15;
  const platesDiff = ob.turret_plates_avg_ours - ob.turret_plates_avg_theirs;

  const jungler = matrix.matrix.JNG?.name?.trim() || `${teamName} jungler`;
  const topsideDominant = js.topside >= js.botside;
  const headline = topsideDominant
    ? `${jungler} starts topside in ${ratioPhrase(js.topside, starts)}`
    : `${jungler} starts botside in ${ratioPhrase(js.botside, starts)}`;

  const worst = worstCliff(matrix);
  const cliffIds = worst ? matrix.matrix[worst].pool_cliff.evidence_series_ids_g3_plus : [];
  const recentIds = macro.evidence.series_ids.slice(-3).reverse();
  const receipts = [
    ...recentIds.map((id) => ({ id, why: "14m macro sample" })),
    ...cliffIds
      .slice(-3)
      .reverse()
      .filter((id) => !recentIds.includes(id))
      .map((id) => ({ id, why: `${worst ? ROLE_LABEL[worst] : ""} pool cliff G3+` })),
  ].slice(0, 4);

  return (
    <div className="macro-view" data-testid="macro-view">
      <div className="headline-row">
        <div className="headline-row__copy">
          <h1 className="screen-headline" data-testid="macro-headline">
            {headline}
          </h1>
          <span className="headline-sub tabular">
            {teamName} · {macro.games} games
            {macro.evidence.date_range ? ` · ${macro.evidence.date_range.join(" to ")}` : ""}
          </span>
        </div>
        <div className="pill-seg pill-seg--sm" role="tablist" aria-label="Scouting side">
          <button
            type="button"
            role="tab"
            className={!self ? "on" : ""}
            aria-selected={!self}
            onClick={() => onToggle(false)}
          >
            {shortName(oppName)}
          </button>
          <button
            type="button"
            role="tab"
            className={self ? "on" : ""}
            aria-selected={self}
            onClick={() => onToggle(true)}
          >
            {shortName(ourName)}
          </button>
        </div>
      </div>

      <div className="macro-cols">
        {/* Left 55%: 1-4m jungle pathing */}
        <section className="macro-left" aria-label="1-4m jungle pathing">
          <div className="macro-left__head">
            <h2 className="card-title">1-4m jungle pathing</h2>
            <p className="card-meta tabular" data-testid="macro-cluster-meta">
              {topsideDominant
                ? `topside cluster n=${js.topside} · botside cluster n=${js.botside}`
                : `botside cluster n=${js.botside} · topside cluster n=${js.topside}`}
            </p>
          </div>

          <div className="macro-left__map">
            <Minimap macro={macro} variant="large" />
          </div>

          <div className="macro-split">
            <div className="macro-split__col">
              <div className="macro-split__top">
                <span className="macro-split__lbl">Topside start</span>
                <span className="macro-split__big tabular" data-testid="macro-topside-pct">
                  {starts ? `${topPct}%` : "n/a"}
                </span>
              </div>
              <div className="meter-track meter-track--lg">
                <div className="meter-fill meter-fill--blue" style={{ width: `${topPct}%` }} />
              </div>
            </div>

            <div className="macro-split__col">
              <div className="macro-split__top">
                <span className="macro-split__lbl macro-split__lbl--muted">Botside start</span>
                <span className="macro-split__big macro-split__big--muted tabular">
                  {starts ? `${botPct}%` : "n/a"}
                </span>
              </div>
              <div className="meter-track meter-track--lg">
                <div className="meter-fill meter-fill--soft" style={{ width: `${botPct}%` }} />
              </div>
            </div>
          </div>

          <div className="macro-legend">
            <span className="macro-legend__item">
              <span className="legend-line legend-line--blue" />
              Solid blue = Blue side
            </span>
            <span className="macro-legend__item">
              <span className="legend-line legend-line--red" />
              Dashed red = Red side
            </span>
            <span className="macro-legend__item">
              <span className="legend-dot" />
              {topsideDominant ? `Primary = topside (n=${js.topside})` : `Primary = botside (n=${js.botside})`} · 1:00-&gt;4:00
            </span>
          </div>
        </section>

        {/* Right 45%: First neutral + 2x2 stat tiles + Proof receipts + Primary CTA */}
        <section className="macro-right">
          <div className="macro-card macro-neutral">
            <div className="macro-neutral__top">
              <span className="macro-tile__lbl">First neutral objective</span>
              <span className="macro-tile__sub tabular">n={firstN}</span>
            </div>
            <div className="macro-neutral__vals tabular">
              <span>
                Grubs <strong className="t-blue">{firstN ? `${grubPct}%` : "n/a"}</strong>
              </span>
              <span className="t-secondary">Dragon {firstN ? `${drgPct}%` : "n/a"}</span>
            </div>
            <div className="meter-track meter-track--lg meter-track--split">
              <div className="meter-fill meter-fill--blue" style={{ width: `${grubPct}%` }} />
              <div className="meter-fill meter-fill--soft" style={{ width: `${drgPct}%` }} />
            </div>
          </div>

          <div className="macro-tiles">
            <div className="macro-card macro-tile" data-testid="macro-tile-grubs">
              <span className="macro-tile__lbl">Void grubs by 14m</span>
              <div className="macro-tile__val tabular">{ob.void_grubs_avg_ours.toFixed(2)}</div>
              <span className="macro-tile__sub tabular">vs {ob.void_grubs_avg_theirs.toFixed(2)} opp</span>
            </div>

            <div className="macro-card macro-tile" data-testid="macro-tile-dragon">
              <span className="macro-tile__lbl">First dragon by 14m</span>
              <div className="macro-tile__val tabular">{pct(ob.first_dragon_by_14m_rate)}</div>
              <span className="macro-tile__sub tabular">n={macro.games}</span>
            </div>

            <div className="macro-card macro-tile" data-testid="macro-tile-plates">
              <span className="macro-tile__lbl">Turret plates by 14m</span>
              <div className="macro-tile__val tabular">{signed(platesDiff, 2)}</div>
              <span className="macro-tile__sub tabular">
                {ob.turret_plates_avg_ours.toFixed(2)} vs {ob.turret_plates_avg_theirs.toFixed(2)} avg
              </span>
            </div>

            <div className="macro-card macro-tile" data-testid="macro-tile-networth">
              <span className="macro-tile__lbl">netWorth@15</span>
              <div className="macro-tile__val tabular">{gold(nw.mean)}</div>
              <span className="macro-tile__sub tabular">
                95% CI {ci(nw.ci95)} · n={nw.n}
              </span>
            </div>
          </div>

          <div className="macro-card macro-receipts">
            <h2 className="card-title">Proof receipts</h2>
            <div className="receipt-list">
              {receipts.map((r) => (
                <div key={r.id} className="receipt-row" data-testid="receipt">
                  <div className="receipt-row__info">
                    <span className="font-id receipt-row__id">GRID #{r.id}</span>
                    <span className="receipt-row__why">· {r.why}</span>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost btn-ghost--sm"
                    onClick={() => onReceipt(r.id)}
                  >
                    Inspect draft
                  </button>
                </div>
              ))}
            </div>
            <p className="receipt-legend">
              <span className="pill-amber">Low sample n&lt;5</span>
              <span>Rows with fewer than 5 games show this tag</span>
            </p>
          </div>

          <div className="macro-actions">
            <button type="button" className="btn-primary macro-actions__cta" onClick={onBrief}>
              <Printer size={16} />
              <span>Open 1-Page Prep Brief</span>
            </button>
            <button type="button" className="link-quiet" onClick={onBack}>
              Back to War Room
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
