import { lockedIn } from "../domain";
import type { Role, SeriesState } from "../types";
import { Lock } from "./Icons";

interface Props {
  state: SeriesState;
  roles: Record<string, Role>;
  onTry: (champion: string) => void;
}

/** Every champion picked in an earlier game: permanently burned for the rest of the series. */
export function LockRibbon({ state, onTry }: Props) {
  const locks = [...lockedIn(state)].sort((a, b) => a[1] - b[1]);
  const games = [...new Set(locks.map(([, g]) => g))];
  const span = games.length ? `G${games[0]}${games.length > 1 ? `-G${games[games.length - 1]}` : ""}` : "";
  return (
    <div className="ribbon" data-testid="lock-ribbon">
      <span className="ribbon__title">
        <Lock size={14} />
        FEARLESS LOCKED · <b className="mono" data-testid="lock-count">{locks.length}</b> CHAMPIONS BURNED
        {span && ` (${span})`}
      </span>
      <div className="ribbon__chips">
        {locks.length === 0 && <span className="muted">Game 1: no Fearless locks yet</span>}
        {locks.map(([champ, g]) => (
          <button
            key={champ}
            className="lock-chip"
            data-testid="lock-chip"
            title={`${champ}: locked in G${g}. Click to test the Fearless rule.`}
            onClick={() => onTry(champ)}
          >
            <Lock size={12} className="lock-chip__lock" />
            <span className="lock-chip__name">{champ}</span>
            <span className="gtag mono">G{g}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
