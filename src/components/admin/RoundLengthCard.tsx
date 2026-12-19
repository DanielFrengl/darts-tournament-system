"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { updatePhaseBestOf } from "@/app/admin/tournaments/[id]/actions";
import type { BestOfPhase } from "@/lib/match-lifecycle";
import { formatLabel } from "@/lib/match-score";

/** Odd lengths only — a match is first to ceil(bestOf/2). */
const BEST_OF_OPTIONS = [1, 3, 5, 7, 9, 11, 13, 15];

/** Legs per set; 0 = the round is played straight to legs. */
const SET_LEGS_OPTIONS = [0, 1, 2, 3, 4, 5, 6];

const PHASES: { key: BestOfPhase; label: string; hint?: string }[] = [
  { key: "group", label: "Skupina" },
  { key: "round_of_16", label: "Osmifinále" },
  { key: "quarter", label: "Čtvrtfinále" },
  { key: "semi", label: "Semifinále", hint: "platí i pro zápas o 3. místo" },
  { key: "final", label: "Finále" },
];

export function RoundLengthCard({
  tournamentId,
  bestOf,
  setLegs = {},
  phases = ["group", "quarter", "semi", "final"],
}: {
  tournamentId: string;
  bestOf: Partial<Record<BestOfPhase, number>>;
  /** Legs per set per knockout round; absent/0 = no sets. */
  setLegs?: Partial<Record<BestOfPhase, number>>;
  /** Rounds this tournament has. */
  phases?: BestOfPhase[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function change(
    phase: BestOfPhase,
    label: string,
    value: number,
    nextSetLegs: number
  ) {
    const curSets = setLegs[phase] ?? 0;
    if (value === bestOf[phase] && nextSetLegs === curSets) return;
    const desc = describe(value, nextSetLegs);
    if (
      !confirm(
        `Hrát ${label.toLowerCase()} ${desc}?\nUž rozehrané zápasy si nechají svou délku. U nezahájených se vrátí otevřené sázky na vítěze zápasu a přesné skóre — při jiném formátu platí jiná skóre.`
      )
    ) {
      return;
    }
    start(async () => {
      const r = await updatePhaseBestOf(
        tournamentId,
        phase,
        value,
        phase === "group" ? undefined : nextSetLegs
      );
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const notes: string[] = [`${label}: ${desc}`];
      if (r.updated > 0) notes.push(`${r.updated} zápasů přepsáno`);
      if (r.refunded > 0) notes.push(`${r.refunded} sázek vráceno`);
      if (r.skipped > 0) notes.push(`${r.skipped} už rozehraných beze změny`);
      toast.success(notes.join(" · "));
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Délka zápasů</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Změna platí pro kola, která se ještě nezačala hrát — včetně těch,
          která ještě nejsou vylosovaná. Semifinále tak jde prodloužit dřív,
          než ho čtvrtfinále vůbec obsadí.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {PHASES.filter((p) => phases.includes(p.key)).map((p) => {
            const sets = setLegs[p.key] ?? 0;
            const bo = bestOf[p.key] ?? 5;
            return (
              <div
                key={p.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
              >
                <span>
                  {p.label}
                  {p.hint && (
                    <span className="block text-xs text-muted-foreground">
                      {p.hint}
                    </span>
                  )}
                </span>
                <span className="flex gap-1">
                  <select
                    value={bo}
                    disabled={pending}
                    onChange={(e) =>
                      change(p.key, p.label, Number(e.target.value), sets)
                    }
                    className="rounded border bg-background px-2 py-1 text-sm"
                    aria-label={`Délka — ${p.label}`}
                  >
                    {BEST_OF_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        best of {n}
                        {sets > 0 ? " setů" : ""}
                      </option>
                    ))}
                  </select>
                  {p.key !== "group" && (
                    <select
                      value={sets}
                      disabled={pending}
                      onChange={(e) =>
                        change(p.key, p.label, bo, Number(e.target.value))
                      }
                      className="rounded border bg-background px-2 py-1 text-sm"
                      aria-label={`Sety — ${p.label}`}
                    >
                      {SET_LEGS_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? "bez setů" : `set na ${n}`}
                        </option>
                      ))}
                    </select>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function describe(bestOf: number, setLegs: number): string {
  return formatLabel({ bestOf, setLegs });
}
