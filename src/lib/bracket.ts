import { and, asc, eq } from "drizzle-orm";
import { matches, groups, players, tournaments, type Match } from "@/db/schema";
import type { DB } from "@/db/client";
import {
  matchFormatFor,
  tournamentFormat,
  type TournamentConfig,
} from "@/lib/tournament-config";
import {
  isBracketSize,
  resolveKnockout,
  validateSlots,
  type KnockoutPlan,
} from "@/lib/knockout";
import { computeStandings, type FinishedMatch } from "@/lib/match";
import { seedBracket, type GroupAdvancers } from "@/lib/bracket-seed";

// The seeding rules themselves are pure and shared with the Monte Carlo
// simulation, so a simulated playoff has the same shape as the real one.
// Re-exported here because this is where callers have always found them.
export {
  seedBracket,
  semifinalOfQuarter,
  type GroupAdvancers,
} from "@/lib/bracket-seed";

export class BracketService {
  constructor(private readonly db: DB) {}

  async computeGroupAdvancers(tournamentId: string): Promise<GroupAdvancers[]> {
    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    if (!t) throw new Error("tournament not found");
    const cfg = t.configJson as TournamentConfig;
    const groupRows = await this.db
      .select()
      .from(groups)
      .where(eq(groups.tournamentId, tournamentId))
      .orderBy(asc(groups.position));
    const out: GroupAdvancers[] = [];
    for (const g of groupRows) {
      const groupPlayers = await this.db
        .select()
        .from(players)
        .where(eq(players.groupId, g.id));
      const groupMatches = await this.db
        .select()
        .from(matches)
        .where(and(eq(matches.groupId, g.id), eq(matches.status, "finished")));
      const finished: FinishedMatch[] = groupMatches.map((m) => ({
        playerAId: m.playerAId!,
        playerBId: m.playerBId!,
        scoreA: m.scoreA,
        scoreB: m.scoreB,
      }));
      const standings = computeStandings(
        groupPlayers.map((p) => p.id),
        finished
      );
      out.push({
        groupName: g.name,
        players: standings.slice(0, cfg.advancePerGroup).map((s) => s.playerId),
      });
    }
    return out;
  }

  async createBracket(tournamentId: string): Promise<number> {
    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    if (!t) throw new Error("tournament not found");
    const cfg = t.configJson as TournamentConfig;

    const existing = await this.db
      .select()
      .from(matches)
      .where(and(eq(matches.tournamentId, tournamentId), eq(matches.phase, "quarter")));
    if (existing.length > 0) return 0;
    const existingSemis = await this.db
      .select()
      .from(matches)
      .where(and(eq(matches.tournamentId, tournamentId), eq(matches.phase, "semi")));
    if (existingSemis.length > 0) return 0;

    const advancers = await this.computeGroupAdvancers(tournamentId);
    const seeded = seedBracket(advancers);

    const inserts = seeded.map((m) => ({
      tournamentId,
      phase: m.phase,
      bracketRound: m.bracketRound,
      bracketPosition: m.bracketPosition,
      playerAId: m.playerAId,
      playerBId: m.playerBId,
      ...matchFormatFor(cfg, m.phase),
      status: "scheduled" as const,
    }));
    await this.db.insert(matches).values(inserts);
    return inserts.length;
  }

  /**
   * Called after a playoff match finishes. Creates or fills the next
   * round match using the winner. For the final pair-up, this finalizes
   * the tournament.
   */
  async advanceWinner(matchId: string): Promise<void> {
    const [m] = await this.db.select().from(matches).where(eq(matches.id, matchId));
    if (!m) return;
    if (m.phase === "group" || m.phase === "third_place") return;
    if (!m.winnerId) return;

    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, m.tournamentId));
    if (!t) return;
    const cfg = t.configJson as TournamentConfig;
    if (tournamentFormat(cfg) === "bracket") {
      await this.syncKnockout(m.tournamentId);
      return;
    }

    const currentRoundMatches = await this.db
      .select()
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, m.tournamentId),
          eq(matches.phase, m.phase),
          eq(matches.bracketRound, m.bracketRound ?? 1)
        )
      );
    const remaining = currentRoundMatches.length;
    const nextPhase: Match["phase"] | null =
      m.phase === "quarter" ? "semi" : m.phase === "semi" ? "final" : null;
    if (!nextPhase) return;

    const allFinished = currentRoundMatches.every((x) => x.status === "finished");
    if (!allFinished) return;

    const existingNext = await this.db
      .select()
      .from(matches)
      .where(and(eq(matches.tournamentId, m.tournamentId), eq(matches.phase, nextPhase)));
    if (existingNext.length > 0) return;

    const sorted = [...currentRoundMatches].sort(
      (x, y) => (x.bracketPosition ?? 0) - (y.bracketPosition ?? 0)
    );
    const winners = sorted.map((x) => x.winnerId).filter((id): id is string => !!id);
    const format = matchFormatFor(cfg, nextPhase);
    const inserts: typeof matches.$inferInsert[] = [];
    for (let i = 0; i < winners.length; i += 2) {
      inserts.push({
        tournamentId: m.tournamentId,
        phase: nextPhase,
        bracketRound: 1,
        bracketPosition: i / 2,
        playerAId: winners[i],
        playerBId: winners[i + 1],
        ...format,
        status: "scheduled",
      });
    }
    if (inserts.length > 0) {
      await this.db.insert(matches).values(inserts);
    }

    if (
      nextPhase === "final" &&
      cfg.thirdPlaceMatch &&
      m.phase === "semi" &&
      currentRoundMatches.length === 2
    ) {
      const losers = sorted
        .map((x) =>
          x.winnerId === x.playerAId ? x.playerBId : x.playerAId
        )
        .filter((id): id is string => !!id);
      if (losers.length === 2) {
        await this.db.insert(matches).values({
          tournamentId: m.tournamentId,
          phase: "third_place",
          bracketRound: 1,
          bracketPosition: 0,
          playerAId: losers[0],
          playerBId: losers[1],
          ...matchFormatFor(cfg, "third_place"),
          status: "scheduled",
        });
      }
    }
    void remaining;
  }

  /**
   * Bracket format: the first-round slot layout, read off the players' seed.
   * Index = slot, value = player id or null for an empty slot (a bye).
   */
  async loadKnockoutSlots(tournamentId: string): Promise<(string | null)[]> {
    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    if (!t) throw new Error("tournament not found");
    const size = (t.configJson as TournamentConfig).bracketSize;
    if (!isBracketSize(size)) throw new Error("Turnaj nemá nastavenou velikost pavouka");
    const rows = await this.db
      .select({ id: players.id, seed: players.seed })
      .from(players)
      .where(eq(players.tournamentId, tournamentId));
    const slots: (string | null)[] = new Array(size).fill(null);
    for (const r of rows) {
      if (r.seed != null && r.seed >= 0 && r.seed < size) slots[r.seed] = r.id;
    }
    return slots;
  }

  /** Why the bracket can't start yet, or null when it can. */
  async knockoutStartError(tournamentId: string): Promise<string | null> {
    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    if (!t) return "Turnaj nenalezen";
    const size = (t.configJson as TournamentConfig).bracketSize;
    if (!isBracketSize(size)) return "Turnaj nemá nastavenou velikost pavouka";
    const rows = await this.db
      .select({ name: players.name, seed: players.seed })
      .from(players)
      .where(eq(players.tournamentId, tournamentId));
    const unplaced = rows.filter((r) => r.seed == null || r.seed < 0 || r.seed >= size);
    if (unplaced.length > 0) {
      return `Hráči bez místa v pavouku: ${unplaced.map((r) => r.name).join(", ")}`;
    }
    const seeds = rows.map((r) => r.seed!);
    if (new Set(seeds).size !== seeds.length) return "Dva hráči na stejném místě pavouka";
    return validateSlots(size, await this.loadKnockoutSlots(tournamentId));
  }

  /**
   * Bracket format: bring the matches in line with the slot layout and the
   * results so far — create every match whose two players are now known
   * (walking byes through), and the third-place match once both semifinals
   * are played. Idempotent; returns the ids of the matches it created.
   */
  async syncKnockout(tournamentId: string): Promise<string[]> {
    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    if (!t) throw new Error("tournament not found");
    const cfg = t.configJson as TournamentConfig;
    const size = cfg.bracketSize;
    if (!isBracketSize(size)) throw new Error("Turnaj nemá nastavenou velikost pavouka");

    const slots = await this.loadKnockoutSlots(tournamentId);
    const existing = await this.db
      .select()
      .from(matches)
      .where(eq(matches.tournamentId, tournamentId));
    const plan = resolveKnockout(size, slots, existing);

    const created: string[] = [];
    if (plan.toCreate.length > 0) {
      const rows = await this.db
        .insert(matches)
        .values(
          plan.toCreate.map((c) => ({
            tournamentId,
            phase: c.phase,
            bracketRound: 1,
            bracketPosition: c.bracketPosition,
            playerAId: c.playerAId,
            playerBId: c.playerBId,
            ...matchFormatFor(cfg, c.phase),
            status: "scheduled" as const,
          }))
        )
        .returning({ id: matches.id });
      created.push(...rows.map((r) => r.id));
    }

    if (cfg.thirdPlaceMatch && !existing.some((m) => m.phase === "third_place")) {
      const semis = existing.filter((m) => m.phase === "semi");
      // Only when both semifinals were actually played: a semifinal walked
      // through on a bye has no loser to send to the third-place match.
      if (
        semis.length === 2 &&
        semis.every((m) => m.status === "finished" && m.winnerId)
      ) {
        const losers = semis
          .sort((a, b) => (a.bracketPosition ?? 0) - (b.bracketPosition ?? 0))
          .map((m) => (m.winnerId === m.playerAId ? m.playerBId : m.playerAId))
          .filter((id): id is string => !!id);
        if (losers.length === 2) {
          const [row] = await this.db
            .insert(matches)
            .values({
              tournamentId,
              phase: "third_place",
              bracketRound: 1,
              bracketPosition: 0,
              playerAId: losers[0],
              playerBId: losers[1],
              ...matchFormatFor(cfg, "third_place"),
              status: "scheduled",
            })
            .returning({ id: matches.id });
          if (row) created.push(row.id);
        }
      }
    }
    return created;
  }

  /** Bracket format: the current plan, including byes, for display. */
  async knockoutPlan(tournamentId: string): Promise<KnockoutPlan | null> {
    const [t] = await this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    if (!t) return null;
    const cfg = t.configJson as TournamentConfig;
    if (tournamentFormat(cfg) !== "bracket" || !isBracketSize(cfg.bracketSize)) return null;
    const slots = await this.loadKnockoutSlots(tournamentId);
    const existing = await this.db
      .select()
      .from(matches)
      .where(eq(matches.tournamentId, tournamentId));
    return resolveKnockout(cfg.bracketSize, slots, existing);
  }
}

import { db } from "@/db/client";
export const bracketService = new BracketService(db);
