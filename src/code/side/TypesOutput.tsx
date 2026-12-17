// The Types tab's result: the type written out, with its language, a copy button and one that puts it in at the
// cursor. Dimmed (stale) while a mistake is being typed over.
import { Check, Copy, TextCursorInput } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CodeLines, useCopy } from "../../CodeBlock";
import type { Result } from "./types-convert";

export function TypesOutput({
  out,
  stale,
  langName,
  canInsert,
  insertTip,
  insert,
}: {
  out: Extract<Result, { ok: true }>;
  stale: boolean;
  langName: string;
  canInsert: boolean;
  insertTip: string;
  insert: () => void;
}) {
  const { t } = useTranslation("codeTools");
  const code = out.code;
  const [copied, copy] = useCopy(code);
  return (
    <div className={`codeblock ty-out${stale ? " stale" : ""}`} title={stale ? t("types.staleTip") : undefined}>
      <div className="codeblock-head">
        <span>{out.types > 1 ? t("types.langCount", { lang: langName, count: out.types }) : langName}</span>
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : t("types.copy")}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button type="button" className="icon-btn" disabled={!canInsert} onClick={insert} title={insertTip}>
          <TextCursorInput />
        </button>
      </div>
      <CodeLines lang={out.hl} text={code.replace(/\n$/, "")} />
    </div>
  );
}
