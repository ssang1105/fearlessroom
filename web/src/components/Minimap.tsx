import type { Centroid, MacroReceipt } from "../types";

const MAP = 15000; // Summoner's Rift game units, blue base bottom-left
const PAD = 8;
const SIZE = 120;
const x = (u: number) => PAD + (u / MAP) * (SIZE - 2 * PAD);
const y = (u: number) => SIZE - PAD - (u / MAP) * (SIZE - 2 * PAD);
const BARON_PIT = { x: 5007, y: 10471 }; // void grubs spawn here before 14:00
const DRAGON_PIT = { x: 9866, y: 4414 };

function path(cs: Centroid[]): string {
  return cs.map((c, i) => `${i ? "L" : "M"} ${x(c.x).toFixed(1)} ${y(c.y).toFixed(1)}`).join(" ");
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Abstract rift with the jungler's real 30-second position centroids from 1:00 to 4:00. */
export function Minimap({ macro, size = 132 }: { macro: MacroReceipt; size?: number }) {
  const { centroids } = macro.jungle_path_1m_4m;
  return (
    <svg
      className="minimap"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      width={size}
      height={size}
      role="img"
      aria-label="Early jungle pathing, 1 to 4 minutes"
      data-testid="minimap"
    >
      <rect x="2" y="2" width={SIZE - 4} height={SIZE - 4} rx="6" fill="#0E141D" stroke="#243247" />
      <path d={`M ${PAD + 6} ${SIZE - PAD - 4} L ${PAD + 6} ${PAD + 6} L ${SIZE - PAD - 4} ${PAD + 6}`} fill="none" stroke="#243247" strokeWidth="4" strokeLinejoin="round" />
      <path d={`M ${PAD + 4} ${SIZE - PAD - 6} L ${SIZE - PAD - 6} ${SIZE - PAD - 6} L ${SIZE - PAD - 6} ${PAD + 4}`} fill="none" stroke="#243247" strokeWidth="4" strokeLinejoin="round" />
      <line x1={PAD + 8} y1={SIZE - PAD - 8} x2={SIZE - PAD - 8} y2={PAD + 8} stroke="#243247" strokeWidth="3" strokeDasharray="3 3" />
      <line x1={PAD + 14} y1={PAD + 14} x2={SIZE - PAD - 14} y2={SIZE - PAD - 14} stroke="#16314A" strokeWidth="9" strokeLinecap="round" />
      <rect x={PAD} y={SIZE - PAD - 16} width="16" height="16" rx="3" fill="#0C293B" stroke="#00A8E8" strokeWidth="1" />
      <rect x={SIZE - PAD - 16} y={PAD} width="16" height="16" rx="3" fill="#33171D" stroke="#E5484D" strokeWidth="1" />
      <circle cx={x(BARON_PIT.x)} cy={y(BARON_PIT.y)} r="4.5" fill="#0D2922" stroke="#10B981" strokeWidth="1.2" />
      <text x={x(BARON_PIT.x) - 6} y={y(BARON_PIT.y) - 7} className="minimap__lbl" fill="#10B981">GRUBS</text>
      <circle cx={x(DRAGON_PIT.x)} cy={y(DRAGON_PIT.y)} r="4.5" fill="#2D210E" stroke="#F59E0B" strokeWidth="1.2" />
      <text x={x(DRAGON_PIT.x) - 4} y={y(DRAGON_PIT.y) + 12} className="minimap__lbl" fill="#F59E0B">DRG</text>
      {(["blue", "red"] as const).map((side) => {
        const cs = centroids[side];
        if (cs.length < 2) return null;
        const color = side === "blue" ? "#00A8E8" : "#E5484D";
        const last = cs[cs.length - 1];
        return (
          <g key={side} data-testid={`path-${side}`}>
            <path d={path(cs)} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={side === "red" ? "4 2.5" : undefined} opacity="0.95" />
            {cs.map((c) => (
              <circle key={c.t_from} cx={x(c.x)} cy={y(c.y)} r={1.6 + Math.min(2.4, c.n / 15)} fill={color}>
                <title>{`${side} side ${clock(c.t_from)}-${clock(c.t_to)} · n=${c.n}`}</title>
              </circle>
            ))}
            <circle cx={x(last.x)} cy={y(last.y)} r="4.6" fill="none" stroke={color} strokeWidth="1.4" />
          </g>
        );
      })}
    </svg>
  );
}
