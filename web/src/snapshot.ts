import type { BranchName } from "./types";

export type View = "warroom" | "branch" | "macro" | "bench";

/** Everything needed to rebuild a session: the real seed series plus every action taken per branch. */
export interface Snapshot {
  v: 1;
  team: string;
  opp: string;
  era: string | null;
  bestOf: number;
  seed: { id: string; games: number } | null;
  branch: BranchName;
  view: View;
  // "c:<champion>" applies a ban/pick, "w:<team_id>" records a game winner. Lists start at the seed.
  ops: { A: string[]; B?: string[] };
}

const PREFIX = "#s=";

export function encodeSnapshot(s: Snapshot): string {
  const bytes = new TextEncoder().encode(JSON.stringify(s));
  const b64 = btoa(String.fromCharCode(...bytes));
  return PREFIX + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeSnapshot(hash: string): Snapshot | null {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    const b64 = hash.slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const s = JSON.parse(new TextDecoder().decode(bytes)) as Snapshot;
    return s.v === 1 && s.team && s.opp && Array.isArray(s.ops?.A) ? s : null;
  } catch {
    return null;
  }
}
