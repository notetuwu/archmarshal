// Reading answers aloud in a chat (speak.ts does the speaking): the button under an answer, and, when "Read answers
// aloud by themselves" is on (Settings → Voice), the answer being written read as its sentences come.
import { useEffect, useRef, useState } from "react";
import { Square, TriangleAlert, Volume2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChatMessage } from "../../shared/types";
import { followAnswer, onSpeechError, readAnswer, stopSpeaking, useReading, useSpeech } from "./speak";

/** An answer's own words (its text parts, as Markdown), without its steps and cards. */
export const answerText = (m: ChatMessage) =>
  (m.parts || []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n");

/** "Read aloud" in an answer's action row; "Stop" while it reads that answer. Only there once the voices are downloaded. */
export function ReadAloudButton({ readKey, markdown }: { readKey: string; markdown: string }) {
  const { t } = useTranslation("voice");
  const s = useSpeech(),
    on = useReading(readKey);
  // (What went wrong while it read this answer: said beside the button until it's pressed again.)
  const [error, setError] = useState("");
  const mine = useRef(on);
  mine.current = on;
  useEffect(
    () =>
      onSpeechError((e) => {
        if (mine.current) setError(e);
      }),
    [],
  );
  if (!s?.ready || (!markdown.trim() && !on)) return null;
  return (
    <>
      <button
        type="button"
        className={`icon-btn${on ? " reading" : ""}`}
        aria-pressed={on}
        onClick={() => {
          setError("");
          if (on) stopSpeaking();
          else readAnswer(readKey, markdown);
        }}
        title={on ? t("readAloud.stopTip") : t("readAloud.tip")}
      >
        {on ? <Square /> : <Volume2 />}
      </button>
      {error && (
        <span className="msg-error" title={error}>
          <TriangleAlert /> {t("readAloud.error", { error })}
        </span>
      )}
    </>
  );
}

/** Whether an answer has Read aloud under it: the voices are here and it has words (or it's being read now). */
export function useReadAloudShown(readKey: string, m: ChatMessage & { live?: boolean }): boolean {
  const s = useSpeech(),
    on = useReading(readKey);
  return on || (!!s?.ready && !m.live && !!answerText(m).trim());
}

/** With "by themselves" on: the chat's answer that's being written is read as it comes, sentence by sentence. Only an
 *  answer that's written while the chat is on screen; one left behind (another chat in front) is let be. */
export function useReadAlong(messages: (ChatMessage & { live?: boolean })[], chatKey: string, hidden: boolean) {
  const s = useSpeech(),
    at = messages.length - 1,
    last = messages[at];
  const following = useRef<string | null>(null);
  const key = `${chatKey}:${at}`;
  useEffect(() => {
    if (!s?.ready || !s.auto || hidden || !last || last.role === "user") return;
    if (last.live) following.current = key;
    else if (following.current !== key) return;
    followAnswer(key, answerText(last), !last.live);
    if (!last.live) following.current = null;
  }, [s?.ready, s?.auto, hidden, last, key]);
}
