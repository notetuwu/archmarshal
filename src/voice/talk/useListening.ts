// Listening all the time (one conversation's microphone, listen/): opened while the mode holds it and isn't muted,
// it holds the voice when someone may start to talk, cuts in once there are words, and sends what was said.
import { useEffect, useRef, useState } from "react";
import { joinSaid } from "../../../shared/voicetext";
import { Listener, noWords, talkLog, type Hearing } from "../listen";
import { isSpeaking, pauseSpeaking, resumeSpeaking } from "../talkSpeech";
import type { TalkActs } from "./acts";
import type { TalkCore } from "./core";
import { talkPrefs, WAITS } from "./prefs";
import { island, levelFans } from "./store";

/** A sound alone only holds the voice; the reply is dropped once words were made out. (Seen on 2026-12-13 in the
 *  person's own log: of 88 turns, a dozen replies were dropped before a word of them was said, by a sound in which
 *  the recogniser then heard nothing, "60 loud, 11 voiced", and the conversation fell silent.) After this long with
 *  no words, the voice goes on. */
const HOLD_MS = 3500;
/** After a reply has been spoken, it's still strict (or deaf) this long: the room's echo of the last word. */
const AFTER_MS = 400;

export function useListening(c: TalkCore, a: TalkActs, listening: boolean) {
  const { me, now, lis, paused, holdTimer, under, carry, merge } = c;
  const { goOn, cutIn, echo, recently, deliver, fresh } = a;
  const [hear, setHear] = useState<{ s: Hearing; note?: string; fix?: "settings" | "retry" } | null>(null);
  /** Something is being heard ("maybe" until it's sure it's talk), and what of it so far. */
  const [phase, setPhase] = useState<"" | "maybe" | "sure">("");
  const [heardText, setHeardText] = useState("");
  const [wrapping, setWrapping] = useState(false);
  const [retry, setRetry] = useState(0);
  const barEl = useRef<HTMLDivElement>(null),
    micEl = useRef<HTMLButtonElement>(null);
  const level = (v: number) => {
    const s = v.toFixed(3);
    barEl.current?.style.setProperty("--level", s);
    micEl.current?.style.setProperty("--level", s);
    if (island.shownBy === me) for (const f of levelFans) f(v);
  };
  useEffect(() => {
    if (!listening) {
      setHear(null);
      setPhase("");
      setHeardText("");
      setWrapping(false);
      level(0);
      return;
    }
    const l: Listener = new Listener(
      {
        state: (s, n, fix) => {
          talkLog("state", `${s}${n ? `: ${n}` : ""}`, l.at);
          if (lis.current === l) setHear({ s, note: n, fix });
        },
        level: (v) => {
          if (lis.current === l) level(v);
        },
        start: () => {
          if (lis.current !== l) return;
          under.current++;
          setPhase("maybe");
          if (isSpeaking()) {
            paused.current = true;
            pauseSpeaking();
            talkLog("pause", "", l.at);
            window.clearTimeout(holdTimer.current);
            holdTimer.current = window.setTimeout(() => goOn("no words were made out"), HOLD_MS);
          }
        },
        // (Sure it's a voice, by its sound: the reply is cut off only when there are words too.)
        sure: (t) => {
          if (lis.current !== l) return;
          setPhase("sure");
          if (t && !noWords(t) && !echo(t)) {
            window.clearTimeout(holdTimer.current);
            cutIn();
          }
        },
        text: (t) => {
          if (lis.current !== l) return;
          setHeardText(t);
          if (t && !noWords(t) && !echo(t) && (paused.current || now.current.busy)) {
            window.clearTimeout(holdTimer.current);
            cutIn();
          }
        },
        nothing: () => {
          talkLog("nothing", "", l.at);
          if (lis.current !== l) return;
          under.current = Math.max(0, under.current - 1);
          setPhase("");
          setHeardText("");
          goOn("nothing was said");
          // (What was kept for more that didn't come goes now.)
          if (carry.current && !under.current) {
            const kept = carry.current;
            carry.current = "";
            void deliver(kept);
            return;
          }
          // (The turn was stopped for more that then didn't come: what they had said is asked again.)
          const m = merge.current;
          if (m) {
            merge.current = null;
            void (async () => {
              for (let i = 0; i < 60; i++) {
                if (now.current.redo(m.at, m.text)) {
                  fresh(m.at + 1);
                  return;
                }
                await new Promise((r) => setTimeout(r, 50));
              }
            })();
          }
        },
        wrapping: (w) => {
          if (lis.current !== l) return;
          setWrapping(w);
          if (w) {
            setPhase("");
            setHeardText("");
          }
        },
        said: (t) => {
          talkLog("said", `${t}${lis.current !== l ? " (not the listener in use: dropped)" : ""}`, l.at);
          if (lis.current !== l) return;
          under.current = Math.max(0, under.current - 1);
          if (!under.current) {
            setPhase("");
            setHeardText("");
          }
          // (A sound that came to no words: the voice goes on where it was held.)
          if (noWords(t)) {
            goOn("it came to no words");
            if (carry.current && !under.current) {
              const kept = carry.current;
              carry.current = "";
              void deliver(kept);
            }
            return;
          }
          window.clearTimeout(holdTimer.current);
          if (paused.current) cutIn();
          const all = carry.current ? joinSaid(carry.current, t) : t;
          carry.current = "";
          // (They're talking again already: it isn't sent in two halves, it goes with what comes.)
          if (under.current) {
            carry.current = all;
            talkLog("carry", all, l.at);
            return;
          }
          void deliver(all);
        },
      },
      {
        strict: () => recently(AFTER_MS),
        patience: () => WAITS.find((w) => w[0] === talkPrefs().wait)?.[3] ?? 1,
        deaf: () => now.current.deaf && recently(AFTER_MS),
        echo,
      },
    );
    lis.current = l;
    under.current = 0;
    carry.current = "";
    void l.open();
    return () => {
      l.close();
      if (lis.current === l) lis.current = null;
      if (paused.current) {
        paused.current = false;
        resumeSpeaking();
      }
    };
  }, [listening, retry]); // eslint-disable-line react-hooks/exhaustive-deps
  return { hear, phase, heardText, wrapping, setRetry, level, barEl, micEl };
}
