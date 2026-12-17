// An answer to a question a loop kept, sent to the builder for its next round.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, LoaderCircle } from "lucide-react";
import { loopSay } from "../actions";

/** A question it kept, answered in a line: the answer goes to the builder with its next round. */
export function Reply({ chatId, about, onError }: { chatId: string; about: string; onError: (e: unknown) => void }) {
  const { t } = useTranslation("projects");
  const [text, setText] = useState(""),
    [state, setState] = useState<"" | "busy" | "told">("");
  const send = () => {
    const said = text.trim();
    if (!said || state === "busy") return;
    setState("busy");
    loopSay(chatId, `About your question “${about}”: ${said}`).then(
      () => {
        setText("");
        setState("told");
      },
      (e) => {
        setState("");
        onError(e);
      },
    );
  };
  if (state === "told")
    return (
      <small className="loop-told">
        <Check /> {t("loopPanel.reply.sent")}{" "}
        <button type="button" className="link-btn" onClick={() => setState("")}>
          {t("loopPanel.reply.addMore")}
        </button>
      </small>
    );
  return (
    <span className="loop-reply">
      <input
        value={text}
        maxLength={2000}
        placeholder={t("loopPanel.reply.placeholder")}
        aria-label={t("loopPanel.reply.aria", { question: about })}
        disabled={state === "busy"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <button
        type="button"
        className="btn small"
        disabled={!text.trim() || state === "busy"}
        title={t("loopPanel.reply.sendTip")}
        onClick={send}
      >
        {state === "busy" ? <LoaderCircle className="spin" /> : t("loopPanel.reply.send")}
      </button>
    </span>
  );
}
