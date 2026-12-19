import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { setupTestDb, truncateAll, teardownTestDb, testDb } from "../setup/db";
import { createUser } from "../setup/factories";
import { legs, markets, marketSelections, matches, tournaments } from "@/db/schema";
import { TournamentService } from "@/lib/tournament";
import { PlayerService } from "@/lib/player";
import {
  defaultTournamentConfig,
  TournamentConfigSchema,
  type TournamentConfig,
} from "@/lib/tournament-config";
import {
  recordLegAndAdvance,
  startLegWithMarkets,
  undoLastLegWithMarkets,
} from "@/lib/leg";

// Server actions check the session; stand in an admin.
const session = { user: { id: "", role: "admin" as const } };
vi.mock("@/lib/auth", () => ({ auth: async () => session }));

const { startKnockout, startGroups } = await import(
  "@/app/admin/tournaments/[id]/actions"
);

/**
 * The format from the group chat: no groups, six players straight into an
 * eight-slot bracket. Bohy and Zadra are seeded into the semifinal; Aleš v
 * Pavel and Jenda v Volkie play quarterfinals to two sets; semifinals and
 * the final go to three sets; every set is first to three legs; and there is
 * a match for third place.
 */
const CONFIG: TournamentConfig = {
  ...defaultTournamentConfig(),
  format: "bracket",
  bracketSize: 8,
  bestOfQuarter: 3,
  bestOfSemi: 5,
  bestOfFinal: 5,
  setLegs: { quarter: 3, semi: 3, final: 3 },
  thirdPlaceMatch: true,
  groupCount: 1,
  groupSize: 8,
  advancePerGroup: 2,
};
const ORDER = ["Bohy", null, "Aleš", "Pavel", "Zadra", null, "Jenda", "Volkie"];

const tournamentService = new TournamentService(testDb);
const playerService = new PlayerService(testDb);

beforeAll(async () => {
  await setupTestDb();
});
beforeEach(async () => {
  await truncateAll();
  const admin = await createUser({ role: "admin" });
  session.user.id = admin.id;
});
afterAll(async () => {
  await teardownTestDb();
});

async function setup() {
  const t = await tournamentService.create({ name: "Pavouk", config: CONFIG });
  const ids: Record<string, string> = {};
  for (let slot = 0; slot < ORDER.length; slot++) {
    const name = ORDER[slot];
    if (!name) continue;
    const p = await playerService.add(t.id, name);
    ids[name] = p.id;
    await playerService.assignBracketSlot(p.id, slot);
  }
  return { t, ids };
}

async function phaseMatches(tournamentId: string, phase: string) {
  return testDb
    .select()
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        eq(matches.phase, phase as "quarter")
      )
    );
}

async function playLeg(matchId: string, winnerId: string) {
  const leg = await startLegWithMarkets(matchId);
  return recordLegAndAdvance(leg.id, winnerId);
}

/** Win a set match outright: every leg to `winnerId`. */
async function sweep(matchId: string, winnerId: string) {
  const [m] = await testDb.select().from(matches).where(eq(matches.id, matchId));
  const legsNeeded = Math.ceil(m!.bestOf / 2) * (m!.setLegs ?? 1);
  for (let i = 0; i < legsNeeded; i++) await playLeg(matchId, winnerId);
}

describe("bracket format (no groups)", () => {
  it("accepts the config", () => {
    expect(TournamentConfigSchema.safeParse(CONFIG).success).toBe(true);
  });

  it("refuses to start groups and refuses an incomplete bracket", async () => {
    const t = await tournamentService.create({ name: "X", config: CONFIG });
    const a = await playerService.add(t.id, "A");
    await playerService.add(t.id, "B");
    await playerService.assignBracketSlot(a.id, 0);
    expect(await startGroups(t.id)).toMatchObject({ ok: false });
    const r = await startKnockout(t.id);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(/B/);
  });

  it("swaps two players when one is moved onto the other's slot", async () => {
    const { t, ids } = await setup();
    await playerService.assignBracketSlot(ids["Aleš"]!, 3);
    const rows = await playerService.list(t.id);
    const seedOf = (n: string) => rows.find((p) => p.name === n)!.seed;
    expect(seedOf("Aleš")).toBe(3);
    expect(seedOf("Pavel")).toBe(2);
  });

  it("plays the whole bracket: byes, sets, third place, finish", async () => {
    const { t, ids } = await setup();
    const started = await startKnockout(t.id);
    expect(started).toMatchObject({ ok: true });

    const [tour] = await testDb.select().from(tournaments).where(eq(tournaments.id, t.id));
    expect(tour!.status).toBe("playoff");

    // Only two real quarterfinals; the seeds walk through.
    const qfs = await phaseMatches(t.id, "quarter");
    expect(qfs.map((m) => m.bracketPosition).sort()).toEqual([1, 3]);
    for (const m of qfs) {
      expect(m.bestOf).toBe(3);
      expect(m.setLegs).toBe(3);
    }
    expect(await phaseMatches(t.id, "semi")).toHaveLength(0);

    // Futures are open from the start, then close with the first dart.
    const futures = () =>
      testDb.select().from(markets).where(
        and(eq(markets.tournamentId, t.id), eq(markets.scope, "tournament"))
      );
    expect((await futures()).every((m) => m.status === "open")).toBe(true);

    // QF Aleš v Pavel: Pavel wins set 1 3:2, Aleš set 2, Pavel set 3.
    const qf1 = qfs.find((m) => m.bracketPosition === 1)!;
    const A = ids["Aleš"]!;
    const P = ids["Pavel"]!;
    for (const w of [A, P, A, P]) await playLeg(qf1.id, w);
    expect((await futures()).every((m) => m.status === "closed")).toBe(true);
    let r = await playLeg(qf1.id, P);
    expect(r.match).toMatchObject({ scoreA: 0, scoreB: 1, legsA: 0, legsB: 0 });

    // Undo across the set boundary restores the 2:2 legs and 0:0 sets.
    await undoLastLegWithMarkets(qf1.id);
    let [cur] = await testDb.select().from(matches).where(eq(matches.id, qf1.id));
    expect(cur).toMatchObject({ scoreA: 0, scoreB: 0, legsA: 2, legsB: 2 });
    const [reopened] = await testDb
      .select()
      .from(legs)
      .where(and(eq(legs.matchId, qf1.id), eq(legs.legNumber, 5)));
    expect(reopened!.setNumber).toBe(1);
    r = await recordLegAndAdvance(reopened!.id, P);
    expect(r.match).toMatchObject({ scoreA: 0, scoreB: 1 });

    // Set 2 to Aleš, set 3 to Pavel.
    for (const w of [A, A, A]) await playLeg(qf1.id, w);
    [cur] = await testDb.select().from(matches).where(eq(matches.id, qf1.id));
    expect(cur).toMatchObject({ scoreA: 1, scoreB: 1, status: "live" });
    const set3 = await startLegWithMarkets(qf1.id);
    expect(set3.setNumber).toBe(3);
    await recordLegAndAdvance(set3.id, P);
    await playLeg(qf1.id, P);
    r = await playLeg(qf1.id, P);
    expect(r.match).toMatchObject({ status: "finished", winnerId: P, scoreA: 1, scoreB: 2 });

    // Bohy (seeded) now meets Pavel in semifinal 0.
    let semis = await phaseMatches(t.id, "semi");
    expect(semis).toHaveLength(1);
    expect(semis[0]).toMatchObject({
      bracketPosition: 0,
      playerAId: ids["Bohy"],
      playerBId: P,
      bestOf: 5,
      setLegs: 3,
    });

    // Set match books are priced in sets: correct scores are 3:0 … 2:3.
    const [cs] = await testDb
      .select()
      .from(markets)
      .where(and(eq(markets.matchId, semis[0]!.id), eq(markets.type, "correct_score")));
    const labels = (
      await testDb.select().from(marketSelections).where(eq(marketSelections.marketId, cs!.id))
    ).map((s) => s.label);
    expect(labels.sort()).toEqual(["0:3", "1:3", "2:3", "3:0", "3:1", "3:2"]);

    // Other quarter: Volkie. Then Zadra v Volkie appears.
    const qf3 = qfs.find((m) => m.bracketPosition === 3)!;
    await sweep(qf3.id, ids["Volkie"]!);
    semis = await phaseMatches(t.id, "semi");
    expect(semis).toHaveLength(2);

    // Semis: Bohy and Zadra win. Final + third place appear.
    for (const s of semis) await sweep(s.id, s.playerAId!);
    const [final] = await phaseMatches(t.id, "final");
    const [third] = await phaseMatches(t.id, "third_place");
    expect(final).toMatchObject({ playerAId: ids["Bohy"], playerBId: ids["Zadra"], setLegs: 3 });
    expect(third).toMatchObject({ playerAId: P, playerBId: ids["Volkie"], bestOf: 5, setLegs: 3 });

    // Final first: the tournament waits for the third-place match.
    await sweep(final!.id, ids["Zadra"]!);
    let [tt] = await testDb.select().from(tournaments).where(eq(tournaments.id, t.id));
    expect(tt!.status).toBe("playoff");

    await sweep(third!.id, ids["Volkie"]!);
    [tt] = await testDb.select().from(tournaments).where(eq(tournaments.id, t.id));
    expect(tt!.status).toBe("finished");

    // Futures settled on the right people.
    const settled = await futures();
    expect(settled.every((m) => m.status === "settled")).toBe(true);
    const winnerSel = await testDb
      .select()
      .from(marketSelections)
      .where(eq(marketSelections.marketId, settled.find((m) => m.type === "tournament_winner")!.id));
    expect(winnerSel.find((s) => s.isWinner === true)!.playerId).toBe(ids["Zadra"]);
    const thirdSel = await testDb
      .select()
      .from(marketSelections)
      .where(eq(marketSelections.marketId, settled.find((m) => m.type === "tournament_third")!.id));
    expect(thirdSel.find((s) => s.isWinner === true)!.playerId).toBe(ids["Volkie"]);
  });
});
