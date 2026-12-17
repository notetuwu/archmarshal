// What the listener tells conversation mode (ListenHooks), what it asks of it (ListenOpts), and one thing being said
// as it's recorded (Utterance).
import type { Events } from "../../sharedEvents";

export type Hearing = "opening" | "listening" | "hearing" | "error";
export interface ListenHooks {
  /** What the microphone is doing; with "error", what's wrong and what would put it right. */
  state(s: Hearing, note?: string, fix?: "settings" | "retry"): void;
  /** How far above the room's own level it is now, 0..1 (about every 40 ms). */
  level(v: number): void;
  /** Maybe talk began: what's being said is held. */
  start(): void;
  /** It is talk (a word was heard, or it went on long enough): `text` so far. */
  sure(text: string): void;
  /** What's been heard so far, as it changes. */
  text(text: string): void;
  /** It wasn't talk after all (no words, or only the reply's own). */
  nothing(): void;
  /** Being turned into text (the end of it was heard): true, then false when `said` or `nothing` has come. */
  wrapping(on: boolean): void;
  /** What was said, in the end. */
  said(text: string): void;
}
export interface ListenOpts {
  /** A reply is being spoken: be stricter. */
  strict(): boolean;
  /** How long it waits for more, as a factor (1: Normal). */
  patience?(): number;
  /** Hear nothing now ("Don't listen while it speaks", while it speaks). */
  deaf(): boolean;
  /** Whether this text is the reply's own words coming back through the microphone. */
  echo(text: string): boolean;
}

export interface Utterance {
  id: string;
  events?: Events;
  pending: Int16Array[];
  sending: Promise<unknown>;
  text: string;
  sure: boolean;
  frames: number;
  speech: number;
  voiced: number;
  quiet: number;
  gone: boolean;
  strict: boolean;
}
