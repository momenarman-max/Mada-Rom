import { type Lang } from "./labels";
let playing: HTMLAudioElement | undefined;
export function silence() {
  playing?.pause();
  playing = undefined;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}
export function speak(
  lang: Lang,
  id: string | number,
  phrase: string,
  onFail?: () => void,
) {
  silence();
  const available = window.speechSynthesis
    ?.getVoices()
    .find((v) => v.localService && v.lang.startsWith(lang));
  if (available && lang === "ar") {
    const job = new SpeechSynthesisUtterance(phrase);
    job.voice = available;
    job.lang = available.lang;
    job.onerror = () => onFail?.();
    window.speechSynthesis.speak(job);
    return;
  }
  const audio = new Audio("/guidance/" + lang + "/" + id + ".wav");
  playing = audio;
  audio.play().catch(() => {
    if (playing !== audio) return;
    const voice = available;
    if (!voice) {
      onFail?.();
      return;
    }
    const job = new SpeechSynthesisUtterance(phrase);
    job.lang = voice.lang;
    job.voice = voice;
    window.speechSynthesis.speak(job);
  });
}
type Recognizer = {
  lang: string;
  continuous: boolean;
  processLocally: boolean;
  start: () => void;
  abort: () => void;
  onresult: (e: {
    resultIndex: number;
    results: { transcript: string }[][];
  }) => void;
  onerror: () => void;
  onend: () => void;
};
type BrowserVoice = {
  new (): Recognizer;
  available?: (q: { langs: string[]; processLocally: true }) => Promise<string>;
};
export type VoiceCommand = "start" | "stop" | "repeat" | "accept";
export function voiceCommand(text: string): VoiceCommand | null {
  const phrase = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u0640\u064b-\u065f\u0670]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .trim()
    .replace(/[.!?،؟。]+$/gu, "")
    .trim();
  // Only a single, explicit command is actionable. A sentence can contain
  // the same words as a command, including when the speaker negates it.
  if (["start", "ابدا"].includes(phrase)) return "start";
  if (["stop", "اوقف"].includes(phrase)) return "stop";
  if (["repeat", "اعد", "اعادة"].includes(phrase)) return "repeat";
  if (["accept", "save", "اعتمد", "احفظ"].includes(phrase)) return "accept";
  return null;
}
export async function listen(
  lang: Lang,
  command: (text: VoiceCommand) => void,
  stop: () => void,
  signal?: AbortSignal,
) {
  const w = window as typeof window & {
    SpeechRecognition?: BrowserVoice;
    webkitSpeechRecognition?: BrowserVoice;
  };
  const Voice = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Voice?.available || !("processLocally" in Voice.prototype)) return null;
  const prefs = lang === "ar" ? ["ar-SA", "ar-EG", "ar"] : ["en-US", "en-GB"];
  for (const language of prefs) {
    if (signal?.aborted) return null;
    try {
      if (
        (await Voice.available({ langs: [language], processLocally: true })) !==
        "available"
      )
        continue;
    } catch {
      continue;
    }
    if (signal?.aborted) return null;
    const r = new Voice();
    r.lang = language;
    r.processLocally = true;
    r.continuous = true;
    let active = true;
    r.onresult = (e) => {
      const action = voiceCommand(
        e.results[e.resultIndex]?.[0]?.transcript ?? "",
      );
      if (active && !signal?.aborted && action) command(action);
    };
    r.onerror = r.onend = () => {
      if (!active) return;
      active = false;
      stop();
    };
    r.start();
    return () => {
      if (!active) return;
      active = false;
      r.abort();
    };
  }
  return null;
}
