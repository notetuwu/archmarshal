// Voice input for the message box: a microphone button that records, and puts what was said into the box as text.
// The speech is turned into text on this computer, by the server (server/voice.ts: Whisper on the processor); nothing
// that's recorded is sent anywhere else. Click to start and again to stop (or Enter; Esc throws it away), or hold
// Ctrl+Space while writing. While it records, the sound goes to the server every quarter second and the text comes
// back as it's heard: it shows in the box, and that is the text. Stopping makes it text to change at once; the server
// goes over the last words once more, and if that changed them they're put right in place (unless the person has
// already typed on).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { LoaderCircle, Mic } from "lucide-react";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/format";
import { type Events, sharedEvents } from "../sharedEvents";

/** A recording ends by itself after this long. */
const MOST_SECONDS = 300;
/** What the server wants: one channel, 16,000 samples a second, as 16-bit numbers. */
export const RATE = 16000;
/** How often what was recorded is sent. */
const SEND_EVERY = 250;

/** Collects what the microphone hears, in the sound thread (so nothing is lost while the page is busy). */
export const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor { process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } });`;
/** What the microphone is asked for: the browser's echo canceller (so a reply coming out of the speakers isn't heard
 *  back), its noise suppression, and its gain control. */
export const MIC: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};
/** Why the microphone couldn't be had, in words. */
export function micRefused(e: unknown): string {
  const name = (e as DOMException)?.name;
  return name === "NotAllowedError" || name === "SecurityError"
    ? i18n.t("voice:input.micBlocked")
    : name === "NotFoundError" || name === "OverconstrainedError"
      ? i18n.t("voice:input.micMissing")
      : name === "NotReadableError"
        ? i18n.t("voice:input.micBusy")
        : i18n.t("voice:input.micError", { error: (e as Error)?.message || name });
}

/** Brings the microphone's sound down to 16 kHz as it comes, carried over from one piece to the next. Each sample out
 *  is the sound around its moment through a low-pass filter (a windowed sinc, 12 of its swings on each side, cut just
 *  below 8 kHz), so what's too high for 16 kHz is taken out instead of folding back down as a hiss over the "s" and
 *  "f" sounds the recogniser tells words apart by; and it works for any rate (44.1 kHz too), not only whole multiples.
 *  (It was the average of the samples each one covers: at 48 kHz that lets through two thirds to a third of what
 *  lies between 8 and 12 kHz.) About a thousandth of a second late. */
export function downTo16k(rate: number) {
  const step = rate / RATE,
    fc = (0.5 / Math.max(1, step)) * 0.92,
    half = Math.ceil(12 / (2 * fc)),
    P = 64;
  // The filter, one side of it, at 64 points between two samples.
  const table = new Float32Array(half * P + 2);
  for (let j = 0; j < table.length; j++) {
    const t = j / P,
      x = 2 * fc * t,
      sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    table[j] =
      t > half
        ? 0
        : 2 * fc * sinc * (0.42 + 0.5 * Math.cos((Math.PI * t) / half) + 0.08 * Math.cos((2 * Math.PI * t) / half));
  }
  let buf = new Float32Array(0),
    base = 0,
    n = 0;
  return (chunks: Float32Array[]): Int16Array => {
    const more = chunks.reduce((a, c) => a + c.length, 0);
    if (more) {
      const all = new Float32Array(buf.length + more);
      all.set(buf);
      let at = buf.length;
      for (const c of chunks) {
        all.set(c, at);
        at += c.length;
      }
      buf = all;
    }
    const out: number[] = [];
    for (;;) {
      const c = n * step,
        lo = Math.ceil(c - half),
        hi = Math.floor(c + half);
      if (hi >= base + buf.length) break;
      let s = 0,
        w = 0;
      for (let k = lo; k <= hi; k++) {
        const t = Math.abs(k - c) * P,
          j = t | 0,
          h = table[j] + (table[j + 1] - table[j]) * (t - j);
        if (k >= base) s += buf[k - base] * h;
        w += h;
      }
      out.push(Math.max(-32768, Math.min(32767, Math.round((s / w) * 32767))));
      n++;
    }
    // (What no sample out needs any more is let go.)
    const used = Math.floor(n * step - half) - base;
    if (used > 0) {
      buf = buf.slice(used);
      base += used;
    }
    return Int16Array.from(out);
  };
}

/** "wrapping": stopped before any text was there (a word or two, or the model still being fetched): the text comes in a moment. */
type State = "idle" | "asking" | "recording" | "wrapping";
interface Rec {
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
  events?: Events;
}
/** Where in the box the text goes: the selection when the recording began. */
export interface VoiceAt {
  from: number;
  to: number;
}

const api = (path: string, init?: RequestInit) => fetch(`/api/voice${path}`, init);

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
  const { t } = useTranslation("voice");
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

  /** Sends what was recorded since the last time. */
  const send = (r: Rec) => {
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
        .catch(() => {});
  };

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

  const start = useCallback(async (held = false) => {
    if (now.current !== "idle") return;
    give.current.onNote("");
    letGoEarly.current = false;
    if (!navigator.mediaDevices?.getUserMedia) return give.current.onNote(i18n.t("voice:input.noMicApi"));
    to("asking");
    // (Voice input is a download: not set up yet, it says where, before the microphone is asked for.)
    const set = (await api("").then(
      (x) => x.json(),
      () => null,
    )) as { available?: boolean } | null;
    if (set?.available === false) {
      to("idle");
      return give.current.onNote(i18n.t("voice:input.notInstalled"));
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: MIC });
    } catch (e) {
      to("idle");
      return give.current.onNote(micRefused(e));
    }
    // (Released, or cancelled, while the browser was still asking: said, so it isn't a silent nothing.)
    if ((now.current as State) !== "asking") {
      for (const t of stream.getTracks()) t.stop();
      if (letGoEarly.current) {
        letGoEarly.current = false;
        give.current.onNote(i18n.t("voice:input.letGoEarly"));
      }
      return;
    }
    try {
      const ctx = new AudioContext(),
        src = ctx.createMediaStreamSource(stream),
        meter = ctx.createAnalyser(),
        chunks: Float32Array[] = [];
      // (A browser that holds sound back until the page is used: the recording would hear nothing.)
      if (ctx.state === "suspended")
        await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
      const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const tap = new AudioWorkletNode(ctx, "tap", {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      tap.port.onmessage = (e) => {
        const c = e.data as Float32Array;
        chunks.push(c);
        if (rec.current)
          for (let i = 0; i < c.length; i += 8) {
            const v = Math.abs(c[i]);
            if (v > rec.current.loudest) rec.current.loudest = v;
          }
      };
      src.connect(tap);
      src.connect(meter);
      meter.fftSize = 512;
      const wave = new Float32Array(meter.fftSize),
        began = Date.now();
      const r: Rec = {
        stream,
        ctx,
        chunks,
        frame: 0,
        held,
        id: "",
        text: "",
        down: downTo16k(ctx.sampleRate),
        sending: Promise.resolve(),
        sender: 0,
        loudest: 0,
        began,
        timer: window.setInterval(() => {
          const s = Math.floor((Date.now() - began) / 1000);
          setSecs(s);
          if (s >= MOST_SECONDS) stopRef.current();
        }, 250),
      };
      // How loud it is right now, for the button's meter.
      const level = () => {
        meter.getFloatTimeDomainData(wave);
        let sum = 0;
        for (const v of wave) sum += v * v;
        const v = Math.min(1, Math.sqrt(sum / wave.length) * 6);
        btn.current?.style.setProperty("--level", v.toFixed(3));
        give.current.onLevel?.(v);
        r.frame = requestAnimationFrame(level);
      };
      const el = box.current;
      at.current = el ? { from: el.selectionStart, to: el.selectionEnd } : { from: 1e9, to: 1e9 };
      rec.current = r;
      setSecs(0);
      setPreview("");
      setGot(null);
      to("recording");
      level();
      // The server takes the recording as it comes (what's said before it answers is kept, and sent first).
      const made = await api("/start", { method: "POST" }).then((x) =>
        x.ok ? x.json() : Promise.reject(new Error(`${x.status}`)),
      );
      if (rec.current !== r) {
        void api(`/${made.id}`, { method: "DELETE" }).catch(() => {});
        return;
      }
      r.id = String(made.id);
      r.events = sharedEvents(`/api/voice/${r.id}/text`);
      r.events.onmessage = (e) => {
        if (rec.current !== r) return;
        let m: { text?: string; loading?: number; error?: string };
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (typeof m.text === "string") {
          r.text = m.text;
          setPreview(m.text);
        } else if (typeof m.loading === "number") setGot(m.loading >= 1 ? null : m.loading);
        else if (m.error) {
          end();
          to("idle");
          setPreview(null);
          give.current.onNote(i18n.t("voice:input.transcribeError", { error: m.error }));
        }
      };
      r.sender = window.setInterval(() => send(r), SEND_EVERY);
    } catch (e) {
      end();
      for (const t of stream.getTracks()) t.stop();
      to("idle");
      setPreview(null);
      give.current.onNote(i18n.t("voice:input.startError", { error: (e as Error).message }));
    }
  }, []);

  /** Done speaking: what's in the box is text now. The server hears the last words once more, and they're put right
   *  if that changed them and nothing was typed meanwhile. */
  const stop = useCallback(async () => {
    if (now.current === "asking") {
      letGoEarly.current = true;
      setPreview(null);
      return to("idle");
    }
    const r = end();
    if (!r) return;
    const el = box.current,
      where = at.current,
      said = r.text.trim(),
      once = !!give.current.whole;
    /** Why nothing could be made out: no sound at all from the microphone, too short, or not loud enough. */
    const nothing = () =>
      r.loudest < 0.0005
        ? i18n.t("voice:input.silent")
        : Date.now() - r.began < 900
          ? i18n.t("voice:input.tooShort")
          : i18n.t("voice:input.noWords");
    setPreview(null);
    // What ChatView puts into the box for a text (a space before it when needed, one after it): how long that is.
    const before = (el?.value || "").slice(0, Math.min(where.from, (el?.value || "").length));
    const put = (text: string) => (before && !/\s$/.test(before) ? 1 : 0) + text.length + 1;
    let shown = "";
    if (said && !once) {
      give.current.onText(said, where);
      to("idle");
      await new Promise((f) => requestAnimationFrame(() => f(null)));
      shown = box.current?.value ?? "";
    } else to("wrapping");
    try {
      if (!r.id) throw new Error("it had only just begun");
      send(r);
      await r.sending;
      const fin = await api(`/${r.id}/stop`, { method: "POST" }).then((x) =>
        x.ok ? x.json() : Promise.reject(new Error(`${x.status}`)),
      );
      const text = String(fin.text || "").trim();
      if (!said || once) {
        if (text || said) give.current.onText(text || said, where);
        else give.current.onNote(nothing());
      }
      // (The last words came out differently on the last pass: put right, as long as the box is as it was left.)
      else if (text && text !== said && (box.current?.value ?? "") === shown)
        give.current.onText(text, { from: before.length, to: before.length + put(said) });
    } catch (e) {
      if (!said)
        give.current.onNote(r.id ? i18n.t("voice:input.transcribeError", { error: (e as Error).message }) : nothing());
      else if (once) give.current.onText(said, where);
    }
    if (now.current === "wrapping") {
      to("idle");
      box.current?.focus();
    }
  }, [end, box]);
  const stopRef = useRef(stop);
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

  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
    getting = got !== null && (state === "recording" || state === "wrapping");
  const button = (
    <button
      type="button"
      ref={btn}
      className={`cp-tool cp-voice${state === "recording" ? " rec" : state !== "idle" ? " busy" : ""}`}
      aria-pressed={state === "recording"}
      disabled={state === "wrapping"}
      onClick={() => (state === "recording" || state === "asking" ? stop() : start())}
      onPointerEnter={() => {
        if (state === "idle") void api("/warm").catch(() => {});
      }}
      title={getting ? t("input.downloadingTip") : state === "recording" ? t("input.recordingTip") : t("input.tip")}
    >
      {state === "wrapping" || state === "asking" ? <LoaderCircle className="spin" /> : <Mic />}
      {state === "recording" && (
        <>
          <span className="cp-voice-meter" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="cp-voice-time">{clock}</span>
        </>
      )}
      {getting && (
        <span className="cp-voice-say">
          {t("input.downloading", { percent: formatNumber(got || 0, { style: "percent" }) })}
        </span>
      )}
    </button>
  );
  return {
    button,
    state,
    /** Starts, ends (what was said is the text) or throws away a recording, as the button and the keys do. */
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
