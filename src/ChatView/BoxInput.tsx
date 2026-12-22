// The message box's text field, with what voice input hears laid over it while it listens.
import { useTranslation } from "react-i18next";
import { loopOpen } from "../loop/loop";
import { longPaste } from "./helpers";
import { useSmoothCaret } from "./smoothCaret";
import type { ChatCtx } from "./useChat";

export function BoxInput({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { voice, text, setText, box, sharp, suggest, code, loop, busy, viaRun, inProject, id, deep, web, talk } = c;
  const { attach, attachPaste, slash, queue, unqueue, send } = c;
  useSmoothCaret(box, text);
  return (
    <>
      {voice.preview && (
        <div
          className={`cp-voice-layer${voice.preview.final ? " final" : ""}`}
          aria-live="polite"
          title={voice.preview.final ? t("voicePreview.finalTip") : t("voicePreview.tip")}
        >
          {text.slice(0, voice.preview.from)}
          <em>
            {text.slice(0, voice.preview.from) && !/\s$/.test(text.slice(0, voice.preview.from)) ? " " : ""}
            {voice.preview.text || (voice.preview.final ? "" : t("voicePreview.listening"))}
          </em>
          {text.slice(voice.preview.to)}
        </div>
      )}
      <textarea
        ref={box}
        rows={1}
        maxLength={20000}
        value={text}
        className={voice.preview ? "cp-ghost" : undefined}
        readOnly={!!voice.preview || sharp.busy}
        placeholder={
          suggest.placeholder
            ? suggest.placeholder
            : code.answering
              ? code.answerHint
              : code.loop
                ? t("box.loopPlaceholder")
                : loopOpen(loop)
                  ? t("box.notePlaceholder")
                  : busy && viaRun.current
                    ? t("box.placeholder")
                    : inProject?.create && !id.current
                      ? t("box.taskPlaceholder")
                      : deep && web && !talk.on
                        ? t("box.researchPlaceholder")
                        : t("box.placeholder")
        }
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files],
            pasted = files.length ? "" : e.clipboardData.getData("text/plain");
          if (files.length) {
            e.preventDefault();
            attach(files);
          } else if (longPaste(pasted)) {
            e.preventDefault();
            attachPaste(pasted);
          }
        }}
        onKeyDown={(e) => {
          if (talk.keys(e) || voice.keys(e)) return;
          if (voice.preview) {
            if (e.key === "Enter") e.preventDefault();
            return;
          }
          if (slash.keys(e) || code.keys(e) || sharp.keys(e) || suggest.keys(e)) return;
          if (e.key === "ArrowUp" && !text && queue.length) {
            e.preventDefault();
            unqueue(queue[queue.length - 1]);
            return;
          }
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
    </>
  );
}
