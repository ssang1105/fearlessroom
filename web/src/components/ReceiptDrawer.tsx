import { useEffect, useState } from "react";
import { api } from "../api";
import type { SeriesReceipt } from "../types";
import { Crest } from "./Crest";
import { Close, Receipt } from "./Icons";

interface Props {
  seriesId: string;
  onClose: () => void;
}

/** One real GRID series, game by game: patch, sides, result and the full Fearless draft. */
export function ReceiptDrawer({ seriesId, onClose }: Props) {
  const [data, setData] = useState<SeriesReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    api.series(seriesId).then(setData, (e) => setError(String(e)));
  }, [seriesId]);
  return (
    <div className="overlay" onClick={onClose}>
      <aside className="receipt-drawer" data-testid="receipt-drawer" onClick={(e) => e.stopPropagation()}>
        <header className="receipt-drawer__head">
          <Receipt size={18} className="t-blue" />
          <div>
            <h2 className="mono">GRID #{seriesId}</h2>
            {data && (
              <p className="muted" data-testid="receipt-meta">
                {data.event} · {data.stage} · {data.date} · {data.format}
              </p>
            )}
          </div>
          <button className="icon-btn" aria-label="Close receipt" onClick={onClose}>
            <Close />
          </button>
        </header>
        {error && <p className="t-red">{error}</p>}
        {!data && !error && <div className="skeleton" style={{ height: 320 }} />}
        {data?.games.map((g) => (
          <section key={g.game_number} className="receipt-game">
            <header className="receipt-game__head mono">
              <b>G{g.game_number}</b>
              <span>Patch {g.patch}</span>
              <span className={g.winner_side === "blue" ? "t-blue" : "t-red"}>
                {(g.winner_side === "blue" ? g.blue : g.red).name} win
              </span>
            </header>
            {(["blue", "red"] as const).map((side) => {
              const t = g[side];
              return (
                <div key={side} className={`receipt-side receipt-side--${side}`}>
                  <span className={`receipt-side__team t-${side}`}>
                    {t.name}
                    {g.first_pick_side === side && <em className="muted"> · first pick</em>}
                  </span>
                  <div className="receipt-side__picks">
                    {t.players.map((p) => (
                      <span key={p.name} className="receipt-pick" title={`${p.name} ${p.role}`}>
                        <Crest champion={p.champion} size={26} role={p.role} side={side} />
                        <span>
                          <b>{p.champion}</b>
                          <small className="muted">{p.name.trim()}</small>
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="receipt-side__bans mono muted">
                    Bans: {t.bans.join(", ")}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </aside>
    </div>
  );
}
