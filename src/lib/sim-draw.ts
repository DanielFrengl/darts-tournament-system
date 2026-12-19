import { asc, eq } from "drizzle-orm";
import { groups, players } from "@/db/schema";
import type { DB } from "@/db/client";
import { tournamentFormat, type TournamentConfig } from "@/lib/tournament-config";
import { isBracketSize } from "@/lib/knockout";

/**
 * What the simulation should hold fixed for this tournament: the group draw
 * (group format) or the bracket slot layout (bracket format).
 */
export async function loadSimFixtures(
  db: DB,
  tournamentId: string,
  cfg: TournamentConfig
): Promise<{ draw?: string[][]; bracket?: (string | null)[] }> {
  if (tournamentFormat(cfg) !== "bracket") {
    return { draw: await loadGroupDraw(db, tournamentId) };
  }
  const size = isBracketSize(cfg.bracketSize) ? cfg.bracketSize : 8;
  const rows = await db
    .select({ id: players.id, seed: players.seed })
    .from(players)
    .where(eq(players.tournamentId, tournamentId));
  const bracket: (string | null)[] = new Array(size).fill(null);
  for (const r of rows) {
    if (r.seed != null && r.seed >= 0 && r.seed < size && !bracket[r.seed]) {
      bracket[r.seed] = r.id;
    }
  }
  return { bracket };
}

/**
 * The group draw as it stands, as player ids per group in group order
 * (A, B, C…) — the shape `simulateTournament` takes as `draw`.
 *
 * Once the draw has happened it is a fact, and re-drawing groups in every
 * simulated run would price a tournament nobody is playing: a favorite
 * already stuck in a group with the second seed would come out looking
 * better than they are. Returns undefined while the draw is still open
 * (no groups yet, or players not all assigned), which leaves the
 * simulation drawing groups itself.
 */
export async function loadGroupDraw(
  db: DB,
  tournamentId: string
): Promise<string[][] | undefined> {
  const groupRows = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.tournamentId, tournamentId))
    .orderBy(asc(groups.position));
  if (groupRows.length === 0) return undefined;

  const playerRows = await db
    .select({ id: players.id, groupId: players.groupId })
    .from(players)
    .where(eq(players.tournamentId, tournamentId));
  if (playerRows.length === 0) return undefined;

  const byGroup = new Map<string, string[]>(groupRows.map((g) => [g.id, []]));
  for (const p of playerRows) {
    if (!p.groupId) return undefined; // draw not finished
    const bucket = byGroup.get(p.groupId);
    if (!bucket) return undefined; // stale group reference
    bucket.push(p.id);
  }
  return groupRows.map((g) => byGroup.get(g.id)!);
}
