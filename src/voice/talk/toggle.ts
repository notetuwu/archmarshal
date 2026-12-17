// Turning conversation mode on and off in a chat (talkToggle): on, it takes the microphone and speaks from the next
// answer; off, it lets go of the microphone, and of what it was recording and telling.
import { stopSpeaking, voiceReady } from "../talkSpeech";
import type { TalkCore } from "./core";
import { hold, holderNow } from "./holder";
import { changed, onIn } from "./store";
import type { TalkProps, VoiceLike } from "./types";

export function talkToggle(
  c: TalkCore,
  s: {
    on: boolean;
    active: boolean;
    messages: TalkProps["messages"];
    chatId: string | null;
    voice: VoiceLike;
    setOn: (on: boolean) => void;
    setMuted: (muted: boolean) => void;
    setTextOnly: (on: boolean) => void;
    setNews: (news: string[]) => void;
  },
) {
  const { me, follow, from, seen, setNote } = c;
  const { on, active, messages, chatId, voice, setOn, setMuted, setTextOnly, setNews } = s;
  return (want = !on) => {
    if (want === on) {
      if (want && !active) {
        stopSpeaking();
        hold(me);
      }
      return;
    }
    if (want) {
      follow.current?.pace?.reveal();
      from.current = messages.length;
      follow.current = null;
      seen.current = null;
      setMuted(false);
      setNote("");
      void voiceReady(true).then((ok) => setTextOnly(!ok));
      stopSpeaking();
      hold(me);
    } else {
      if (chatId) {
        onIn.delete(chatId);
        changed();
      }
      if (holderNow() === me) {
        stopSpeaking();
        hold(null, false);
      }
      if (voice.state === "recording" || voice.state === "asking") voice.cancel();
      setNews([]);
    }
    setOn(want);
  };
}
