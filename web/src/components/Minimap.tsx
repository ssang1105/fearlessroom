import type { Centroid, MacroReceipt, Side } from "../types";

const MAP = 15000; // Summoner's Rift game units, blue base bottom-left
const BARON_PIT = { x: 5007, y: 10471 }; // Void grubs spawn here before 14:00
const DRAGON_PIT = { x: 9866, y: 4414 };

type Variant = "rail" | "large" | "compact";
type ClusterKey = "topside" | "botside";

interface Props {
  macro: MacroReceipt;
  variant?: Variant;
  size?: number;
}

interface ProjectedPoint extends Centroid {
  px: number;
  py: number;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Clamped Catmull-Rom cubic Bezier spline that passes directly through every centroid
 * coordinate so no dot ever floats off its path.
 */
function buildInterpolatingPath(pts: { px: number; py: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)} L ${pts[1].px.toFixed(1)} ${pts[1].py.toFixed(1)}`;
  }
  const tension = 0.14;
  const cmds = [`M ${pts[0].px.toFixed(1)} ${pts[0].py.toFixed(1)}`];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const segLen = Math.hypot(p2.px - p1.px, p2.py - p1.py);
    const maxHandle = segLen * 0.25;
    let dx1 = (p2.px - p0.px) * tension;
    let dy1 = (p2.py - p0.py) * tension;
    const len1 = Math.hypot(dx1, dy1);
    if (len1 > maxHandle && len1 > 0) {
      dx1 = (dx1 / len1) * maxHandle;
      dy1 = (dy1 / len1) * maxHandle;
    }
    let dx2 = (p3.px - p1.px) * tension;
    let dy2 = (p3.py - p1.py) * tension;
    const len2 = Math.hypot(dx2, dy2);
    if (len2 > maxHandle && len2 > 0) {
      dx2 = (dx2 / len2) * maxHandle;
      dy2 = (dy2 / len2) * maxHandle;
    }
    const c1x = p1.px + dx1;
    const c1y = p1.py + dy1;
    const c2x = p2.px - dx2;
    const c2y = p2.py - dy2;
    cmds.push(
      `C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.px.toFixed(1)} ${p2.py.toFixed(1)}`,
    );
  }
  return cmds.join(" ");
}

/** Pick chronological milestone indices: start (1:00), 2:00, 3:00, end (4:00). */
function milestoneIndices(cs: Centroid[], maxLabels: number): Map<number, string> {
  const out = new Map<number, string>();
  if (cs.length === 0) return out;
  out.set(0, clock(cs[0].t_from));
  if (cs.length === 1) return out;
  const lastIdx = cs.length - 1;
  if (maxLabels >= 4 && cs.length >= 4) {
    const idx2 = cs.findIndex((c) => c.t_from >= 120);
    const idx3 = cs.findIndex((c) => c.t_from >= 180);
    if (idx2 > 0 && idx2 < lastIdx) out.set(idx2, clock(cs[idx2].t_from));
    if (idx3 > 0 && idx3 < lastIdx && idx3 !== idx2) out.set(idx3, clock(cs[idx3].t_from));
  }
  out.set(lastIdx, clock(cs[lastIdx].t_to));
  return out;
}

/**
 * Shared Summoner's Rift minimap for Macro tab, War Room right-side rail, and mobile prep.
 * Separates topside-start and botside-start clusters from Stage 1 GRID 30s centroids,
 * renders Blue as a continuous solid line and Red as dashed, sorts points chronologically,
 * and places every dot strictly on its rendered path.
 */
export function Minimap({ macro, variant = "rail", size }: Props) {
  const jp = macro.jungle_path_1m_4m;
  const dominant: ClusterKey = jp.start_side.topside >= jp.start_side.botside ? "topside" : "botside";
  const secondary: ClusterKey = dominant === "topside" ? "botside" : "topside";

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
  const primaryW = isLarge ? 3.2 : isCompact ? 2 : 2.5;
  const secondaryW = isLarge ? 1.6 : isCompact ? 1.1 : 1.25;
  const startR = isLarge ? 4.5 : isCompact ? 1.8 : 2.8;
  const midR = isLarge ? 2.8 : isCompact ? 1.1 : 1.5;
  const endR = isLarge ? 4.2 : isCompact ? 1.6 : 2.6;

  const project = (cs: Centroid[]): ProjectedPoint[] =>
    [...cs].sort((a, b) => a.t_from - b.t_from).map((c) => ({ ...c, px: toX(c.x), py: toY(c.y) }));

  const clusterFor = (side: Side, key: ClusterKey): { nGames: number; pts: ProjectedPoint[] } => {
    const cl = jp.clusters?.[side]?.[key];
    if (cl) return { nGames: cl.n_games, pts: project(cl.centroids) };
    if (key === dominant) return { nGames: jp.start_side[dominant], pts: project(jp.centroids[side] ?? []) };
    return { nGames: 0, pts: [] };
  };

  const grubLabelX = grubX;
  const grubLabelY = isLarge ? grubY + 4 : grubY - pitR - 4;
  const drakeLabelX = drakeX + pitR + (isLarge ? 8 : 4);
  const drakeLabelY = drakeY + (isLarge ? 4 : 3.5);

  const placedLabels: { lx: number; ly: number }[] = [
    { lx: grubX, ly: grubY },
    { lx: grubLabelX, ly: grubLabelY },
    { lx: drakeX, ly: drakeY },
    { lx: drakeLabelX + (isLarge ? 16 : 12), ly: drakeLabelY },
  ];
  const minGap = isLarge ? 40 : 28;

  const placeLabel = (px: number, py: number, preferLeft: boolean, preferUp: boolean): { x: number; y: number; anchor: "start" | "end" } => {
    const dx = isLarge ? 13 : 9;
    const dy = isLarge ? 14 : 11;
    const dirs: [number, number, "start" | "end"][] = preferLeft
      ? [
          [-dx, preferUp ? -dy * 0.4 : dy * 0.6, "end"],
          [-dx, preferUp ? dy * 0.8 : -dy * 0.6, "end"],
          [dx, preferUp ? -dy * 0.4 : dy * 0.6, "start"],
          [dx, preferUp ? dy * 0.8 : -dy * 0.6, "start"],
          [-dx * 1.4, -dy * 1.2, "end"],
          [dx * 1.4, dy * 1.2, "start"],
        ]
      : [
          [dx, preferUp ? -dy * 0.4 : dy * 0.6, "start"],
          [dx, preferUp ? dy * 0.8 : -dy * 0.6, "start"],
          [-dx, preferUp ? -dy * 0.4 : dy * 0.6, "end"],
          [-dx, preferUp ? dy * 0.8 : -dy * 0.6, "end"],
          [dx * 1.4, -dy * 1.2, "start"],
          [-dx * 1.4, dy * 1.2, "end"],
        ];
    for (const [ox, oy, anchor] of dirs) {
      const cx = Math.min(vb - pad - 20, Math.max(pad + 20, px + ox));
      const cy = Math.min(vb - pad - 6, Math.max(pad + 12, py + oy));
      const centerX = anchor === "start" ? cx + (isLarge ? 14 : 10) : cx - (isLarge ? 14 : 10);
      if (!placedLabels.some((p) => Math.hypot(p.lx - centerX, p.ly - cy) < minGap)) {
        placedLabels.push({ lx: centerX, ly: cy });
        return { x: cx, y: cy, anchor };
      }
    }
    const anchor: "start" | "end" = px > vb * 0.58 ? "end" : "start";
    const fx = Math.min(vb - pad - 20, Math.max(pad + 20, px + (anchor === "end" ? -dx : dx)));
    const fy = Math.min(vb - pad - 6, Math.max(pad + 12, py + (preferUp ? -dy : dy)));
    placedLabels.push({ lx: fx, ly: fy });
    return { x: fx, y: fy, anchor };
  };

  return (
    <svg
      className={`minimap minimap--${variant}`}
      viewBox={`0 0 ${vb} ${vb}`}
      width={size}
      height={size}
      role="img"
      aria-label={`1-4m jungle pathing minimap: ${dominant} cluster primary, ${secondary} cluster secondary`}
      data-testid="minimap"
      data-dominant-cluster={dominant}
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

      {/* Grubs & Drake pit circles */}
      <circle cx={grubX} cy={grubY} r={pitR} fill="#1E232C" stroke={isLarge ? "#272D37" : "#A1A8B3"} strokeWidth="1.4" />
      <circle cx={drakeX} cy={drakeY} r={pitR} fill="#1E232C" stroke={isLarge ? "#272D37" : "#A1A8B3"} strokeWidth="1.4" />

      {/* Secondary start cluster (faded, thinner, drawn behind dominant paths) */}
      {(["blue", "red"] as const).map((side) => {
        const { nGames, pts } = clusterFor(side, secondary);
        if (pts.length < 2 || nGames <= 0) return null;
        const color = side === "blue" ? "#00A8E8" : "#E5484D";
        const first = pts[0];
        const last = pts[pts.length - 1];
        return (
          <g key={`${side}-${secondary}`} data-testid={`path-${side}-secondary`} opacity={0.34}>
            <path
              d={buildInterpolatingPath(pts)}
              fill="none"
              stroke={color}
              strokeWidth={secondaryW}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={side === "red" ? (isLarge ? "5 5" : "3 3") : undefined}
            />
            <circle cx={first.px} cy={first.py} r={midR} fill={color} />
            <circle cx={last.px} cy={last.py} r={midR + 1.5} fill="none" stroke={color} strokeWidth="1.1" />
          </g>
        );
      })}

      {/* Dominant start cluster (primary solid blue / dashed red, chronological 1:00 -> 4:00) */}
      {(["blue", "red"] as const).map((side) => {
        const { nGames, pts } = clusterFor(side, dominant);
        if (pts.length < 2) return null;
        const color = side === "blue" ? "#00A8E8" : "#E5484D";
        const last = pts[pts.length - 1];
        const milestones = isCompact ? new Map<number, string>() : milestoneIndices(pts, isLarge ? 4 : 2);
        return (
          <g key={`${side}-${dominant}`} data-testid={`path-${side}`} data-cluster={dominant} data-games={nGames}>
            <path
              d={buildInterpolatingPath(pts)}
              fill="none"
              stroke={color}
              strokeWidth={primaryW}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={side === "red" ? (isLarge ? "7 5" : "4 3") : undefined}
              opacity={side === "red" ? 0.92 : 1}
            />
            {pts.map((pt, i) => {
              const isStart = i === 0;
              const isEnd = i === pts.length - 1;
              const r = isStart ? startR : isEnd ? endR : midR;
              const lbl = milestones.get(i);
              const preferLeft = (side === "blue" && isStart) || (side === "red" && isEnd);
              const preferUp = side === "red" ? !isEnd : isEnd;
              const pos = lbl ? placeLabel(pt.px, pt.py, preferLeft, preferUp) : null;
              return (
                <g key={`${side}-${pt.t_from}`}>
                  <circle cx={pt.px} cy={pt.py} r={r} fill={color}>
                    <title>{`${side === "blue" ? "Blue" : "Red"} side (${dominant}, n=${nGames}) ${clock(pt.t_from)}-${clock(pt.t_to)}`}</title>
                  </circle>
                  {lbl && pos && (
                    <text
                      x={pos.x}
                      y={pos.y}
                      fill={isLarge ? "#F2F4F6" : "#A1A8B3"}
                      stroke="#0E1116"
                      strokeWidth={isLarge ? 3.5 : 2.8}
                      strokeLinejoin="round"
                      fontFamily="Inter, sans-serif"
                      fontSize={isLarge ? 11 : 8.5}
                      fontWeight="500"
                      textAnchor={pos.anchor}
                      data-testid={`ts-${side}`}
                      style={{ fontVariantNumeric: "tabular-nums", paintOrder: "stroke" }}
                    >
                      {lbl}
                    </text>
                  )}
                </g>
              );
            })}
            {/* End marker ring at 4:00 centroid */}
            <circle
              cx={last.px}
              cy={last.py}
              r={endR + (isLarge ? 3.8 : 2.2)}
              fill="none"
              stroke={color}
              strokeWidth={isLarge ? 1.5 : 1.2}
              opacity={0.85}
            />
          </g>
        );
      })}

      {/* Pit labels drawn above paths with dark halo and clear Drake offset */}
      {!isCompact && (
        <g className="minimap__pit-labels">
          <text
            x={grubLabelX}
            y={grubLabelY}
            fill="#A1A8B3"
            stroke="#0E1116"
            strokeWidth={isLarge ? 3.5 : 2.5}
            strokeLinejoin="round"
            fontFamily="Inter, sans-serif"
            fontSize={isLarge ? 11 : 9.5}
            fontWeight="600"
            textAnchor="middle"
            style={{ paintOrder: "stroke" }}
          >
            Grubs
          </text>
          <text
            x={drakeLabelX}
            y={drakeLabelY}
            fill="#A1A8B3"
            stroke="#0E1116"
            strokeWidth={isLarge ? 3.5 : 2.5}
            strokeLinejoin="round"
            fontFamily="Inter, sans-serif"
            fontSize={isLarge ? 11 : 9.5}
            fontWeight="600"
            textAnchor="start"
            style={{ paintOrder: "stroke" }}
          >
            Drake
          </text>
        </g>
      )}
    </svg>
  );
}
