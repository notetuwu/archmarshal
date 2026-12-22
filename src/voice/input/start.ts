// Starting a recording for voice input: asks whether it's set up, opens the microphone, and sends the sound to the
// server as it comes, with the text it hears coming back.
import i18n from "i18next";
import { sharedEvents } from "../../sharedEvents";
import { downTo16k, MIC, micRefused, TAP } from "../mic";
import { brokeOff } from "./broke";
import { api, MOST_LOST, MOST_SECONDS, send, SEND_EVERY, type Rec, type State, type VoiceCtx } from "./rec";

export async function startRecording(c: VoiceCtx, held: boolean) {
  const { box, rec, btn, now, at, letGoEarly, give, stopRef, to, setPreview, setSecs, setGot, end } = c;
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
      lost: 0,
      began,
      timer: window.setInterval(() => {
        const s = Math.floor((Date.now() - began) / 1000);
        setSecs(s);
        // (Long enough for one recording: it goes on in a next one, unless nobody has said a word in all that time.)
        if (s < MOST_SECONDS) return;
        if (give.current.whole) stopRef.current();
        else if (r.text.trim()) stopRef.current("renew");
        else brokeOff(c, i18n.t("voice:input.stoppedQuiet", { count: MOST_SECONDS / 60 }));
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
    // (Pulled out, or taken by the system; and a page that was put to sleep gets its sound back.)
    for (const t of stream.getTracks())
      t.onended = () => rec.current === r && brokeOff(c, i18n.t("voice:input.stoppedMic"));
    ctx.onstatechange = () => {
      if (rec.current === r && ctx.state !== "running") ctx.resume().catch(() => {});
    };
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
        brokeOff(c, i18n.t("voice:input.transcribeError", { error: m.error }));
      }
    };
    r.sender = window.setInterval(() => {
      if (r.lost >= MOST_LOST) brokeOff(c, i18n.t("voice:input.stoppedServer"));
      else send(r);
    }, SEND_EVERY);
  } catch (e) {
    end();
    for (const t of stream.getTracks()) t.stop();
    to("idle");
    setPreview(null);
    give.current.onNote(i18n.t("voice:input.startError", { error: (e as Error).message }));
  }
}
