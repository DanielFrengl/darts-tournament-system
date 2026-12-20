"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  startLegAction,
  recordLegAction,
  undoLastLegAction,
  closeLegBettingAction,
} from "@/app/admin/tournaments/[id]/matches/actions";
import { DartBoard } from "@/components/admin/DartBoard";
import {
  START_SCORES,
  applyDarts,
  dartHit,
  type DartHit,
  applyTurn,
  legState,
  suggestCheckout,
  threeDartAverage,
  type OutRule,
  type Turn,
} from "@/lib/x01";
import {
  callTurn,
  hasVoice,
  playFanfare,
  playHit,
  say,
  type CallerLang,
} from "@/lib/darts-sound";
import { legsWord, setsWord } from "@/lib/match-score";

type Side = "A" | "B";
type Player = { id: string; name: string };

export type CounterMatch = {
  id: string;
  phaseLabel: string;
  status: "scheduled" | "live" | "finished" | "cancelled";
  bestOf: number;
  setLegs: number | null;
  scoreA: number;
  scoreB: number;
  legsA: number;
  legsB: number;
  winnerId: string | null;
  playerA: Player;
  playerB: Player;
};

type Saved = {
  start: number;
  starter: Side;
  turns: Turn[];
  /** Darts of the turn in progress (board mode). */
  pending?: DartHit[];
  /** Finishing rule, fixed for the leg once the first dart is in. */
  out?: OutRule;
};
type Mode = "keys" | "board";
type SoundPrefs = { on: boolean; lang: CallerLang };

function loadPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function savePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not remembered, fine
  }
}

function loadMode(): Mode {
  try {
    return localStorage.getItem("x01:mode") === "board" ? "board" : "keys";
  } catch {
    return "keys";
  }
}

const QUICK = [26, 41, 45, 60, 81, 85, 100, 140, 180];
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"];

function loadSaved(legId: string): Saved | null {
  try {
    const raw = localStorage.getItem(`x01:${legId}`);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function defaultStart(): number {
  try {
    const v = Number(localStorage.getItem("x01:start"));
    return (START_SCORES as readonly number[]).includes(v) ? v : 501;
  } catch {
    return 501;
  }
}

export function X01Counter({
  tournamentId,
  match,
  liveLeg,
  legsPlayed,
  lastLegWinnerId,
  nextMatchId,
}: {
  tournamentId: string;
  match: CounterMatch;
  liveLeg: { id: string; legNumber: number; setNumber: number | null; bettingClosed: boolean } | null;
  legsPlayed: number;
  lastLegWinnerId: string | null;
  nextMatchId: string | null;
}) {
  const router = useRouter();
  const [pendingAction, start] = useTransition();
  const sets = (match.setLegs ?? 0) > 0;
  const nameOf = (s: Side) => (s === "A" ? match.playerA.name : match.playerB.name);
  const idOf = (s: Side) => (s === "A" ? match.playerA.id : match.playerB.id);

  // Leg starters alternate: leg 1 is thrown first by A, leg 2 by B, …
  const defaultStarter: Side = liveLeg && liveLeg.legNumber % 2 === 0 ? "B" : "A";
  // Restore the leg in progress, so a reload or a new app version loses
  // nothing. The page remounts this component per leg (key) and renders it
  // on the client only, so reading storage here is safe.
  const [saved, setSaved] = useState<Saved>(
    () =>
      (liveLeg && loadSaved(liveLeg.id)) ?? {
        start: defaultStart(),
        starter: defaultStarter,
        turns: [],
        out: loadPref<OutRule>("x01:out", ["double", "single"], "double"),
      }
  );
  const out: OutRule = saved.out ?? "double";
  // Voices load asynchronously; re-check when the browser reports them.
  const [csVoice, setCsVoice] = useState(true);
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const check = () => setCsVoice(hasVoice("cs"));
    const t = setTimeout(check, 300);
    window.speechSynthesis.addEventListener("voiceschanged", check);
    return () => {
      clearTimeout(t);
      window.speechSynthesis.removeEventListener("voiceschanged", check);
    };
  }, []);
  const [sound, setSound] = useState<SoundPrefs>(() => ({
    on: loadPref("x01:sound", ["on", "off"], "on") === "on",
    lang: loadPref<CallerLang>("x01:lang", ["cs", "en"], "cs"),
  }));
  const [input, setInput] = useState("");
  const [mode, setModeState] = useState<Mode>(loadMode);
  const recording = useRef(false);
  const pending = saved.pending ?? [];

  const persist = useCallback(
    (next: Saved) => {
      setSaved(next);
      if (!liveLeg) return;
      try {
        localStorage.setItem(`x01:${liveLeg.id}`, JSON.stringify(next));
        localStorage.setItem("x01:start", String(next.start));
        if (next.out) localStorage.setItem("x01:out", next.out);
      } catch {
        // storage unavailable — the leg still works, it just won't survive a reload
      }
    },
    [liveLeg]
  );

  const state = legState(saved.start, saved.starter, saved.turns);
  const active = state.toThrow;
  const remainingOf = (s: Side) => (s === "A" ? state.remainingA : state.remainingB);

  const recordWinner = useCallback(
    (winner: Side) => {
      if (!liveLeg || recording.current) return;
      recording.current = true;
      start(async () => {
        const r = await recordLegAction(tournamentId, liveLeg.id, idOf(winner));
        if (!r.ok) {
          recording.current = false;
          toast.error(r.error);
          return;
        }
        toast.success(`Leg pro ${nameOf(winner)}`);
        router.refresh();
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveLeg, tournamentId]
  );

  // The caller: score, then what the player stepping up needs if it's a finish.
  const announce = (turn: Turn, checkout: boolean, after: Saved) => {
    if (!sound.on) return;
    if (checkout) playFanfare("checkout");
    else if (turn.bust) playFanfare("bust");
    else if (turn.score === 180) playFanfare("180");
    const st = legState(after.start, after.starter, after.turns);
    const nextSide = st.toThrow;
    const nextRem = nextSide === "A" ? st.remainingA : st.remainingB;
    const next =
      !checkout && suggestCheckout(nextRem, 3, after.out ?? "double")
        ? { name: nameOf(nextSide), remaining: nextRem }
        : null;
    say(
      callTurn(
        { score: turn.score, bust: turn.bust, checkout, name: nameOf(turn.player), next },
        sound.lang
      ),
      sound.lang
    );
  };

  const submit = useCallback(
    (raw: string) => {
      if (!liveLeg || state.winner || pendingAction) return;
      if (raw === "") return;
      const score = Number(raw);
      const res = applyTurn(remainingOf(active), score, out);
      if (res.kind === "invalid") {
        toast.error(res.reason);
        setInput("");
        return;
      }
      const turn: Turn = { player: active, score: res.scored, bust: res.kind === "bust" };
      const after = { ...saved, out, turns: [...saved.turns, turn] };
      persist(after);
      setInput("");
      announce(turn, res.kind === "checkout", after);
      if (res.kind === "bust") toast(`${nameOf(active)}: přehozeno`);
      if (res.kind === "checkout") recordWinner(active);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveLeg, state, pendingAction, active, saved, persist, recordWinner, out, sound]
  );

  function undoTurn() {
    if (state.winner) return;
    if (pending.length > 0) {
      persist({ ...saved, pending: pending.slice(0, -1) });
      return;
    }
    if (saved.turns.length === 0) return;
    persist({ ...saved, turns: saved.turns.slice(0, -1) });
  }

  function setMode(m: Mode) {
    setModeState(m);
    if (pending.length > 0) persist({ ...saved, pending: [] });
    try {
      localStorage.setItem("x01:mode", m);
    } catch {
      // not remembered, fine
    }
  }

  // Board mode: one dart at a time. The turn closes itself after three
  // darts, on a bust, or on a finish — which must land on a double.
  function onHit(h: DartHit) {
    if (!liveLeg || state.winner || pending.length >= 3 || recording.current) return;
    const darts = [...pending, h];
    const res = applyDarts(remainingOf(active), darts, out);
    if (sound.on) {
      playHit(
        h.value === 0
          ? "miss"
          : h.label === "Bull" || h.label === "25"
            ? "bull"
            : h.label.startsWith("T")
              ? "treble"
              : h.double
                ? "double"
                : "single"
      );
    }
    if (res.kind === "open") {
      persist({ ...saved, out, pending: darts });
      return;
    }
    const turn: Turn = {
      player: active,
      score: res.scored,
      bust: res.kind === "bust",
      darts: darts.map((d) => d.label),
    };
    const after = { ...saved, out, turns: [...saved.turns, turn], pending: [] };
    persist(after);
    announce(turn, res.kind === "checkout", after);
    if (res.kind === "bust") toast(`${nameOf(active)}: přehozeno`);
    if (res.kind === "checkout") recordWinner(active);
  }

  function press(k: string) {
    if (k === "⌫") setInput((v) => v.slice(0, -1));
    else if (k === "OK") submit(input);
    else setInput((v) => (v.length >= 3 ? v : (v + k).replace(/^0+(?=\d)/, "")));
  }

  function startLeg() {
    start(async () => {
      const r = await startLegAction(tournamentId, match.id);
      if (!r.ok) toast.error(r.error);
      router.refresh();
    });
  }

  function undoLeg() {
    if (!confirm("Vrátit poslední zapsaný leg? Sázky na něj se vrátí.")) return;
    start(async () => {
      const r = await undoLastLegAction(tournamentId, match.id);
      if (!r.ok) toast.error(r.error);
      router.refresh();
    });
  }

  function closeBetting() {
    if (!liveLeg) return;
    start(async () => {
      const r = await closeLegBettingAction(tournamentId, liveLeg.id);
      if (!r.ok) toast.error(r.error);
      else toast.success("Sázky na leg uzavřeny");
      router.refresh();
    });
  }

  // Keyboard: digits, Backspace, Enter; U = undo turn; Enter starts the next leg.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
    if (!liveLeg) {
      if (e.key === "Enter" && match.status !== "finished" && !pendingAction) {
        e.preventDefault();
        startLeg();
      }
      return;
    }
    if (mode === "board") {
      if (e.key.toLowerCase() === "u" || e.key === "Backspace") undoTurn();
      else return;
      e.preventDefault();
      return;
    }
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === "Backspace") press("⌫");
    else if (e.key === "Enter") press("OK");
    else if (e.key.toLowerCase() === "u") undoTurn();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    keyRef.current = onKey;
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const lastTurn = (s: Side) => [...saved.turns].reverse().find((t) => t.player === s);
  const dartsThrown = (s: Side) => saved.turns.filter((t) => t.player === s).length * 3;
  const legInSet = liveLeg ? match.legsA + match.legsB + 1 : null;
  const finished = match.status === "finished";
  const pendingSum = pending.reduce((a, d) => a + d.value, 0);
  // What the active player has left counting the darts already in this turn.
  const shownRemaining = (s: Side) =>
    mode === "board" && s === active ? remainingOf(s) - pendingSum : remainingOf(s);
  const dartsLeft = mode === "board" ? 3 - pending.length : 3;
  const finishFor = (s: Side) =>
    suggestCheckout(shownRemaining(s), s === active ? dartsLeft : 3, out);
  const onFinish = liveLeg && !state.winner && finishFor(active) !== null;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href={`/admin/tournaments/${tournamentId}/play?m=${match.id}`} className="text-muted-foreground hover:text-foreground">
          ← Skórování
        </Link>
        <span className="text-muted-foreground">
          {match.phaseLabel} · {sets ? `best of ${match.bestOf} setů · set na ${match.setLegs}` : `best of ${match.bestOf}`}
          {liveLeg && (sets ? ` · set ${liveLeg.setNumber} · leg ${legInSet}` : ` · leg ${liveLeg.legNumber}`)}
        </span>
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Způsob zadávání">
          {(["keys", "board"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`rounded px-3 py-1 text-sm ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {m === "keys" ? "Čísla" : "Terč"}
            </button>
          ))}
        </div>
        {liveLeg && saved.turns.length === 0 && (
          <span className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-muted-foreground">
            Hraje se
            <select
              value={saved.start}
              onChange={(e) => persist({ ...saved, start: Number(e.target.value) })}
              className="rounded border bg-background px-2 py-1 text-sm"
            >
              {START_SCORES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-muted-foreground">
            Zavírání
            <select
              value={out}
              onChange={(e) => persist({ ...saved, out: e.target.value as OutRule })}
              className="rounded border bg-background px-2 py-1 text-sm"
            >
              <option value="double">doublem</option>
              <option value="single">čímkoli</option>
            </select>
          </label>
          </span>
        )}
        {liveLeg && saved.turns.length > 0 && (
          <span className="text-muted-foreground">
            {saved.start} · {out === "double" ? "zavírání doublem" : "zavírání čímkoli"}
          </span>
        )}
        <span className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={sound.on}
            onClick={() => {
              const on = !sound.on;
              setSound({ ...sound, on });
              savePref("x01:sound", on ? "on" : "off");
              if (on) say(sound.lang === "cs" ? "Zvuk zapnutý" : "Game on", sound.lang);
            }}
            className={`rounded-md border px-3 py-1 text-sm ${sound.on ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
          >
            {sound.on ? "Zvuk zap." : "Zvuk vyp."}
          </button>
          <select
            aria-label="Hlas hlasatele"
            value={sound.lang}
            onChange={(e) => {
              const lang = e.target.value as CallerLang;
              setSound({ ...sound, lang });
              savePref("x01:lang", lang);
              if (sound.on) say(lang === "cs" ? "Sto osmdesát!" : "One hundred and eighty!", lang);
            }}
            className="rounded border bg-background px-2 py-1 text-sm"
          >
            <option value="cs">hlas: česky</option>
            <option value="en">hlas: anglicky</option>
          </select>
          {sound.on && sound.lang === "cs" && !csVoice && (
            <span className="text-xs text-amber-600 dark:text-amber-400">
              český hlas v tomto zařízení chybí
            </span>
          )}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {(["A", "B"] as const).map((s) => {
          const isActive = !!liveLeg && !state.winner && active === s;
          const rem = shownRemaining(s);
          const fin = liveLeg ? finishFor(s) : null;
          const avg = threeDartAverage(saved.turns, s);
          const last = lastTurn(s);
          return (
            <div
              key={s}
              className={`rounded-xl border p-4 transition-colors ${isActive ? "border-primary bg-primary/10 ring-2 ring-primary/40" : "bg-card"}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-lg font-semibold">{nameOf(s)}</p>
                <p className="shrink-0 font-mono text-sm text-muted-foreground">
                  {(() => {
                    const sc = s === "A" ? match.scoreA : match.scoreB;
                    const lg = s === "A" ? match.legsA : match.legsB;
                    return sets
                      ? `${sc} ${setsWord(sc)} · ${lg} ${legsWord(lg)}`
                      : `${sc} ${legsWord(sc)}`;
                  })()}
                </p>
              </div>
              <p
                className={`my-2 text-center font-mono text-6xl font-bold tabular-nums sm:text-8xl ${liveLeg ? "" : "text-muted-foreground/40"}`}
              >
                {liveLeg ? rem : saved.start}
              </p>
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <span>
                  {avg != null ? `Ø ${avg.toFixed(1)}` : "Ø –"} · {dartsThrown(s)} šipek
                  {last ? ` · naposled ${last.bust ? "přehoz" : last.score}` : ""}
                </span>
                {fin && (
                  <span className={`rounded px-2 py-0.5 font-mono font-semibold ${isActive ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
                    {fin.join(" · ")}
                  </span>
                )}
              </div>
              {liveLeg && saved.turns.length === 0 && saved.starter !== s && (
                <button
                  type="button"
                  className="mt-2 text-xs text-muted-foreground underline"
                  onClick={() => persist({ ...saved, starter: s })}
                >
                  Začíná {nameOf(s)}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {finished ? (
        <div className="rounded-xl border p-6 text-center">
          <p className="text-2xl font-semibold">
            Vítěz: {match.winnerId === match.playerA.id ? match.playerA.name : match.playerB.name}
          </p>
          <p className="mt-1 font-mono text-muted-foreground">
            {match.scoreA} : {match.scoreB} {sets ? "na sety" : "na legy"}
          </p>
          {nextMatchId && (
            <Button className="mt-4" render={<Link href={`/admin/tournaments/${tournamentId}/counter?m=${nextMatchId}`}>Další zápas →</Link>} />
          )}
        </div>
      ) : !liveLeg ? (
        <div className="rounded-xl border p-6 text-center">
          {lastLegWinnerId && legsPlayed > 0 && (
            <p className="mb-3 text-lg">
              Leg vyhrál <b>{lastLegWinnerId === match.playerA.id ? match.playerA.name : match.playerB.name}</b>
            </p>
          )}
          <Button size="lg" disabled={pendingAction} onClick={startLeg}>
            {legsPlayed === 0 ? "Spustit zápas" : "Spustit další leg"} <span className="ml-2 opacity-60">Enter</span>
          </Button>
          {legsPlayed > 0 && (
            <div className="mt-3">
              <Button variant="ghost" size="sm" disabled={pendingAction} onClick={undoLeg}>
                Vrátit poslední leg
              </Button>
            </div>
          )}
        </div>
      ) : (
        mode === "board" ? (
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <DartBoard
            onHit={onHit}
            disabled={pending.length >= 3 || pendingAction}
            highlight={finishFor(active) ?? undefined}
          />
          <div className="space-y-3">
            <div className="rounded-xl border bg-card px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Hází <b className="text-foreground">{nameOf(active)}</b>
              </p>
              <div className="mt-2 grid grid-cols-4 gap-2 font-mono">
                {[0, 1, 2].map((k) => (
                  <span
                    key={k}
                    className={`flex h-12 items-center justify-center rounded-md border text-lg ${pending[k] ? "bg-muted font-semibold" : "text-muted-foreground"}`}
                  >
                    {pending[k]?.label ?? "–"}
                  </span>
                ))}
                <span className="flex h-12 items-center justify-center rounded-md bg-primary text-lg font-bold text-primary-foreground">
                  {pendingSum}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-12" disabled={pendingAction} onClick={() => onHit(dartHit("MISS"))}>
                Mimo (0)
              </Button>
              <Button
                variant="ghost"
                className="h-12"
                disabled={pendingAction || (pending.length === 0 && saved.turns.length === 0)}
                onClick={undoTurn}
              >
                Zpět šipka <span className="ml-1 opacity-60">U</span>
              </Button>
              {liveLeg.bettingClosed ? (
                <span className="col-span-2 flex h-12 items-center justify-center rounded-md border text-sm text-muted-foreground">
                  Sázky na leg uzavřeny
                </span>
              ) : (
                <Button
                  variant={onFinish ? "default" : "outline"}
                  className="col-span-2 h-12"
                  disabled={pendingAction}
                  onClick={closeBetting}
                >
                  Uzavřít sázky na leg
                </Button>
              )}
            </div>
            <TurnLog turns={saved.turns} nameOf={nameOf} />
          </div>
        </div>
        ) : (
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3">
              <span className="text-sm text-muted-foreground">
                Hází <b className="text-foreground">{nameOf(active)}</b>
              </span>
              <span className="font-mono text-4xl font-bold tabular-nums">{input || "0"}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {KEYS.map((k) => (
                <Button
                  key={k}
                  variant={k === "OK" ? "default" : "outline"}
                  className="h-14 text-xl"
                  disabled={pendingAction}
                  onClick={() => press(k)}
                >
                  {k}
                </Button>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {QUICK.map((q) => (
                <Button key={q} variant="secondary" className="h-12 font-mono text-lg" disabled={pendingAction} onClick={() => submit(String(q))}>
                  {q}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-12" disabled={pendingAction} onClick={() => submit("0")}>
                0 / přehoz
              </Button>
              <Button
                variant="outline"
                className="h-12"
                disabled={pendingAction || !suggestCheckout(remainingOf(active), 3, out)}
                onClick={() => submit(String(remainingOf(active)))}
              >
                Zavřel ({remainingOf(active)})
              </Button>
              <Button variant="ghost" className="h-12" disabled={pendingAction || saved.turns.length === 0} onClick={undoTurn}>
                Zpět nához <span className="ml-1 opacity-60">U</span>
              </Button>
              {liveLeg.bettingClosed ? (
                <span className="flex h-12 items-center justify-center rounded-md border text-sm text-muted-foreground">
                  Sázky na leg uzavřeny
                </span>
              ) : (
                <Button
                  variant={onFinish ? "default" : "outline"}
                  className="h-12"
                  disabled={pendingAction}
                  onClick={closeBetting}
                >
                  Uzavřít sázky na leg
                </Button>
              )}
            </div>
            <TurnLog turns={saved.turns} nameOf={nameOf} />
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        {mode === "board"
          ? `Ťukni do segmentu, kam šipka dopadla (vnější úzký kruh = double, vnitřní = treble). Po třech šipkách se nához sečte sám. ${out === "double" ? "Zavřít jde jen doublem nebo bullem" : "Zavřít jde jakoukoli šipkou"}; U vrátí šipku.`
          : "Klávesnice: čísla + Enter zapíše nához, Backspace maže, U vrátí nához, Enter mezi legy spustí další leg. Zavření (přesně na nulu) samo zapíše vítěze legu."}
      </p>
    </div>
  );
}

function TurnLog({ turns, nameOf }: { turns: Turn[]; nameOf: (s: Side) => string }) {
  return (
    <ol className="max-h-48 overflow-y-auto rounded-xl border bg-card p-3 font-mono text-sm">
      {turns.length === 0 && <li className="text-muted-foreground">Zatím žádný nához.</li>}
      {turns
        .map((t, i) => ({ t, i }))
        .reverse()
        .map(({ t, i }) => (
          <li key={i} className="flex justify-between gap-2">
            <span>{nameOf(t.player)}</span>
            <span className="text-muted-foreground">{t.darts?.join(" ") ?? ""}</span>
            <span>{t.bust ? "přehoz" : t.score}</span>
          </li>
        ))}
    </ol>
  );
}
