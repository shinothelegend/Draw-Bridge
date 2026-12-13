import type { TokenStatus } from "@/lib/types";

/** Deck angle for each state: down lets buys across, up stops them. */
const ANGLE: Record<TokenStatus, number> = { Open: 0, Capped: 9, Raised: 42, Sealed: 68 };
const STROKE: Record<TokenStatus, string> = {
  Open: "var(--color-open)",
  Capped: "var(--color-capped)",
  Raised: "var(--color-raised)",
  Sealed: "var(--color-sealed)",
};

/**
 * A bascule bridge in elevation. The span's angle is a real state; the staff gauge on the
 * far pier reads the position against its cap.
 */
export function Bridge({ status, fill, label }: { status: TokenStatus; fill: number | null; label: string }) {
  const angle = ANGLE[status];
  const level = fill === null ? 0 : Math.min(1.2, Math.max(0, fill));
  return (
    <svg viewBox="0 0 960 320" className="block w-full" role="img" aria-label={label}>
      <g stroke="var(--color-rule-strong)" strokeWidth="1" fill="none">
        {[252, 268, 286, 306].map((y, i) => (
          <line key={y} x1={300 + i * 26} x2={660 - i * 18} y1={y} y2={y} />
        ))}
      </g>
      {/* piers */}
      <g fill="var(--color-slate)" stroke="var(--color-bone-3)" strokeWidth="1.5">
        <path d="M60 318V210h220v108" />
        <path d="M720 318V210h200v108" />
        <path d="M120 210V70h72v140" />
      </g>
      <g stroke="var(--color-bone-3)" strokeWidth="1">
        {[100, 130, 160, 190].map((y) => (
          <line key={y} x1="120" x2="192" y1={y} y2={y} />
        ))}
      </g>
      {/* portcullis drops when sealed */}
      <g stroke="var(--color-sealed)" strokeWidth="2" opacity={status === "Sealed" ? 1 : 0}>
        {[736, 752, 768, 784].map((x) => (
          <line key={x} x1={x} x2={x} y1="96" y2="208" />
        ))}
        {[120, 150, 180].map((y) => (
          <line key={y} x1="728" x2="792" y1={y} y2={y} />
        ))}
      </g>
      {/* span and counterweight turn about the pivot */}
      <g className="bascule" style={{ "--angle": `${-angle}deg`, transformOrigin: "280px 204px" } as React.CSSProperties}>
        <path d="M280 198h440v12H280z" fill="var(--color-slate-2)" stroke="var(--color-bone)" strokeWidth="1.5" />
        <path d="M280 198h440" stroke={STROKE[status]} strokeWidth="3" />
        <g stroke="var(--color-bone-3)" strokeWidth="1">
          {Array.from({ length: 10 }, (_, i) => (
            <path key={i} d={`M${300 + i * 42} 210l21 16 21-16`} fill="none" />
          ))}
          <line x1="321" x2="699" y1="226" y2="226" />
        </g>
        <path d="M280 204h-58" stroke="var(--color-bone)" strokeWidth="4" />
        <rect x="196" y="190" width="30" height="40" fill="var(--color-slate-2)" stroke="var(--color-bone-3)" />
      </g>
      <circle cx="280" cy="204" r="9" fill="var(--color-night)" stroke="var(--color-brass)" strokeWidth="3" />
      {/* staff gauge: full height of the rule is the cap */}
      <g>
        <rect x="826" y="60" width="26" height="150" fill="var(--color-well)" stroke="var(--color-bone-3)" />
        <rect
          x="826"
          width="26"
          y={210 - 125 * level}
          height={125 * level}
          fill={STROKE[status]}
          className="gauge-rise"
          style={{ transformOrigin: "839px 210px" }}
        />
        {Array.from({ length: 11 }, (_, i) => (
          <line key={i} x1="852" x2={i % 5 === 0 ? 868 : 860} y1={210 - i * 15} y2={210 - i * 15} stroke="var(--color-bone-3)" />
        ))}
        <line x1="816" x2="876" y1="85" y2="85" stroke="var(--color-brass)" strokeWidth="2" />
        <text x="882" y="89" fill="var(--color-brass)" fontSize="13" className="num">
          cap
        </text>
      </g>
    </svg>
  );
}
