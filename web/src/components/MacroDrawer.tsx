import { ci, gold, pct, ROLE_LABEL, signed, worstCliff } from "../domain";
import type { MacroReceipt, StressMatrix } from "../types";
import { CounterQueue, type QueueRow } from "./CounterQueue";
import { Alert, Receipt } from "./Icons";
import { Minimap } from "./Minimap";

interface Props {
  teamName: string;
  macro: MacroReceipt;
  matrix: StressMatrix;
  queue: QueueRow[];
  gameNumber: number;
  queueKind: "ban" | "pick" | null;
  busy: boolean;
  onReceipt: (seriesId: string) => void;
  onQueue: (champion: string) => void;
}

/** Right column: what this draft has historically led to by 14:00, with the series that prove it. */
export function MacroDrawer({ teamName, macro, matrix, queue, gameNumber, queueKind, busy, onReceipt, onQueue }: Props) {
  const js = macro.jungle_path_1m_4m.start_side;
  const starts = js.topside + js.botside;
  const ob = macro.objectives_by_14m;
  const fnp = ob.first_neutral_priority;
  const grubFirst = fnp.VoidGrub ?? 0;
  const drgFirst = fnp.Dragon ?? 0;
  const firstN = grubFirst + drgFirst;
  const nw = macro.networth_diff_15;
  const plates = ob.turret_plates_avg_ours - ob.turret_plates_avg_theirs;
  const worst = worstCliff(matrix);
  const cliffIds = worst ? matrix.matrix[worst].pool_cliff.evidence_series_ids_g3_plus : [];
  const receipts = [
    ...macro.evidence.series_ids.slice(-3).reverse().map((id) => ({ id, why: "14m macro sample" })),
    ...cliffIds
      .slice(-3)
      .reverse()
      .filter((id) => !macro.evidence.series_ids.slice(-3).includes(id))
      .map((id) => ({ id, why: `${worst ? ROLE_LABEL[worst] : ""} pool cliff G3+` })),
  ].slice(0, 4);
  const lowSample = nw.n < 5 || starts < 5;

  return (
    <aside className="drawer" data-testid="macro-drawer">
      <header className="drawer__head">
        <Receipt size={18} className="t-blue" />
        <h2>Draft-to-14m Macro Receipt</h2>
        <span className="tag tag--emerald">VERIFIED GRID</span>
      </header>
      <p className="drawer__sub mono muted">
        {teamName} · {macro.games} games · {macro.evidence.date_range?.join(" to ")}
      </p>

      <section className="card path-card">
        <Minimap macro={macro} size={108} />
        <div className="path-card__body">
          <span className="micro muted">1-4M EARLY JUNGLE PATHING BIAS</span>
          <div className="bar bar--blue">
            <span style={{ width: pct(starts ? js.topside / starts : 0) }} />
            <em>Topside start</em>
            <b className="mono" data-testid="topside-pct">{starts ? pct(js.topside / starts) : "n/a"}</b>
          </div>
          <div className="bar bar--red">
            <span style={{ width: pct(starts ? js.botside / starts : 0) }} />
            <em>Botside start</em>
            <b className="mono">{starts ? pct(js.botside / starts) : "n/a"}</b>
          </div>
          <span className="mono muted small">
            n={starts} first clears · line = 30s position centroids, solid blue side, dashed red side
          </span>
        </div>
      </section>

      <section className="tiles">
        <div className="tile" data-testid="tile-grubs">
          <span className="micro muted">VOIDGRUBS VS 1ST DRG</span>
          <b className="mono">
            <span className="t-blue">{firstN ? pct(grubFirst / firstN) : "n/a"}</span>
            <small> vs </small>
            <span className="t-red">{firstN ? pct(drgFirst / firstN) : "n/a"}</span>
          </b>
          <span className="mono muted small">first neutral · n={firstN}</span>
          <span className="mono muted small">
            grubs @14m {ob.void_grubs_avg_ours.toFixed(2)} vs {ob.void_grubs_avg_theirs.toFixed(2)}
          </span>
        </div>
        <div className="tile" data-testid="tile-plates">
          <span className="micro muted">TURRET PLATES @14M</span>
          <b className={`mono ${plates >= 0 ? "t-emerald" : "t-red"}`}>{signed(plates, 2)} plates</b>
          <span className="mono muted small">
            {ob.turret_plates_avg_ours.toFixed(2)} vs {ob.turret_plates_avg_theirs.toFixed(2)} avg
          </span>
          <span className="mono muted small">n={macro.games} games</span>
        </div>
        <div className="tile" data-testid="tile-networth">
          <span className="micro muted">NETWORTH @15</span>
          <b className={`mono ${(nw.mean ?? 0) >= 0 ? "t-emerald" : "t-red"}`}>{gold(nw.mean)}</b>
          <span className="mono muted small">95% CI {ci(nw.ci95)}</span>
          <span className="mono muted small">n={nw.n} games</span>
        </div>
      </section>

      <section className="card receipts">
        <header className="receipts__head">
          <span className="micro">VERIFIABLE PROOF RECEIPTS</span>
          <span className="micro muted">GRID SERIES_ID</span>
        </header>
        {receipts.map((r) => (
          <button key={r.id} className="receipt" data-testid="receipt" onClick={() => onReceipt(r.id)}>
            <span className="mono">GRID #{r.id}</span>
            <span className="muted">{r.why}</span>
            <span className="tag tag--emerald">INSPECT</span>
          </button>
        ))}
        {lowSample && (
          <div className="low-sample">
            <Alert size={14} /> Low Sample (n&lt;5) · Empirical Bayes shrinkage applied
          </div>
        )}
      </section>

      <CounterQueue rows={queue} gameNumber={gameNumber} kind={queueKind} busy={busy} onApply={onQueue} />
    </aside>
  );
}
