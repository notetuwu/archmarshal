// Voice input for the message box: a microphone button that records, and puts what was said into the box as text.
// The speech is turned into text on this computer (worker.ts: Whisper in the page); nothing that's recorded is sent
// anywhere. Click to start and again to stop (or Enter; Esc throws it away), or hold Ctrl+Space while writing. While
// it records, what's been said so far shows in the box as a preview (worked out again every second or so); stopping
// goes over the whole recording once more, with the better model, and that is the text that stays.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { LoaderCircle, Mic } from "lucide-react";
import type { FromWorker, ToWorker } from "./worker";

/** A recording ends by itself after this long. */
const MOST_SECONDS = 120;
/** What Whisper hears: one channel, 16,000 samples a second. */
const RATE = 16000;

/** The worker (made when the microphone is first used), what it's told and what it says. */
let worker: Worker | null = null, ready = false, runs = 0;
const heard = new Set<(m: FromWorker) => void>();
function speech() {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<FromWorker>) => { if (e.data.type === "ready") ready = true; for (const f of [...heard]) f(e.data); };
    worker.onerror = (e) => { for (const f of [...heard]) f({ type: "error", error: e.message || "The speech part of the page couldn't be loaded." }); };
  }
  return { tell: (m: ToWorker, give?: Transferable[]) => worker!.postMessage(m, give || []) };
}

/** Collects what the microphone hears, in the sound thread (so nothing is lost while the page is busy). */
const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor { process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } });`;

/** What was recorded as Whisper wants it: one channel at 16 kHz. */
async function to16k(chunks: Float32Array[], rate: number): Promise<Float32Array> {
  const n = chunks.reduce((sum, c) => sum + c.length, 0), all = new Float32Array(n);
  let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; }
  if (rate === RATE || !n) return all;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil((n * RATE) / rate)), RATE), buf = off.createBuffer(1, n, rate);
  buf.copyToChannel(all, 0);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

type State = "idle" | "asking" | "recording" | "getting" | "transcribing";
interface Rec {
  stream: MediaStream; ctx: AudioContext; chunks: Float32Array[]; frame: number; timer: number; held: boolean;
  /** The preview: the pass under way (its id, when it began, how far the recording was then), when the next is due,
   *  the language heard, and what's settled of a long recording (its text, and where the rest starts). */
  peek: number; began: number; upTo: number; next: number; language?: string; settled: string; from: number;
}
/** A preview pass starts this long after the one before it began (or as soon as that one is back). */
const PEEK_EVERY = 1200;
/** In a long recording, what's older than this is settled: only what came after is worked out again. */
const SETTLE_SECONDS = 18;
/** Where in the box the text goes: the selection when the recording began. */
export interface VoiceAt { from: number; to: number }

/** `onText`: what was said, to put into the box where the cursor is. `onNote`: something to say in the box's note
 *  line (no microphone, not allowed); "" takes it away. */
export function useVoice({ box, onText, onNote }: { box: RefObject<HTMLTextAreaElement | null>; onText: (text: string, at: VoiceAt) => void; onNote: (note: string) => void }) {
  /** What's been said so far, as heard up to now (null: nothing is being recorded or worked out). */
  const [preview, setPreview] = useState<string | null>(null);
  const at = useRef<VoiceAt>({ from: 0, to: 0 });
  const [state, setState] = useState<State>("idle");
  const [secs, setSecs] = useState(0);
  const [got, setGot] = useState(0);
  const rec = useRef<Rec | null>(null), btn = useRef<HTMLButtonElement>(null), now = useRef<State>("idle"), mine = useRef(0);
  const to = (s: State) => { now.current = s; setState(s); };
  const give = useRef({ onText, onNote });
  give.current = { onText, onNote };

  /** The microphone is let go of; what was recorded comes back (nothing, when it's thrown away). */
  const end = useCallback(() => {
    const r = rec.current;
    if (!r) return null;
    rec.current = null;
    cancelAnimationFrame(r.frame); clearInterval(r.timer); clearTimeout(r.next);
    for (const t of r.stream.getTracks()) t.stop();
    const rate = r.ctx.sampleRate;
    r.ctx.close().catch(() => {});
    btn.current?.style.removeProperty("--level");
    return { chunks: r.chunks, rate };
  }, []);

  const start = useCallback(async (held = false) => {
    if (now.current !== "idle") return;
    give.current.onNote("");
    if (!navigator.mediaDevices?.getUserMedia) return give.current.onNote("This browser doesn't let a page use the microphone here. (It needs the page to be opened at 127.0.0.1 or localhost.)");
    to("asking");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) {
      to("idle");
      const name = (e as DOMException)?.name;
      return give.current.onNote(name === "NotAllowedError" || name === "SecurityError" ? "The microphone isn't allowed for this page. Allow it in the browser (the icon beside the address), then press the microphone again."
        : name === "NotFoundError" || name === "OverconstrainedError" ? "No microphone was found. Plug one in, or switch it on in the system's sound settings."
        : `The microphone couldn't be used: ${(e as Error)?.message || name}.`);
    }
    // (Released, or cancelled, while the browser was still asking.)
    if ((now.current as State) !== "asking") { for (const t of stream.getTracks()) t.stop(); return; }
    try {
      const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), meter = ctx.createAnalyser(), chunks: Float32Array[] = [];
      const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      const tap = new AudioWorkletNode(ctx, "tap", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      tap.port.onmessage = (e) => chunks.push(e.data as Float32Array);
      src.connect(tap); src.connect(meter);
      meter.fftSize = 512;
      const wave = new Float32Array(meter.fftSize), began = Date.now();
      const r: Rec = { stream, ctx, chunks, frame: 0, held, peek: 0, began: 0, upTo: 0, next: 0, settled: "", from: 0, timer: window.setInterval(() => { const s = Math.floor((Date.now() - began) / 1000); setSecs(s); if (s >= MOST_SECONDS) stopRef.current(); }, 250) };
      // How loud it is right now, for the button's meter.
      const level = () => {
        meter.getFloatTimeDomainData(wave);
        let sum = 0; for (const v of wave) sum += v * v;
        btn.current?.style.setProperty("--level", Math.min(1, Math.sqrt(sum / wave.length) * 6).toFixed(3));
        r.frame = requestAnimationFrame(level);
      };
      const el = box.current;
      at.current = el ? { from: el.selectionStart, to: el.selectionEnd } : { from: 1e9, to: 1e9 };
      rec.current = r; setSecs(0); setPreview(""); to("recording"); level();
      // The models are got ready meanwhile (the first time they're fetched: that takes a while).
      if (!ready) speech().tell({ type: "load" });
      // The preview: what's been said so far is worked out again and again, one pass after the other.
      const peek = async () => {
        if (rec.current !== r || r.peek) return;
        const part = r.chunks.slice(r.from);
        if (part.reduce((n, c) => n + c.length, 0) < ctx.sampleRate * 1.4) { r.next = window.setTimeout(peek, 250); return; }
        r.peek = ++runs; r.began = Date.now(); r.upTo = r.chunks.length;
        try { const audio = await to16k(part, ctx.sampleRate); if (rec.current === r) speech().tell({ type: "peek", id: r.peek, audio, language: r.language }, [audio.buffer]); }
        catch { r.peek = 0; }
      };
      peekRef.current = peek;
      r.next = window.setTimeout(peek, 600);
    } catch (e) { for (const t of stream.getTracks()) t.stop(); to("idle"); give.current.onNote(`The recording couldn't start: ${(e as Error).message}.`); }
  }, []);

  /** Done speaking: it's turned into text, and the text goes into the box. */
  const stop = useCallback(async () => {
    if (now.current === "asking") { setPreview(null); return to("idle"); }
    const got = end();
    if (!got) return;
    const id = ++runs; mine.current = id;
    to(ready ? "transcribing" : "getting");
    try {
      const audio = await to16k(got.chunks, got.rate);
      if (audio.length < RATE * 0.3) { to("idle"); setPreview(null); box.current?.focus(); return; }
      speech().tell({ type: "run", id, audio }, [audio.buffer]);
    } catch (e) { to("idle"); setPreview(null); give.current.onNote(`What was recorded couldn't be read: ${(e as Error).message}.`); }
  }, [end, box]);
  const peekRef = useRef<() => void>(() => {});
  const stopRef = useRef(stop);
  stopRef.current = stop;
  const cancel = useCallback(() => { if (now.current === "recording" || now.current === "asking") { end(); to("idle"); setPreview(null); box.current?.focus(); } }, [end, box]);

  // What the worker says: how far the model is, that it's ready, the text, or what went wrong.
  useEffect(() => {
    const on = (m: FromWorker) => {
      if (m.type === "progress") setGot(m.total ? m.loaded / m.total : 0);
      else if (m.type === "ready") { if (now.current === "getting") to("transcribing"); }
      else if (m.type === "peek") {
        const r = rec.current;
        if (!r || m.id !== r.peek) return;
        r.peek = 0; r.language = m.language;
        // (Stammering, "P-P-P-P-P": the small model lost its way on this pass; what was there before stays.)
        const lost = /(.{1,6}?)\1{5,}/.test(m.text);
        const all = lost ? "" : [r.settled, m.text].filter(Boolean).join(" ");
        if (!lost) setPreview(all);
        // (A long recording: what's been heard up to here stays as it is; only what comes after is worked out again.)
        if (!lost && r.chunks.slice(r.from, r.upTo).reduce((n, c) => n + c.length, 0) > r.ctx.sampleRate * SETTLE_SECONDS) { r.settled = all; r.from = r.upTo; }
        r.next = window.setTimeout(() => peekRef.current(), Math.max(120, PEEK_EVERY - (Date.now() - r.began)));
      }
      else if (m.type === "text") { if (m.id === mine.current && (now.current === "transcribing" || now.current === "getting")) { to("idle"); setPreview(null); if (m.text) give.current.onText(m.text, at.current); else give.current.onNote("Nothing could be made out. Try again, a little closer to the microphone."); } }
      else if (m.type === "error" && rec.current && m.id === rec.current.peek) rec.current.peek = 0;
      else if (m.type === "error" && (m.id === undefined || m.id === mine.current) && (now.current === "transcribing" || now.current === "getting")) {
        to("idle"); setPreview(null);
        give.current.onNote(`The speech couldn't be turned into text: ${m.error}${/fetch|network|load/i.test(m.error) ? " (The speech model is fetched from huggingface.co the first time: that needs the internet once.)" : ""}`);
      }
    };
    heard.add(on);
    return () => { heard.delete(on); end(); };
  }, [end]);

  // While it records: Enter ends it, Esc throws it away, and letting go of Ctrl+Space ends a held recording.
  const live = state === "recording" || state === "asking";
  useEffect(() => {
    if (!live) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
      else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); stopRef.current(); }
      else if (e.code === "Space" && e.ctrlKey) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => { if ((rec.current?.held || now.current === "asking") && (e.code === "Space" || e.key === "Control")) stopRef.current(); };
    document.addEventListener("keydown", down, true); document.addEventListener("keyup", up, true);
    return () => { document.removeEventListener("keydown", down, true); document.removeEventListener("keyup", up, true); };
  }, [live, cancel]);

  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`, pct = Math.round(got * 100);
  const button = (
    <button type="button" ref={btn} className={`cp-tool cp-voice${state === "recording" ? " rec" : state !== "idle" ? " busy" : ""}`} aria-pressed={state === "recording"} disabled={state === "getting" || state === "transcribing"}
      onClick={() => (state === "recording" || state === "asking" ? stop() : start())}
      title={state === "recording" ? "Recording. Click (or Enter) when you're done: what you said goes into the message box as text. Esc throws it away."
        : state === "getting" ? "The speech models are fetched from huggingface.co: once, then the browser keeps them. What you said stays on this computer."
        : state === "transcribing" ? "What you said is being turned into text, on this computer…"
        : "Speak instead of typing: click, talk, click again, and it's in the message box as text (or hold Ctrl+Space while writing). The speech is turned into text on this computer; nothing you say is sent anywhere."}>
      {state === "getting" || state === "transcribing" || state === "asking" ? <LoaderCircle className="spin" /> : <Mic />}
      {state === "recording" && <><span className="cp-voice-meter" aria-hidden="true"><i /><i /><i /><i /></span><span className="cp-voice-time">{clock}</span></>}
      {state === "getting" && <span className="cp-voice-say">Getting the speech model{pct ? `, ${pct}%` : ""}… <small>once</small></span>}
      {state === "transcribing" && <span className="cp-voice-say">Transcribing…</span>}
    </button>
  );
  return {
    button, state,
    /** While it records and until the text is there: what's been heard so far, and where in the box it belongs. */
    preview: preview === null ? null : { text: preview, ...at.current, final: state !== "recording" },
    /** Ctrl+Space in the message box: held, it records; let go, it's turned into text. True: the key was taken. */
    keys: (e: ReactKeyboardEvent) => {
      if (e.code !== "Space" || !e.ctrlKey || e.altKey || e.metaKey) return false;
      e.preventDefault();
      if (!e.repeat && now.current === "idle") start(true);
      return true;
    },
  };
}
