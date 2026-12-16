import { ROLE_LABEL } from "../domain";
import { shortName } from "../names";
import type { RecommendResponse, Role } from "../types";
import { Crest } from "./Crest";

interface Props {
  rec: RecommendResponse | null;
  actingName: string;
  oppName: string;
  roles: Record<string, Role>;
  busy: boolean;
  onApply: (champion: string) => void;
}

/** Top-5 engine candidates for the active slot with their asymmetric pool attrition. */
export function PinchRail({ rec, actingName, oppName, roles, busy, onApply }: Props) {
  if (!rec) {
    return (
      <section className="panel rail rail--empty" data-testid="pinch-rail">
        <span className="micro muted">PINCH-PICK RAIL</span>
        <span className="muted">Draft complete. Record the game result to open the next game.</span>
      </section>
    );
  }
  const S = rec.acting_side === "blue" ? "B" : "R";
  return (
    <section className="panel rail" data-testid="pinch-rail">
      <header className="rail__head">
        <span className="micro t-emerald">PINCH-PICK CANDIDATES</span>
        <span className="mono muted">
          G{rec.game_number} · STEP {rec.step}/20 · {S}
          {rec.kind === "ban" ? "-BAN" : "-PICK"} · {actingName}
        </span>
      </header>
      <div className="rail__cards">
        {rec.recommendations.map((r) => {
          const p = r.pinch;
          const tag = rec.kind === "ban" ? "DENY BAN" : p && p.asymmetric_attrition_pp > 0 ? "PINCH-PICK" : "FLEX PICK";
          const tagCls = rec.kind === "ban" ? "badge--red" : tag === "PINCH-PICK" ? "badge--emerald" : "badge--blue";
          return (
            <button
              key={r.champion}
              className="cand"
              data-testid="pinch-candidate"
              data-champion={r.champion}
              disabled={busy}
              onClick={() => onApply(r.champion)}
              title={`Apply ${r.champion} to ${S}${rec.kind}`}
            >
              <span className="cand__top">
                <Crest champion={r.champion} size={32} role={roles[r.champion]} side={rec.acting_side} />
                <span className="cand__name">
                  <b>{r.champion}</b>
                  <span className={`badge ${tagCls}`}>{tag}</span>
                </span>
              </span>
              {p && (
                <span className="cand__squeeze mono">
                  <span className={p.opp_pool_loss_pp > 0 ? "t-emerald" : ""}>
                    -{p.opp_pool_loss_pp.toFixed(1)}%p {shortName(oppName)} {ROLE_LABEL[p.opp_role_hit]}
                  </span>
                  <span className={p.our_pool_loss_pp > 0 ? "t-amber" : "muted"}>
                    {p.our_pool_loss_pp.toFixed(1)}%p {shortName(actingName)} Burn
                  </span>
                </span>
              )}
              <span className="cand__ev mono muted">
                #{r.rank} · {r.evidence.player} {ROLE_LABEL[r.evidence.player_role]} n={r.evidence.player_games_n}
              </span>
              {r.evidence.low_sample_warning && <span className="badge badge--amber">Low Sample (n&lt;5)</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
