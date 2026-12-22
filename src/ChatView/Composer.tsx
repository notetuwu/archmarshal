// The message box (.cp-box): a question that waits, what's attached, what the chat is about, code mode's
// row, the text field, the tools and Send. The same box in a new chat, in the conversation and beside something else.
import { Trans, useTranslation } from "react-i18next";
import { Telescope, X } from "lucide-react";
import { AppIcon } from "../icons";
import { LoopCant, LoopStartRow } from "../loop/LoopStart";
import { StrataStart } from "../StrataStart";
import { TextReader } from "../TextReader";
import { UsageBanner } from "../UsageBanner";
import { MOST_TYPED } from "./helpers";
import type { ChatCtx } from "./useChat";
import { AttachRow } from "./AttachRow";
import { BoxInput } from "./BoxInput";
import { ComposerTools } from "./ComposerTools";

export function Composer({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { formEl, over, submit, box, refs, setOver, attach, slash, cant, code, setCant, model, answered } = c;
  const { attached, fileNote, sharp, focus, apps, setFocus, deep, web, talk, models, loopOpt, setLoopOpt } = c;
  const { read, text, setReading, unattach, reading, setDeep } = c;
  return (
    <form
      ref={formEl}
      className={`cp-box${over ? " over" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) box.current?.focus();
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files") || refs.canDrop(e)) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!refs.drop(e)) attach(e.dataTransfer.files);
      }}
    >
      {slash.menu}
      {/* A question that waits for an answer: the box grows upwards to hold it. */}
      {code.ask.dock}
      {cant !== null && code.loop && <LoopCant why={cant} onClose={() => setCant(null)} />}
      <UsageBanner model={model} after={answered} />
      <StrataStart model={model} />
      {(attached.length > 0 || fileNote || sharp.note || (refs.any && !code.row)) && <AttachRow c={c} />}
      {focus && (
        <span className="cp-focus" title={t("focus.tip", { item: focus.label })}>
          <AppIcon name={apps.find((a) => a.id === focus.app)?.icon} />{" "}
          <Trans t={t} i18nKey="focus.label" values={{ item: focus.label }} components={{ b: <b /> }} />
          <button type="button" title={t("common:actions.remove")} onClick={() => setFocus(null)}>
            <X />
          </button>
        </span>
      )}
      {code.row}
      {deep && web && !talk.on && (
        <span className="cp-focus cp-research" title={t("deep.onTip")}>
          <Telescope /> <b>{t("deep.label")}</b> <span className="muted">{t("deep.next")}</span>
          <button type="button" title={t("common:actions.remove")} onClick={() => setDeep(false)}>
            <X />
          </button>
        </span>
      )}
      <BoxInput c={c} />
      {code.loop && <LoopStartRow models={models} model={model} opts={loopOpt} onOpts={setLoopOpt} />}
      <ComposerTools c={c} />
      {read && "text" in read && (
        <TextReader
          title={read.name}
          text={read.text}
          onClose={() => setReading(null)}
          actions={
            text.length + read.text.length + 1 <= MOST_TYPED && (
              <button type="button" className="btn small" onClick={() => unattach(reading!)}>
                {t("attach.insert")}
              </button>
            )
          }
        />
      )}
    </form>
  );
}
