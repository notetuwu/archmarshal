// The question box's log: why nothing can be asked (a file kept from the model), then each question and its answer
// (Markdown, as the chat draws it), with what's up with it and, for an answer with one block of code, putting it in.
import { Fragment, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { BetweenHorizontalStart, Lock, Replace, TriangleAlert } from "lucide-react";
import { answerOf, blocksOf } from "./helpers";
import type { AskModel } from "./model";
import { AnswerText } from "./AnswerText";

export function AskLog({
  m,
  log,
  stick,
  readOnly,
}: {
  m: AskModel;
  log: RefObject<HTMLDivElement | null>;
  stick: RefObject<boolean>;
  readOnly: boolean;
}) {
  const { t } = useTranslation("codeTools");
  return (
    <div
      className="cs-ask-log"
      ref={log}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 12;
      }}
    >
      {m.locked && (
        <div className="cs-ask-locked">
          <Lock />
          <span>{m.locked}</span>
        </div>
      )}
      {m.turns.map((turn, i) => {
        const text = answerOf(turn.a),
          blocks = turn.state === "done" ? blocksOf(text) : [];
        return (
          <Fragment key={i}>
            <div className="rc-msg me">{turn.q}</div>
            <div className="rc-msg ai">
              {text && <AnswerText text={text} />}
              {!text && (turn.state === "asking" || turn.state === "thinking") && (
                <div className="muted dots">{turn.state === "thinking" ? t("ask.thinking") : t("ask.asking")}</div>
              )}
              {turn.state === "error" && (
                <div className="msg-error">
                  <TriangleAlert />
                  <span>{turn.error || t("ask.noAnswer")}</span>
                </div>
              )}
              {turn.state === "stopped" && (
                <div className="cs-ask-quiet">
                  {turn.error
                    ? t("ask.stoppedError", { error: turn.error })
                    : text
                      ? t("ask.stopped")
                      : t("ask.stoppedEarly")}
                </div>
              )}
              {blocks.length === 1 && !readOnly && (
                <div className="cs-ask-acts">
                  <button
                    type="button"
                    className="btn small"
                    title={t("ask.undoTip")}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => m.put(blocks[0].text, false)}
                  >
                    <Replace />{" "}
                    {m.kind === "selection"
                      ? t("ask.replaceSelection")
                      : m.kind === "function"
                        ? t("ask.replaceFunction")
                        : t("ask.replaceLine")}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    title={t("ask.undoTip")}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => m.put(blocks[0].text, true)}
                  >
                    <BetweenHorizontalStart /> {t("ask.insertBelow")}
                  </button>
                </div>
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
