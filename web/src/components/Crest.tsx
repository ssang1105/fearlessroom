import { initials } from "../domain";
import type { Role } from "../types";
import { Lock, RoleIcon } from "./Icons";

// Muted broadcast hues; a champion always gets the same one. Drawn locally, so nothing breaks offline.
const HUES = [196, 214, 232, 168, 150, 28, 40, 352, 8, 268, 284, 188];

function hue(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

interface Props {
  champion: string;
  size?: number;
  role?: Role;
  side?: "blue" | "red";
  lockedGame?: number;
  banned?: boolean;
}

/** License-safe champion crest: faceted geometric tile, initials, lane emblem and lock state. */
export function Crest({ champion, size = 40, role, side, lockedGame, banned }: Props) {
  const h = hue(champion);
  const cls = ["crest", side && `crest--${side}`, lockedGame && "crest--locked", banned && "crest--banned"]
    .filter(Boolean)
    .join(" ");
  return (
    <span
      className={cls}
      style={{ width: size, height: size, "--h": h, fontSize: Math.round(size * 0.36) } as React.CSSProperties}
      title={champion}
    >
      <svg className="crest__facet" viewBox="0 0 40 40" aria-hidden>
        <path d="M0 0h40v14L14 40H0z" fill={`hsl(${h} 38% 34%)`} />
        <path d="M40 14v26H14z" fill={`hsl(${h} 42% 22%)`} />
        <path d="M0 0l40 0-26 40" fill="none" stroke={`hsl(${h} 50% 58% / .35)`} strokeWidth="1" />
      </svg>
      <span className="crest__ini">{initials(champion)}</span>
      {role && !lockedGame && (
        <span className="crest__role">
          <RoleIcon role={role} size={Math.max(9, Math.round(size * 0.26))} />
        </span>
      )}
      {lockedGame && (
        <span className="crest__lock">
          <Lock size={Math.max(9, Math.round(size * 0.26))} />
        </span>
      )}
    </span>
  );
}
