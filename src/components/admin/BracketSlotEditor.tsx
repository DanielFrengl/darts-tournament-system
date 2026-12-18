"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { assignBracketSlot } from "@/app/admin/tournaments/[id]/players/actions";

type SlotPlayer = { id: string; name: string; seed: number | null };

/**
 * Bracket format: place every player into a first-round slot by hand.
 * Slots 2p and 2p+1 are first-round match p. An empty slot is a bye — the
 * player opposite it goes straight into the next round, which is how a seed
 * is put directly into the semifinal.
 */
export function BracketSlotEditor({
  tournamentId,
  size,
  firstRoundLabel,
  nextRoundLabel,
  players,
  editable,
}: {
  tournamentId: string;
  size: number;
  firstRoundLabel: string;
  nextRoundLabel: string | null;
  players: SlotPlayer[];
  editable: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const bySlot = new Map<number, SlotPlayer>();
  for (const p of players) {
    if (p.seed != null && p.seed >= 0 && p.seed < size) bySlot.set(p.seed, p);
  }
  const unplaced = players.filter(
    (p) => p.seed == null || p.seed < 0 || p.seed >= size
  );

  function assign(slot: number, playerId: string) {
    start(async () => {
      const current = bySlot.get(slot);
      const r = playerId
        ? await assignBracketSlot(tournamentId, playerId, slot)
        : current
          ? await assignBracketSlot(tournamentId, current.id, null)
          : ({ ok: true } as const);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      router.refresh();
    });
  }

  const pairs = Array.from({ length: size / 2 }, (_, p) => p);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Rozmísti hráče do prvního kola ({firstRoundLabel}). Prázdné místo je{" "}
        <span className="font-medium text-foreground">volný los</span> — hráč
        naproti postupuje rovnou
        {nextRoundLabel ? ` do dalšího kola (${nextRoundLabel})` : ""}. Výběrem
        hráče, který už v pavouku je, ho přesuneš (a prohodíš s tím, kdo tu
        stál).
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {pairs.map((p) => {
          const a = bySlot.get(2 * p);
          const b = bySlot.get(2 * p + 1);
          const walkover = (a && !b) || (!a && b) ? (a ?? b)! : null;
          return (
            <div key={p} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <span>
                  {firstRoundLabel} {p + 1}
                </span>
                {walkover && (
                  <span className="normal-case tracking-normal text-primary">
                    {walkover.name} postupuje bez boje
                  </span>
                )}
                {!a && !b && (
                  <span className="normal-case tracking-normal text-destructive">
                    prázdný zápas
                  </span>
                )}
              </div>
              {[2 * p, 2 * p + 1].map((slot) => (
                <SlotSelect
                  key={slot}
                  slot={slot}
                  value={bySlot.get(slot)?.id ?? ""}
                  players={players}
                  size={size}
                  disabled={!editable || pending}
                  onChange={(id) => assign(slot, id)}
                />
              ))}
            </div>
          );
        })}
      </div>
      {unplaced.length > 0 && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          Ještě bez místa: {unplaced.map((p) => p.name).join(", ")}
        </p>
      )}
    </div>
  );
}

function SlotSelect({
  slot,
  value,
  players,
  size,
  disabled,
  onChange,
}: {
  slot: number;
  value: string;
  players: SlotPlayer[];
  size: number;
  disabled: boolean;
  onChange: (playerId: string) => void;
}) {
  return (
    <select
      aria-label={`Pozice ${slot + 1}`}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border bg-background px-2 py-1.5 text-sm"
    >
      <option value="">— volný los —</option>
      {players.map((p) => {
        const placedElsewhere =
          p.seed != null && p.seed >= 0 && p.seed < size && p.seed !== slot;
        return (
          <option key={p.id} value={p.id}>
            {p.name}
            {placedElsewhere ? ` (z pozice ${p.seed! + 1})` : ""}
          </option>
        );
      })}
    </select>
  );
}
