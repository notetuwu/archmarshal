// A part of an answer that isn't a step: its text (Markdown, with its code blocks as artifacts when big, and a
// report's citations as links), or the note that older messages were summarized.
import { memo, useMemo, useRef } from "react";
import Markdown from "react-markdown";
import { useTranslation } from "react-i18next";
import remarkGfm from "remark-gfm";
import { Shrink } from "lucide-react";
import type { Part, WebSource } from "../../shared/types";
import { Artifacts, Fence } from "../artifacts";
import type { Arts } from "./types";
import { newestWords, useWords } from "./words";

/** Links in an answer open in a new tab (the chat stays where it is); a fenced code block gets its strip, colours and
 *  line numbers, or, when it's big, becomes an artifact. */
const MD = {
  a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />,
  pre: Fence as any,
};
/** A report's citations ("[3]", "[1, 4]") as links to the sources they number. */
function cite(text: string, sources: WebSource[]) {
  const by = new Map(sources.map((s) => [s.n, s.url.replace(/[<>\s]/g, encodeURIComponent)]));
  return text.replace(/\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\](?!\()/g, (all, list: string) => {
    const ns = list.split(/\s*[,;]\s*/).map(Number);
    return ns.every((n) => by.has(n)) ? ns.map((n) => `[[${n}]](<${by.get(n)}>)`).join("") : all;
  });
}

/** (Made once: a new list each time would be a new set of plugins to the reader.) */
const PLUGINS = [remarkGfm],
  WORDS = [newestWords],
  NONE: [] = [];

/** The Markdown read and drawn, again only when the text changed (not when the artifacts' host did: its code blocks
 *  take that from the context). */
const Text = memo(function Text({ text, words }: { text: string; words: boolean }) {
  return (
    <Markdown remarkPlugins={PLUGINS} rehypePlugins={words ? WORDS : NONE} components={MD}>
      {text}
    </Markdown>
  );
});

/** The text of an answer. Its code blocks are told where they are (which part, its text, whether it's still being
 *  written), so the big ones can be artifacts. */
function TextPart({ text, at, live, arts }: { text: string; at: string; live: boolean; arts: Arts }) {
  const host = useMemo(() => (arts ? { ...arts, part: at, source: text, live } : null), [arts, at, text, live]);
  const el = useRef<HTMLDivElement>(null);
  const words = useWords(live, el, text);
  return (
    <div className="md" ref={el}>
      <Artifacts.Provider value={host}>
        <Text text={text} words={words} />
      </Artifacts.Provider>
    </div>
  );
}

/** A part of an answer that isn't a step (Trail.tsx has those): its text, or the note that older messages were
 *  summarized. */
export function PartView({
  p,
  at,
  open,
  arts,
  sources,
}: {
  p: Part;
  at: string;
  open: boolean;
  arts: Arts;
  sources?: WebSource[];
}) {
  const { t } = useTranslation("chat");
  if (p.type === "text")
    return <TextPart text={sources?.length ? cite(p.text, sources) : p.text} at={at} live={open} arts={arts} />;
  if (p.type === "summary")
    return (
      <details className="thinking summary">
        <summary>
          <Shrink /> {t("answer.summary")}
        </summary>
        <pre>{p.text.trim()}</pre>
      </details>
    );
  return null;
}
