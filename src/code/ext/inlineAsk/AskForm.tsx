// The question box's field: what's typed (Enter sends, Shift+Enter a new line), the model to ask, send or stop.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp, Square } from "lucide-react";
import type { ModelList } from "../../../../shared/types";
import { run } from "../../../commands";
import { ModelMenu } from "../../../ModelMenu";
import { setAskModelId } from "../inlineAsk-store";
import type { AskModel } from "./model";

export function AskForm({
  m,
  field,
  models,
  redraw,
}: {
  m: AskModel;
  field: RefObject<HTMLTextAreaElement | null>;
  models: ModelList | null;
  redraw: () => void;
}) {
  const { t } = useTranslation("codeTools");
  const busy = m.busy;
  const send = () => {
    void m.send(m.draft);
  };
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!busy) send();
    }
  };
  return (
    <form
      className="cp-box"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) m.stop();
        else send();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          field.current?.focus();
        }
      }}
    >
      <textarea
        ref={field}
        rows={1}
        value={m.draft}
        disabled={!!m.locked}
        aria-label={t("ask.questionAria")}
        placeholder={
          m.locked ? t("ask.lockedPlaceholder") : m.turns.length ? t("ask.followUpPlaceholder") : t("ask.placeholder")
        }
        onChange={(e) => {
          m.draft = e.target.value;
          redraw();
        }}
        onKeyDown={keys}
      />
      <div className="cp-tools">
        <ModelMenu
          models={models || { models: [], sources: [] }}
          value={m.modelId}
          onOpenSettings={() => run("settings.open")}
          onChange={(id) => {
            m.modelId = id;
            setAskModelId(id);
            m.note = "";
            redraw();
            field.current?.focus();
          }}
        />
        <span className="cp-tools-fill" />
        <button
          type={busy ? "button" : "submit"}
          className={`rc-send${busy ? " stop" : ""}`}
          disabled={!busy && (!m.draft.trim() || !m.modelId || !!m.locked || m.continuing)}
          title={busy ? t("common:actions.stop") : t("ask.sendTip")}
          onClick={busy ? () => m.stop() : undefined}
        >
          {busy ? <Square /> : <ArrowUp />}
        </button>
      </div>
    </form>
  );
}
