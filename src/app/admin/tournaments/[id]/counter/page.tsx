import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { legs, markets, matches, players } from "@/db/schema";
import { tournamentService } from "@/lib/tournament";
import { X01CounterClient } from "@/components/admin/X01CounterClient";

const PHASE_ORDER: Record<string, number> = {
  group: 0,
  round_of_16: 0.5,
  quarter: 1,
  semi: 2,
  third_place: 3,
  final: 4,
};
const PHASE_LABEL: Record<string, string> = {
  group: "Skupina",
  round_of_16: "Osmifinále",
  quarter: "Čtvrtfinále",
  semi: "Semifinále",
  third_place: "O 3. místo",
  final: "Finále",
};

/**
 * Darts counter: the scorer enters each player's three-dart totals, the page
 * counts 501 down, suggests finishes and, on a checkout, records the leg
 * winner exactly as the "Skórovat" screen would — sets, bets, bracket and
 * TV all follow from that.
 */
export default async function CounterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ m?: string }>;
}) {
  const { id } = await params;
  const { m: focusedId } = await searchParams;
  const t = await tournamentService.get(id);
  if (!t) notFound();

  const all = await db.select().from(matches).where(eq(matches.tournamentId, id));
  const playable = all
    .filter((m) => m.playerAId && m.playerBId && m.status !== "cancelled")
    .sort(
      (a, b) =>
        (PHASE_ORDER[a.phase] ?? 99) - (PHASE_ORDER[b.phase] ?? 99) ||
        (a.bracketPosition ?? 0) - (b.bracketPosition ?? 0)
    );
  const live = playable.find((m) => m.status === "live");
  const next = playable.find((m) => m.status === "scheduled");
  const match = playable.find((m) => m.id === focusedId) ?? live ?? next;
  if (!match) {
    return (
      <div className="space-y-3 p-2">
        <p className="text-muted-foreground">Žádný zápas k počítání.</p>
        <Link className="underline" href={`/admin/tournaments/${id}`}>
          Zpět na přehled
        </Link>
      </div>
    );
  }
  if (!focusedId) redirect(`/admin/tournaments/${id}/counter?m=${match.id}`);

  const pRows = await db
    .select()
    .from(players)
    .where(inArray(players.id, [match.playerAId!, match.playerBId!]));
  const pA = pRows.find((p) => p.id === match.playerAId);
  const pB = pRows.find((p) => p.id === match.playerBId);
  if (!pA || !pB) notFound();
  const legRows = await db
    .select()
    .from(legs)
    .where(eq(legs.matchId, match.id))
    .orderBy(asc(legs.legNumber));
  const liveLeg = legRows.find((l) => l.status === "live") ?? null;
  let bettingClosed = false;
  if (liveLeg) {
    const mk = await db
      .select({ status: markets.status })
      .from(markets)
      .where(and(inArray(markets.legId, [liveLeg.id]), eq(markets.type, "leg_winner")));
    bettingClosed = mk.some((x) => x.status !== "open");
  }
  const lastFinished = [...legRows].reverse().find((l) => l.status === "finished" && l.winnerId);
  const nextMatch = playable.find((m) => m.id !== match.id && m.status === "scheduled");

  return (
    <X01CounterClient
      key={liveLeg?.id ?? `idle-${legRows.length}`}
      tournamentId={id}
      match={{
        id: match.id,
        phaseLabel: PHASE_LABEL[match.phase] ?? match.phase,
        status: match.status,
        bestOf: match.bestOf,
        setLegs: match.setLegs,
        scoreA: match.scoreA,
        scoreB: match.scoreB,
        legsA: match.legsA,
        legsB: match.legsB,
        winnerId: match.winnerId,
        playerA: { id: pA.id, name: pA.name },
        playerB: { id: pB.id, name: pB.name },
      }}
      liveLeg={
        liveLeg
          ? {
              id: liveLeg.id,
              legNumber: liveLeg.legNumber,
              setNumber: liveLeg.setNumber,
              bettingClosed,
            }
          : null
      }
      legsPlayed={legRows.filter((l) => l.status === "finished").length}
      lastLegWinnerId={lastFinished?.winnerId ?? null}
      nextMatchId={nextMatch?.id ?? null}
    />
  );
}
