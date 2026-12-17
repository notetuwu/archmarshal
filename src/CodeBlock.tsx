// Code in an answer: a strip with the language and Copy, then the code, coloured, with line numbers, scrolling sideways.
// (Which fenced block is shown this way and which becomes an artifact is decided in Artifact.tsx.)
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The highlighter (highlight.ts), fetched from the page's own files when the first code block shows; until it's
 *  there, and if it can't be had, code is shown uncoloured. */
let lowlight: typeof import("./highlight").lowlight | null = null;
let loading: Promise<unknown> | null = null;
const load = () =>
  (loading ||= import("./highlight").then(
    (m) => {
      lowlight = m.lowlight;
    },
    () => {
      loading = null;
    },
  ));

/** What Markdown and the highlighter hand over: elements with class names, and text. */
export interface Node {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: unknown };
  children?: Node[];
  data?: { meta?: unknown };
  position?: { start?: { offset?: number }; end?: { offset?: number } };
}
export const textOf = (n: Node): string =>
  n.type === "text" ? n.value || "" : (n.children || []).map(textOf).join("");
const draw = (nodes: Node[]): ReactNode =>
  nodes.map((n, i) => {
    if (n.type === "text") return n.value;
    if (n.type !== "element") return null;
    const cls = n.properties?.className;
    return (
      <span key={i} className={Array.isArray(cls) ? cls.join(" ") : undefined}>
        {draw(n.children || [])}
      </span>
    );
  });

/** Copy, turning to a tick for a moment once it's copied. */
export function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const done = () => {
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };
  /** Where the clipboard can't be written directly (the page isn't allowed, or isn't in front): the old way, through
   *  a selection. The tick shows only if the text really was copied. */
  const byHand = () => {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    const at = document.querySelector("dialog[open]") || document.body;
    at.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      /* not copied */
    }
    area.remove();
    if (ok) done();
  };
  const copy = () => {
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, byHand);
    else byHand();
  };
  return [copied, copy] as const;
}

/** How many lines a text has. */
export const linesOf = (text: string) => (text ? text.split("\n").length : 0);
/** Code with fewer lines than this (a single command) shows no line numbers. */
const NUMBERED_FROM = 3;

/** Lines to point out for a moment (what an edit changed): each as its first line (from 0) and how many; `n` tells
 *  one pointing-out from the next, so the same lines can be shown again. */
export interface CodeMarks {
  list: [from: number, lines: number][];
  n: number;
}
/** The height of a line of code, in the code's own font size (as the stylesheet sets it for pre.code-lines). */
export const LINE = 1.55;

/** The code itself: coloured when the highlighter knows the language, with the line numbers in a gutter at the left.
 *  The numbers are drawn by the stylesheet from `data-nums`, so they are never part of what is selected or copied.
 *  It's drawn again with every piece of an answer that arrives, so it takes whatever is there: a fence still open,
 *  a language name half written or one the highlighter doesn't know (shown uncoloured). */
export function CodeLines({ lang, text, marks }: { lang: string; text: string; marks?: CodeMarks | null }) {
  const [ready, setReady] = useState(!!lowlight);
  useEffect(() => {
    let here = true;
    if (!ready)
      load().then(() => {
        if (here && lowlight) setReady(true);
      });
    return () => {
      here = false;
    };
  }, [ready]);
  const coloured = useMemo(() => {
    if (!ready || !lowlight || !lang || text.length > 60_000 || !lowlight.registered(lang)) return null;
    try {
      return draw(lowlight.highlight(lang, text).children as Node[]);
    } catch {
      return null;
    }
  }, [ready, lang, text]);
  const count = linesOf(text);
  const nums = useMemo(
    () => (count >= NUMBERED_FROM ? Array.from({ length: count }, (_, i) => i + 1).join("\n") : ""),
    [count],
  );
  return (
    <pre className="code-lines">
      {marks?.list.map(([from, lines], i) => (
        <span
          key={`${marks.n}.${i}`}
          className="code-mark"
          aria-hidden="true"
          style={{ top: `calc(10px + ${from * LINE}em)`, height: `${Math.max(1, lines) * LINE}em` }}
        />
      ))}
      {nums && <span className="code-nums" aria-hidden="true" data-nums={nums} />}
      <code>{coloured ?? text}</code>
    </pre>
  );
}

/** A code block inside the answer. */
export function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const { t } = useTranslation("chat");
  const [copied, copy] = useCopy(text);
  return (
    <div className="codeblock">
      <div className="codeblock-head">
        <span>{lang || t("art.text")}</span>
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : t("art.copyTip")}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      <CodeLines lang={lang} text={text} />
    </div>
  );
}
