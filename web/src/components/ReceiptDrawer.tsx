import { useEffect, useState } from "react";
import { api } from "../api";
import { initials } from "../domain";
import type { SeriesReceipt } from "../types";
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="receipt-drawer" data-testid="receipt-drawer" onClick={(e) => e.stopPropagation()}>
        <header className="receipt-drawer__head">
          <Receipt size={18} className="t-blue" />
          <div>
            <h2 className="font-id">GRID #{seriesId}</h2>
            {data && (
              <p className="card-meta" data-testid="receipt-meta">
                {data.event} · {data.stage} · {data.date} · {data.format}
              </p>
            )}
          </div>
          <button type="button" className="icon-btn" aria-label="Close receipt" onClick={onClose}>
            <Close />
          </button>
        </header>

        {error && <p className="t-red">{error}</p>}
        {!data && !error && <div className="skeleton" style={{ height: 320 }} />}
        {data?.games.map((g) => (
          <section key={g.game_number} className="receipt-game">
            <header className="receipt-game__head tabular">
              <strong>G{g.game_number}</strong>
              <span>Patch {g.patch}</span>
              <span className={g.winner_side === "blue" ? "t-blue" : "t-red"}>
                {(g.winner_side === "blue" ? g.blue : g.red).name} win
              </span>
            </header>
            {(["blue", "red"] as const).map((side) => {
              const t = g[side];
              return (
                <div key={side} className="receipt-side">
                  <span className={`receipt-side__team t-${side}`}>
                    {t.name}
                    {g.first_pick_side === side && <em className="t-muted"> · first pick</em>}
                  </span>
                  <div className="receipt-side__picks">
                    {t.players.map((p) => (
                      <span key={p.name} className="receipt-pick" title={`${p.name} ${p.role}`}>
                        <span className="receipt-pick__ini">{initials(p.champion)}</span>
                        <span>
                          <strong>{p.champion}</strong>
                          <small>{p.name.trim()}</small>
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="receipt-side__bans">Bans: {t.bans.join(", ")}</div>
                </div>
              );
            })}
          </section>
        ))}
      </aside>
    </div>
  );
}
