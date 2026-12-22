// An answer's words coming in as it's written (Settings → Theme → Motion): the newest paragraphs' words each stand in a
// span that fades or rises in (chat-words.css). Words that came together follow each other a moment apart. Once the
// answer is whole its text is plain again.
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** The newest blocks whose words are wrapped; a longer one than this is left as it is. */
const BLOCKS = 2,
  LONGEST = 6000;

interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

const lengthOf = (n: Node): number => (n.value?.length || 0) + (n.children || []).reduce((s, c) => s + lengthOf(c), 0);

function wrap(n: Node) {
  // (Code keeps its own drawing, and a table's or list's own white space isn't words.)
  if (!n.children || n.tagName === "pre" || n.tagName === "code") return;
  n.children = n.children.flatMap((c) => {
    if (c.type !== "text") {
      wrap(c);
      return [c];
    }
    if (!c.value?.trim()) return [c];
    return c.value
      .split(/(\s+)/)
      .filter(Boolean)
      .map((w) =>
        /^\s/.test(w)
          ? { type: "text", value: w }
          : {
              type: "element",
              tagName: "span",
              properties: { className: ["word"] },
              children: [{ type: "text", value: w }],
            },
      );
  });
}

/** The plugin that wraps the newest words, for react-markdown. */
export function newestWords() {
  return (tree: Node) => {
    const blocks = (tree.children || []).filter((c) => c.type === "element").slice(-BLOCKS);
    for (const b of blocks) if (lengthOf(b) <= LONGEST) wrap(b);
  };
}

const wanted = () => ["fade", "rise"].includes(document.documentElement.dataset.words || "");

/** Whether this text's words come in one by one now: while it's written, and until the last ones are in. */
export function useWords(live: boolean, el: RefObject<HTMLElement | null>, text: string) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (live) return setLate(true);
    const t = setTimeout(() => setLate(false), 700);
    return () => clearTimeout(t);
  }, [live]);
  const on = (live || late) && wanted();
  useLayoutEffect(() => {
    if (!on) return;
    const fresh = [...(el.current?.querySelectorAll<HTMLElement>(".word:not([data-in])") || [])];
    // (Many at once are an answer that was under way already, as its chat is opened: they're just there.)
    const many = fresh.length > 80;
    fresh.forEach((w, i) => {
      w.dataset.in = "";
      if (many) w.style.animation = "none";
      else w.style.animationDelay = `${Math.min(i * 28, 420)}ms`;
    });
  }, [on, text, el]);
  return on;
}
