import { useEffect, useMemo, useState } from "react";
import { champStatus, initials, lockedIn, ROLE_LABEL } from "../domain";
import type { Role, SeriesState } from "../types";
import { ROLES } from "../types";
import { Close, Lock, Search } from "./Icons";

interface Props {
  open: boolean;
  champions: string[];
  roles: Record<string, Role>;
  state: SeriesState;
  suggested: Set<string>;
  busy: boolean;
  onPick: (champion: string) => void;
  onClose: () => void;
}

/**
 * Full champion pool sheet opened from the Recommendation Dock's "Pick another champion" link.
 * Locked champions stay clickable so the Fearless Rule Guard can block and explain them inline.
 */
export function ChampionPicker({ open, champions, roles, state, suggested, busy, onPick, onClose }: Props) {
  const [role, setRole] = useState<Role | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const locks = useMemo(() => lockedIn(state), [state]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const list = champions.filter(
    (c) => (role === "ALL" || roles[c] === role) && c.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const rank = (c: string) => {
    const s = champStatus(state, c, locks).kind;
    return (suggested.has(c) ? 0 : 2) + (s === "open" ? 0 : 4);
  };
  list.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

  return (
    <div className="overlay overlay--center" onClick={onClose}>
      <section
        className="sheet picker-sheet"
        role="dialog"
        aria-label="Pick another champion"
        data-testid="champion-picker"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet__head">
          <div>
            <h2 className="sheet__title">Pick another champion</h2>
            <p className="sheet__sub">Locked champions from earlier games stay visible and trigger the Fearless Rule Guard.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close champion picker" onClick={onClose}>
            <Close size={16} />
          </button>
        </header>

        <div className="picker-sheet__bar">
          <div className="pill-seg pill-seg--sm" role="tablist" aria-label="Filter by role">
            {(["ALL", ...ROLES] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                className={role === r ? "on" : ""}
                aria-selected={role === r}
                onClick={() => setRole(r)}
              >
                {r === "ALL" ? "All" : ROLE_LABEL[r]}
              </button>
            ))}
          </div>
          <label className="search-box">
            <Search size={14} />
            <input
              autoFocus
              data-testid="champion-search"
              placeholder="Search champion..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>

        <div className="picker-sheet__grid">
          {list.map((c) => {
            const s = champStatus(state, c, locks);
            return (
              <button
                key={c}
                type="button"
                className={`champ-chip champ-chip--${s.kind}`}
                data-testid="champion-chip"
                data-champion={c}
                data-status={s.kind}
                disabled={busy}
                onClick={() => {
                  onPick(c);
                  if (s.kind === "open") onClose();
                }}
              >
                <span className="champ-chip__ini">{initials(c)}</span>
                <span className="champ-chip__name">{c}</span>
                {s.kind === "locked" && (
                  <span className="lock-pill__game">
                    <Lock size={10} /> G{s.game}
                  </span>
                )}
                {s.kind === "banned" && <span className="champ-chip__tag t-red">Ban</span>}
                {s.kind === "picked" && <span className={`champ-chip__tag t-${s.side}`}>Pick</span>}
              </button>
            );
          })}
          {!list.length && <p className="sheet__sub">No champion matches "{query}".</p>}
        </div>
      </section>
    </div>
  );
}
