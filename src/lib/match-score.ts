// Pure match scoring. No DB, no IO.
//
// A match is played either straight to legs ("first to ceil(bestOf/2) legs")
// or in sets: every `setLegs` legs won take a set, the legs reset to 0:0 and
// the match goes to whoever first reaches ceil(bestOf/2) sets — the format of
// the PDC World Championship. In set mode `scoreA`/`scoreB` count sets and
// `legsA`/`legsB` the legs of the set in progress; in leg mode the leg counts
// stay at zero and the score is the legs.

export type MatchFormat = {
  /** Odd; the match is first to ceil(bestOf/2) units (legs or sets). */
  bestOf: number;
  /** Legs needed to take a set. null/0 = no sets, the match is in legs. */
  setLegs: number | null;
};

export type LegSide = "A" | "B";

export type MatchScore = {
  scoreA: number;
  scoreB: number;
  legsA: number;
  legsB: number;
  finished: boolean;
  winner: LegSide | null;
};

export function isSetFormat(fmt: { setLegs: number | null | undefined }): boolean {
  return typeof fmt.setLegs === "number" && fmt.setLegs > 0;
}

/** Units (legs or sets) needed to win the match. */
export function unitsToWin(bestOf: number): number {
  return Math.max(1, Math.ceil(bestOf / 2));
}

/**
 * Replay a match from its leg winners, in the order the legs were played.
 * Legs past the deciding one are ignored, so a stray extra leg can never
 * flip a finished result.
 */
export function computeMatchScore(
  legWinners: readonly LegSide[],
  fmt: MatchFormat
): MatchScore {
  const target = unitsToWin(fmt.bestOf);
  const sets = isSetFormat(fmt);
  const s: MatchScore = {
    scoreA: 0,
    scoreB: 0,
    legsA: 0,
    legsB: 0,
    finished: false,
    winner: null,
  };
  for (const w of legWinners) {
    if (s.finished) break;
    if (sets) {
      if (w === "A") s.legsA++;
      else s.legsB++;
      if (s.legsA >= fmt.setLegs! || s.legsB >= fmt.setLegs!) {
        if (s.legsA > s.legsB) s.scoreA++;
        else s.scoreB++;
        s.legsA = 0;
        s.legsB = 0;
      }
    } else if (w === "A") {
      s.scoreA++;
    } else {
      s.scoreB++;
    }
    if (s.scoreA >= target || s.scoreB >= target) {
      s.finished = true;
      s.winner = s.scoreA >= target ? "A" : "B";
    }
  }
  return s;
}

/** Set the next leg belongs to (1-based), or null for a match in legs. */
export function currentSetNumber(
  score: Pick<MatchScore, "scoreA" | "scoreB">,
  fmt: { setLegs: number | null | undefined }
): number | null {
  if (!isSetFormat(fmt)) return null;
  return score.scoreA + score.scoreB + 1;
}

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

export function legsWord(n: number): string {
  return plural(n, "leg", "legy", "legů");
}

export function setsWord(n: number): string {
  return plural(n, "set", "sety", "setů");
}

/**
 * Human label for a match format, e.g. "na 3 vítězné legy (bo5)" or
 * "na 2 vítězné sety (bo3) · set na 3 legy". Spells out "vítězné" because
 * the rest of the app has long said "na 5 legů" for best of 5.
 */
export function formatLabel(fmt: {
  bestOf: number;
  setLegs: number | null | undefined;
}): string {
  const target = unitsToWin(fmt.bestOf);
  const won = target === 1 ? "vítězný" : "vítězné";
  const wonMany = target >= 5 ? "vítězných" : won;
  if (isSetFormat(fmt)) {
    const sl = fmt.setLegs!;
    return `na ${target} ${wonMany} ${setsWord(target)} (bo${fmt.bestOf}) · set na ${sl} ${legsWord(sl)}`;
  }
  return `na ${target} ${wonMany} ${legsWord(target)} (bo${fmt.bestOf})`;
}
