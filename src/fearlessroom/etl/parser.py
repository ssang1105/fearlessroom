"""Replay one GRID LoL feed file into per-session, per-game timelines.

Handles the feed traps found in the real corpus:
- several feed sessions per file (split on `grid-started-feed` or a `sequenceNumber` restart),
- `includesFullState` snapshots plus partial-state merges (see `state.merge_state`),
- `!` rollback events, which undo the latest matching event (`team-!picked-character`,
  `player-!purchased-item`, `series-!started-game`, ...),
- team names that arrive as `None` in partial states (ids are the only join keys).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field

from .state import find_by_id, merge_state

GOLD_SNAPSHOT_SECONDS = 900  # 15:00
GOLD_SNAPSHOT_MIN_SECONDS = 840  # a snapshot older than 14:00 means a feed gap: skip it
POSITION_WINDOW = (60, 360)  # 1:00 - 6:00, used for lane inference and jungle pathing
EARLY_ITEM_SECONDS = 150

# Event families whose individual occurrences we keep, so a `!` rollback can remove them.
REVERSIBLE = {"team-picked-character", "team-banned-character", "player-purchased-item"}
OBJECTIVE_PREFIX = "player-completed-slay"
# Patch 15 feeds send `...-destroyTurretPlateTop`; patch 16 feeds add a tier suffix (`...PlateTop1`).
PLATE_MARKER = "-completed-destroyTurretPlate"
TOWER_TYPES = {"player-destroyed-tower", "team-destroyed-tower"}


@dataclass
class Entry:
    """One reversible occurrence (draft action or item purchase)."""

    type: str
    actor_id: str
    target_id: str
    target_name: str
    clock: int | None
    order: int = 0
    alive: bool = True


@dataclass
class GameTimeline:
    game_id: str
    entries: list[Entry] = field(default_factory=list)
    kills: list[tuple[int, str, str, float | None, float | None]] = field(default_factory=list)
    objectives: list[tuple[int, str, str]] = field(default_factory=list)  # (clock, kind, team_id)
    positions: dict[str, list[tuple[int, float, float]]] = field(default_factory=dict)
    snapshot15: dict[str, int] | None = None  # id (team or player) -> netWorth at 15:00
    snapshot_clock: int | None = None
    last_clock: int = 0

    def draft(self) -> list[Entry]:
        return [
            e
            for e in self.entries
            if e.alive and e.type in ("team-picked-character", "team-banned-character")
        ]

    def early_items(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for e in self.entries:
            if e.alive and e.type == "player-purchased-item" and (e.clock or 0) <= EARLY_ITEM_SECONDS:
                out.setdefault(e.actor_id, []).append(e.target_name)
        return out


@dataclass
class Session:
    index: int
    final_state: dict | None = None
    merged: dict = field(default_factory=dict)
    games: dict[str, GameTimeline] = field(default_factory=dict)
    rollbacks: Counter = field(default_factory=Counter)
    unmatched_rollbacks: Counter = field(default_factory=Counter)
    rolled_back_games: list[str] = field(default_factory=list)
    event_count: int = 0

    @property
    def valid(self) -> bool:
        return bool(self.final_state and self.final_state.get("valid"))


def parse_feed(envelopes: Iterable[dict]) -> list[Session]:
    sessions: list[Session] = []
    session: Session | None = None
    last_seq = None
    for env in envelopes:
        seq = env.get("sequenceNumber")
        starts = any(e.get("type") == "grid-started-feed" for e in env.get("events", ()))
        if (
            session is None
            or starts
            and session.merged
            or (seq is not None and last_seq is not None and seq <= last_seq)
        ):
            session = Session(index=len(sessions) + 1)
            sessions.append(session)
        last_seq = seq
        for event in env.get("events", ()):
            _apply(session, event)
    return sessions


def _apply(s: Session, event: dict) -> None:
    etype = event.get("type", "")
    s.event_count += 1
    state = event.get("seriesState")
    if state:
        game_id, clock = _event_game_and_clock(s, state)
        if game_id and clock is not None:
            _maybe_snapshot(s, game_id, clock)
        if event.get("includesFullState"):
            s.merged = state
            s.final_state = state
        else:
            merge_state(s.merged, state)
    else:
        game_id, clock = _current_game(s)
    if "-!" in etype:
        _rollback(s, event)
        return
    if not game_id:
        return
    tl = s.games.setdefault(game_id, GameTimeline(game_id))
    if clock is not None:
        tl.last_clock = max(tl.last_clock, clock)
    actor, target = event.get("actor") or {}, event.get("target") or {}
    if etype in REVERSIBLE:
        tl.entries.append(
            Entry(etype, str(actor.get("id")), str(target.get("id")), _name(target), clock, s.event_count)
        )
    if clock is None:
        return
    _record_positions(tl, clock, actor, target)
    if etype == "player-killed-player":
        pos = _position(actor) or _position(target)
        tl.kills.append(
            (clock, _team_of(actor), _team_of(target), pos[0] if pos else None, pos[1] if pos else None)
        )
    elif etype.startswith(OBJECTIVE_PREFIX):
        tl.objectives.append((clock, etype[len(OBJECTIVE_PREFIX) :], _team_of(actor)))
    elif PLATE_MARKER in etype:
        tl.objectives.append((clock, "TurretPlate", _team_of(actor)))
    elif etype in TOWER_TYPES:
        tl.objectives.append((clock, "Tower", _team_of(actor)))


def _rollback(s: Session, event: dict) -> None:
    etype = event["type"]
    forward = etype.replace("-!", "-", 1)
    s.rollbacks[etype] += 1
    target = event.get("target") or {}
    if etype == "series-!started-game":
        # Undo the game start: drop everything that happened in-game, but keep draft actions,
        # because the feed rolls those back one by one with their own `!` events.
        gid = str(target.get("id"))
        old = s.games.pop(gid, None)
        if old is not None:
            s.games[gid] = GameTimeline(
                gid, entries=[e for e in old.entries if e.type != "player-purchased-item"]
            )
        s.rolled_back_games.append(gid)
        if s.merged.get("games"):
            s.merged["games"] = [g for g in s.merged["games"] if g.get("id") != gid]
        return
    if forward not in REVERSIBLE:
        return  # clock / pause rollbacks: the clock is always re-read from state
    actor_id = str((event.get("actor") or {}).get("id"))
    target_id = str(target.get("id"))
    # A `!` event undoes the most recent matching occurrence in the session. The partial state of a
    # rollback can name a different game id than the one it undoes (restarted drafts), so match on
    # (type, actor, target) across all games, newest first.
    candidates = [
        e
        for tl in s.games.values()
        for e in tl.entries
        if e.alive and e.type == forward and e.actor_id == actor_id and e.target_id == target_id
    ]
    if candidates:
        max(candidates, key=lambda e: e.order).alive = False
        return
    s.unmatched_rollbacks[etype] += 1


def _maybe_snapshot(s: Session, game_id: str, clock: int) -> None:
    """Freeze netWorth at 15:00 from the merged state as it stood *before* the event crossing 15:00."""
    tl = s.games.get(game_id)
    if tl is None or tl.snapshot15 is not None or clock <= GOLD_SNAPSHOT_SECONDS:
        return
    if tl.last_clock < GOLD_SNAPSHOT_MIN_SECONDS:
        tl.snapshot15 = {}
        return
    game = find_by_id(s.merged.get("games"), game_id)
    snap: dict[str, int] = {}
    for team in (game or {}).get("teams") or ():
        if team.get("netWorth") is not None:
            snap[str(team["id"])] = int(team["netWorth"])
        for p in team.get("players") or ():
            if p.get("netWorth") is not None:
                snap[str(p["id"])] = int(p["netWorth"])
    tl.snapshot15 = snap
    tl.snapshot_clock = tl.last_clock


def _event_game_and_clock(s: Session, state: dict) -> tuple[str | None, int | None]:
    games = state.get("games") or ()
    if games:
        g = games[-1]
        clock = (g.get("clock") or {}).get("currentSeconds")
        if clock is None:
            merged_game = find_by_id(s.merged.get("games"), g.get("id"))
            clock = ((merged_game or {}).get("clock") or {}).get("currentSeconds")
        return str(g.get("id")), clock
    return _current_game(s)


def _current_game(s: Session) -> tuple[str | None, int | None]:
    games = s.merged.get("games") or ()
    if not games:
        return None, None
    g = games[-1]
    return str(g.get("id")), (g.get("clock") or {}).get("currentSeconds")


def _record_positions(tl: GameTimeline, clock: int, *objs: dict) -> None:
    if not POSITION_WINDOW[0] <= clock <= POSITION_WINDOW[1]:
        return
    for obj in objs:
        if obj.get("type") != "player":
            continue
        pos = _position(obj)
        if pos:
            tl.positions.setdefault(str(obj.get("id")), []).append((clock, pos[0], pos[1]))


def _position(obj: dict) -> tuple[float, float] | None:
    pos = (((obj.get("state") or {}).get("game") or {}).get("position")) or None
    if pos and pos.get("x") is not None and pos.get("y") is not None:
        return float(pos["x"]), float(pos["y"])
    return None


def _team_of(obj: dict) -> str:
    if obj.get("type") == "team":
        return str(obj.get("id"))
    return str((obj.get("state") or {}).get("teamId"))


def _name(obj: dict) -> str:
    name = (obj.get("state") or {}).get("name") or (obj.get("stateDelta") or {}).get("name") or ""
    return name.strip()
