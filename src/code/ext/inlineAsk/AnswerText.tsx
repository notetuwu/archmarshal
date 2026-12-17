// An answer in the question box: Markdown as the chat draws it; its code blocks with the language, Copy and the
// editor's colours.
import type { ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import { CodeLines, textOf, useCopy, type Node } from "../../../CodeBlock";

/** An answer: Markdown as the chat draws it; its code blocks with the language, Copy and the editor's colours. */
const MD = {
  a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />,
  pre: Fence as any,
};
export function AnswerText({ text }: { text: string }) {
  return (
    <div className="md">
      <Markdown remarkPlugins={[remarkGfm]} components={MD}>
        {text}
      </Markdown>
    </div>
  );
}
function Fence({ node, children }: { node?: Node; children?: ReactNode }) {
  const code = node?.children?.find((c) => c.type === "element" && c.tagName === "code");
  if (!code) return <pre>{children}</pre>;
  const cls = code.properties?.className,
    lang = (Array.isArray(cls) ? cls.map(String).find((c) => c.startsWith("language-")) : "")?.slice(9) || "";
  return <Block lang={lang} text={textOf(code).replace(/\n$/, "")} />;
}
function Block({ lang, text }: { lang: string; text: string }) {
  const { t } = useTranslation("codeTools");
  const [copied, copy] = useCopy(text);
  return (
    <div className="codeblock">
      <div className="codeblock-head">
        <span>{lang || "text"}</span>
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : t("ask.copyCode")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      <CodeLines lang={lang} text={text} />
    </div>
  );
}
