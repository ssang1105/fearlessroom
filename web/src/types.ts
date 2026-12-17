// Shapes returned by the FastAPI backend (see docs/api-contract.md). Every rendered number comes from these.

export type Role = "TOP" | "JNG" | "MID" | "BOT" | "SUP";
export const ROLES: Role[] = ["TOP", "JNG", "MID", "BOT", "SUP"];
export type Side = "blue" | "red";
export type BranchName = "A" | "B";

export interface TeamRef {
  id: string;
  name: string;
}

export interface TeamSummary {
  team_id: string;
  name: string;
  games: number;
  last_game: string;
  last_event: string;
  eras: string[];
}

export interface Meta {
  manifest: {
    total_series_scanned: number;
    valid_series: number;
    total_valid_games: number;
    data_date_range?: [string, string];
    [k: string]: unknown;
  };
  champions: string[];
  champion_roles: Record<string, Role>;
  default_preset: { team_id: string; team_name: string; era_id: string | null };
  disclaimer: string;
}

export interface Preset {
  team: TeamRef;
  opponent: TeamRef;
  best_of: number;
  era_id: string | null;
  seed: {
    series_id: string;
    event: string;
    stage: string;
    date: string;
    games_played: number;
    games_in_series: number;
    opening_bans?: string[];
  } | null;
}

export interface MeanCI {
  n: number;
  mean: number | null;
  ci95: [number, number] | null;
}

export interface CliffSplit {
  n: number;
  wins: number;
  win_rate_eb: number;
  win_rate_ci95: [number, number];
  lane_gd15: MeanCI;
  low_sample: boolean;
}

export interface ComfortChamp {
  champion: string;
  n: number;
  wins: number;
  win_rate_eb: number;
  comfort: number;
  low_sample: boolean;
  evidence_series_ids: string[];
}

export interface RoleCell {
  player_id: string;
  name: string;
  games: number;
  primary_role: Role;
  pool_depth: number;
  distinct_champions: number;
  top_champions: ComfortChamp[];
  pool_cliff: {
    g1_g2: CliffSplit;
    g3_g5: CliffSplit;
    cliff_win_rate_pp: number | null;
    cliff_lane_gd15: number | null;
    low_sample: boolean;
    evidence_series_ids_g3_plus: string[];
  };
}

export interface StressMatrix {
  era_id: string;
  start: string;
  end: string;
  events: string[];
  games: number;
  series_ids: string[];
  lineup: { role: Role; player_id: string; name: string }[];
  matrix: Record<Role, RoleCell>;
}

export interface EraSummary {
  era_id: string;
  start: string;
  end: string;
  games: number;
}

export interface Scouting {
  team_id: string;
  name: string;
  available_eras: EraSummary[];
  series_pool_stress_matrix: StressMatrix;
}

export interface Centroid {
  t_from: number;
  t_to: number;
  x: number;
  y: number;
  n: number;
}

export interface PathCluster {
  n_games: number;
  centroids: Centroid[];
}

export interface MacroReceipt {
  era_id?: string;
  games: number;
  objectives_by_14m: {
    void_grubs_avg_ours: number;
    void_grubs_avg_theirs: number;
    turret_plates_avg_ours: number;
    turret_plates_avg_theirs: number;
    first_dragon_rate: number;
    first_dragon_by_14m_rate: number;
    first_neutral_priority: Record<string, number>;
  };
  networth_diff_15: MeanCI & { median: number | null };
  jungle_path_1m_4m: {
    start_side: { topside: number; botside: number };
    centroids: { blue: Centroid[]; red: Centroid[] };
    clusters?: Record<Side, { topside: PathCluster; botside: PathCluster }>;
  };
  first_blood: { n: number; rate_eb: number };
  evidence: { series_ids: string[]; date_range: [string, string] | null; events: string[] };
}

export interface Macro {
  team_id: string;
  name: string;
  era: string;
  macro_receipt: MacroReceipt;
}

export interface DraftAction {
  step: number;
  label: string;
  kind: "ban" | "pick";
  side: Side;
  champion: string;
}

export interface GameState {
  game_number: number;
  blue_team: string;
  red_team: string;
  first_pick_side: Side;
  winner_side: Side | null;
  actions: DraftAction[];
}

export interface SeriesState {
  team_a: TeamRef;
  team_b: TeamRef;
  best_of: number;
  score: Record<string, number>;
  finished: boolean;
  fearless_locked: string[];
  games: GameState[];
  next_slot: { step: number; kind: "ban" | "pick"; side: Side } | null;
}

export interface RolePool {
  player_id: string;
  name: string;
  role: Role;
  remaining_pool_pct: number;
  top_comfort: { champion: string; comfort: number; n: number; status: string; low_sample: boolean }[];
}

export interface Squeeze {
  roles: Record<Role, RolePool>;
  tightest_role: Role;
  tightest_remaining_pct: number;
}

export interface Recommendation {
  rank: number;
  champion: string;
  model_share: number;
  pinch: {
    opp_pool_loss_pp: number;
    opp_role_hit: Role;
    our_pool_loss_pp: number;
    our_role_hit: Role;
    asymmetric_attrition_pp: number;
    pinch_score: number;
    games_left_after_this: number;
  } | null;
  evidence: {
    n_games_field: number;
    team: string;
    team_picks_n: number;
    player: string;
    player_role: Role;
    player_games_n: number;
    player_wins_n: number;
    sample_series_ids: string[];
    event_names: string[];
    date_range: [string, string] | null;
    low_sample_warning: boolean;
  };
}

export interface RecommendResponse {
  game_number: number;
  step: number;
  kind: "ban" | "pick";
  acting_side: Side;
  acting_team: string;
  recommendations: Recommendation[];
  pool_squeeze: Record<string, Squeeze>;
}

export interface PinchPreview {
  champion: string;
  side: Side;
  label: string;
  step: number;
  team_id: string;
  pinch: NonNullable<Recommendation["pinch"]>;
  locks_carried: number;
  pool_squeeze: Record<string, Squeeze>;
  next_game_pool_squeeze: Record<string, Squeeze>;
}

export interface CompareBranch {
  state: SeriesState;
  pool_squeeze: Record<string, Squeeze>;
  next_game_pool_squeeze?: Record<string, Squeeze>;
  locks_carried?: number;
  pinch_preview?: PinchPreview;
}

export type Compare = Partial<Record<BranchName, CompareBranch>>;

export interface SeriesReceipt {
  series_id: string;
  event: string;
  stage: string;
  date: string;
  format: string;
  games: {
    game_number: number;
    patch: string | null;
    first_pick_side: Side | null;
    winner_side: Side;
    blue: ReceiptSide;
    red: ReceiptSide;
  }[];
}

export interface ReceiptSide {
  team_id: string;
  name: string;
  won: boolean;
  picks: string[];
  bans: string[];
  players: { name: string; role: Role; champion: string }[];
}

export interface Brief {
  team: StressMatrix;
  opponent: StressMatrix;
  opponent_macro: MacroReceipt;
  game1_target_bans_for_team: RecommendResponse;
  opponent_pool_squeeze_now: Squeeze;
  disclaimer: string;
}

export interface AcceptanceRow {
  value: number;
  threshold: string;
  passed: boolean;
}

export interface Bench {
  headline: Record<string, unknown> & {
    walk_forward_g3_plus_games: number;
    top5_pick_recall_g3_plus: Record<string, number>;
    top5_ban_recall_g3_plus: Record<string, number>;
    g3_plus_recall5_gain_pp_vs_b0: number;
    g3_plus_recall5_gain_pp_vs_b1: number;
    win_prob_brier: Record<string, number>;
    win_prob_ece: number;
    holdout_2026_g3_plus_games: number;
    holdout_2026_g3_plus_recall5_gain_pp_vs_b0: number;
    holdout_2026_g3_plus_recall5_gain_pp_vs_b1: number;
  };
  acceptance: Record<string, AcceptanceRow | boolean>;
  corpus: {
    total_series_scanned: number;
    valid_series_count: number;
    total_valid_games: number;
    g3_plus_games: number;
    data_date_range: [string, string];
  };
}

export interface DraftErrorBody {
  code: string;
  message: string;
}
