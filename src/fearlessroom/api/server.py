"""Local REST API plus the built web app. Run: `make serve` (UI at http://127.0.0.1:8000/, docs at /docs).

Draft sessions live in this process's memory and are lost on restart. Every draft response also
carries a `session_snapshot` (each branch's games and actions); a client that sends it back lets a
cold or stale process (a new serverless instance) replay the session instead of answering 404. `/assets/*` (content-hashed) is served with a one-year
immutable cache, `index.html` and `/api/*` with `Cache-Control: no-cache`. Every number returned comes from `data/aggregates/*.json`
(built by `make etl`) or `bench/results.json` (built by `make bench`).
"""

from __future__ import annotations

import json
import uuid
from dataclasses import asdict
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ..config import AGGREGATES_DIR, BENCH_RESULTS, CLOUD9_TEAM_ID, WEB_DIST
from ..corpus import public_draft
from ..engine.recommender import DraftEngine
from ..engine.state_machine import DraftError, SeriesState, Workspace

DISCLAIMER = (
    "FearlessRoom is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games "
    "or anyone officially involved in producing or managing Riot Games properties. Riot Games and all "
    "associated properties are trademarks or registered trademarks of Riot Games, Inc. Match data from "
    "GRID Esports GmbH under the Sky's The Limit 2026 hackathon license. Not affiliated with or endorsed "
    "by Cloud9 Esports, Inc. or JetBrains s.r.o."
)


IMMUTABLE = "public, max-age=31536000, immutable"


class NewSession(BaseModel):
    team_a: str = Field(description="team id or name")
    team_b: str
    best_of: int = 3
    blue_team: str | None = None
    first_pick_side: str = "blue"
    seed_series_id: str | None = Field(None, description="replay the first `seed_games` real games")
    seed_games: int = 0


SNAPSHOT_FIELD = Field(
    None, description="`session_snapshot` from the last draft response; replayed when this process lacks it"
)
MAX_BRANCHES = 8


class ActionIn(BaseModel):
    session_id: str
    session_snapshot: dict | None = SNAPSHOT_FIELD
    branch: str = "A"
    champion: str | None = None
    undo: bool = False
    finish_game_winner: str | None = None
    next_blue_team: str | None = None
    next_first_pick_side: str = "blue"


class BranchIn(BaseModel):
    session_id: str
    session_snapshot: dict | None = SNAPSHOT_FIELD
    from_branch: str = "A"
    new_branch: str = "B"


class RecommendIn(BaseModel):
    session_id: str
    session_snapshot: dict | None = SNAPSHOT_FIELD
    branch: str = "A"
    top_k: int = 5


class CompareIn(BaseModel):
    session_id: str
    session_snapshot: dict | None = SNAPSHOT_FIELD


def snapshot_of(ws: Workspace) -> dict:
    """Compact, JSON-safe copy of a workspace: per branch, each game's sides, champions in order and winner."""
    first = next(iter(ws.branches.values()))
    return {
        "v": 1,
        "team_a": first.team_a,
        "team_b": first.team_b,
        "best_of": first.best_of,
        "branches": {
            name: [
                {
                    "blue": g.blue_team,
                    "first_pick_side": g.first_pick_side,
                    "champions": [a.champion for a in g.actions],
                    "winner_side": g.winner_side,
                }
                for g in state.games
            ]
            for name, state in ws.branches.items()
        },
    }


def replay_snapshot(engine: DraftEngine, snap: dict) -> Workspace:
    """Rebuild a workspace through the state machine, so a replayed snapshot obeys every draft rule."""
    try:
        if snap.get("v") != 1:
            raise DraftError("bad_snapshot", "unsupported session_snapshot version")
        branches = snap["branches"]
        if not isinstance(branches, dict) or not 0 < len(branches) <= MAX_BRANCHES:
            raise DraftError("bad_snapshot", "session_snapshot needs 1 to 8 branches")
        a, b, best_of = str(snap["team_a"]), str(snap["team_b"]), int(snap["best_of"])
        out: dict[str, SeriesState] = {}
        for name, games in branches.items():
            if not isinstance(games, list) or not 0 < len(games) <= max(best_of, 1):
                raise DraftError("bad_snapshot", f"branch {name!r} has an invalid game list")
            first = games[0]
            state = engine.new_series(a, b, best_of, str(first["blue"]), str(first["first_pick_side"]))
            for i, g in enumerate(games):
                if str(g["blue"]) != state.current.blue_team:
                    raise DraftError("bad_snapshot", f"branch {name!r} game {i + 1} side mismatch")
                for champ in g["champions"]:
                    state = state.apply(str(champ))
                if g.get("winner_side") in ("blue", "red"):
                    c = state.current
                    winner = c.blue_team if g["winner_side"] == "blue" else c.red_team
                    nxt = games[i + 1] if i + 1 < len(games) else None
                    state = state.finish_game(
                        winner,
                        str(nxt["blue"]) if nxt else None,
                        str(nxt["first_pick_side"]) if nxt else "blue",
                    )
            if len(state.games) != len(games):
                raise DraftError("bad_snapshot", f"branch {name!r} game count mismatch")
            out[str(name)] = state
        return Workspace(out)
    except DraftError as e:
        raise DraftError("bad_snapshot", f"session_snapshot does not replay: {e}") from e
    except (KeyError, TypeError, ValueError, AttributeError) as e:
        raise DraftError("bad_snapshot", f"malformed session_snapshot: {e!r}") from e


def create_app(
    aggregates_dir: Path = AGGREGATES_DIR,
    bench_path: Path = BENCH_RESULTS,
    web_dist: Path = WEB_DIST,
    home_team: str = CLOUD9_TEAM_ID,
) -> FastAPI:
    app = FastAPI(title="FearlessRoom API", version="0.2.0", description=DISCLAIMER)
    # In-memory and per process: a restart drops every session. Snapshot URLs replay the actions instead.
    sessions: dict[str, Workspace] = {}

    @app.middleware("http")
    async def cache_headers(request: Request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/assets/") and response.status_code == 200:
            response.headers["Cache-Control"] = IMMUTABLE  # Vite content-hashed file names
        else:
            response.headers.setdefault("Cache-Control", "no-cache")  # index.html, /api/*, docs
        return response

    @lru_cache(maxsize=1)
    def engine() -> DraftEngine:
        return DraftEngine.load(aggregates_dir)

    @lru_cache(maxsize=8)
    def aggregate(name: str) -> dict:
        path = aggregates_dir / name
        if not path.exists():
            raise HTTPException(503, f"{name} missing: run `make etl`")
        return json.loads(path.read_text(encoding="utf-8"))

    def team_id(query: str) -> str:
        try:
            return engine().find_team(query)
        except KeyError:
            raise HTTPException(404, f"unknown team {query!r}") from None

    def workspace(session_id: str, snap: dict | None = None) -> Workspace:
        """This process's session, or the client's snapshot replayed when the process is cold or stale."""
        ws = sessions.get(session_id)
        if snap is not None and (ws is None or snapshot_of(ws) != snap):
            try:
                ws = replay_snapshot(engine(), snap)
            except DraftError as e:
                raise draft_error(e) from e
            sessions[session_id] = ws
        if ws is None:
            raise HTTPException(404, f"unknown session {session_id!r}")
        return ws

    def session_out(session_id: str, name: str, ws: Workspace) -> dict:
        return {
            "session_id": session_id,
            "branch": name,
            "state": state_view(ws.branches[name]),
            "session_snapshot": snapshot_of(ws),
        }

    def branch(ws: Workspace, name: str) -> SeriesState:
        if name not in ws.branches:
            raise HTTPException(404, f"unknown branch {name!r}")
        return ws.branches[name]

    def draft_error(e: DraftError) -> HTTPException:
        return HTTPException(422, {"code": e.code, "message": str(e)})

    def state_view(state: SeriesState) -> dict:
        eng = engine()
        g = state.current
        nxt = g.next_slot()
        return {
            "team_a": {"id": state.team_a, "name": eng.team_names.get(state.team_a)},
            "team_b": {"id": state.team_b, "name": eng.team_names.get(state.team_b)},
            "best_of": state.best_of,
            "score": {state.team_a: state.wins(state.team_a), state.team_b: state.wins(state.team_b)},
            "finished": state.finished,
            "fearless_locked": sorted(state.locked()),
            "games": [
                {
                    "game_number": x.game_number,
                    "blue_team": x.blue_team,
                    "red_team": x.red_team,
                    "first_pick_side": x.first_pick_side,
                    "winner_side": x.winner_side,
                    "actions": [asdict(a) for a in x.actions],
                }
                for x in state.games
            ],
            "next_slot": {"step": nxt[0], "kind": nxt[1], "side": nxt[2]} if nxt else None,
            "blue_win_prob": round(eng.win_probability(state, {}), 4),
        }

    @app.get("/api/health")
    def health() -> dict:
        eng = engine()
        return {
            "status": "ok",
            "games_loaded": len(eng.games),
            "champions": len(eng.history.champions),
            "model_weights": (aggregates_dir / "model_weights.json").exists(),
        }

    @app.get("/api/meta")
    def meta() -> dict:
        manifest = aggregate("etl_manifest.json")
        eng = engine()
        c9_eras = [e for e in eng.eras.get(home_team, []) if len(e.game_ids) >= 3]
        return {
            "manifest": {k: v for k, v in manifest.items() if k != "role_spotcheck_mismatches"},
            "champions": eng.history.champions,
            "champion_roles": eng.champion_roles,
            "default_preset": {
                "team_id": home_team,
                "team_name": eng.team_names.get(home_team),
                "era_id": c9_eras[-1].era_id if c9_eras else None,
            },
            "disclaimer": DISCLAIMER,
        }

    @app.get("/api/teams")
    def teams() -> list[dict]:
        eng = engine()
        out = []
        for tid, name in sorted(eng.team_names.items(), key=lambda kv: kv[1].lower()):
            games = [g for g in eng.games if tid in (g.blue.team_id, g.red.team_id)]
            out.append(
                {
                    "team_id": tid,
                    "name": name,
                    "games": len(games),
                    "last_game": games[-1].started_at[:10],
                    "last_event": games[-1].event,
                    "eras": [e.era_id for e in eng.eras.get(tid, []) if len(e.game_ids) >= 3],
                }
            )
        return out

    def pick_era(eras: list[dict], era: str) -> dict:
        if not eras:
            raise HTTPException(404, "team has no era with at least 3 games")
        if era == "latest":
            return eras[-1]
        found = next((e for e in eras if e["era_id"] == era), None)
        if found is None:
            raise HTTPException(404, f"unknown era {era!r}")
        return found

    @app.get("/api/teams/{team}/scouting")
    def scouting(team: str, era: str = "latest") -> dict:
        tid = team_id(team)
        eras = aggregate("player_pool_cliffs.json")["team_eras"].get(tid, [])
        chosen = pick_era(eras, era)
        return {
            "team_id": tid,
            "name": engine().team_names[tid],
            "available_eras": [
                {"era_id": e["era_id"], "start": e["start"][:10], "end": e["end"][:10], "games": e["games"]}
                for e in eras
            ],
            "series_pool_stress_matrix": chosen,
        }

    @app.get("/api/teams/{team}/macro")
    def macro(team: str, era: str = "latest") -> dict:
        tid = team_id(team)
        profile = aggregate("team_macro_profiles.json")["teams"].get(tid)
        if profile is None:
            raise HTTPException(404, "no macro profile")
        chosen = profile["overall"] if era == "all" else pick_era(profile["eras"], era)
        return {"team_id": tid, "name": profile["name"], "era": era, "macro_receipt": chosen}

    @app.get("/api/teams/{team}/brief")
    def brief(team: str, vs: str, best_of: int = 5) -> dict:
        """1-page prep brief: our matrix, their matrix and macro receipt, engine G1 target bans."""
        ours, theirs = team_id(team), team_id(vs)
        eng = engine()
        try:
            state = eng.new_series(ours, theirs, best_of, blue_team=ours)
            target_bans = eng.recommend(state, top_k=5)
        except DraftError as e:
            raise draft_error(e) from e
        return {
            "team": scouting(ours)["series_pool_stress_matrix"],
            "opponent": scouting(theirs)["series_pool_stress_matrix"],
            "opponent_macro": macro(theirs)["macro_receipt"],
            "game1_target_bans_for_team": target_bans,
            "opponent_pool_squeeze_now": eng.squeeze(state, theirs),
            "disclaimer": DISCLAIMER,
        }

    @lru_cache(maxsize=1)
    def series_index() -> dict[str, dict]:
        return {s["series_id"]: s for s in aggregate("draft_series.json")["series"]}

    @app.get("/api/series/{series_id}")
    def series(series_id: str) -> dict:
        """One real series: event, date, patch and every game's Fearless draft (proof receipt drawer)."""
        s = series_index().get(series_id)
        if s is None:
            raise HTTPException(404, f"unknown series {series_id!r}")
        games = public_draft(aggregate("draft_series.json"), s)
        for g in games:
            g["draft"] = [list(d) for d in g["draft"]]
            for side in ("blue", "red"):
                g[side]["players"] = [
                    {k: p[k] for k in ("name", "role", "champion")} for p in g[side]["players"]
                ]
        return {
            "series_id": s["series_id"],
            "event": s["event"],
            "stage": s["stage"],
            "date": s["date"],
            "format": f"best-of-{s['best_of']}",
            "games": games,
        }

    @app.get("/api/preset/default")
    def preset(vs: str | None = None) -> dict:
        """Login-free opening session: Cloud9 Kia mid-series, seeded from a real series of its latest era.

        Without `vs`: the latest series of the latest roster era that reached game 3 (Bo5 first).
        With `vs`: the latest multi-game series against that team, or a fresh game 1 if none exists.
        """
        eng = engine()
        ours = home_team
        eras = [e for e in eng.eras.get(ours, []) if len(e.game_ids) >= 3]
        mine = [
            games for sid, games in eng.series_games.items() if games[0].side_of(ours) and len(games) >= 2
        ]
        mine.sort(key=lambda games: games[0].started_at)
        if vs is None:
            latest = set(eras[-1].series_ids) if eras else set()
            pool = [g for g in mine if g[0].series_id in latest and len(g) >= 3]
            chosen = max(pool, key=lambda g: (g[0].best_of, g[0].started_at), default=None)
        else:
            theirs = team_id(vs)
            pool = [g for g in mine if g[0].side_of(theirs)]
            chosen = pool[-1] if pool else None
        if chosen is None:
            if vs is None:
                raise HTTPException(503, "no multi-game series for the home team in the corpus")
            return {
                "team": {"id": ours, "name": eng.team_names[ours]},
                "opponent": {"id": theirs, "name": eng.team_names[theirs]},
                "best_of": 5,
                "era_id": eras[-1].era_id if eras else None,
                "seed": None,
            }
        first = chosen[0]
        opp = first.red.team_id if first.blue.team_id == ours else first.blue.team_id
        played = min(2, len(chosen) - 1)
        live_game = chosen[played]
        prior_locks = {
            p.champion for g in chosen[:played] for side in ("blue", "red") for p in g.team(side).players
        }
        opening_bans: list[str] = []
        # Under standard LoL order (Blue = First pick, B1 first), if our team starts on Red side
        # log Blue's real opening ban from this game so the war room opens on our R1 decision (Step 2).
        if live_game.red.team_id == ours:
            blue_b1 = next(
                (
                    champ
                    for _seq, kind, side, champ in live_game.draft
                    if kind == "ban" and side == "blue" and champ not in prior_locks
                ),
                None,
            )
            if blue_b1:
                opening_bans.append(blue_b1)
        return {
            "team": {"id": ours, "name": eng.team_names[ours]},
            "opponent": {"id": opp, "name": eng.team_names[opp]},
            "best_of": first.best_of,
            "era_id": next((e.era_id for e in eras if first.series_id in e.series_ids), None),
            "seed": {
                "series_id": first.series_id,
                "event": first.event,
                "stage": first.stage,
                "date": first.scheduled_start[:10],
                "games_played": played,
                "games_in_series": len(chosen),
                "opening_bans": opening_bans,
            },
        }

    @app.post("/api/draft/session")
    def new_session(body: NewSession) -> dict:
        eng = engine()
        a, b = team_id(body.team_a), team_id(body.team_b)
        blue = team_id(body.blue_team) if body.blue_team else None
        try:
            if body.seed_series_id:
                try:
                    state = eng.replay_series(body.seed_series_id, body.seed_games, team_a=a)
                except KeyError:
                    raise HTTPException(404, f"unknown series {body.seed_series_id!r}") from None
                if state.team_b != b:
                    raise DraftError("unknown_team", f"{body.team_b!r} did not play this series")
            else:
                state = eng.new_series(a, b, body.best_of, blue, body.first_pick_side)
        except DraftError as e:
            raise draft_error(e) from e
        sid = uuid.uuid4().hex[:12]
        sessions[sid] = Workspace({"A": state})
        return session_out(sid, "A", sessions[sid])

    @app.post("/api/draft/action")
    def action(body: ActionIn) -> dict:
        ws = workspace(body.session_id, body.session_snapshot)
        state = branch(ws, body.branch)
        try:
            if body.undo:
                state = state.undo()
            elif body.finish_game_winner:
                nxt_blue = team_id(body.next_blue_team) if body.next_blue_team else None
                state = state.finish_game(
                    team_id(body.finish_game_winner), nxt_blue, body.next_first_pick_side
                )
            elif body.champion:
                state = state.apply(body.champion)
            else:
                raise DraftError("empty_action", "send champion, undo or finish_game_winner")
        except DraftError as e:
            raise draft_error(e) from e
        ws.branches[body.branch] = state
        return session_out(body.session_id, body.branch, ws)

    @app.post("/api/draft/branch")
    def fork(body: BranchIn) -> dict:
        ws = workspace(body.session_id, body.session_snapshot)
        if len(ws.branches) >= MAX_BRANCHES:
            raise draft_error(DraftError("bad_format", f"at most {MAX_BRANCHES} branches"))
        try:
            ws.fork(body.from_branch, body.new_branch)
        except DraftError as e:
            raise draft_error(e) from e
        return session_out(body.session_id, body.new_branch, ws)

    @app.post("/api/draft/recommend")
    def recommend(body: RecommendIn) -> dict:
        ws = workspace(body.session_id, body.session_snapshot)
        state = branch(ws, body.branch)
        eng = engine()
        try:
            rec = eng.recommend(state, top_k=body.top_k)
        except DraftError as e:
            raise draft_error(e) from e
        rec["pool_squeeze"] = {t: eng.squeeze(state, t) for t in (state.team_a, state.team_b)}
        return rec

    @app.get("/api/draft/compare")
    def compare(session_id: str) -> dict:
        """Plan A / Plan B board: every branch side by side with locks, pool squeeze and win probability."""
        return board(workspace(session_id))

    @app.post("/api/draft/compare")
    def compare_post(body: CompareIn) -> dict:
        """Same board as `GET /api/draft/compare`, replaying `session_snapshot` on a cold process."""
        return board(workspace(body.session_id, body.session_snapshot))

    def board(ws: Workspace) -> dict:
        eng = engine()
        out = {}
        for name, state in ws.branches.items():
            entry: dict = {
                "state": state_view(state),
                "pool_squeeze": {t: eng.squeeze(state, t) for t in (state.team_a, state.team_b)},
                "next_game_pool_squeeze": {
                    t: eng.squeeze(state, t, carry_over_only=True) for t in (state.team_a, state.team_b)
                },
                "locks_carried": len(state.locked()) + len(state.current.picks()),
            }
            if name == "A" and "B" not in ws.branches and not state.finished and not state.current.complete:
                preview = eng.pinch_pick_preview(state, state.team_a)
                if preview is not None:
                    entry["pinch_preview"] = preview
            out[name] = entry
        return out

    @app.get("/api/bench")
    def bench() -> dict:
        if not bench_path.exists():
            raise HTTPException(503, "bench/results.json missing: run `make bench`")
        return json.loads(bench_path.read_text(encoding="utf-8"))

    if (web_dist / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=web_dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def web_app(path: str) -> FileResponse:
            """Built web app (`make build-web`); unknown non-API paths fall back to index.html."""
            if path.startswith("api/"):
                raise HTTPException(404, f"unknown endpoint /{path}")
            file = (web_dist / path).resolve()
            if path and file.is_file() and file.is_relative_to(web_dist.resolve()):
                return FileResponse(file)
            return FileResponse(web_dist / "index.html")

    return app


app = create_app()
