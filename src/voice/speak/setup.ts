// What's set up and picked for reading aloud (the engine, the voices, how fast, whether answers are read by
// themselves), as the server says it: asked once, told to every part of the page that watches it.
import { useEffect, useState } from "react";

/** installed and size: Supertonic's; kokoro: the other engine's; voice and voiceDe: the voices that read English and
 *  German now (server/speech/). */
export interface SpeechState {
  installed: boolean;
  ready: boolean;
  size: number;
  voice: string;
  voiceDe: string;
  rate: number;
  auto: boolean;
  kokoro: { installed: boolean; size: number };
  voiceEngine: { installed: boolean; size: number };
  download?: {
    model: "supertonic" | "kokoro";
    stage: "engine" | "model";
    received: number;
    total: number;
    error?: string;
  };
}
let known: SpeechState | null = null,
  asking: Promise<SpeechState | null> | null = null;
const watchers = new Set<(s: SpeechState | null) => void>();
/** Says to every part of the page what the server said (after a change in Settings, say). */
export function setSpeechState(s: SpeechState | null) {
  known = s;
  for (const f of watchers) f(s);
}
/** What's set up and picked, asked of the server once (and again with `fresh`). */
export function speechState(fresh = false): Promise<SpeechState | null> {
  if (known && !fresh) return Promise.resolve(known);
  return (asking ||= fetch("/api/voice/speech")
    .then(
      (r) => (r.ok ? r.json() : null),
      () => null,
    )
    .then((s) => {
      asking = null;
      if (s) setSpeechState(s);
      return s;
    }));
}
/** The same, for a component: null until the server has said. */
export function useSpeech(): SpeechState | null {
  const [s, setS] = useState(known);
  useEffect(() => {
    watchers.add(setS);
    void speechState();
    return () => {
      watchers.delete(setS);
    };
  }, []);
  return s;
}

/** The engine is installed and a voice is chosen. */
export async function speakReady(): Promise<boolean> {
  const s = await speechState(!known?.ready);
  return !!s?.ready && !!s.voice;
}
