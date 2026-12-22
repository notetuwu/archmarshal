// Voice input for the message box: a microphone button that records, and puts what was said into the box as text.
// The speech is turned into text on this computer, by the server (server/voice/: Whisper on the processor); nothing
// that's recorded is sent anywhere else. Click to start and again to stop (or Enter; Esc throws it away), or hold
// Ctrl+Space while writing. While it records, the sound goes to the server every quarter second and the text comes
// back as it's heard: it shows in the box, and that is the text. Stopping makes it text to change at once; the server
// goes over the last words once more, and if that changed them they're put right in place (unless the person has
// already typed on).
//
// The parts: mic.ts (the microphone), input/rec.ts (a recording), input/start.ts and input/stop.ts, and
// input/VoiceButton.tsx (the button).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { VoiceButton } from "./input/VoiceButton";
import { api, type Rec, type State, type StopHow, type VoiceAt, type VoiceCtx } from "./input/rec";
import { startRecording } from "./input/start";
import { stopRecording } from "./input/stop";

export type { VoiceAt } from "./input/rec";

/** `onText`: what was said, to put into the box in place of `at` (the selection when the recording began; or, to put
 *  the last words right, the text that was just put there). `onNote`: something to say in the box's note line (no
 *  microphone, not allowed); "" takes it away. `whole` (conversation mode, Talk.tsx): what was said comes once, as
 *  the server heard it in the end, not first as it was heard so far. `onLevel`: how loud it is, 0..1, as it records. */
export function useVoice({
  box,
  onText,
  onNote,
  whole,
  onLevel,
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  onText: (text: string, at: VoiceAt) => void;
  onNote: (note: string) => void;
  whole?: boolean;
  onLevel?: (level: number) => void;
}) {
  /** What's been said so far, as heard up to now (null: nothing is being recorded). */
  const [preview, setPreview] = useState<string | null>(null);
  const at = useRef<VoiceAt>({ from: 0, to: 0 });
  const [state, setState] = useState<State>("idle");
  const [secs, setSecs] = useState(0);
  /** How far the speech model is, while it's fetched (the first time): 0..1, null when it's there. */
  const [got, setGot] = useState<number | null>(null);
  const rec = useRef<Rec | null>(null),
    btn = useRef<HTMLButtonElement>(null),
    now = useRef<State>("idle");
  /** Let go of (the key, the button) while the browser was still opening the microphone. */
  const letGoEarly = useRef(false);
  const to = (s: State) => {
    now.current = s;
    setState(s);
  };
  const give = useRef({ onText, onNote, whole, onLevel });
  give.current = { onText, onNote, whole, onLevel };

  /** The microphone is let go of; the recording comes back (nothing, when there was none). */
  const end = useCallback(() => {
    const r = rec.current;
    if (!r) return null;
    rec.current = null;
    cancelAnimationFrame(r.frame);
    clearInterval(r.timer);
    clearInterval(r.sender);
    for (const t of r.stream.getTracks()) t.stop();
    r.ctx.close().catch(() => {});
    r.events?.close();
    btn.current?.style.removeProperty("--level");
    return r;
  }, []);
  const stopRef = useRef<(how?: StopHow) => void>(() => {});
  const c: VoiceCtx = {
    box,
    rec,
    btn,
    now,
    at,
    letGoEarly,
    give,
    stopRef,
    to,
    setPreview,
    setSecs,
    setGot,
    end,
  };

  const start = useCallback((held = false) => startRecording(c, held), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Done speaking: what's in the box is text now. The server hears the last words once more, and they're put right
   *  if that changed them and nothing was typed meanwhile. */
  const stop = useCallback((how?: StopHow) => stopRecording(c, how), [end, box]); // eslint-disable-line react-hooks/exhaustive-deps
  stopRef.current = stop;
  const cancel = useCallback(() => {
    if (now.current !== "recording" && now.current !== "asking") return;
    const r = end();
    if (r?.id) void api(`/${r.id}`, { method: "DELETE" }).catch(() => {});
    to("idle");
    setPreview(null);
    box.current?.focus();
  }, [end, box]);

  // (The page goes away, or the chat: the microphone is let go of, and the server forgets the recording.)
  useEffect(
    () => () => {
      const r = end();
      if (r?.id) void api(`/${r.id}`, { method: "DELETE" }).catch(() => {});
    },
    [end],
  );

  // While it records: Enter ends it, Esc throws it away, and letting go of Ctrl+Space ends a held recording.
  const live = state === "recording" || state === "asking";
  useEffect(() => {
    if (!live) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      } else if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        stopRef.current();
      } else if (e.code === "Space" && e.ctrlKey) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if ((rec.current?.held || now.current === "asking") && (e.code === "Space" || e.key === "Control"))
        stopRef.current();
    };
    document.addEventListener("keydown", down, true);
    document.addEventListener("keyup", up, true);
    return () => {
      document.removeEventListener("keydown", down, true);
      document.removeEventListener("keyup", up, true);
    };
  }, [live, cancel]);

  const button = (
    <VoiceButton btn={btn} state={state} secs={secs} got={got} start={() => start()} stop={() => stop()} />
  );
  return {
    button,
    state,
    /** Starts, ends (what was said is the text; "send": it comes whole, to be sent) or throws away a recording, as the button and the keys do. */
    start,
    stop,
    cancel,
    /** While it records: what's been heard so far, and where in the box it belongs. (`final` is never set any more:
     *  there is no going over it all at the end.) */
    preview: preview === null ? null : { text: preview, ...at.current, final: false },
    /** Ctrl+Space in the message box: held, it records; let go, the text stays. True: the key was taken. */
    keys: (e: ReactKeyboardEvent) => {
      if (e.code !== "Space" || !e.ctrlKey || e.altKey || e.metaKey) return false;
      e.preventDefault();
      if (!e.repeat && now.current === "idle") start(true);
      return true;
    },
  };
}
