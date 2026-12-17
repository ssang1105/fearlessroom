import type { Centroid, MacroReceipt } from "../types";

const MAP = 15000; // Summoner's Rift game units, blue base bottom-left
const BARON_PIT = { x: 5007, y: 10471 }; // Void grubs spawn here before 14:00
const DRAGON_PIT = { x: 9866, y: 4414 };

type Variant = "rail" | "large" | "compact";

interface Props {
  macro: MacroReceipt;
  variant?: Variant;
  size?: number;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function buildSmoothPath(pts: { px: number; py: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)} L ${pts[1].px.toFixed(1)} ${pts[1].py.toFixed(1)}`;
  }
  const cmds = [`M ${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].px + pts[i + 1].px) / 2;
    const my = (pts[i].py + pts[i + 1].py) / 2;
    cmds.push(`Q ${pts[i].px.toFixed(1)} ${pts[i].py.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`);
  }
  const last = pts[pts.length - 1];
  cmds.push(`L ${last.px.toFixed(1)} ${last.py.toFixed(1)}`);
  return cmds.join(" ");
}

/** Pick non-overlapping key timestamp indices (start, midpoints, end) so labels stay legible. */
function labelIndices(cs: Centroid[], maxLabels: number): Set<number> {
  if (cs.length <= maxLabels) return new Set(cs.map((_, i) => i));
  const out = new Set<number>([0, cs.length - 1]);
  if (maxLabels >= 3) out.add(Math.floor((cs.length - 1) / 2));
  if (maxLabels >= 4 && cs.length >= 6) {
    out.clear();
    out.add(0); // 1:00
    out.add(2); // 2:00
    out.add(4); // 3:00
    out.add(cs.length - 1); // 4:00 (t_to)
  }
  return out;
}

/**
 * Abstract Summoner's Rift minimap bound 100% dynamically to Stage 1 30-second
 * jungle position centroids from the GRID macro profile.
 */
export function Minimap({ macro, variant = "rail", size }: Props) {
  const { centroids } = macro.jungle_path_1m_4m;
  const vb = variant === "large" ? 520 : variant === "compact" ? 96 : 200;
  const pad = variant === "large" ? 20 : variant === "compact" ? 6 : 12;
  const toX = (u: number) => pad + (u / MAP) * (vb - 2 * pad);
  const toY = (u: number) => vb - pad - (u / MAP) * (vb - 2 * pad);

  const grubX = toX(BARON_PIT.x);
  const grubY = toY(BARON_PIT.y);
  const drakeX = toX(DRAGON_PIT.x);
  const drakeY = toY(DRAGON_PIT.y);

  const isLarge = variant === "large";
  const isCompact = variant === "compact";
  const baseSize = isLarge ? 92 : isCompact ? 12 : 18;
  const pitR = isLarge ? 20 : isCompact ? 4 : 8.5;
  const strokeW = isLarge ? 3 : isCompact ? 2 : 2.3;
  const dotR = isLarge ? 4.5 : isCompact ? 1.8 : 3;

  const sideData = (["blue", "red"] as const).map((side) => {
    const cs = centroids[side] ?? [];
    const pts = cs.map((c) => ({ ...c, px: toX(c.x), py: toY(c.y) }));
    return { side, cs, pts };
  });

  return (
    <svg
      className={`minimap minimap--${variant}`}
      viewBox={`0 0 ${vb} ${vb}`}
      width={size}
      height={size}
      role="img"
      aria-label="1-4m jungle pathing minimap from 30-second position centroids"
      data-testid="minimap"
    >
      {/* Night canvas square */}
      <rect
        x={isLarge ? 1 : 2}
        y={isLarge ? 1 : 2}
        width={vb - (isLarge ? 2 : 4)}
        height={vb - (isLarge ? 2 : 4)}
        rx={isLarge ? 12 : 6}
        fill="#0E1116"
        stroke="#272D37"
        strokeWidth="1"
      />

      {/* Diagonal river band */}
      {isLarge ? (
        <>
          <polygon points={`0,120 120,0 ${vb},400 400,${vb}`} fill="#161A21" opacity="0.88" />
          <line x1="60" y1="60" x2={vb - 60} y2={vb - 60} stroke="#272D37" strokeDasharray="4 6" strokeWidth="1" />
        </>
      ) : (
        <line
          x1={pad + (isCompact ? 4 : 8)}
          y1={pad + (isCompact ? 4 : 8)}
          x2={vb - pad - (isCompact ? 4 : 8)}
          y2={vb - pad - (isCompact ? 4 : 8)}
          stroke="#1E232C"
          strokeWidth={isCompact ? 8 : 10}
          strokeLinecap="round"
        />
      )}

      {/* Blue base (bottom-left) */}
      {isLarge ? (
        <>
          <path
            d={`M 16 ${vb - 16 - baseSize} L ${16 + baseSize} ${vb - 16} L 16 ${vb - 16} Z`}
            fill="#0B2433"
            stroke="#00A8E8"
            strokeWidth="1.5"
          />
          <text x="30" y={vb - 30} fill="#00A8E8" fontFamily="Inter, sans-serif" fontSize="11" fontWeight="600">
            BLUE
          </text>
        </>
      ) : (
        <rect
          x={pad}
          y={vb - pad - baseSize}
          width={baseSize}
          height={baseSize}
          rx={isCompact ? 2 : 4}
          fill="#0B2433"
          stroke="#00A8E8"
          strokeWidth={isCompact ? 1.2 : 1.5}
        />
      )}

      {/* Red base (top-right) */}
      {isLarge ? (
        <>
          <path
            d={`M ${vb - 16} ${16 + baseSize} L ${vb - 16 - baseSize} 16 L ${vb - 16} 16 Z`}
            fill="#2A1417"
            stroke="#E5484D"
            strokeWidth="1.5"
          />
          <text x={vb - 56} y="38" fill="#E5484D" fontFamily="Inter, sans-serif" fontSize="11" fontWeight="600">
            RED
          </text>
        </>
      ) : (
        <rect
          x={vb - pad - baseSize}
          y={pad}
          width={baseSize}
          height={baseSize}
          rx={isCompact ? 2 : 4}
          fill="#2A1417"
          stroke="#E5484D"
          strokeWidth={isCompact ? 1.2 : 1.5}
        />
      )}

      {/* Grubs & Drake pits */}
      <circle cx={grubX} cy={grubY} r={pitR} fill="#1E232C" stroke={isLarge ? "#272D37" : "#A1A8B3"} strokeWidth="1.4" />
      {!isCompact && (
        <text
          x={grubX}
          y={isLarge ? grubY + 4 : grubY - 13}
          fill="#A1A8B3"
          fontFamily="Inter, sans-serif"
          fontSize={isLarge ? 11 : 9.5}
          fontWeight="600"
          textAnchor="middle"
        >
          Grubs
        </text>
      )}
      <circle cx={drakeX} cy={drakeY} r={pitR} fill="#1E232C" stroke={isLarge ? "#272D37" : "#A1A8B3"} strokeWidth="1.4" />
      {!isCompact && (
        <text
          x={drakeX}
          y={isLarge ? drakeY + 4 : drakeY + 20}
          fill="#A1A8B3"
          fontFamily="Inter, sans-serif"
          fontSize={isLarge ? 11 : 9.5}
          fontWeight="600"
          textAnchor="middle"
        >
          Drake
        </text>
      )}

      {/* Dynamic 30s centroid paths */}
      {sideData.map(({ side, cs, pts }) => {
        if (pts.length === 0) return null;
        const color = side === "blue" ? "#00A8E8" : "#E5484D";
        const last = pts[pts.length - 1];
        const showIdx = isCompact ? new Set<number>() : labelIndices(cs, isLarge ? 4 : 2);
        const placedLabels: { lx: number; ly: number }[] = [];
        const minGap = isLarge ? 30 : 18;
        return (
          <g key={side} data-testid={`path-${side}`}>
            {pts.length >= 2 && (
              <path
                d={buildSmoothPath(pts)}
                fill="none"
                stroke={color}
                strokeWidth={strokeW}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={side === "red" ? (isLarge ? "7 5" : "4 3") : undefined}
                opacity={side === "red" ? 0.85 : 0.96}
              />
            )}
            {pts.map((pt, i) => {
              const label = i === pts.length - 1 ? clock(pt.t_to) : clock(pt.t_from);
              let showLbl = showIdx.has(i);
              const shiftLeft = pt.px > vb * 0.72;
              let tx = shiftLeft ? pt.px - (isLarge ? 12 : 8) : pt.px + (isLarge ? 11 : 7);
              let ty = Math.min(vb - pad - 4, Math.max(pad + 12, pt.py + (side === "red" ? -8 : 4)));
              if (showLbl) {
                const tooClose = placedLabels.some((p) => Math.hypot(p.lx - tx, p.ly - ty) < minGap);
                if (tooClose) {
                  ty = Math.min(vb - pad - 4, pt.py + (isLarge ? 18 : 13));
                  if (placedLabels.some((p) => Math.hypot(p.lx - tx, p.ly - ty) < minGap)) {
                    showLbl = false;
                  }
                }
                if (showLbl) placedLabels.push({ lx: tx, ly: ty });
              }
              return (
                <g key={`${side}-${pt.t_from}`}>
                  <circle
                    cx={pt.px}
                    cy={pt.py}
                    r={dotR}
                    fill={color}
                    stroke="#0E1116"
                    strokeWidth={isCompact ? 0.8 : 1.4}
                  >
                    <title>{`${side === "blue" ? "Blue" : "Red"} side ${clock(pt.t_from)}-${clock(pt.t_to)} · n=${pt.n}`}</title>
                  </circle>
                  {showLbl && (
                    <text
                      x={tx}
                      y={ty}
                      fill={isLarge ? "#F2F4F6" : "#A1A8B3"}
                      fontFamily="Inter, sans-serif"
                      fontSize={isLarge ? 11 : 8.5}
                      fontWeight="500"
                      textAnchor={shiftLeft ? "end" : "start"}
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            {/* End marker ring at 4:00 centroid */}
            <circle cx={last.px} cy={last.py} r={dotR + (isLarge ? 3.5 : 2)} fill="none" stroke={color} strokeWidth="1.2" opacity="0.65" />
          </g>
        );
      })}
    </svg>
  );
}
