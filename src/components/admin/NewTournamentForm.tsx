"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  KNOCKOUT_PHASE_LABEL,
  knockoutPhases,
  type BracketSize,
  type KnockoutPhase,
} from "@/lib/knockout";
import { legsWord, setsWord } from "@/lib/match-score";

type Format = "groups" | "bracket";
type Unit = "legs" | "sets";
type RoundSetup = { unit: Unit; firstTo: number; setLegs: number };

// The format the bracket tournament was first played in: quarters to two
// sets, the rest to three, every set first to three legs.
const DEFAULT_ROUNDS: Record<KnockoutPhase, RoundSetup> = {
  round_of_16: { unit: "sets", firstTo: 2, setLegs: 3 },
  quarter: { unit: "sets", firstTo: 2, setLegs: 3 },
  semi: { unit: "sets", firstTo: 3, setLegs: 3 },
  final: { unit: "sets", firstTo: 3, setLegs: 3 },
};

export function NewTournamentForm({
  action,
}: {
  action: (formData: FormData) => void | Promise<void>;
}) {
  const [format, setFormat] = useState<Format>("groups");
  const [size, setSize] = useState<BracketSize>(8);
  const [rounds, setRounds] = useState(DEFAULT_ROUNDS);

  const phases = knockoutPhases(size);

  return (
    <form action={action} className="space-y-4">
      <Field name="name" label="Název" required type="text" />
      <input type="hidden" name="format" value={format} />

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Formát turnaje</legend>
        <div className="flex flex-col gap-2 sm:flex-row">
          <FormatButton
            active={format === "groups"}
            onClick={() => setFormat("groups")}
            label="Skupiny + playoff"
            sub="Každý s každým ve skupinách, nejlepší postupují do pavouka"
          />
          <FormatButton
            active={format === "bracket"}
            onClick={() => setFormat("bracket")}
            label="Rovnou pavouk"
            sub="Bez skupin, hráče do pavouka rozmístíš ručně, volné losy povoleny"
          />
        </div>
      </fieldset>

      {format === "groups" ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field name="groupCount" label="Počet skupin" defaultValue="2" type="number" min={1} max={8} />
            <Field name="groupSize" label="Hráčů ve skupině" defaultValue="4" type="number" min={2} max={16} />
            <Field name="advancePerGroup" label="Postupují ze skupiny" defaultValue="2" type="number" min={1} max={16} />
            <Field name="startingCapital" label="Startovní kapitál" defaultValue="1000" type="number" min={0} />
          </div>
          <fieldset className="space-y-3 rounded border p-3">
            <legend className="px-2 text-sm font-medium">Best of (liché)</legend>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field name="bestOfGroup" label="Skupina" defaultValue="3" type="number" />
              <Field name="bestOfQuarter" label="Čtvrtfin." defaultValue="5" type="number" />
              <Field name="bestOfSemi" label="Semifin." defaultValue="5" type="number" />
              <Field name="bestOfFinal" label="Finále" defaultValue="7" type="number" />
            </div>
          </fieldset>
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bracketSize">Pavouk začíná</Label>
              <select
                id="bracketSize"
                name="bracketSize"
                value={size}
                onChange={(e) => setSize(Number(e.target.value) as BracketSize)}
                className="w-full rounded border bg-background px-3 py-2 text-sm"
              >
                <option value={16}>Osmifinále (16 míst)</option>
                <option value={8}>Čtvrtfinále (8 míst)</option>
                <option value={4}>Semifinále (4 místa)</option>
                <option value={2}>Finále (2 místa)</option>
              </select>
              <p className="text-xs text-muted-foreground">
                Méně hráčů než míst? Prázdná místa jsou volné losy — hráč
                naproti postoupí rovnou do dalšího kola.
              </p>
            </div>
            <Field name="startingCapital" label="Startovní kapitál" defaultValue="1000" type="number" min={0} />
          </div>
          <fieldset className="space-y-3 rounded border p-3">
            <legend className="px-2 text-sm font-medium">Na kolik se hraje</legend>
            <p className="text-xs text-muted-foreground">
              Na sety: kdo vyhraje daný počet legů, bere set, legy se vynulují a
              hraje se další set (jako na MS). Zápas o 3. místo se hraje jako
              semifinále.
            </p>
            <div className="space-y-3">
              {phases.map((phase) => (
                <RoundRow
                  key={phase}
                  phase={phase}
                  setup={rounds[phase]}
                  onChange={(next) => setRounds((r) => ({ ...r, [phase]: next }))}
                />
              ))}
            </div>
          </fieldset>
        </>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="thirdPlaceMatch"
          defaultChecked={format === "bracket"}
          key={format}
        />{" "}
        Zápas o 3. místo
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <Button
          type="button"
          variant="ghost"
          render={
            <Link href="/admin/tournaments">
              <ArrowLeft className="mr-1 h-4 w-4" /> Zpět
            </Link>
          }
        />
        <Button type="submit">Vytvořit a pokračovat na hráče →</Button>
      </div>
    </form>
  );
}

function RoundRow({
  phase,
  setup,
  onChange,
}: {
  phase: KnockoutPhase;
  setup: RoundSetup;
  onChange: (next: RoundSetup) => void;
}) {
  const unitWord =
    setup.unit === "sets" ? setsWord(setup.firstTo) : legsWord(setup.firstTo);
  return (
    <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
      <div className="col-span-2 text-sm font-medium sm:col-span-1 sm:pb-2">
        {KNOCKOUT_PHASE_LABEL[phase]}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`ko_${phase}_unit`} className="text-xs">
          Hraje se na
        </Label>
        <select
          id={`ko_${phase}_unit`}
          name={`ko_${phase}_unit`}
          value={setup.unit}
          onChange={(e) => onChange({ ...setup, unit: e.target.value as Unit })}
          className="w-full rounded border bg-background px-2 py-2 text-sm"
        >
          <option value="sets">sety</option>
          <option value="legs">legy</option>
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`ko_${phase}_firstTo`} className="text-xs">
          Vítězných {setup.unit === "sets" ? "setů" : "legů"}
        </Label>
        <Input
          id={`ko_${phase}_firstTo`}
          name={`ko_${phase}_firstTo`}
          type="number"
          min={1}
          max={8}
          value={setup.firstTo}
          onChange={(e) => onChange({ ...setup, firstTo: Number(e.target.value) })}
        />
      </div>
      {setup.unit === "sets" ? (
        <div className="space-y-1">
          <Label htmlFor={`ko_${phase}_setLegs`} className="text-xs">
            Legů na set
          </Label>
          <Input
            id={`ko_${phase}_setLegs`}
            name={`ko_${phase}_setLegs`}
            type="number"
            min={1}
            max={9}
            value={setup.setLegs}
            onChange={(e) => onChange({ ...setup, setLegs: Number(e.target.value) })}
          />
        </div>
      ) : (
        <div className="pb-2 text-xs text-muted-foreground">
          na {setup.firstTo} {unitWord}
        </div>
      )}
    </div>
  );
}

function FormatButton({
  active,
  onClick,
  label,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  sub: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex-1 rounded-lg border p-3 text-left transition-colors ${
        active
          ? "border-primary bg-primary/10"
          : "border-border bg-card hover:border-foreground/30"
      }`}
    >
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
    </button>
  );
}

function Field({
  name,
  label,
  defaultValue,
  type,
  required,
  min,
  max,
}: {
  name: string;
  label: string;
  defaultValue?: string;
  type: "text" | "number";
  required?: boolean;
  min?: number;
  max?: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        type={type}
        defaultValue={defaultValue}
        required={required}
        min={min}
        max={max}
      />
    </div>
  );
}
