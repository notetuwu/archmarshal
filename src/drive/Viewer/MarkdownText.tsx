// A Markdown file in Drive's viewer, drawn as the chat draws it; its links open in a new tab.
import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// (Built once, not on every render.)
const PLUGINS = [remarkGfm];
const PARTS: Components = {
  a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer" />,
  // (A picture in it is a link, never fetched by itself: the file may be someone else's, uploaded to a shared
  // folder, and its pictures would tell them that and where it was opened.)
  img: ({ src, alt }) =>
    /^https?:\/\//i.test(String(src || "")) ? (
      <a href={String(src)} target="_blank" rel="noreferrer">
        {alt || String(src)}
      </a>
    ) : (
      <>{alt}</>
    ),
};

/** Memoised: the text is parsed again only when it changed, not each time the viewer or the list draws again. */
export const MarkdownText = memo(function MarkdownText({ text }: { text: string }) {
  return (
    <div className="dv-read md">
      <Markdown remarkPlugins={PLUGINS} components={PARTS}>
        {text}
      </Markdown>
    </div>
  );
});
