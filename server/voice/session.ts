// A recording as it's heard: its sound, its text so far, and the pages listening for it.
import type http from "node:http";
import { joinText } from "../../shared/voicetext";

export interface Session {
  id: string;
  audio: Float32Array;
  length: number;
  loud: number[];
  /** The text that stays, where the tail begins (in samples), and the tail's text as last heard. */
  settled: string;
  from: number;
  tail: string;
  language?: string;
  languageAt: number;
  /** Where it was cut so far (pauses, in samples), and whether the last cut fell where there was no pause. */
  cuts: number[];
  forced: boolean;
  busy: boolean;
  began: number;
  again?: NodeJS.Timeout;
  stopping: boolean;
  ended: boolean;
  upTo: number;
  pages: Set<http.ServerResponse>;
  last: string;
  at: number;
  timer?: NodeJS.Timeout;
  /** Who waits for the pass that's under way to be through. */
  after: (() => void)[];
}
export const sessions = new Map<string, Session>();

export function tell(s: Session, m: object) {
  const line = `data: ${JSON.stringify(m)}\n\n`;
  for (const res of s.pages) {
    try {
      res.write(line);
    } catch {
      s.pages.delete(res);
    }
  }
}
/** What's been heard so far: the settled text and the tail, joined where they meet. */
export const sofar = (s: Session) => joinText(s.settled, s.tail, s.forced);
export function say(s: Session) {
  const now = JSON.stringify([s.settled, s.tail]);
  if (now === s.last) return;
  s.last = now;
  tell(s, { text: sofar(s), settled: s.settled });
}
