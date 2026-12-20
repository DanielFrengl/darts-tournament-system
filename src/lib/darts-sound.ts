// Sound for the darts counter: a caller announcing every turn (the browser's
// own speech synthesis, no audio files) and short synthesized effects.
// Browser-only; every call is a no-op where the APIs are missing. Browsers
// only allow sound after a click or key press, which is when these run.

export type CallerLang = "cs" | "en";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "triangle", vol = 0.18) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** Short "thunk" of a dart landing in the board. */
export function playHit(kind: "single" | "double" | "treble" | "bull" | "miss") {
  const a = audio();
  if (!a) return;
  // A burst of filtered noise for the impact…
  const len = Math.floor(a.sampleRate * 0.06);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = a.createBufferSource();
  src.buffer = buf;
  const filter = a.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = kind === "miss" ? 500 : 1800;
  const gain = a.createGain();
  gain.gain.value = 0.5;
  src.connect(filter).connect(gain).connect(a.destination);
  src.start();
  // …and a pitch for the ring, so trebles and doubles sound different.
  if (kind === "treble") tone(880, 0.02, 0.12);
  if (kind === "double") tone(660, 0.02, 0.12);
  if (kind === "bull") {
    tone(988, 0.02, 0.1);
    tone(1319, 0.1, 0.14);
  }
}

/** Fanfare for 180 and for a checkout. */
export function playFanfare(kind: "180" | "checkout" | "bust") {
  if (kind === "bust") {
    tone(220, 0, 0.18, "sawtooth", 0.1);
    tone(165, 0.16, 0.3, "sawtooth", 0.1);
    return;
  }
  const notes = kind === "180" ? [523, 659, 784, 1047, 1319] : [523, 784, 1047];
  notes.forEach((f, i) => tone(f, i * 0.09, 0.22, "square", 0.08));
}

function voiceFor(lang: CallerLang): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const want = lang === "cs" ? "cs" : "en";
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith(want) && /GB|UK/i.test(v.lang)) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(want)) ??
    null
  );
}

/** Say something in the caller's voice, cutting off whatever was being said. */
export function say(text: string, lang: CallerLang) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "cs" ? "cs-CZ" : "en-GB";
    const v = voiceFor(lang);
    if (v) u.voice = v;
    u.rate = lang === "en" ? 0.95 : 1;
    u.pitch = 1;
    synth.speak(u);
  } catch {
    // speech unavailable — the counter works without it
  }
}

/** Whether this browser has a voice for the language (Czech often isn't installed). */
export function hasVoice(lang: CallerLang): boolean {
  return voiceFor(lang) !== null;
}

/**
 * What the caller says after a turn: the score (or "no score" / game shot),
 * then — like a real caller — what the player stepping up needs, when it is
 * a finish.
 */
export function callTurn(
  t: {
    score: number;
    bust: boolean;
    checkout: boolean;
    /** Who just threw. */
    name: string;
    /** The player stepping up next, when on a finish. */
    next?: { name: string; remaining: number } | null;
  },
  lang: CallerLang
): string {
  if (lang === "en") {
    if (t.checkout) return `Game shot! And the leg, ${t.name}.`;
    const score =
      t.bust || t.score === 0 ? "No score." : t.score === 180 ? "One hundred and eighty!" : `${t.score}.`;
    return t.next ? `${score} ${t.next.name}, you require ${t.next.remaining}.` : score;
  }
  if (t.checkout) return `Konec legu! Leg vyhrál ${t.name}.`;
  const score = t.bust ? "Přehozeno." : t.score === 0 ? "Nula." : t.score === 180 ? "Sto osmdesát!" : `${t.score}.`;
  return t.next ? `${score} ${t.next.name}, zbývá ${t.next.remaining}.` : score;
}
