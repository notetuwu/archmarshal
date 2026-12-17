// What one conversation does with what's said (talkActs): holds the voice, goes on, hushes it, tells an echo of the
// reply from the person, cuts in on a reply, and sends what was said (into the message it adds to, or as a new one).
import i18n from "i18next";
import type { ChatMessage } from "../../../shared/types";
import { joinSaid } from "../../../shared/voicetext";
import { talkLog } from "../listen";
import { isSpeaking, resumeSpeaking, stopSpeaking } from "../talkSpeech";
import { tidy } from "../tidy";
import type { TalkCore } from "./core";
import { talkPrefs } from "./prefs";

const wordsOf = (s: string) => s.toLowerCase().match(/\p{L}{3,}/gu) || [];
/** An answer that has begun: any text, or a tool or step. */
const begun = (m?: ChatMessage) =>
  !!m &&
  m.role === "assistant" &&
  (m.parts || []).some((p) => (p.type === "text" ? !!p.text.trim() : p.type !== "thinking"));

export function talkActs(c: TalkCore) {
  const { now, follow, from, recentSaid, paused, holdTimer, spokeAt, lastSent, merge, lis, setNote } = c;
  /** The rest of the answer isn't said, and all of it shows. */
  const silence = () => {
    const f = follow.current;
    if (f) {
      f.hushed = true;
      f.pace?.reveal();
    }
  };
  const goOn = (why: string) => {
    window.clearTimeout(holdTimer.current);
    if (paused.current) {
      paused.current = false;
      resumeSpeaking();
      talkLog("resume", why, lis.current?.at);
    }
  };
  /** Stops what's being said, and the rest of this answer isn't said. */
  const hush = () => {
    silence();
    paused.current = false;
    stopSpeaking();
    talkLog("hush", "", lis.current?.at);
  };
  const recently = (ms: number) => isSpeaking() || Date.now() - spokeAt.current < ms;
  const echo = (text: string) => {
    if (!recently(2000)) return false;
    const w = wordsOf(text);
    if (!w.length) return false;
    const known = new Set(wordsOf(recentSaid.current));
    return w.filter((x) => known.has(x)).length / w.length >= 0.7;
  };
  /** The person is talking over the reply (or into the turn before it answered): what's said is stopped. */
  const cutIn = () => {
    const n = now.current;
    if (paused.current || isSpeaking()) hush();
    if (!n.busy) return;
    const ls = lastSent.current,
      last = n.messages[n.messages.length - 1];
    // (Nothing of the answer yet: what they say now belongs to what they said.)
    if (ls && !begun(last) && ls.at === n.messages.length - 2) merge.current = ls;
    talkLog(merge.current ? "merge" : "stop-reply", "", lis.current?.at);
    silence();
    n.stopReply();
  };
  const idle = async (ms: number) => {
    for (let t = 0; t < ms && now.current.busy; t += 50) await new Promise((r) => setTimeout(r, 50));
  };
  /** The answer from `answerAt` on is followed afresh, also when it takes the place of the one that was stopped. */
  const fresh = (answerAt: number) => {
    if (follow.current) {
      recentSaid.current = `${recentSaid.current.slice(-2000)} ${follow.current.all}`;
      follow.current.pace?.reveal();
    }
    follow.current = null;
    from.current = answerAt;
  };
  /** What was said, sent: into the message it adds to, or as a new one. */
  const deliver = async (text: string) => {
    const t = talkPrefs().tidy ? tidy(text) : text.trim();
    talkLog(
      "deliver",
      `${t}${t !== text.trim() ? ` (heard: ${text.trim()})` : ""} | busy=${now.current.busy} on=${now.current.on} merge=${!!merge.current}`,
      lis.current?.at,
    );
    if (!t) return;
    setNote("");
    const m = merge.current;
    merge.current = null;
    if (m) {
      // (Said in two goes with a pause between: one message, joined where it plainly went on.)
      const all = joinSaid(m.text, t);
      for (let i = 0; i < 60; i++) {
        if (now.current.redo(m.at, all)) {
          fresh(m.at + 1);
          lastSent.current = { at: m.at, text: all };
          talkLog("redo", all, lis.current?.at);
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    await idle(3000);
    const n = now.current;
    lastSent.current = n.busy ? null : { at: n.messages.length, text: t };
    talkLog("send", t, lis.current?.at);
    fresh(n.messages.length + 1);
    const why = n.send(t);
    if (why) {
      talkLog("not-sent", why, lis.current?.at);
      setNote(
        why === "busy"
          ? i18n.t("voice:talk.notSentBusy", { said: t })
          : i18n.t("voice:talk.notSentNoModel", { said: t }),
      );
    }
  };
  return { silence, goOn, hush, recently, echo, cutIn, idle, fresh, deliver };
}
/** What talkActs gives. */
export type TalkActs = ReturnType<typeof talkActs>;
