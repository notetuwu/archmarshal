// The one button at the end of the message box: while it works and there's nothing to send, it stops; as soon as
// something is written (or an answer picked), it sends that.
import { useTranslation } from "react-i18next";
import { ArrowUp, LoaderCircle, Square } from "lucide-react";
import type { ChatCtx } from "./useChat";

export function SendButton({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { code, busy, text, attached, viaRun, stopTurn, starting, refs, model, sharp, dictating } = c;
  return code.answering && code.canAnswer ? (
    <button type="submit" className="rc-send" title={t("send.answerTip")}>
      <ArrowUp />
    </button>
  ) : busy && (!(text.trim() || attached.length || dictating) || !viaRun.current || code.answering) ? (
    <button
      type="button"
      className="rc-send stop"
      title={code.on ? t("send.stopCodeTip") : t("send.stopTip")}
      onClick={stopTurn}
    >
      <Square />
    </button>
  ) : busy ? (
    <button type="submit" className="rc-send" title={t("send.queueTip")}>
      <ArrowUp />
    </button>
  ) : starting ? (
    <button type="button" className="rc-send" disabled title={t("send.starting")}>
      <LoaderCircle className="spin" />
    </button>
  ) : (
    <button
      type="submit"
      className="rc-send"
      title={code.on && code.why ? code.why : code.loop ? t("send.startTip") : t("send.tip")}
      disabled={
        (!text.trim() && !attached.length && !refs.pinned && !dictating) ||
        (code.loop && !text.trim() && !dictating) ||
        !model ||
        !code.ready ||
        sharp.busy
      }
    >
      <ArrowUp />
    </button>
  );
}
