// Pure x01 (501 / 301) scoring for the on-screen counter. No DB, no IO.
//
// A turn is three darts entered as one total, the way a scorer calls it.
// Rules (double-out): a turn that leaves the player below zero or on one is
// a bust and scores nothing; reaching exactly zero wins the leg — the scorer
// confirms it went out on a double by entering it.

export const START_SCORES = [501, 301, 701] as const;

/** Three-dart totals that no combination of darts can make. */
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

/** Finishes (on a double, max three darts) that don't exist. */
const NO_CHECKOUT = new Set([159, 162, 163, 165, 166, 168, 169]);

export function isPossibleTurn(score: number): boolean {
  return Number.isInteger(score) && score >= 0 && score <= 180 && !IMPOSSIBLE.has(score);
}

/**
 * How a leg must be finished. "double": the last dart must be a double or
 * the bull (the official rule, as at the World Championship). "single":
 * straight out — any dart that lands exactly on zero wins.
 */
export type OutRule = "double" | "single";

export function isCheckoutPossible(remaining: number, out: OutRule = "double"): boolean {
  if (out === "single") return remaining >= 1 && isPossibleTurn(remaining);
  return remaining >= 2 && remaining <= 170 && !NO_CHECKOUT.has(remaining);
}

export type TurnResult =
  | { kind: "ok"; remaining: number; scored: number }
  | { kind: "bust"; remaining: number; scored: 0 }
  | { kind: "checkout"; remaining: 0; scored: number }
  | { kind: "invalid"; reason: string };

/** Apply a three-dart total to what the player has left. */
export function applyTurn(
  remaining: number,
  score: number,
  out: OutRule = "double"
): TurnResult {
  if (!isPossibleTurn(score)) {
    return { kind: "invalid", reason: `${score} nejde hodit třemi šipkami` };
  }
  const left = remaining - score;
  if (left === 0) {
    if (!isCheckoutPossible(remaining, out)) {
      return { kind: "invalid", reason: `${remaining} nejde zavřít na double` };
    }
    return { kind: "checkout", remaining: 0, scored: score };
  }
  // Double-out can't finish from 1, so being left on 1 is a bust too.
  if (left < 0 || (out === "double" && left === 1)) {
    return { kind: "bust", remaining, scored: 0 };
  }
  return { kind: "ok", remaining: left, scored: score };
}

export type Dart = { label: string; value: number; double: boolean };

const SEGMENTS = Array.from({ length: 20 }, (_, i) => 20 - i);
const SINGLES: Dart[] = [
  ...SEGMENTS.map((n) => ({ label: `${n}`, value: n, double: false })),
  { label: "25", value: 25, double: false },
];
const TREBLES: Dart[] = SEGMENTS.map((n) => ({ label: `T${n}`, value: n * 3, double: false }));
// Preferred finishing doubles first: the ones that split well when missed.
const DOUBLE_ORDER = [20, 16, 18, 12, 10, 8, 14, 6, 4, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];
const DOUBLES: Dart[] = [
  ...DOUBLE_ORDER.map((n) => ({ label: `D${n}`, value: n * 2, double: true })),
  { label: "Bull", value: 50, double: true },
];
// First dart of a three-dart finish: big trebles first. The set-up dart
// right before the double: singles first ("20, D16" rather than "T4, D20").
const NON_BULL_DOUBLES = DOUBLES.filter((d) => d.label !== "Bull");
const OPENER: Dart[] = [...TREBLES, ...SINGLES, ...NON_BULL_DOUBLES];
const SETUP: Dart[] = [...SINGLES, ...TREBLES, ...NON_BULL_DOUBLES];

/**
 * A standard way to check out `remaining` with at most `darts` darts,
 * finishing on a double. Prefers the fewest darts, then trebles 20/19 and
 * common doubles. Returns null when there is no finish.
 */
export function suggestCheckout(
  remaining: number,
  darts = 3,
  out: OutRule = "double"
): string[] | null {
  const max = out === "single" ? 180 : 170;
  const min = out === "single" ? 1 : 2;
  if (darts < 1 || remaining < min || remaining > max) return null;
  // Straight out: any dart can finish, biggest first (T20, T19 … then singles).
  const FINISH = out === "single" ? [...TREBLES, ...DOUBLES, ...SINGLES] : DOUBLES;
  for (const d of FINISH) {
    if (d.value === remaining) return [d.label];
  }
  if (darts >= 2) {
    for (const a of out === "single" ? OPENER : SETUP) {
      const rest = remaining - a.value;
      const fin = FINISH.find((d) => d.value === rest);
      if (fin) return [a.label, fin.label];
    }
  }
  if (darts >= 3) {
    for (const a of OPENER) {
      for (const b of out === "single" ? OPENER : SETUP) {
        const rest = remaining - a.value - b.value;
        const fin = FINISH.find((d) => d.value === rest);
        if (fin) return [a.label, b.label, fin.label];
      }
    }
  }
  return null;
}

export type Turn = {
  player: "A" | "B";
  score: number;
  bust: boolean;
  /** Dart labels when entered on the board (e.g. ["T20","T20","D20"]). */
  darts?: string[];
};

export type LegState = {
  remainingA: number;
  remainingB: number;
  /** Who throws next. */
  toThrow: "A" | "B";
  winner: "A" | "B" | null;
};

/** Replay a leg from its turns. The starter throws first. */
export function legState(
  start: number,
  starter: "A" | "B",
  turns: readonly Turn[]
): LegState {
  const s: LegState = { remainingA: start, remainingB: start, toThrow: starter, winner: null };
  for (const t of turns) {
    if (s.winner) break;
    const key = t.player === "A" ? "remainingA" : "remainingB";
    if (!t.bust) s[key] -= t.score;
    if (s[key] === 0) s.winner = t.player;
    s.toThrow = t.player === "A" ? "B" : "A";
  }
  return s;
}

/** Three-dart average of a player's turns (busts count as zero). */
export function threeDartAverage(turns: readonly Turn[], player: "A" | "B"): number | null {
  const mine = turns.filter((t) => t.player === player);
  if (mine.length === 0) return null;
  const total = mine.reduce((a, t) => a + (t.bust ? 0 : t.score), 0);
  return total / mine.length;
}

/** A single dart as tapped on the board. Miss = 0. */
export type DartHit = { label: string; value: number; double: boolean };

export function dartHit(ring: "S" | "D" | "T" | "SB" | "DB" | "MISS", n = 0): DartHit {
  switch (ring) {
    case "S":
      return { label: `${n}`, value: n, double: false };
    case "D":
      return { label: `D${n}`, value: 2 * n, double: true };
    case "T":
      return { label: `T${n}`, value: 3 * n, double: false };
    case "SB":
      return { label: "25", value: 25, double: false };
    case "DB":
      return { label: "Bull", value: 50, double: true };
    case "MISS":
      return { label: "0", value: 0, double: false };
  }
}

export type DartsResult =
  /** Turn still open: fewer than three darts and no bust or finish yet. */
  | { kind: "open"; scored: number; remaining: number }
  /** Three darts thrown, the total counts. */
  | { kind: "ok"; scored: number; remaining: number }
  | { kind: "bust"; scored: 0; remaining: number }
  | { kind: "checkout"; scored: number; remaining: 0 };

/**
 * Darts of one turn, thrown one by one. Unlike a typed total this knows the
 * last dart, so a finish must land on a double (or bull) and anything else
 * that reaches zero is a bust. The turn ends early on a bust or a finish.
 */
export function applyDarts(
  remaining: number,
  darts: readonly DartHit[],
  out: OutRule = "double"
): DartsResult {
  let left = remaining;
  const dbl = out === "double";
  for (const d of darts.slice(0, 3)) {
    left -= d.value;
    if (left < 0 || (dbl && (left === 1 || (left === 0 && !d.double)))) {
      return { kind: "bust", scored: 0, remaining };
    }
    if (left === 0) return { kind: "checkout", scored: remaining, remaining: 0 };
  }
  const scored = remaining - left;
  return darts.length >= 3
    ? { kind: "ok", scored, remaining: left }
    : { kind: "open", scored, remaining: left };
}
