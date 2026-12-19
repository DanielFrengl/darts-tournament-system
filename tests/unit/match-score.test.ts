import { describe, it, expect } from "vitest";
import {
  computeMatchScore,
  currentSetNumber,
  formatLabel,
  type LegSide,
} from "@/lib/match-score";
import { firstToProbability, unitWinProbability } from "@/lib/odds";

const legs = (s: string) => s.split("") as LegSide[];

describe("computeMatchScore — legs", () => {
  it("is first to ceil(bestOf/2) legs", () => {
    const s = computeMatchScore(legs("ABAA"), { bestOf: 5, setLegs: null });
    expect(s).toMatchObject({ scoreA: 3, scoreB: 1, finished: true, winner: "A" });
    expect(s.legsA).toBe(0);
  });

  it("ignores legs after the deciding one", () => {
    const s = computeMatchScore(legs("AAAB"), { bestOf: 5, setLegs: null });
    expect(s).toMatchObject({ scoreA: 3, scoreB: 0, winner: "A" });
  });
});

describe("computeMatchScore — sets", () => {
  const fmt = { bestOf: 3, setLegs: 3 }; // first to 2 sets, set = first to 3 legs

  it("counts legs inside the set and resets them when a set is won", () => {
    const s = computeMatchScore(legs("AABBA"), fmt);
    expect(s).toMatchObject({ scoreA: 1, scoreB: 0, legsA: 0, legsB: 0, finished: false });
    const s2 = computeMatchScore(legs("AABBAB"), fmt);
    expect(s2).toMatchObject({ scoreA: 1, scoreB: 0, legsA: 0, legsB: 1 });
  });

  it("finishes when a player reaches the set target", () => {
    const s = computeMatchScore(legs("AAA" + "BBB" + "BAABB"), fmt);
    expect(s).toMatchObject({ scoreA: 1, scoreB: 2, finished: true, winner: "B" });
  });

  it("a 3:0-in-legs whitewash of two sets is the quickest win", () => {
    const s = computeMatchScore(legs("AAAAAA"), fmt);
    expect(s).toMatchObject({ scoreA: 2, scoreB: 0, finished: true, winner: "A" });
  });

  it("knows which set the next leg belongs to", () => {
    const s = computeMatchScore(legs("AAA"), fmt);
    expect(currentSetNumber(s, fmt)).toBe(2);
    expect(currentSetNumber(s, { setLegs: null })).toBeNull();
  });
});

describe("formatLabel", () => {
  it("describes leg and set formats in Czech", () => {
    expect(formatLabel({ bestOf: 5, setLegs: null })).toBe("na 3 vítězné legy (bo5)");
    expect(formatLabel({ bestOf: 3, setLegs: 3 })).toBe(
      "na 2 vítězné sety (bo3) · set na 3 legy"
    );
  });
});

describe("set odds", () => {
  it("a set is a first-to-N of legs", () => {
    expect(unitWinProbability(0.6, null)).toBe(0.6);
    expect(unitWinProbability(0.6, 3)).toBeCloseTo(firstToProbability(0.6, 3), 12);
    // first to 3 at 0.6 = 0.68256
    expect(firstToProbability(0.6, 3)).toBeCloseTo(0.68256, 5);
  });

  it("sets amplify the favourite's edge", () => {
    expect(unitWinProbability(0.6, 3)).toBeGreaterThan(0.6);
    expect(unitWinProbability(0.5, 3)).toBeCloseTo(0.5, 12);
  });
});
