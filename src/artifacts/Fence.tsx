// In the answer: in place of Markdown's `pre`, a fenced block stays a code block, or becomes an artifact's card or
// an edit's card.
import { useContext, type ReactNode } from "react";
import { CodeBlock, linesOf, textOf, type Node } from "../CodeBlock";
import { ARTIFACT_LINES, Artifacts, fileKey, type ArtifactHost } from "./host";
import { edited, FENCE_END, fileId, isPage, isSvg, named } from "./names";
import { ArtifactCard } from "./ArtifactCard";
import { EditCard } from "./EditCard";

/** What a fenced block is: its language, its code, the file name the model gave it (or the file it edits), and
 *  where it is in the text. */
function fenceOf(node: Node | undefined, host: ArtifactHost | null) {
  const code = node?.children?.find((c) => c.tagName === "code");
  if (!code) return null;
  const cls = code.properties?.className;
  const word =
    (Array.isArray(cls) ? cls : [])
      .map(String)
      .find((c) => c.startsWith("language-"))
      ?.slice(9) || "";
  const meta = typeof code.data?.meta === "string" ? code.data.meta.trim() : "";
  const start = node?.position?.start?.offset,
    end = node?.position?.end?.offset;
  const edit = edited(word, meta);
  const { lang, file } = edit
    ? { lang: "edit", file: "" }
    : named(word, meta, () => (host && start != null ? host.source.slice(0, start) : ""));
  const text = textOf(code).replace(/\n$/, "");
  let writing = false;
  if (host && start != null && end != null) {
    // Still being written: the answer is, nothing comes after the block yet, and its fence isn't closed.
    const own = host.source.slice(start, end).split("\n");
    writing = host.live && !host.source.slice(end).trim() && !(own.length > 1 && FENCE_END.test(own[own.length - 1]));
  }
  return { lang, text, file, edit, writing, key: host && start != null ? `${host.part}:${start}` : "" };
}

/** In place of Markdown's `pre`. A block is a card when it has many lines, when it is a page or a picture with a
 *  file name, and when it is one of several files of its answer (a website's short stylesheet is a card like its
 *  pages). An edit block is always a card. */
export function Fence({ node, children }: { node?: Node; children?: ReactNode }) {
  const host = useContext(Artifacts);
  const f = fenceOf(node, host);
  if (!f) return <pre>{children}</pre>;
  if (host && f.edit)
    return (
      <EditCard
        host={host}
        name={f.edit}
        writing={f.writing}
        done={host.edits.find((e) => e.part === host.part && e.text === f.text)}
      />
    );
  const file = host && f.file ? host.files.find((x) => x.id === fileId(f.file)) : undefined;
  const big = linesOf(f.text) > ARTIFACT_LINES;
  if (host && file && (big || isPage(file) || isSvg(file) || (host.named[parseInt(host.part, 10)] || 0) > 1))
    return (
      <ArtifactCard
        host={host}
        id={fileKey(file.id)}
        lang={f.lang || file.lang}
        text={f.text}
        title={file.name}
        writing={f.writing}
        file={file}
      />
    );
  if (host && f.key && big)
    return <ArtifactCard host={host} id={f.key} lang={f.lang} text={f.text} title={f.file} writing={f.writing} />;
  return <CodeBlock lang={f.lang} text={f.text} />;
}
