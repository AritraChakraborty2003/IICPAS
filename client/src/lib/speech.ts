/**
 * Read-aloud using the browser's built-in voice (Web Speech API).
 * Free: no API, no tokens, works offline on most devices.
 * Prefers an Indian English voice, then any English voice.
 * Long text is split into sentence-sized pieces because some browsers stop
 * speaking after ~15 seconds of a single utterance.
 */

export const canSpeak = (): boolean =>
  typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

let cachedVoice: SpeechSynthesisVoice | null = null;

function pickVoice(): SpeechSynthesisVoice | null {
  if (!canSpeak()) return null;
  if (cachedVoice) return cachedVoice;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const by = (test: (v: SpeechSynthesisVoice) => boolean) => voices.find(test) || null;
  cachedVoice =
    by((v) => /en[-_]IN/i.test(v.lang) && /female|heera|veena|neerja|google/i.test(v.name)) ||
    by((v) => /en[-_]IN/i.test(v.lang)) ||
    by((v) => /en[-_]GB/i.test(v.lang)) ||
    by((v) => /^en/i.test(v.lang)) ||
    voices[0];
  return cachedVoice;
}

if (canSpeak()) {
  // Voices load asynchronously in Chrome.
  window.speechSynthesis.onvoiceschanged = () => {
    cachedVoice = null;
    pickVoice();
  };
}

function chunks(text: string, max = 220): string[] {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?।]+[.!?।]*\s*/g) || [clean];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    if (s.length > max) {
      // very long sentence: split on commas / spaces
      s.split(/(?<=,)\s+/).forEach((part) => {
        if ((cur + part).length > max && cur) {
          out.push(cur.trim());
          cur = "";
        }
        cur += `${part} `;
      });
    } else {
      cur += s;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

let session = 0;

/** Speak text; any earlier speech is stopped. onEnd fires when everything was read. */
export function speak(text: string, opts: { rate?: number; onEnd?: () => void } = {}): void {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const my = ++session;
  const parts = chunks(text);
  if (!parts.length) {
    opts.onEnd?.();
    return;
  }
  const voice = pickVoice();
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = "en-IN";
    }
    u.rate = opts.rate ?? 0.95;
    u.pitch = 1;
    if (i === parts.length - 1) {
      u.onend = () => {
        if (my === session) opts.onEnd?.();
      };
    }
    synth.speak(u);
  });
}

export function stopSpeaking(): void {
  if (!canSpeak()) return;
  session++;
  window.speechSynthesis.cancel();
}

export function pauseSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.pause();
}

export function resumeSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.resume();
}
