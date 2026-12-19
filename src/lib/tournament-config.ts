import { z } from "zod";
import {
  DEFAULT_MAX_ODDS,
  DEFAULT_MIN_ODDS,
  DEFAULT_MONEY_WEIGHT,
} from "@/lib/odds";

const OddBestOf = z
  .number()
  .int()
  .min(1)
  .max(15)
  .refine((n) => n % 2 === 1, { message: "best_of must be odd" });

/** Legs that take a set; 0 = the round is played straight to legs. */
const SetLegs = z.number().int().min(0).max(9);

export const TournamentConfigSchema = z
  .object({
    // "groups": round-robin groups, then a cross-seeded playoff (the original
    // format). "bracket": no groups — the admin places every player into the
    // bracket by hand and it is straight knockout from the first round.
    // Absent on tournaments created before the bracket format existed.
    format: z.enum(["groups", "bracket"]).optional(),
    // Bracket format only: first-round slots (2 = final, 4 = semis,
    // 8 = quarters, 16 = round of 16). Byes fill whatever isn't a player.
    bracketSize: z
      .number()
      .int()
      .refine((n) => [2, 4, 8, 16].includes(n), {
        message: "Velikost pavouka musí být 2, 4, 8 nebo 16",
      })
      .optional(),
    bestOfRoundOf16: OddBestOf.optional(),
    // Per knockout round: legs per set, or 0/absent for no sets. The
    // third-place match is played in the semifinal format.
    setLegs: z
      .object({
        round_of_16: SetLegs.optional(),
        quarter: SetLegs.optional(),
        semi: SetLegs.optional(),
        final: SetLegs.optional(),
      })
      .optional(),
    groupCount: z.number().int().min(1).max(8),
    groupSize: z.number().int().min(2).max(16),
    advancePerGroup: z.number().int().min(1).max(16),
    bestOfGroup: OddBestOf,
    bestOfQuarter: OddBestOf,
    bestOfSemi: OddBestOf,
    bestOfFinal: OddBestOf,
    thirdPlaceMatch: z.boolean(),
    crossSeedingPattern: z.enum(["standard"]),
    startingCapital: z.number().min(0).max(1_000_000),
    parimutuelThreshold: z.number().min(0).max(1_000_000),
    houseEdge: z.number().min(0).max(0.1),
    // Largest share of the price the money is ever allowed to set, with the
    // ratings holding the rest. 0.5 = model and money are equal partners on
    // a deep pool; 0 pins the kurz to the ratings and ignores the pool.
    // Below 1 by construction, so no single stake can take the book over.
    oddsMoneyWeight: z.number().min(0).max(0.9).default(0.5),
    // Hard band the published kurz is held inside.
    minOdds: z.number().min(1.01).max(2).default(1.1),
    maxOdds: z.number().min(2).max(1000).default(25),
    totalLegsLineDelta: z.number().min(0).max(10),
    triple20sLine: z.number().min(0).max(10_000),
    enabledMarkets: z.array(z.string()).min(1),
  })
  .refine((c) => c.format === "bracket" || c.advancePerGroup <= c.groupSize, {
    message: "advancePerGroup must not exceed groupSize",
  })
  .refine((c) => c.format === "bracket" || c.advancePerGroup * c.groupCount >= 2, {
    message: "at least 2 players must advance to playoff",
  })
  .refine(
    (c) => {
      if (c.format === "bracket") return true;
      const total = c.advancePerGroup * c.groupCount;
      return total === 2 || total === 4 || total === 8;
    },
    {
      message:
        "Celkový počet postupujících musí být 2, 4 nebo 8 (mocnina dvou). " +
        "Uprav počet skupin × postupujících (např. 2×2=4, 2×4=8).",
      path: ["advancePerGroup"],
    }
  )
  .refine((c) => c.format === "bracket" || c.groupCount === 2 || c.groupCount === 4 || c.advancePerGroup * c.groupCount === 2, {
    message: "Aktuálně podporujeme 2 nebo 4 skupiny v playoffu",
    path: ["groupCount"],
  })
  .refine((c) => c.maxOdds > c.minOdds, {
    message: "maxOdds musí být větší než minOdds",
    path: ["maxOdds"],
  })
  .refine((c) => c.format !== "bracket" || c.bracketSize !== undefined, {
    message: "Turnaj rovnou s pavoukem potřebuje velikost pavouka",
    path: ["bracketSize"],
  });

export type TournamentConfig = z.infer<typeof TournamentConfigSchema>;

export function defaultTournamentConfig(): TournamentConfig {
  return {
    groupCount: 2,
    groupSize: 4,
    advancePerGroup: 2,
    bestOfGroup: 3,
    bestOfQuarter: 5,
    bestOfSemi: 5,
    bestOfFinal: 7,
    thirdPlaceMatch: false,
    crossSeedingPattern: "standard",
    startingCapital: 1000,
    parimutuelThreshold: 5000,
    houseEdge: 0,
    oddsMoneyWeight: 0.5,
    minOdds: 1.1,
    maxOdds: 25,
    totalLegsLineDelta: 0.5,
    triple20sLine: 50,
    enabledMarkets: [
      "match_winner",
      "correct_score",
      "leg_winner",
      "total_legs",
      "tournament_winner",
      "group_winner",
      "reach_playoff",
      "reach_final",
      "podium_finish",
    ],
  };
}

export type TournamentFormat = "groups" | "bracket";

export function tournamentFormat(
  cfg: Partial<TournamentConfig> | null | undefined
): TournamentFormat {
  return cfg?.format === "bracket" ? "bracket" : "groups";
}

/** Round whose match length the config governs (third place plays as semi). */
export type FormatPhase =
  | "group"
  | "round_of_16"
  | "quarter"
  | "semi"
  | "final"
  | "third_place";

/**
 * Length a match of `phase` is played to under this config: best-of count
 * (in legs, or in sets when `setLegs` is set) and legs per set. Configs
 * written before sets existed have no `setLegs`, which reads as "no sets".
 */
export function matchFormatFor(
  cfg: Partial<TournamentConfig>,
  phase: FormatPhase
): { bestOf: number; setLegs: number | null } {
  const odd = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v % 2 === 1 ? v : fallback;
  const sets = (v: unknown) => (typeof v === "number" && v > 0 ? v : null);
  switch (phase) {
    case "group":
      return { bestOf: odd(cfg.bestOfGroup, 3), setLegs: null };
    case "round_of_16":
      return {
        bestOf: odd(cfg.bestOfRoundOf16, odd(cfg.bestOfQuarter, 5)),
        setLegs: sets(cfg.setLegs?.round_of_16),
      };
    case "quarter":
      return { bestOf: odd(cfg.bestOfQuarter, 5), setLegs: sets(cfg.setLegs?.quarter) };
    case "semi":
    case "third_place":
      return { bestOf: odd(cfg.bestOfSemi, 5), setLegs: sets(cfg.setLegs?.semi) };
    case "final":
      return { bestOf: odd(cfg.bestOfFinal, 7), setLegs: sets(cfg.setLegs?.final) };
  }
}

export type OddsBalanceConfig = {
  moneyWeight: number;
  minOdds: number;
  maxOdds: number;
  houseEdge: number;
  parimutuelThreshold: number;
};

/**
 * Read the odds-balancing knobs off a tournament config.
 *
 * Tournaments created before these knobs existed have a configJson without
 * them, and the read path casts rather than parses, so the values arrive as
 * undefined at runtime. Fill them in here instead of letting NaN reach the
 * odds math and write a garbage kurz to the database.
 */
export function resolveOddsConfig(
  cfg: Partial<TournamentConfig> | null | undefined
): OddsBalanceConfig {
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  const minOdds = num(cfg?.minOdds, DEFAULT_MIN_ODDS);
  const maxOdds = num(cfg?.maxOdds, DEFAULT_MAX_ODDS);
  return {
    moneyWeight: Math.min(
      0.9,
      Math.max(0, num(cfg?.oddsMoneyWeight, DEFAULT_MONEY_WEIGHT))
    ),
    minOdds,
    // never hand clampOdds an inverted band
    maxOdds: Math.max(maxOdds, minOdds),
    houseEdge: num(cfg?.houseEdge, 0),
    parimutuelThreshold: num(cfg?.parimutuelThreshold, 5000),
  };
}

export const TournamentCreateSchema = z.object({
  name: z.string().min(1).max(100),
  config: TournamentConfigSchema,
});
export type TournamentCreateInput = z.infer<typeof TournamentCreateSchema>;
