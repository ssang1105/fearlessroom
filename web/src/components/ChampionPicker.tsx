import { useMemo, useState } from "react";
import { champStatus, lockedIn, ROLE_LABEL } from "../domain";
import type { Role, SeriesState } from "../types";
import { ROLES } from "../types";
import { Crest } from "./Crest";
import { Search } from "./Icons";

interface Props {
  champions: string[];
  roles: Record<string, Role>;
  state: SeriesState;
  suggested: Set<string>;
  busy: boolean;
  onPick: (champion: string) => void;
}

/** Full champion pool with Fearless state. Locked champions stay clickable so the rule guard can answer. */
export function ChampionPicker({ champions, roles, state, suggested, busy, onPick }: Props) {
  const [role, setRole] = useState<Role | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const locks = useMemo(() => lockedIn(state), [state]);
  const list = champions.filter(
    (c) => (role === "ALL" || roles[c] === role) && c.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const rank = (c: string) => {
    const s = champStatus(state, c, locks).kind;
    return (suggested.has(c) ? 0 : 2) + (s === "open" ? 0 : 4);
  };
  list.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return (
    <section className="panel picker" data-testid="champion-picker">
      <header className="picker__head">
        <div className="seg seg--sm">
          {(["ALL", ...ROLES] as const).map((r) => (
            <button key={r} className={role === r ? "on" : ""} onClick={() => setRole(r)}>
              {r === "ALL" ? "ALL" : ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <label className="search">
          <Search size={14} />
          <input
            data-testid="champion-search"
            placeholder="Filter champion..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>
      <div className="picker__grid">
        {list.map((c) => {
          const s = champStatus(state, c, locks);
          return (
            <button
              key={c}
              className={`chip chip--${s.kind} ${suggested.has(c) ? "chip--suggested" : ""}`}
              data-testid="champion-chip"
              data-champion={c}
              data-status={s.kind}
              disabled={busy}
              onClick={() => onPick(c)}
            >
              <Crest
                champion={c}
                size={22}
                role={roles[c]}
                lockedGame={s.kind === "locked" ? s.game : undefined}
                banned={s.kind === "banned"}
              />
              <span className="chip__name">{c}</span>
              {s.kind === "locked" && <span className="gtag mono">G{s.game}</span>}
              {s.kind === "banned" && <span className="chip__tag t-red mono">BAN</span>}
              {s.kind === "picked" && <span className={`chip__tag mono t-${s.side}`}>PICK</span>}
            </button>
          );
        })}
        {!list.length && <span className="muted">No champion matches "{query}".</span>}
      </div>
    </section>
  );
}
