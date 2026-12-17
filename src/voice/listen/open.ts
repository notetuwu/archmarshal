// Opening the listener's microphone: asks whether voice input is set up, fetches the voice activity model, opens the
// microphone with the echo canceller, and hands its sound (16 kHz) to the listener as it comes.
import i18n from "i18next";
import { MIC, TAP, downTo16k, micRefused } from "../mic";
import { Vad } from "../vad";
import { talkLog } from "./log";
import { api, vadNumbers } from "./server";
import type { Listener } from "./Listener";

export async function openListener(l: Listener) {
  l.hooks.state("opening");
  // (The page's sound is made now, while the click that opened it still counts as the person's.)
  let ctx: AudioContext;
  try {
    ctx = l.ctx = new AudioContext();
  } catch (e) {
    return l.fail(i18n.t("voice:listen.soundError", { error: (e as Error).message }));
  }
  if (!navigator.mediaDevices?.getUserMedia) return l.fail(i18n.t("voice:input.noMicApi"));
  // (Not answered: the browser has as many connections open to the server as it allows, three for each of
  // Archmarshal's pages, and makes this one wait; said rather than "Opening…" for ever.)
  const set = (await Promise.race([
    api("").then(
      (x) => x.json(),
      () => null,
    ),
    new Promise((r) => setTimeout(() => r("late"), 6000)),
  ])) as { available?: boolean } | "late" | null;
  if (l.closed) return;
  if (set === "late") return l.fail(i18n.t("voice:listen.serverLate"), "retry");
  if (set?.available === false) return l.fail(i18n.t("voice:input.notInstalled"), "settings");
  void api("/warm").catch(() => {});
  void vadNumbers().then((n) => {
    if (n && !l.closed) {
      l.vad = new Vad(n);
      talkLog("vad", "the voice activity model hears");
    }
  });
  try {
    l.stream = await navigator.mediaDevices.getUserMedia({ audio: MIC });
  } catch (e) {
    return l.fail(micRefused(e), "retry");
  }
  if (l.closed) {
    for (const t of l.stream.getTracks()) t.stop();
    return;
  }
  try {
    if (ctx.state === "suspended")
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
    const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    if (l.closed) return;
    const src = ctx.createMediaStreamSource(l.stream);
    const tap = new AudioWorkletNode(ctx, "tap", {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    const down = downTo16k(ctx.sampleRate);
    tap.port.onmessage = (e) => {
      if (!l.closed) l.take(down([e.data as Float32Array]));
    };
    src.connect(tap);
    // (The microphone was taken away: unplugged, or the system's privacy switch.)
    for (const t of l.stream.getAudioTracks())
      t.onended = () => {
        if (!l.closed) l.fail(i18n.t("voice:listen.micGone"), "retry");
      };
    talkLog("open", `${ctx.sampleRate} Hz, ${l.stream.getAudioTracks()[0]?.label || "?"}`);
    l.hooks.state("listening");
  } catch (e) {
    l.fail(i18n.t("voice:listen.listenError", { error: (e as Error).message }), "retry");
  }
}
