import { describe, it, expect } from "vitest";
import {
  knockoutPhases,
  resolveKnockout,
  validateSlots,
  type KnockoutMatchState,
} from "@/lib/knockout";
import { simulateTournament } from "@/lib/tournament-sim";
import { defaultTournamentConfig } from "@/lib/tournament-config";

// The bracket from the group chat: six players, eight quarterfinal slots.
// Bohy and Zadra are seeded straight into the semifinal (empty slots
// opposite them); the other four play the quarterfinals.
const SLOTS = ["bohy", null, "ales", "pavel", "zadra", null, "jenda", "volkie"];

describe("knockoutPhases", () => {
  it("lists the rounds from the first one to the final", () => {
    expect(knockoutPhases(16)).toEqual(["round_of_16", "quarter", "semi", "final"]);
    expect(knockoutPhases(8)).toEqual(["quarter", "semi", "final"]);
    expect(knockoutPhases(2)).toEqual(["final"]);
  });
});

describe("validateSlots", () => {
  it("accepts the six-player layout with byes", () => {
    expect(validateSlots(8, SLOTS)).toBeNull();
  });

  it("rejects a first-round pair with nobody in it", () => {
    const slots = ["a", "b", null, null, "c", "d", "e", "f"];
    expect(validateSlots(8, slots)).toMatch(/Zápas 2/);
  });

  it("rejects a player placed twice and a bracket of one", () => {
    expect(validateSlots(4, ["a", "b", "a", null])).toMatch(/dvakrát/);
    expect(validateSlots(2, ["a", null])).toMatch(/aspoň 2/);
  });
});

describe("resolveKnockout", () => {
  it("creates only the quarterfinals that have two players and walks byes through", () => {
    const plan = resolveKnockout(8, SLOTS, []);
    expect(plan.toCreate).toEqual([
      { phase: "quarter", bracketPosition: 1, playerAId: "ales", playerBId: "pavel" },
      { phase: "quarter", bracketPosition: 3, playerAId: "jenda", playerBId: "volkie" },
    ]);
    expect(plan.byes).toEqual([
      { phase: "quarter", bracketPosition: 0, playerId: "bohy" },
      { phase: "quarter", bracketPosition: 2, playerId: "zadra" },
    ]);
    expect(plan.champion).toBeNull();
  });

  it("fills a semifinal once its quarterfinal is decided, against the seeded player", () => {
    const existing: KnockoutMatchState[] = [
      { phase: "quarter", bracketPosition: 1, playerAId: "ales", playerBId: "pavel", status: "finished", winnerId: "pavel" },
      { phase: "quarter", bracketPosition: 3, playerAId: "jenda", playerBId: "volkie", status: "live", winnerId: null },
    ];
    const plan = resolveKnockout(8, SLOTS, existing);
    expect(plan.toCreate).toEqual([
      { phase: "semi", bracketPosition: 0, playerAId: "bohy", playerBId: "pavel" },
    ]);
  });

  it("is idempotent — matches already on record are never proposed again", () => {
    const existing: KnockoutMatchState[] = [
      { phase: "quarter", bracketPosition: 1, playerAId: "ales", playerBId: "pavel", status: "scheduled", winnerId: null },
      { phase: "quarter", bracketPosition: 3, playerAId: "jenda", playerBId: "volkie", status: "scheduled", winnerId: null },
    ];
    expect(resolveKnockout(8, SLOTS, existing).toCreate).toEqual([]);
  });

  it("two seeded players drawn side by side meet in the semifinal straight away", () => {
    const plan = resolveKnockout(8, ["a", null, "b", null, "c", "d", "e", "f"], []);
    expect(plan.toCreate).toContainEqual({
      phase: "semi",
      bracketPosition: 0,
      playerAId: "a",
      playerBId: "b",
    });
    expect(plan.toCreate.filter((c) => c.phase === "quarter")).toHaveLength(2);
  });

  it("names the champion once the final is decided", () => {
    const existing: KnockoutMatchState[] = [
      { phase: "final", bracketPosition: 0, playerAId: "a", playerBId: "b", status: "finished", winnerId: "b" },
    ];
    expect(resolveKnockout(2, ["a", "b"], existing).champion).toBe("b");
  });
});

describe("simulateTournament with a fixed bracket", () => {
  const players = [
    { id: "bohy", name: "Bohy", eloRating: 1700 },
    { id: "ales", name: "Aleš", eloRating: 1500 },
    { id: "pavel", name: "Pavel", eloRating: 1500 },
    { id: "zadra", name: "Zadra", eloRating: 1650 },
    { id: "jenda", name: "Jenda", eloRating: 1450 },
    { id: "volkie", name: "Volkie", eloRating: 1400 },
  ];
  const cfg = {
    ...defaultTournamentConfig(),
    thirdPlaceMatch: true,
    setLegs: { quarter: 3, semi: 3, final: 3 },
  };

  it("has no group stage and gives byes a free pass to the semifinal", () => {
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 2 ** 32;
      return seed / 2 ** 32;
    };
    const sim = simulateTournament(players, cfg, { runs: 4000, rng, bracket: SLOTS });
    expect(sim.stages).toEqual(["quarter", "semi", "final", "champion"]);
    // Seeded players are certain to reach the semifinal.
    expect(sim.reachProb["bohy"]![1]).toBeCloseTo(1, 10);
    expect(sim.reachProb["zadra"]![1]).toBeCloseTo(1, 10);
    expect(sim.reachProb["ales"]![1]).toBeLessThan(1);
    const total = Object.values(sim.winProb).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 10);
    // The top-rated seed is the favourite.
    const fav = Object.entries(sim.winProb).sort((a, b) => b[1] - a[1])[0]![0];
    expect(fav).toBe("bohy");
  });
});
