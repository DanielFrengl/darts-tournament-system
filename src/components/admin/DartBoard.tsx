"use client";

import { dartHit, type DartHit } from "@/lib/x01";

// Segment numbers clockwise from the top, as on every board.
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

// Radii on a 0–200 canvas. The treble and double rings are drawn wider than
// on a real board so they are easy to hit with a finger.
const R = {
  bull: 12,
  outerBull: 26,
  trebleIn: 88,
  trebleOut: 112,
  doubleIn: 142,
  doubleOut: 168,
  numbers: 184,
};

const COLORS = {
  dark: "#1b1b1b",
  light: "#efe6cf",
  red: "#d4142c",
  green: "#13834a",
};

function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
}

/** Annular wedge between radii r1..r2 and angles a1..a2 (degrees from top). */
function wedge(r1: number, r2: number, a1: number, a2: number): string {
  const [x1, y1] = polar(r2, a1);
  const [x2, y2] = polar(r2, a2);
  const [x3, y3] = polar(r1, a2);
  const [x4, y4] = polar(r1, a1);
  return `M${x1} ${y1}A${r2} ${r2} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${r1} ${r1} 0 0 0 ${x4} ${y4}Z`;
}

export function DartBoard({
  onHit,
  disabled,
  highlight,
}: {
  onHit: (hit: DartHit) => void;
  disabled?: boolean;
  /** Labels of the suggested checkout ("T20", "D16", "Bull") to outline. */
  highlight?: string[];
}) {
  const hl = new Set(highlight ?? []);
  const hit = (h: DartHit) => {
    if (!disabled) onHit(h);
  };

  return (
    <svg
      viewBox="0 0 400 400"
      className={`mx-auto block w-full max-w-[520px] touch-manipulation select-none ${disabled ? "opacity-50" : ""}`}
      role="group"
      aria-label="Terč — ťukni, kam šipka dopadla"
    >
      {/* Miss area: anything outside the double ring. */}
      <circle
        cx={200}
        cy={200}
        r={198}
        fill="#0d0d0d"
        className="cursor-pointer"
        onClick={() => hit(dartHit("MISS"))}
      >
        <title>Mimo (0)</title>
      </circle>
      {ORDER.map((n, i) => {
        const a1 = i * 18 - 9;
        const a2 = a1 + 18;
        const even = i % 2 === 0;
        const single = even ? COLORS.dark : COLORS.light;
        const ring = even ? COLORS.red : COLORS.green;
        const parts: [string, DartHit, string][] = [
          [wedge(R.outerBull, R.trebleIn, a1, a2), dartHit("S", n), single],
          [wedge(R.trebleIn, R.trebleOut, a1, a2), dartHit("T", n), ring],
          [wedge(R.trebleOut, R.doubleIn, a1, a2), dartHit("S", n), single],
          [wedge(R.doubleIn, R.doubleOut, a1, a2), dartHit("D", n), ring],
        ];
        const [tx, ty] = polar(R.numbers, i * 18);
        return (
          <g key={n}>
            {parts.map(([d, h, fill], k) => (
              <path
                key={k}
                d={d}
                fill={fill}
                stroke={hl.has(h.label) ? "#fff" : "#888"}
                strokeWidth={hl.has(h.label) ? 3 : 0.6}
                className="cursor-pointer hover:brightness-125 active:brightness-150"
                onClick={() => hit(h)}
              >
                <title>{h.label}</title>
              </path>
            ))}
            <text
              x={tx}
              y={ty}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#f1efe9"
              fontSize={17}
              fontWeight={700}
              pointerEvents="none"
            >
              {n}
            </text>
          </g>
        );
      })}
      <circle
        cx={200}
        cy={200}
        r={R.outerBull}
        fill={COLORS.green}
        stroke={hl.has("25") ? "#fff" : "#888"}
        strokeWidth={hl.has("25") ? 3 : 0.6}
        className="cursor-pointer hover:brightness-125"
        onClick={() => hit(dartHit("SB"))}
      >
        <title>25</title>
      </circle>
      <circle
        cx={200}
        cy={200}
        r={R.bull}
        fill={COLORS.red}
        stroke={hl.has("Bull") ? "#fff" : "#888"}
        strokeWidth={hl.has("Bull") ? 3 : 0.6}
        className="cursor-pointer hover:brightness-125"
        onClick={() => hit(dartHit("DB"))}
      >
        <title>Bull (50)</title>
      </circle>
    </svg>
  );
}
