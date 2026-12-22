// Voice input's parts share these: a recording (Rec) and where its text goes (VoiceAt), what the hook hands its parts
// (VoiceCtx), and sending what was recorded to the server.
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import type { Events } from "../../sharedEvents";

/** A recording is this long at most (the server takes up to ten minutes): a longer dictation goes on in a next one. */
export const MOST_SECONDS = 300;
/** How often what was recorded is sent, and after how many refused in a row it's given up (about three seconds). */
export const SEND_EVERY = 250,
  MOST_LOST = 12;

/** "wrapping": stopped before any text was there (a word or two, or the model still being fetched): the text comes in a moment. */
export type State = "idle" | "asking" | "recording" | "wrapping";
export interface Rec {
  stream: MediaStream;
  ctx: AudioContext;
  chunks: Float32Array[];
  frame: number;
  timer: number;
  sender: number;
  held: boolean;
  /** The loudest moment so far (to tell a microphone that gives no sound from one that wasn't spoken into). */
  loudest: number;
  began: number;
  /** The recording on the server, what was heard so far, and the sending under way (one piece after the other). */
  id: string;
  text: string;
  down: (chunks: Float32Array[]) => Int16Array;
  sending: Promise<unknown>;
  /** How many pieces in a row the server didn't take. */ lost: number;
  events?: Events;
}
/** Where in the box the text goes: the selection when the recording began. */
export interface VoiceAt {
  from: number;
  to: number;
}

export const api = (path: string, init?: RequestInit) => fetch(`/api/voice${path}`, init);

/** How a recording ends: "stop": its text is there at once, and put right when the server has heard the end; "send":
 *  its text comes once, whole, to be sent; "renew": as "stop", and the dictation goes on in a next recording. */
export type StopHow = "stop" | "send" | "renew";

/** What useVoice (Voice.tsx) hands its parts: its refs, its setters, and what the person gave it (`give`). */
export interface VoiceCtx {
  box: RefObject<HTMLTextAreaElement | null>;
  rec: MutableRefObject<Rec | null>;
  btn: RefObject<HTMLButtonElement | null>;
  now: MutableRefObject<State>;
  at: MutableRefObject<VoiceAt>;
  /** Let go of (the key, the button) while the browser was still opening the microphone. */
  letGoEarly: MutableRefObject<boolean>;
  give: MutableRefObject<{
    onText: (text: string, at: VoiceAt) => void;
    onNote: (note: string) => void;
    whole?: boolean;
    onLevel?: (level: number) => void;
  }>;
  stopRef: MutableRefObject<(how?: StopHow) => void>;
  to: (s: State) => void;
  setPreview: Dispatch<SetStateAction<string | null>>;
  setSecs: Dispatch<SetStateAction<number>>;
  setGot: Dispatch<SetStateAction<number | null>>;
  /** The microphone is let go of; the recording comes back (nothing, when there was none). */
  end: () => Rec | null;
}

/** Sends what was recorded since the last time. */
export const send = (r: Rec) => {
  if (!r.id || !r.chunks.length) return;
  const pcm = r.down(r.chunks.splice(0));
  if (pcm.length)
    r.sending = r.sending
      .then(() =>
        api(`/${r.id}/audio`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: pcm.buffer as ArrayBuffer,
        }),
      )
      .then(
        (x) => void (r.lost = x.ok ? 0 : r.lost + 1),
        () => void r.lost++,
      );
};
