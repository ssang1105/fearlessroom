import { current, teamOnSide } from "../domain";
import type { DraftAction, SeriesState, Side } from "../types";
import { Crest } from "./Crest";
import type { ComfortLookup } from "./comfort";

interface Props {
  state: SeriesState;
  comfort: ComfortLookup;
  roles: Record<string, import("../types").Role>;
  ourId: string;
}

/** 20-step pro tournament draft for the live game: 5 bans and 5 picks per side. */
export function DraftBoard({ state, comfort, roles, ourId }: Props) {
  const g = current(state);
  return (
    <div className="board" data-testid="draft-board">
      {(["blue", "red"] as Side[]).map((side) => (
        <SideColumn key={side} side={side} state={state} comfort={comfort} roles={roles} ourId={ourId} />
      ))}
      <span className="sr-only">Game {g.game_number}</span>
    </div>
  );
}

function SideColumn({ side, state, comfort, roles, ourId }: Props & { side: Side }) {
  const g = current(state);
  const team = teamOnSide(state, g, side);
  const mine = (kind: "ban" | "pick") => g.actions.filter((a) => a.side === side && a.kind === kind);
  const bans = mine("ban");
  const picks = mine("pick");
  const next = state.next_slot;
  const nextIdx = (kind: "ban" | "pick") =>
    next && next.side === side && next.kind === kind ? (kind === "ban" ? bans.length : picks.length) : -1;
  const S = side === "blue" ? "B" : "R";
  const firstPick = g.first_pick_side === side;
  return (
    <section className={`panel side side--${side}`} data-testid={`side-${side}`}>
      <header className="side__head">
        <span className={`side__sq side__sq--${side}`} />
        <h3 className="side__team">{team.name}</h3>
        <span className={`tag tag--${side}`}>{side.toUpperCase()} SIDE</span>
        {firstPick && <span className="tag tag--ghost">FIRST PICK</span>}
        {team.id === ourId && <span className="tag tag--blue">OUR TEAM</span>}
      </header>
      <div className="bans">
        {Array.from({ length: 5 }, (_, i) => {
          const a = bans[i];
          const active = nextIdx("ban") === i;
          return (
            <div key={i} className={`ban-slot ${a ? "ban-slot--filled" : ""} ${active ? `slot--active slot--active-${side}` : ""}`}>
              {a ? (
                <span className="ban-slot__name" data-testid="ban-name" title={`${a.champion} banned`}>
                  {a.champion}
                </span>
              ) : (
                <span className="mono muted">{active ? "BAN NOW" : `${S}B${i + 1}`}</span>
              )}
            </div>
          );
        })}
      </div>
      <ol className="picks">
        {Array.from({ length: 5 }, (_, i) => (
          <PickRow
            key={i}
            label={`${S}${i + 1}`}
            action={picks[i]}
            active={nextIdx("pick") === i}
            side={side}
            hint={picks[i] ? comfort(team.id, picks[i].champion) : null}
            role={picks[i] ? roles[picks[i].champion] : undefined}
          />
        ))}
      </ol>
    </section>
  );
}

function PickRow({
  label,
  action,
  active,
  side,
  hint,
  role,
}: {
  label: string;
  action?: DraftAction;
  active: boolean;
  side: Side;
  hint: ReturnType<ComfortLookup>;
  role?: import("../types").Role;
}) {
  return (
    <li className={`pick ${action ? "pick--filled" : ""} ${active ? `slot--active slot--active-${side}` : ""}`}>
      {action ? (
        <Crest champion={action.champion} size={28} side={side} role={role} />
      ) : (
        <span className="pick__ph mono">{label}</span>
      )}
      <div className="pick__body">
        <span className={`pick__label mono t-${side}`}>
          {label} · {active ? "ACTIVE PICK" : "PICK"}
        </span>
        {action ? (
          <span className="pick__champ">{action.champion}</span>
        ) : (
          <span className="pick__wait">{active ? "Choose from the Pinch-Pick rail" : "Waiting"}</span>
        )}
      </div>
      {hint && (
        <span className="pick__hint mono" title="Player comfort in this roster era">
          {hint.player} · n={hint.n}
        </span>
      )}
      {active && <span className={`next-tag t-${side}`}>NEXT</span>}
    </li>
  );
}
