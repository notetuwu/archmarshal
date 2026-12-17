// The listener (Listener): the microphone kept open, cut into frames of 20 ms; open.ts opens it, frame.ts decides
// what each frame is, utterance.ts records what's said. Its fields are shared with those parts.
import { FRAME } from "./tuning";
import { heardFrame } from "./frame";
import { openListener } from "./open";
import { dropUtterance } from "./utterance";
import { talkLog } from "./log";
import type { ListenHooks, ListenOpts, Utterance } from "./types";
import type { Vad } from "../vad";

export class Listener {
  stream: MediaStream | null = null;
  ctx: AudioContext | null = null;
  closed = false;
  /** Frames heard since it opened (the clock everything here goes by: it keeps time with a page in the background). */
  n = 0;
  floor = 0;
  peak = 0;
  recent: { loud: boolean; voiced: boolean }[] = [];
  /** The voice activity model (null until its numbers are here), the 16 kHz sound waiting for its next 512, and what
   *  it said for the last pieces (newest last). */
  vad: Vad | null = null;
  piece = new Float32Array(512);
  filled = 0;
  probs: number[] = [];
  before: Int16Array[] = [];
  carry: Int16Array = new Int16Array(0);
  tail = new Float32Array(FRAME * 2);
  utt: Utterance | null = null;
  /** Ends are turned into text one after the other, so what was said comes in the order it was said. */
  line: Promise<unknown> = Promise.resolve();
  constructor(
    readonly hooks: ListenHooks,
    readonly opts: ListenOpts,
  ) {}

  /** Seconds of sound heard since it opened. */
  get at() {
    return this.n / 50;
  }

  open() {
    return openListener(this);
  }

  /** Closes the microphone (the browser's recording sign goes off), and drops what was being heard. */
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.stream?.getTracks() || []) t.stop();
    void this.ctx?.close().catch(() => {});
    dropUtterance(this);
  }

  /** The microphone the browser picked, as it names it. */
  get device() {
    return this.stream?.getAudioTracks()[0]?.label || "";
  }

  /** Something went wrong: it closes, and says what. */
  fail(note: string, fix?: "settings" | "retry") {
    talkLog("fail", note);
    this.close();
    this.hooks.state("error", note, fix);
  }

  /** New sound (16 kHz): cut into frames. */
  take(pcm: Int16Array) {
    let all = pcm;
    if (this.carry.length) {
      all = new Int16Array(this.carry.length + pcm.length);
      all.set(this.carry);
      all.set(pcm, this.carry.length);
    }
    let i = 0;
    for (; i + FRAME <= all.length; i += FRAME) heardFrame(this, all.slice(i, i + FRAME));
    this.carry = all.slice(i);
  }
}
