# FearlessRoom API contract (Stage 2, v0.2.0)

Base URL `http://127.0.0.1:8000` (`make serve`). The same server serves the built war room UI (`web/dist`, built by `make build-web`) at `/`; any non-`/api` path falls back to `index.html`, and unknown `/api/*` paths stay `404`. JSON in and out. OpenAPI UI at `/docs`. Every `{team}` path parameter accepts a GRID team id (`47351`) or a name (`Cloud9 Kia`, case-insensitive, substring match). Errors: `404 {"detail": "..."}` for unknown ids, `422 {"detail": {"code": "...", "message": "..."}}` for illegal draft actions, `503` when `make etl` or `make bench` has not been run.

Sessions and caching: draft sessions (`/api/draft/*`) live in the server process's memory and are not persisted; every draft response carries a `session_snapshot` that the client sends back, so a restarted or cold process replays the session instead of losing it (see Draft sessions). The web UI's Snapshot URL keeps the action list for sharing. Every `/api/*` response and `index.html` carry `Cache-Control: no-cache`; content-hashed `/assets/*` files carry `Cache-Control: public, max-age=31536000, immutable`.

Win probability: `blue_win_prob` (in every `state`) and `blue_win_prob_if_picked` / `win_prob_delta_for_acting_side_pp` (in `/api/draft/recommend`) are calibrated API fields, scored in `bench/results.json`. The web UI deliberately does not render a generic Blue/Red win-rate readout (coach UX spec); `web/scripts/verify_ui.mjs` asserts its absence.

Draft error codes: `unknown_champion`, `already_picked`, `already_banned`, `fearless_locked`, `draft_complete`, `draft_incomplete`, `irregular_draft`, `series_over`, `unknown_team`, `bad_format`, `nothing_to_undo`, `unknown_branch`, `branch_exists`, `empty_action`, `bad_snapshot`.

## Read-only

| Method and path | Returns |
|---|---|
| `GET /api/health` | `{status, games_loaded, champions, model_weights}` |
| `GET /api/meta` | `{manifest, champions[], champion_roles{champion: role}, default_preset{team_id, team_name, era_id}, disclaimer}`. The default preset is Cloud9 Kia, latest roster era. `champion_roles` is the most common role each champion was played in. |
| `GET /api/teams` | `[{team_id, name, games, last_game, last_event, eras[]}]` |
| `GET /api/teams/{team}/scouting?era=latest\|<era_id>` | `{team_id, name, available_eras[], series_pool_stress_matrix}` (see below) |
| `GET /api/teams/{team}/macro?era=latest\|all\|<era_id>` | `{team_id, name, era, macro_receipt}` (see below) |
| `GET /api/teams/{team}/brief?vs={team}&best_of=5` | 1-page prep brief: `{team, opponent, opponent_macro, game1_target_bans_for_team, opponent_pool_squeeze_now, disclaimer}` |
| `GET /api/series/{series_id}` | One real GRID series: `{series_id, event, stage, date, format, games[]}`. Each game is `{game_number, patch, first_pick_side, winner_side, blue, red, draft[]}` with `blue`/`red` = `{team_id, name, won, picks[], bans[], players[{name, role, champion}]}` and `draft` = `[[step, kind, side, champion]]`. Decoded from the public summary `data/aggregates/draft_series.json`: `date` is a day, there are no GRID game ids, timestamps or durations. `404` for an unknown id. |
| `GET /api/preset/default?vs={team}` | `{team, opponent, best_of, era_id, seed}` (below). The UI opens on this. |
| `GET /api/bench` | full `bench/results.json` |

### `GET /api/preset/default`

Without `vs`: the home team's (Cloud9 Kia) longest, most recent series in its latest roster era that went at least three games. With `vs`: the latest multi-game series against that team, or `seed: null` with `best_of: 5` when the two never met.

```jsonc
{
  "team": {"id": "<team_id>", "name": "..."}, "opponent": {"id": "...", "name": "..."},
  "best_of": <int>, "era_id": "<team_id>-e<k>",
  "seed": {"series_id": "<GRID series id>", "event": "...", "stage": "...", "date": "<date>",
           "games_played": <int>,       // min(2, games_in_series - 1): the session opens at the next game
           "games_in_series": <int>}
}
```

### `series_pool_stress_matrix`

```jsonc
{
  "era_id": "<team_id>-e<k>", "start": "...", "end": "...", "events": ["..."], "games": <int>,
  "series_ids": ["..."],
  "lineup": [{"role": "TOP", "player_id": "...", "name": "..."}],
  "matrix": {
    "TOP": {
      "player_id": "...", "name": "...", "games": <int>, "primary_role": "TOP",
      "pool_depth": <int>,              // champions played at least twice in the era
      "distinct_champions": <int>,
      "top_champions": [{"champion": "...", "n": <int>, "wins": <int>, "win_rate_eb": <float>, "comfort": <float>,
                         "low_sample": false, "evidence_series_ids": ["..."]}],
      "pool_cliff": {
        "g1_g2": {"n": <int>, "wins": <int>, "win_rate_eb": <float>, "win_rate_ci95": [<float>, <float>],
                  "lane_gd15": {"n": <int>, "mean": <float>, "ci95": [<float>, <float>]}, "low_sample": false},
        "g3_g5": {"...": "same shape"},
        "cliff_win_rate_pp": <float>,  // G3-5 minus G1-2, EB-shrunk
        "cliff_lane_gd15": <float>,   // netWorth vs lane opponent at 15:<int>, G3-5 minus G1-2
        "low_sample": false,
        "evidence_series_ids_g3_plus": ["..."]
      }
    }
  }
}
```

### `macro_receipt`

```jsonc
{
  "games": <int>,
  "side_win_rate": {"blue": {"n": <int>, "wins": <int>, "win_rate_eb": <float>, "ci95": [<float>, <float>]}, "red": {"...": "..."}},
  "first_blood": {"n": <int>, "ours": <int>, "rate_eb": <float>, "ci95": [...], "our_regions": {"jungle": <int>}, "median_time_s": <int>},
  "early_skirmish_2m30_4m30": {"our_kills_by_region": {...}, "their_kills_by_region": {...}, "top_vs_bot_bias": <float>, "n_kills": <int>},
  "objectives_by_14m": {"void_grubs_avg_ours": <float>, "void_grubs_avg_theirs": <float>, "turret_plates_avg_ours": <float>,
                        "turret_plates_avg_theirs": <float>, "first_dragon_rate": <float>, "first_dragon_by_14m_rate": <float>,
                        "first_neutral_priority": {"Dragon": <int>, "VoidGrub": <int>}},
  "rift_herald_first_rate": <float>,
  "first_tower": {"rate": <float>, "median_time_s": <int>},
  "baron": {"share_of_barons": <float>, "control_rate": <float>, "games_with_baron": <int>},
  "networth_diff_15": {"n": <int>, "mean": <float>, "ci95": [...], "median": <float>, "p25": <float>, "p75": <float>},
  "jungle_path_1m_4m": {"start_side": {"topside": <int>, "botside": <int>},
                        "centroids": {"blue": [{"t_from": <int>, "t_to": <int>, "x": <int>, "y": <int>, "n": <int>}], "red": [...]},
                        "clusters": {"blue": {"topside": {"n_games": <int>, "centroids": [...]}, "botside": {"...": "..."}}, "red": {"...": "..."}}},
  "evidence": {"series_ids": ["..."], "date_range": ["<date>", "<date>"], "events": ["..."]}
}
```

Map coordinates are Summoner's Rift game units (blue base bottom-left, red base top-right, about 0 to 15000 on both axes). Real values come from `data/aggregates/team_macro_profiles.json`.

## Draft sessions (in memory, stateless-safe)

| Method and path | Body | Returns |
|---|---|---|
| `POST /api/draft/session` | `{team_a, team_b, best_of: 1\|3\|5, blue_team?, first_pick_side?: "blue"\|"red", seed_series_id?, seed_games?: 0}` | `{session_id, branch: "A", state, session_snapshot}` |
| `POST /api/draft/action` | `{session_id, session_snapshot?, branch?, champion}` or `{..., undo: true}` or `{..., finish_game_winner, next_blue_team?, next_first_pick_side?}` | `{session_id, branch, state, session_snapshot}` |
| `POST /api/draft/branch` | `{session_id, session_snapshot?, from_branch: "A", new_branch: "B"}` | `{session_id, branch, state, session_snapshot}` |
| `POST /api/draft/recommend` | `{session_id, session_snapshot?, branch?, top_k?: 5}` | recommendation (below) plus `pool_squeeze` for both teams |
| `POST /api/draft/compare` | `{session_id, session_snapshot?}` | `{<branch>: {state, pool_squeeze, next_game_pool_squeeze, locks_carried, pinch_preview?}}` for the Plan A / Plan B board |
| `GET /api/draft/compare?session_id=` | | same board, from this process's memory only |

Stateless fallback: `session_snapshot` is `{v: 1, team_a, team_b, best_of, branches: {<branch>: [{blue, first_pick_side, champions[], winner_side}]}}`. Send the latest one back with every draft call. When the process does not hold `session_id` (a cold serverless instance, a restart) or holds an older copy, it replays the snapshot through the state machine, so every rule still applies (`422 fearless_locked` included) and a snapshot that breaks a rule is `422 bad_snapshot`. Without a snapshot an unknown `session_id` stays `404`.

### `state`

```jsonc
{
  "team_a": {"id": "<team_id>", "name": "<team name>"}, "team_b": {"id": "...", "name": "..."},
  "best_of": <int>, "score": {"<team_id>": <int>, "...": <int>}, "finished": false,
  "fearless_locked": ["..."],               // every pick of earlier games, both teams
  "games": [{"game_number": <int>, "blue_team": "...", "red_team": "...", "first_pick_side": "blue", "winner_side": null,
             "actions": [{"step": <int>, "label": "BB1", "kind": "ban", "side": "blue", "champion": "..."}]}],
  "next_slot": {"step": <int>, "kind": "ban", "side": "red"},
  "blue_win_prob": <float>
}
```

### recommendation

```jsonc
{
  "game_number": <int>, "step": <int>, "kind": "ban", "acting_side": "blue", "acting_team": "<team_id>",
  "blue_win_prob": <float>, "fearless_locked": [],
  "recommendations": [{
    "rank": <int>, "champion": "...", "model_share": <float>,
    "pinch": {"opp_pool_loss_pp": <float>, "opp_role_hit": "JNG", "our_pool_loss_pp": <float>, "our_role_hit": "JNG",
              "asymmetric_attrition_pp": <float>, "pinch_score": <float>, "games_left_after_this": <int>},
    "blue_win_prob_if_picked": <float>,                   // picks only
    "win_prob_delta_for_acting_side_pp": <float>,          // picks only
    "evidence": {"n_games_field": <int>, "team": "...", "team_picks_n": <int>, "player": "...", "player_role": "JNG",
                 "player_games_n": <int>, "player_wins_n": <int>, "sample_series_ids": ["..."], "event_names": ["..."],
                 "date_range": ["<date>", "<date>"], "low_sample_warning": false}
  }],
  "pool_squeeze": {"<team_id>": {"roles": {"TOP": {"player_id": "...", "name": "...", "role": "TOP", "remaining_pool_pct": <float>,
                   "top_comfort": [{"champion": "...", "comfort": <float>, "n": <int>, "status": "open", "low_sample": false}]}},
                   "tightest_role": "JNG", "tightest_remaining_pct": <float>}}
}
```

With `seed_series_id`, the session replays the first `seed_games` real drafts of that GRID series (real picks, bans, winners, and the next game's real blue side and first-pick side), so the Fearless lock list holds every champion actually picked. `team_a` and `team_b` must both have played in the series (`422 unknown_team` otherwise); an unknown series is `404`; `seed_games` outside `0..games_in_series-1` is `422 bad_format`.

For bans, `evidence` describes the opponent player most comfortable on the champion (the ban target); for picks it describes our player. `pinch_score` = `asymmetric_attrition_pp` x games that can still follow this one.
