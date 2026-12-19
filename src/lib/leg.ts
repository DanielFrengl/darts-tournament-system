import { and, eq, asc, max } from "drizzle-orm";
import { legs, matches, type Leg, type Match } from "@/db/schema";
import type { DB } from "@/db/client";
import {
  computeMatchScore,
  currentSetNumber,
  type LegSide,
} from "@/lib/match-score";

/** Leg winners of a match as A/B, in the order the legs were played. */
function legSides(
  rows: Pick<Leg, "legNumber" | "status" | "winnerId">[],
  m: Pick<Match, "playerAId" | "playerBId">
): LegSide[] {
  return [...rows]
    .sort((x, y) => x.legNumber - y.legNumber)
    .filter((l) => l.status === "finished" && l.winnerId)
    .map((l) => (l.winnerId === m.playerAId ? "A" : "B"));
}

export class LegService {
  constructor(private readonly db: DB) {}

  async list(matchId: string): Promise<Leg[]> {
    return this.db
      .select()
      .from(legs)
      .where(eq(legs.matchId, matchId))
      .orderBy(asc(legs.legNumber));
  }

  async startLeg(matchId: string): Promise<Leg> {
    return this.db.transaction(async (tx) => {
      const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
      if (!m) throw new Error("match not found");
      if (m.status === "finished" || m.status === "cancelled") {
        throw new Error("cannot start leg on a finished or cancelled match");
      }
      if (!m.playerAId || !m.playerBId) {
        throw new Error("match is missing players");
      }
      const [maxLeg] = await tx
        .select({ max: max(legs.legNumber) })
        .from(legs)
        .where(eq(legs.matchId, matchId));
      const nextNumber = (maxLeg?.max ?? 0) + 1;

      const liveLeg = await tx
        .select()
        .from(legs)
        .where(and(eq(legs.matchId, matchId), eq(legs.status, "live")));
      if (liveLeg.length > 0) {
        throw new Error("a leg is already live");
      }

      const [created] = await tx
        .insert(legs)
        .values({
          matchId,
          legNumber: nextNumber,
          setNumber: currentSetNumber(m, m),
          status: "live",
          startedAt: new Date(),
        })
        .returning();
      if (!created) throw new Error("failed to start leg");
      if (m.status === "scheduled") {
        await tx
          .update(matches)
          .set({ status: "live" })
          .where(eq(matches.id, matchId));
      }
      return created;
    });
  }

  async recordLeg(legId: string, winnerId: string): Promise<{ match: Match; leg: Leg }> {
    return this.db.transaction(async (tx) => {
      const [leg] = await tx.select().from(legs).where(eq(legs.id, legId)).for("update");
      if (!leg) throw new Error("leg not found");
      if (leg.status !== "live") throw new Error("leg is not live");
      const [m] = await tx
        .select()
        .from(matches)
        .where(eq(matches.id, leg.matchId))
        .for("update");
      if (!m) throw new Error("match not found");
      if (winnerId !== m.playerAId && winnerId !== m.playerBId) {
        throw new Error("winner must be one of the match players");
      }
      const updatedLeg = await tx
        .update(legs)
        .set({ status: "finished", winnerId, finishedAt: new Date() })
        .where(eq(legs.id, legId))
        .returning();
      // Replay the whole match from its legs rather than bumping counters:
      // in set mode a leg can also take a set and reset the leg score.
      const allLegs = await tx.select().from(legs).where(eq(legs.matchId, m.id));
      const score = computeMatchScore(legSides(allLegs, m), m);
      const updatedMatch = await tx
        .update(matches)
        .set({
          scoreA: score.scoreA,
          scoreB: score.scoreB,
          legsA: score.legsA,
          legsB: score.legsB,
          status: score.finished ? "finished" : "live",
          winnerId: score.finished
            ? score.winner === "A"
              ? m.playerAId
              : m.playerBId
            : null,
          finishedAt: score.finished ? new Date() : null,
        })
        .where(eq(matches.id, m.id))
        .returning();
      return { match: updatedMatch[0]!, leg: updatedLeg[0]! };
    });
  }

  /**
   * Undo the most recently recorded leg of a LIVE match (mis-click fix).
   * Rules:
   *   - match must still be live (finished matches are too tangled to revert),
   *   - no other leg may be running,
   *   - the last leg must be finished with a winner.
   * The leg row is REOPENED (status back to live, winner cleared) instead of
   * deleted — deleting would cascade into its leg_winner market and fail on
   * the bets→selections RESTRICT FK once anyone has bet. Reopening also lets
   * the admin immediately re-record the correct winner.
   */
  async undoLastLeg(matchId: string): Promise<{ match: Match; leg: Leg }> {
    return this.db.transaction(async (tx) => {
      const [m] = await tx.select().from(matches).where(eq(matches.id, matchId)).for("update");
      if (!m) throw new Error("match not found");
      if (m.status !== "live") {
        throw new Error("undo is only allowed while the match is live");
      }
      const matchLegs = await tx
        .select()
        .from(legs)
        .where(eq(legs.matchId, matchId))
        .orderBy(asc(legs.legNumber));
      if (matchLegs.some((l) => l.status === "live")) {
        throw new Error("cannot undo while a leg is live");
      }
      const last = matchLegs[matchLegs.length - 1];
      if (!last || last.status !== "finished" || !last.winnerId) {
        throw new Error("no finished leg to undo");
      }
      const [updatedLeg] = await tx
        .update(legs)
        .set({ status: "live", winnerId: null, finishedAt: null })
        .where(eq(legs.id, last.id))
        .returning();
      const score = computeMatchScore(
        legSides(
          matchLegs.filter((l) => l.id !== last.id),
          m
        ),
        m
      );
      const [updatedMatch] = await tx
        .update(matches)
        .set({
          scoreA: score.scoreA,
          scoreB: score.scoreB,
          legsA: score.legsA,
          legsB: score.legsB,
        })
        .where(eq(matches.id, m.id))
        .returning();
      if (!updatedLeg || !updatedMatch) throw new Error("failed to undo leg");
      return { match: updatedMatch, leg: updatedLeg };
    });
  }

  async cancelMatch(matchId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(legs)
        .set({ status: "finished", finishedAt: new Date() })
        .where(and(eq(legs.matchId, matchId), eq(legs.status, "live")));
      await tx
        .update(matches)
        .set({ status: "cancelled", finishedAt: new Date() })
        .where(eq(matches.id, matchId));
    });
  }
}

import { db } from "@/db/client";
export const legService = new LegService(db);

/**
 * Convenience wrapper used by admin server actions:
 *   1. record the leg + finalize match if needed (LegService),
 *   2. settle leg + match markets (lifecycle),
 *   3. advance bracket + seed markets for new matches (lifecycle).
 * Raw LegService stays free of market/bracket coupling so unit tests
 * can target it in isolation.
 */
export async function recordLegAndAdvance(legId: string, winnerId: string) {
  const { onLegFinished } = await import("@/lib/match-lifecycle");
  const result = await legService.recordLeg(legId, winnerId);
  await onLegFinished({
    legId: result.leg.id,
    matchId: result.match.id,
    legWinnerId: winnerId,
    matchFinished: result.match.status === "finished",
    matchWinnerId: result.match.winnerId,
    scoreA: result.match.scoreA,
    scoreB: result.match.scoreB,
  });
  return result;
}

/**
 * Mirror wrapper: start a leg AND wire the market lifecycle so the
 * leg_winner market opens and (on leg 1) the match markets close.
 */
export async function startLegWithMarkets(matchId: string) {
  const { onLegStarted } = await import("@/lib/match-lifecycle");
  const leg = await legService.startLeg(matchId);
  await onLegStarted(leg.id, matchId, leg.legNumber);
  return leg;
}

/**
 * Undo wrapper: revert the leg score (LegService), then void the leg's
 * leg_winner market — payout clawback + stake refunds — and publish the
 * same channels record-leg uses so all open UIs refresh.
 */
export async function undoLastLegWithMarkets(matchId: string) {
  const { onLegUndone } = await import("@/lib/match-lifecycle");
  const result = await legService.undoLastLeg(matchId);
  await onLegUndone({
    legId: result.leg.id,
    matchId: result.match.id,
    scoreA: result.match.scoreA,
    scoreB: result.match.scoreB,
  });
  return result;
}

/**
 * Wrapper for cancellation that also cancels markets and refunds bets.
 */
export async function cancelMatchWithMarkets(matchId: string) {
  const { onMatchCancelled } = await import("@/lib/match-lifecycle");
  await legService.cancelMatch(matchId);
  await onMatchCancelled(matchId);
}
