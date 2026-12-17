// The head of the question box: what it's about (a function, a selection, lines), "Continue in a chat", close.
import { Trans, useTranslation } from "react-i18next";
import { MessageCircleQuestion, SquarePen, X } from "lucide-react";
import type { AskModel } from "./model";

export function AskHead({ m, answered }: { m: AskModel; answered: boolean }) {
  const { t } = useTranslation("codeTools");
  const lines = m.lines();
  const one = !!lines && lines.from === lines.to,
    at = { line: lines?.from, from: lines?.from, to: lines?.to };
  const parts = { b: <b />, span: <span /> };
  const head = !lines ? (
    <Trans t={t} i18nKey="ask.head.none" components={parts} />
  ) : m.kind === "function" ? (
    m.name ? (
      <Trans t={t} i18nKey="ask.head.function" values={{ ...at, name: m.name }} components={parts} />
    ) : (
      <Trans t={t} i18nKey="ask.head.functionUnnamed" values={at} components={parts} />
    )
  ) : m.kind === "selection" ? (
    one ? (
      <Trans t={t} i18nKey="ask.head.selectionLine" values={at} components={parts} />
    ) : (
      <Trans t={t} i18nKey="ask.head.selectionLines" values={at} components={parts} />
    )
  ) : one ? (
    <Trans t={t} i18nKey="ask.head.line" values={at} components={parts} />
  ) : (
    <Trans t={t} i18nKey="ask.head.lines" values={at} components={parts} />
  );
  return (
    <div className="cs-ask-head">
      <MessageCircleQuestion />
      <span className="cs-ask-what" title={t("ask.headTip")}>
        {head}
      </span>
      <button
        type="button"
        className="btn small cs-ask-cont"
        disabled={!answered || m.continuing}
        title={answered ? t("ask.continueTip") : t("ask.askFirst")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void m.toChat()}
      >
        <SquarePen />
        <span>{m.continuing ? t("ask.continuing") : t("ask.continue")}</span>
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("common:actions.closeEscTip")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => m.close(true)}
      >
        <X />
      </button>
    </div>
  );
}
