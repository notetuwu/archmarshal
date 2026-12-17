// Colours one line of code for a change's card, with the highlighter of code blocks, fetched when first needed.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { type Node } from "../../CodeBlock";

/** The highlighter of code blocks (highlight.ts), for the lines of a change: fetched when the first change is shown. */
let lowlight: typeof import("../../highlight").lowlight | null = null;
let loading: Promise<unknown> | null = null;
const load = () =>
  (loading ||= import("../../highlight").then(
    (m) => {
      lowlight = m.lowlight;
    },
    () => {
      loading = null;
    },
  ));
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
/** Colours one line of code. (A line by itself: something that spans lines, a long comment, is coloured as code.) */
export function useColours(lang: string) {
  const [ready, setReady] = useState(!!lowlight);
  useEffect(() => {
    let here = true;
    if (!ready && lang)
      load().then(() => {
        if (here && lowlight) setReady(true);
      });
    return () => {
      here = false;
    };
  }, [ready, lang]);
  return useCallback(
    (line: string): ReactNode => {
      if (!ready || !lowlight || !lang || line.length > 2000 || !lowlight.registered(lang)) return line;
      try {
        return draw(lowlight.highlight(lang, line).children as Node[]);
      } catch {
        return line;
      }
    },
    [ready, lang],
  );
}
