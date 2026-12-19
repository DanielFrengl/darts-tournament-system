// Pure rules for the "straight to the bracket" tournament format. No DB, no IO.
//
// The admin places every player into a slot of the first round by hand.
// Slots 2p and 2p+1 meet in first-round match p; the winners of matches 2p
// and 2p+1 meet in match p of the next round, and so on up to the final.
// An empty slot is a bye ("volný los"): the player opposite it walks into
// the next round without a match. That is how a top seed is put straight
// into the semifinal — Bohy vs. empty in the quarterfinal plays no match.
//
// The whole bracket state is derived from the slot layout plus the matches
// already on record, so it can be recomputed at any time and the result is
// idempotent: `resolveKnockout` only ever proposes matches that don't exist.

export type KnockoutPhase = "round_of_16" | "quarter" | "semi" | "final";

export const BRACKET_SIZES = [2, 4, 8, 16] as const;
export type BracketSize = (typeof BRACKET_SIZES)[number];

export function isBracketSize(n: unknown): n is BracketSize {
  return typeof n === "number" && (BRACKET_SIZES as readonly number[]).includes(n);
}

/** Phase of a round that has `matchCount` matches in it. */
export function phaseForMatchCount(matchCount: number): KnockoutPhase {
  if (matchCount >= 8) return "round_of_16";
  if (matchCount === 4) return "quarter";
  if (matchCount === 2) return "semi";
  return "final";
}

/** Rounds of a bracket with `size` first-round slots, first round first. */
export function knockoutPhases(size: BracketSize): KnockoutPhase[] {
  const out: KnockoutPhase[] = [];
  for (let m = size / 2; m >= 1; m /= 2) out.push(phaseForMatchCount(m));
  return out;
}

export const KNOCKOUT_PHASE_LABEL: Record<KnockoutPhase, string> = {
  round_of_16: "Osmifinále",
  quarter: "Čtvrtfinále",
  semi: "Semifinále",
  final: "Finále",
};

export type KnockoutMatchState = {
  phase: string;
  bracketPosition: number | null;
  playerAId: string | null;
  playerBId: string | null;
  status: "scheduled" | "live" | "finished" | "cancelled";
  winnerId: string | null;
};

export type KnockoutPlan = {
  /** Matches whose two players are known but which don't exist yet. */
  toCreate: {
    phase: KnockoutPhase;
    bracketPosition: number;
    playerAId: string;
    playerBId: string;
  }[];
  /** Players who advance without a match (opposite an empty slot). */
  byes: { phase: KnockoutPhase; bracketPosition: number; playerId: string }[];
  /** Set once the whole bracket is decided. */
  champion: string | null;
};

type Side =
  | { kind: "player"; id: string }
  | { kind: "empty" }
  | { kind: "pending" };

/**
 * Validate a slot layout: right length, no player twice, at least two
 * players, and never two empty slots against each other in the first round
 * (that would leave a hole the whole way up the bracket). Returns an error
 * message in Czech, or null when the layout is playable.
 */
export function validateSlots(size: BracketSize, slots: (string | null)[]): string | null {
  if (slots.length !== size) return `Pavouk má ${size} pozic, zadáno ${slots.length}`;
  const seen = new Set<string>();
  for (const id of slots) {
    if (!id) continue;
    if (seen.has(id)) return "Hráč je v pavouku dvakrát";
    seen.add(id);
  }
  if (seen.size < 2) return "Do pavouka patří aspoň 2 hráči";
  for (let p = 0; p < size / 2; p++) {
    if (!slots[2 * p] && !slots[2 * p + 1]) {
      return `Zápas ${p + 1} prvního kola nemá žádného hráče — přesuň někoho na jeho místo`;
    }
  }
  return null;
}

export function resolveKnockout(
  size: BracketSize,
  slots: (string | null)[],
  existing: KnockoutMatchState[]
): KnockoutPlan {
  const plan: KnockoutPlan = { toCreate: [], byes: [], champion: null };
  let sides: Side[] = slots.map((id) =>
    id ? { kind: "player", id } : { kind: "empty" }
  );

  for (const phase of knockoutPhases(size)) {
    const next: Side[] = [];
    for (let p = 0; p < sides.length / 2; p++) {
      const a = sides[2 * p]!;
      const b = sides[2 * p + 1]!;
      const match = existing.find(
        (m) => m.phase === phase && (m.bracketPosition ?? 0) === p
      );
      if (match) {
        next.push(
          match.status === "finished" && match.winnerId
            ? { kind: "player", id: match.winnerId }
            : { kind: "pending" }
        );
        continue;
      }
      if (a.kind === "player" && b.kind === "player") {
        plan.toCreate.push({
          phase,
          bracketPosition: p,
          playerAId: a.id,
          playerBId: b.id,
        });
        next.push({ kind: "pending" });
      } else if (a.kind === "pending" || b.kind === "pending") {
        next.push({ kind: "pending" });
      } else if (a.kind === "player" || b.kind === "player") {
        const id = a.kind === "player" ? a.id : (b as { id: string }).id;
        plan.byes.push({ phase, bracketPosition: p, playerId: id });
        next.push({ kind: "player", id });
      } else {
        next.push({ kind: "empty" });
      }
    }
    sides = next;
  }

  const top = sides[0];
  if (top?.kind === "player") plan.champion = top.id;
  return plan;
}
