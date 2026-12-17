import { useState } from "react";
import { current, draftPhaseLabel, initials, lockedIn, ROLE_LABEL, teamOnSide } from "../domain";
import { shortName } from "../names";
import type { DraftAction, Role, SeriesState, Side, StressMatrix } from "../types";
import { ROLES } from "../types";
import type { ComfortLookup } from "./comfort";
import { Close, Lock } from "./Icons";

function selectVisibleLocks(locks: [string, number][], limit = 7): [string, number][] {
  if (locks.length <= limit) return locks;
  const byGame = new Map<number, [string, number][]>();
  for (const item of locks) {
    const list = byGame.get(item[1]) ?? [];
    list.push(item);
    byGame.set(item[1], list);
  }
  const games = [...byGame.keys()].sort((a, b) => a - b);
  const picked: [string, number][] = [];
  let round = 0;
  while (picked.length < limit) {
    let added = false;
    for (const gn of games) {
      const list = byGame.get(gn)!;
      if (round < list.length && picked.length < limit) {
        picked.push(list[round]);
        added = true;
      }
    }
    if (!added) break;
    round += 1;
  }
  return picked.sort((a, b) => a[1] - b[1]);
}

interface Props {
  state: SeriesState;
  comfort: ComfortLookup;
  roles: Record<string, Role>;
  ourId: string;
  ourMatrix?: StressMatrix;
  oppMatrix?: StressMatrix;
  onTryLock: (champion: string) => void;
  controls?: React.ReactNode;
}

/**
 * Broadcast Draft Stage: Left Blue side | Center Step + Fearless Lock Tray | Right Red side,
 * with Plan A/B, Fork, Undo, Finish Game controls anchored at the bottom of the card.
 */
export function DraftBoard({ state, comfort, roles, ourId, ourMatrix, oppMatrix, onTryLock, controls }: Props) {
  const [locksOpen, setLocksOpen] = useState(false);
  const g = current(state);
  const locks = [...lockedIn(state)].sort((a, b) => a[1] - b[1]);
  const visibleLocks = selectVisibleLocks(locks, 7);
  const extraLocks = Math.max(0, locks.length - visibleLocks.length);
  const stepNum = Math.min(g.actions.length + 1, 20);
  const phase = draftPhaseLabel(stepNum, g.actions.length);
  const next = state.next_slot;
  const nextActor = next ? teamOnSide(state, g, next.side) : null;
  const nextCode = next
    ? `${next.side === "blue" ? "B" : "R"}${next.kind === "pick" ? "P" : ""}${
        g.actions.filter((a) => a.side === next.side && a.kind === next.kind).length + 1
      }`
    : null;
  const actorLabel =
    next && nextActor && nextCode
      ? `${nextActor.id === ourId ? "Our" : shortName(nextActor.name)} ${next.kind} (${nextCode})`
      : "Draft complete";

  const matrixForTeam = (teamId: string) => (teamId === ourId ? ourMatrix : oppMatrix);

  return (
    <section className="board-stage" data-testid="draft-board" aria-label="Broadcast draft board">
      <div className="board-grid">
        <SideHalf
          side="blue"
          state={state}
          comfort={comfort}
          roles={roles}
          ourId={ourId}
          matrix={matrixForTeam(g.blue_team)}
        />

        {/* Center column: Game step + Fearless Lock Tray */}
        <div className="board-center">
          <div className="board-step" data-testid="board-step">
            <div className="board-step__num tabular">
              G{g.game_number} · Step {stepNum} of 20
            </div>
            <div className="board-step__actor" data-testid="board-actor">
              {actorLabel}
            </div>
            <div className="board-step__phase">{phase}</div>
          </div>

          <div className="lock-tray" data-testid="lock-ribbon">
            <div className="lock-tray__title">
              <span data-testid="lock-count">{locks.length}</span> locked by Fearless
            </div>
            {locks.length === 0 ? (
              <p className="lock-tray__empty">Game 1: no locks yet</p>
            ) : (
              <div className="lock-tray__chips">
                {visibleLocks.map(([champ, gameNum]) => (
                  <button
                    key={champ}
                    type="button"
                    className="lock-pill"
                    data-testid="lock-chip"
                    title={`${champ} locked in Game ${gameNum}. Click to verify Fearless rule.`}
                    onClick={() => onTryLock(champ)}
                  >
                    <span className="lock-pill__name">{champ}</span>
                    <span className="lock-pill__game">G{gameNum}</span>
                  </button>
                ))}
                {extraLocks > 0 && (
                  <button
                    type="button"
                    className="lock-pill lock-pill--more"
                    data-testid="lock-more"
                    title={`View all ${locks.length} Fearless-locked champions`}
                    onClick={() => setLocksOpen(true)}
                  >
                    +{extraLocks}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <SideHalf
          side="red"
          state={state}
          comfort={comfort}
          roles={roles}
          ourId={ourId}
          matrix={matrixForTeam(g.red_team)}
        />
      </div>

      {controls && <div className="board-controls-bar">{controls}</div>}

      {locksOpen && (
        <div className="overlay overlay--center" onClick={() => setLocksOpen(false)}>
          <div className="sheet sheet--sm" role="dialog" aria-label="Fearless locked champions" onClick={(e) => e.stopPropagation()}>
            <header className="sheet__head">
              <div>
                <h2 className="sheet__title">{locks.length} champions locked by Fearless</h2>
                <p className="sheet__sub">Click any champion to verify the Fearless Rule Guard.</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Close locked list" onClick={() => setLocksOpen(false)}>
                <Close size={16} />
              </button>
            </header>
            <div className="lock-modal-grid">
              {locks.map(([champ, gameNum]) => (
                <button
                  key={champ}
                  type="button"
                  className="lock-pill lock-pill--lg"
                  data-testid="lock-modal-chip"
                  onClick={() => {
                    onTryLock(champ);
                    setLocksOpen(false);
                  }}
                >
                  <Lock size={12} className="t-gold" />
                  <span className="lock-pill__name">{champ}</span>
                  <span className="lock-pill__game">G{gameNum}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SideHalf({
  side,
  state,
  comfort,
  roles,
  ourId,
  matrix,
}: {
  side: Side;
  state: SeriesState;
  comfort: ComfortLookup;
  roles: Record<string, Role>;
  ourId: string;
  matrix?: StressMatrix;
}) {
  const g = current(state);
  const team = teamOnSide(state, g, side);
  const mine = (kind: "ban" | "pick") => g.actions.filter((a) => a.side === side && a.kind === kind);
  const bans = mine("ban");
  const picks = mine("pick");
  const next = state.next_slot;
  const nextIdx = (kind: "ban" | "pick") =>
    next && next.side === side && next.kind === kind ? (kind === "ban" ? bans.length : picks.length) : -1;
  const S = side === "blue" ? "B" : "R";
  const orderLabel = side === "blue" ? "First pick" : "Counter-pick";
  const isRed = side === "red";
  const isOurs = team.id === ourId;

  return (
    <div className={`side-half side-half--${side}`} data-testid={`side-${side}`}>
      <header className={`side-head ${isRed ? "side-head--red" : ""}`}>
        {isRed ? (
          <>
            <span className="side-head__meta" data-testid={`side-meta-${side}`}>
              {orderLabel}
              {isOurs ? " · Our team" : ""}
            </span>
            <div className="side-head__team">
              <h2 className="side-head__name">{team.name}</h2>
              <span className="side-badge side-badge--red">Red</span>
            </div>
          </>
        ) : (
          <>
            <div className="side-head__team">
              <span className="side-badge side-badge--blue">Blue</span>
              <h2 className="side-head__name">{team.name}</h2>
            </div>
            <span className="side-head__meta" data-testid={`side-meta-${side}`}>
              {orderLabel}
              {isOurs ? " · Our team" : ""}
            </span>
          </>
        )}
      </header>

      {/* 5 Ban slots */}
      <div className="ban-row">
        {Array.from({ length: 5 }, (_, i) => {
          const a = bans[i];
          const active = nextIdx("ban") === i;
          return (
            <div
              key={i}
              className={`ban-tile ${a ? "ban-tile--filled" : ""} ${active ? `ban-tile--active-${side}` : ""}`}
            >
              {active && <span className={`now-pill now-pill--${side}`}>Now</span>}
              {a ? (
                <span className="ban-tile__name" data-testid="ban-name" title={`${a.champion} banned`}>
                  {a.champion}
                </span>
              ) : (
                <span className={`ban-tile__code ${active ? `t-${side}` : ""}`}>{S}{i + 1}</span>
              )}
            </div>
          );
        })}
      </div>

      {/* 5 Tall dashed portrait pick slots carrying role tag + expected player handle */}
      <div className="pick-grid">
        {ROLES.map((role, i) => {
          const action: DraftAction | undefined = picks[i];
          const active = nextIdx("pick") === i;
          const expectedPlayer = matrix?.matrix[role]?.name?.trim() ?? "";
          const hint = action ? comfort(team.id, action.champion) : null;
          const champRole = action ? roles[action.champion] : undefined;
          return (
            <div
              key={role}
              className={`pick-slot ${action ? "pick-slot--filled" : ""} ${active ? `pick-slot--active-${side}` : ""}`}
            >
              {active && <span className={`now-pill now-pill--${side}`}>Now</span>}
              {action ? (
                <div className="pick-slot__filled">
                  <span className={`pick-slot__ini pick-slot__ini--${side}`}>
                    {initials(action.champion)}
                  </span>
                  <span className="pick-slot__champ" title={action.champion}>
                    {action.champion}
                  </span>
                  <span className="pick-slot__sub">
                    {hint ? hint.player : champRole ? ROLE_LABEL[champRole] : ROLE_LABEL[role]}
                  </span>
                </div>
              ) : (
                <div className="pick-slot__empty">
                  <span className="role-tag">{ROLE_LABEL[role]}</span>
                  <span className="pick-slot__player">{expectedPlayer || `${S}${i + 1}`}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
