// A recording for voice input that ended without the person ending it (the microphone went, the server doesn't answer,
// nothing was said for minutes): what was heard is kept in the box, and it's said and heard, so nobody talks on to
// nothing.
import type { VoiceCtx } from "./rec";

/** Two short falling tones, quietly. */
export function chime() {
  try {
    const ctx = new AudioContext();
    [660, 440].forEach((hz, i) => {
      const tone = ctx.createOscillator(),
        loud = ctx.createGain(),
        at = ctx.currentTime + i * 0.16;
      tone.frequency.value = hz;
      loud.gain.setValueAtTime(0.0001, at);
      loud.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
      tone.connect(loud).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 0.16);
    });
    window.setTimeout(() => void ctx.close().catch(() => {}), 800);
  } catch {
    /* no sound here: the note says it */
  }
}

/** Ends the recording now, with why. */
export function brokeOff(c: VoiceCtx, why: string) {
  const r = c.end();
  if (!r) return;
  const said = r.text.trim();
  c.to("idle");
  c.setPreview(null);
  if (said) c.give.current.onText(said, c.at.current);
  c.give.current.onNote(why);
  chime();
}
