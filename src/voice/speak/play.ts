// The player: each line's sound is asked of the server (a few ahead of the one that plays), and played as soon as it's
// there, in order, through the page's AudioContext.
import i18n from "i18next";
import { failed } from "./errors";
import { stopSpeaking } from "./stop";
import { AHEAD, q, setSpeaking, unpause, type Line } from "./state";

async function synth(l: Line): Promise<AudioBuffer | null> {
  l.stop = new AbortController();
  const r = await fetch("/api/voice/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: l.text, voice: l.voice, rate: l.rate, lang: l.lang }),
    signal: l.stop.signal,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `HTTP ${r.status}`);
  }
  const bytes = await r.arrayBuffer();
  q.ctx ||= new AudioContext();
  return q.ctx.decodeAudioData(bytes);
}

/** The sound of the line that plays next and of the AHEAD after it is asked for (each once). */
export function ahead() {
  for (const l of q.lines.slice(0, AHEAD + 1))
    l.audio ||= synth(l).catch((e) => {
      if ((e as Error).name !== "AbortError") failed((e as Error).message);
      return null;
    });
}

/** Plays the lines in order, each as soon as its sound is there; the next ones are made meanwhile. */
export async function pump() {
  if (q.pumping) return;
  q.pumping = true;
  const mine = q.gen;
  try {
    while (q.lines.length && mine === q.gen) {
      ahead();
      const l = q.lines[0];
      setSpeaking(true);
      const buf = await l.audio;
      if (mine !== q.gen) return;
      if (buf) {
        q.ctx ||= new AudioContext();
        // (Held on purpose, conversation mode hearing someone start to talk: it goes on where it was, or is stopped.)
        while (q.paused && mine === q.gen) await new Promise<void>((r) => unpause.add(r));
        if (mine !== q.gen) return;
        if (q.ctx.state === "suspended")
          await Promise.race([q.ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
        // (The browser plays nothing until the person has done something on the page: said, and stopped.)
        if (q.ctx.state !== "running") {
          failed(i18n.t("voice:readAloud.soundBlocked"));
          stopSpeaking();
          return;
        }
        await new Promise<void>((done) => {
          const src = q.ctx!.createBufferSource();
          src.buffer = buf;
          src.connect(q.ctx!.destination);
          src.onended = () => {
            if (q.playing === src) q.playing = null;
            done();
          };
          q.playing = src;
          src.start();
          // (Its time as heard: what was handed to the speakers a moment ago is heard now.)
          const c = q.ctx!,
            lag = () => c.outputLatency || c.baseLatency || 0;
          try {
            l.begin?.({ start: c.currentTime, dur: buf.duration, clock: () => c.currentTime - lag() });
          } catch {
            /* the drawing's own trouble */
          }
        });
        if (mine !== q.gen) return;
      }
      q.lines.shift();
      try {
        l.end?.();
      } catch {
        /* as above */
      }
      l.last?.();
    }
  } finally {
    if (mine === q.gen) {
      q.pumping = false;
      setSpeaking(false);
    }
  }
}
