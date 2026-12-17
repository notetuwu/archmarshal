// One conversation's replies, spoken as they're written and drawn as they're said (pace/): each new whole piece of the
// answer is handed to the voice once; stopped, left or taken over, the rest of it shows.
import { useEffect } from "react";
import { talkLog } from "../listen";
import { Pace, segsOf } from "../pace";
import { speakable, voiceIsReal } from "../talkSpeech";
import type { TalkActs } from "./acts";
import type { TalkCore } from "./core";
import { sayAloud, sayPaced } from "./saying";
import type { TalkProps } from "./types";

const sameLine = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function useReplies(
  c: TalkCore,
  a: TalkActs,
  {
    on,
    active,
    held,
    messages,
    paceKey,
    failedSay,
  }: {
    on: boolean;
    active: boolean;
    held: symbol | null;
    messages: TalkProps["messages"];
    paceKey: string;
    /** What's said when an answer failed before a word of it. */
    failedSay: string;
  },
) {
  const { from, follow, recentSaid, lis } = c;
  const { silence } = a;
  useEffect(() => {
    if (!on || !active) return;
    const at = messages.length - 1,
      last = messages[at];
    if (from.current < 0 || at < from.current || last?.role !== "assistant") return;
    let f = follow.current;
    if (!f || f.at !== at) {
      if (f) {
        recentSaid.current = f.all;
        f.pace?.reveal();
      }
      f = follow.current = {
        at,
        n: 0,
        lines: new Set(),
        all: "",
        hushed: false,
        pace: voiceIsReal() ? new Pace() : null,
      };
    }
    if (f.hushed) return;
    f.pace?.attach(`${paceKey}:${at}`);
    const done = !last.live && !last.writing;
    // Its pieces as they'd be said (pace.ts): a text part followed by a tool is whole; the last one only up to its last
    // whole sentence. A tool the model called without a word first has a line of its own ("Opening Finance.",
    // server/chat/), so the person never waits in silence while it works.
    const segs = segsOf(last.parts || [], done, speakable);
    if (segs.length > f.n) {
      const at0 = f.n,
        fresh = segs.slice(at0);
      f.n = segs.length;
      // (A sentence it wrote before a tool and again after it is said once: the second time it shows, unsaid.)
      for (const s of fresh) {
        const unsaid = s.say
          .split(/(?<=[.!?…])\s+|\n+/)
          .map((x) => x.trim())
          .filter((x) => x && !f.lines.has(sameLine(x)));
        for (const x of unsaid) f.lines.add(sameLine(x));
        s.say = unsaid.join(" ");
      }
      f.pace?.add(at0, fresh);
      const say = fresh
        .map((s) => s.say)
        .filter(Boolean)
        .join(" ");
      if (say) {
        f.all += ` ${say}`;
        recentSaid.current = `${recentSaid.current.slice(-2000)} ${say}`;
        talkLog("speak", say, lis.current?.at);
        if (f.pace) sayPaced(f.pace, at0, fresh);
        else sayAloud(say);
      }
    }
    if (done && !f.all && last.error && !f.lines.has("error")) {
      f.lines.add("error");
      f.pace?.reveal();
      sayAloud(failedSay);
    }
  }, [on, active, messages]); // eslint-disable-line react-hooks/exhaustive-deps
  // (Another conversation took the microphone, or the mode was left: the rest of this one's answer isn't said, and shows.)
  useEffect(() => {
    if (on && !active && held && follow.current) silence();
  }, [on, active, held]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!on || !active) follow.current?.pace?.reveal();
  }, [on, active]);
  useEffect(() => () => follow.current?.pace?.reveal(), []);
}
