import { ci, gold, pct } from "../domain";
import { shortName } from "../names";
import type { MacroReceipt, Side } from "../types";
import { ArrowRight } from "./Icons";
import { Minimap } from "./Minimap";

interface Props {
  teamName: string;
  side?: Side;
  macro: MacroReceipt;
  onOpenMacro: () => void;
}

/**
 * Right edge 300px 14m Macro Rail on War Room.
 * Calm, single-level Graphite Surface card with dynamic 30s centroid minimap,
 * 38px tabular topside start %, 2 key 14m stat rows, netWorth@15 CI line, and Open Macro link.
 */
export function MacroDrawer({ teamName, side, macro, onOpenMacro }: Props) {
  const js = macro.jungle_path_1m_4m.start_side;
  const starts = js.topside + js.botside;
  const dominantLabel = js.topside >= js.botside ? `topside cluster n=${js.topside}` : `botside cluster n=${js.botside}`;
  const secondaryLabel = js.topside >= js.botside ? `botside n=${js.botside}` : `topside n=${js.topside}`;
  const ob = macro.objectives_by_14m;
  const nw = macro.networth_diff_15;
  const sideText = side ? `${shortName(teamName)} ${side === "blue" ? "Blue" : "Red"}` : `${macro.games} games`;

  return (
    <aside className="macro-rail" data-testid="macro-drawer" aria-label="14m macro insights">
      <header className="macro-rail__head">
        <h2 className="macro-rail__title">14m macro</h2>
        <span className="macro-rail__side">{sideText}</span>
      </header>

      <div className="macro-rail__map-wrap">
        <Minimap macro={macro} variant="rail" />
        <p className="macro-rail__legend" data-testid="rail-cluster-legend">
          Solid blue = Blue · dashed red = Red · {dominantLabel} (faded = {secondaryLabel})
        </p>
      </div>

      <div className="macro-rail__hero">
        <div className="macro-rail__lbl">Topside start</div>
        <div className="macro-rail__hero-row">
          <div className="macro-rail__big tabular" data-testid="topside-pct">
            {starts ? pct(js.topside / starts) : "n/a"}
          </div>
          <span className="macro-rail__n tabular">n={starts} first clears</span>
        </div>
      </div>

      <div className="macro-rail__stats">
        <div className="macro-rail__row tabular" data-testid="tile-grubs">
          <span className="macro-rail__k">Void grubs by 14m</span>
          <span className="macro-rail__v">
            {ob.void_grubs_avg_ours.toFixed(2)} vs {ob.void_grubs_avg_theirs.toFixed(2)}
          </span>
        </div>
        <div className="macro-rail__row tabular" data-testid="tile-plates">
          <span className="macro-rail__k">Turret plates by 14m</span>
          <span className="macro-rail__v">
            {ob.turret_plates_avg_ours.toFixed(2)} vs {ob.turret_plates_avg_theirs.toFixed(2)}
          </span>
        </div>
        <p className="macro-rail__nw tabular" data-testid="tile-networth">
          netWorth@15 {gold(nw.mean)} · 95% CI {ci(nw.ci95)} · n={nw.n}
        </p>
      </div>

      <button type="button" className="macro-rail__link" data-testid="open-macro-link" onClick={onOpenMacro}>
        <span>Open Macro</span>
        <ArrowRight size={15} />
      </button>
    </aside>
  );
}
