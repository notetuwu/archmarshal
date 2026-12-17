// The question box, drawn by React in its widget: the head, the log of questions and answers, the grip for the
// log's height, a note when nothing can be asked as it stands, and the field.
import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { answerOf } from "./helpers";
import type { AskModel } from "./model";
import { useAskBox } from "./useAskBox";
import { AskHead } from "./AskHead";
import { AskLog } from "./AskLog";
import { AskForm } from "./AskForm";

export function AskBox({ m, dom }: { m: AskModel; dom: HTMLElement }) {
  const { t } = useTranslation("codeTools");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.sub(redraw), [m]);
  const box = useRef<HTMLDivElement>(null),
    field = useRef<HTMLTextAreaElement>(null),
    log = useRef<HTMLDivElement>(null);
  const { models, unread, stick, drag } = useAskBox(m, dom, box, field, log);

  const list = models?.models || [];
  const picked = list.find((x) => x.id === m.modelId),
    modelName = picked?.name || m.modelId.slice(m.modelId.indexOf("::") + 2);
  // What to do instead, when nothing can be asked as it stands.
  const hint = m.locked
    ? null
    : unread
      ? t("ask.modelsError", { error: unread })
      : models && !list.length
        ? t("ask.noModels")
        : !m.modelId
          ? t("ask.pickModel")
          : models && !picked && m.turns.at(-1)?.state !== "error"
            ? t("ask.modelDown", { model: modelName })
            : "";
  const readOnly = m.view.state.readOnly;
  const answered = m.turns.some((x) => answerOf(x.a).trim() && x.state !== "error" && !x.ctrl);
  return (
    <div
      ref={box}
      className="cs-ask-in"
      tabIndex={-1}
      style={{ ["--cs-ask-h" as string]: `${m.height}px` }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          m.close(true);
        }
      }}
      onMouseDown={(e) => {
        if (e.target === box.current) e.preventDefault();
      }}
      onContextMenu={(e) => e.stopPropagation() /* (the browser's own menu, to copy from an answer) */}
    >
      <AskHead m={m} answered={answered} />
      {(m.turns.length > 0 || m.locked) && <AskLog m={m} log={log} stick={stick} readOnly={readOnly} />}
      {m.turns.length > 0 && <div className="cs-ask-grip" title={t("git.resizeTip")} onPointerDown={drag} />}
      {(hint || m.note) && (
        <div className={`cs-ask-note${m.note || (hint && models) ? " warn" : ""}`}>
          {(m.note || hint) && <TriangleAlert />}
          <span>{m.note || hint}</span>
        </div>
      )}
      <AskForm m={m} field={field} models={models} redraw={redraw} />
    </div>
  );
}
