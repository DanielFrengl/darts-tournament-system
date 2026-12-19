"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { tournamentService } from "@/lib/tournament";
import {
  defaultTournamentConfig,
  TournamentConfigSchema,
  type TournamentConfig,
} from "@/lib/tournament-config";
import { isAdmin } from "@/lib/roles";
import type { KnockoutPhase } from "@/lib/knockout";

type CreateInput = {
  name: string;
  config: TournamentConfig;
};

type CreateResult = { ok: true; id: string } | { ok: false; error: string };

export async function createTournament(input: CreateInput): Promise<CreateResult> {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return { ok: false, error: "Forbidden" };
  }
  const parsed = TournamentConfigSchema.safeParse(input.config);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid config" };
  }
  try {
    const t = await tournamentService.create({ name: input.name, config: parsed.data });
    revalidatePath("/admin/tournaments");
    return { ok: true, id: t.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed" };
  }
}

export async function createTournamentAndRedirect(formData: FormData) {
  const name = String(formData.get("name") ?? "");
  const config = defaultTournamentConfig();
  // Read overrides from the form. Unspecified fields keep defaults.
  const num = (k: string) => {
    const v = formData.get(k);
    return v != null && String(v).length > 0 ? Number(v) : undefined;
  };
  const bool = (k: string) => formData.get(k) === "on";
  const groupCount = num("groupCount") ?? config.groupCount;
  const groupSize = num("groupSize") ?? config.groupSize;
  const advancePerGroup = num("advancePerGroup") ?? config.advancePerGroup;
  const bestOfGroup = num("bestOfGroup") ?? config.bestOfGroup;
  const bestOfQuarter = num("bestOfQuarter") ?? config.bestOfQuarter;
  const bestOfSemi = num("bestOfSemi") ?? config.bestOfSemi;
  const bestOfFinal = num("bestOfFinal") ?? config.bestOfFinal;
  const startingCapital = num("startingCapital") ?? config.startingCapital;

  if (formData.get("format") === "bracket") {
    const result = await createTournament({
      name,
      config: bracketConfigFromForm(formData, {
        ...config,
        startingCapital,
        thirdPlaceMatch: bool("thirdPlaceMatch"),
      }),
    });
    if (!result.ok) throw new Error(result.error);
    redirect(`/admin/tournaments/${result.id}/players`);
  }

  const result = await createTournament({
    name,
    config: {
      ...config,
      groupCount,
      groupSize,
      advancePerGroup,
      bestOfGroup,
      bestOfQuarter,
      bestOfSemi,
      bestOfFinal,
      thirdPlaceMatch: bool("thirdPlaceMatch"),
      startingCapital,
    },
  });
  if (!result.ok) {
    throw new Error(result.error);
  }
  redirect(`/admin/tournaments/${result.id}/players`);
}

/**
 * Bracket format: the form asks per round "on legs or sets, to how many won,
 * how many legs a set" — the way darts formats are spoken about. Stored as
 * the usual odd best-of plus legs per set (0 = no sets).
 */
function bracketConfigFromForm(
  formData: FormData,
  base: TournamentConfig
): TournamentConfig {
  const bracketSize = Number(formData.get("bracketSize") ?? 8);
  const round = (phase: KnockoutPhase, fallbackBestOf: number) => {
    const firstTo = Number(formData.get(`ko_${phase}_firstTo`));
    const sets = formData.get(`ko_${phase}_unit`) === "sets";
    const setLegs = Number(formData.get(`ko_${phase}_setLegs`));
    return {
      bestOf: Number.isInteger(firstTo) && firstTo >= 1 ? firstTo * 2 - 1 : fallbackBestOf,
      setLegs: sets && Number.isInteger(setLegs) && setLegs >= 1 ? setLegs : 0,
    };
  };
  const r16 = round("round_of_16", base.bestOfQuarter);
  const qf = round("quarter", base.bestOfQuarter);
  const sf = round("semi", base.bestOfSemi);
  const f = round("final", base.bestOfFinal);
  return {
    ...base,
    format: "bracket",
    bracketSize,
    bestOfRoundOf16: r16.bestOf,
    bestOfQuarter: qf.bestOf,
    bestOfSemi: sf.bestOf,
    bestOfFinal: f.bestOf,
    setLegs: {
      round_of_16: r16.setLegs,
      quarter: qf.setLegs,
      semi: sf.setLegs,
      final: f.setLegs,
    },
    // Unused without groups, but the schema still wants sane values.
    groupCount: 1,
    groupSize: Math.max(2, bracketSize),
    advancePerGroup: 2,
  };
}
