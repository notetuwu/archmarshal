// What the island shows of a conversation while it holds the microphone (ChatIsland.tsx), its buttons, and the end of
// a conversation whose chat's view went and didn't come back.
import { useEffect, useRef } from "react";
import i18n from "i18next";
import { stopSpeaking } from "../talkSpeech";
import { holderNow, views } from "./holder";
import { acts, changed, island, onIn } from "./store";
import type { Conversation } from "./types";

export function usePublish(
  me: symbol,
  pub: Conversation | null,
  {
    on,
    chatId,
    talkerName,
    stopAll,
    setMuted,
    end,
  }: {
    on: boolean;
    chatId: string | null;
    talkerName: string;
    stopAll: () => void;
    setMuted: (f: (m: boolean) => boolean) => void;
    end: () => void;
  },
) {
  const pubKey = JSON.stringify(pub);
  const actsNow = useRef({ stopAll, setMuted, end });
  actsNow.current = { stopAll, setMuted, end };
  useEffect(() => {
    if (pub) {
      island.shown = pub;
      island.shownBy = me;
      island.ended = null;
      acts.stop = () => actsNow.current.stopAll();
      acts.mute = () => actsNow.current.setMuted((m) => !m);
      acts.end = () => actsNow.current.end();
      changed();
      tellOverlay(pub);
    } else if (island.shownBy === me) {
      island.shown = null;
      island.shownBy = null;
      changed();
      tellOverlay(null);
    }
  }, [pubKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Its chat's view goes (a new chat or another chat took its place and it couldn't be kept, its tab was closed, it was
  // deleted): unless the chat is shown again in a moment (moved into a project's tile), the conversation ends, said in
  // the island.
  const was = useRef({ on, chatId, talker: talkerName });
  was.current = { on, chatId, talker: talkerName };
  useEffect(
    () => () => {
      if (island.shownBy === me) {
        island.shown = null;
        island.shownBy = null;
        changed();
        tellOverlay(null);
      }
      const w = was.current;
      if (!w.on) return;
      window.setTimeout(() => {
        if (w.chatId && [...views.values()].includes(w.chatId)) return;
        if (w.chatId) onIn.delete(w.chatId);
        if (!holderNow()) stopSpeaking();
        island.ended = { text: i18n.t("voice:talk.ended"), at: Date.now() };
        changed();
      }, 2000);
    },
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps
}

// (The page goes, reloaded or closed, in the middle of a conversation: it's over, and nothing of it is drawn any more.)
if (typeof window !== "undefined")
  window.addEventListener("pagehide", () => {
    if (island.shown)
      navigator.sendBeacon("/api/overlay/talk", new Blob(['{"off":true}'], { type: "application/json" }));
  });

/** The island over the screen (server/src/uia/overlay) shows the conversation too while Archmarshal isn't in front. */
function tellOverlay(c: Conversation | null) {
  const body = c
    ? { chatId: c.chatId, kind: c.kind, words: c.words, muted: c.muted, always: c.always, replying: c.replying }
    : { off: true };
  void fetch("/api/overlay/talk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {});
}
