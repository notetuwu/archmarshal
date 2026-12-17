// The artifact panel beside the conversation: a block's code, or a project file's, as code or as a preview of the
// page or picture, following what's being written.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CodeLines, LINE, type CodeMarks } from "../CodeBlock";
import type { PanelShow, ProjectFile } from "./host";
import { HOME } from "./follow";
import { baseOf, fileFor, isPage, isSvg } from "./names";
import { pageFor } from "./page";
import { useSlowly } from "./panel-helpers";
import { PanelHead } from "./PanelHead";
import { PanelNote } from "./PanelNote";

const NO_FILES: ProjectFile[] = [];

export function ArtifactPanel({
  title,
  lang,
  text,
  writing,
  saveAs,
  onClose,
  project,
}: {
  title: string;
  lang: string;
  text: string;
  writing: boolean;
  saveAs: string;
  onClose: () => void;
  /** For a project file: which one it is, all of them, and how another is opened (see FilePanel for the rest). */
  project?: {
    id: string;
    files: ProjectFile[];
    open: (id: string) => void;
    zipName: string;
    show: PanelShow | null;
    onPreviewed: (id: string) => void;
  };
}) {
  const { t } = useTranslation("chat");
  /** HTML and SVG can be looked at, not only read. */
  const svg = isSvg({ lang, name: saveAs, text }),
    page = !svg && isPage({ lang, name: saveAs });
  const [preview, setPreview] = useState(false);
  const body = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const stick = useRef(true);
  // The code follows what's being written, unless they scrolled up to read.
  useLayoutEffect(() => {
    const el = body.current;
    if (el && writing && stick.current) el.scrollTop = el.scrollHeight;
  }, [text, writing]);

  const here = project?.id || "",
    files = project?.files || NO_FILES,
    zipName = project?.zipName;
  /** The files looked at, in order, for Back and Forward; where a link pointed within its page; what to say when a
   *  link led nowhere (`again`: with a way to show the page again); and the lines to point out in the code. */
  const [trail, setTrail] = useState({ list: [here], at: 0 });
  const [hash, setHash] = useState("");
  const [note, setNote] = useState<{ text: string; again?: boolean } | null>(null);
  const [marks, setMarks] = useState<CodeMarks | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    setTrail((t) => (t.list[t.at] === here ? t : { list: [...t.list.slice(0, t.at + 1), here], at: t.at + 1 }));
    setNote(null);
    setMarks(null);
  }, [here]);
  const go = (id: string, to = "") => {
    setHash(to);
    setNote(null);
    project?.open(id);
  };
  const step = (by: number) => {
    const id = trail.list[trail.at + by];
    if (id === undefined) return;
    setTrail((t) => ({ ...t, at: t.at + by }));
    go(id);
  };
  // What the chat asks to be shown: the preview or the code, and the lines an edit changed.
  const show = project?.show;
  useEffect(() => {
    if (!show) return;
    if (show.preview !== undefined) setPreview(show.preview);
    if (show.marks?.length) setMarks({ list: show.marks, n: show.n });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.n]);
  useLayoutEffect(() => {
    const el = body.current,
      pre = el?.querySelector("pre");
    if (!el || !pre || !marks) return;
    el.scrollTop = Math.max(0, marks.list[0][0] * parseFloat(getComputedStyle(pre).fontSize) * LINE - 70);
  }, [marks, preview]);

  // While anything is being written the preview is made again at most once a second: also when a stylesheet the
  // page links arrives, or is edited, after the page.
  const slowly = writing || files.some((f) => f.writing) ? 1000 : 0;
  const drawn = useSlowly(text, slowly),
    others = useSlowly(files, slowly);
  const seen = preview && (page || svg);
  const doc = useMemo(() => {
    if (!seen) return "";
    const now = others.find((f) => f.id === here)?.text ?? drawn;
    return svg
      ? `<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center">${now}</body></html>`
      : pageFor(now, here, others, hash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, svg, drawn, others, here, hash, round]);
  const onPreviewed = project?.onPreviewed;
  useEffect(() => {
    if (seen && page && here) onPreviewed?.(here);
  }, [seen, page, here, onPreviewed]);

  // What the page in the preview says (FOLLOW; nothing else in the frame is listened to): that it is there, or that
  // a link was clicked. Something loaded in the frame that didn't say it's there isn't the page any more.
  const there = useRef(false);
  const loaded = () => {
    if (page && !there.current) setNote({ text: t("art.preview.lost"), again: true });
    there.current = false;
  };
  useEffect(() => {
    const said = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data || typeof e.data !== "object") return;
      if (e.data.type === "artifact-here") {
        there.current = true;
        return;
      }
      let href =
        e.data.type === "artifact-nav" && typeof e.data.href === "string" ? e.data.href.trim().slice(0, 2000) : "";
      if (!href) return;
      if (href.startsWith(`${HOME}/`)) href = href.slice(HOME.length);
      if (/^(?:https?:)?\/\//i.test(href)) {
        window.open(href.startsWith("//") ? `https:${href}` : href, "_blank", "noopener,noreferrer");
        return;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
      const to = fileFor(href, here, files);
      if (to) go(to.id, href.includes("#") ? href.slice(href.indexOf("#") + 1) : "");
      else setNote({ text: t("art.preview.noFile", { name: baseOf(href.split("#")[0].split("?")[0]) || href }) });
    };
    window.addEventListener("message", said);
    return () => window.removeEventListener("message", said);
  });

  return (
    <>
      <PanelHead
        title={title}
        text={text}
        writing={writing}
        saveAs={saveAs}
        files={files}
        here={here}
        zipName={zipName}
        preview={preview}
        setPreview={setPreview}
        canPreview={page || svg}
        trail={trail}
        step={step}
        go={go}
        onClose={onClose}
      />
      {note && (
        <PanelNote
          note={note}
          again={() => {
            setNote(null);
            setRound((n) => n + 1);
          }}
          dismiss={() => setNote(null)}
        />
      )}
      {seen ? (
        // Scripts may run, but the page inside is a stranger to Archmarshal: no "allow-same-origin".
        <iframe
          key={round}
          ref={frame}
          onLoad={loaded}
          className="art-frame"
          title={t("art.preview.frame", { name: title })}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={doc}
        />
      ) : (
        <div
          className="art-body codeblock"
          ref={body}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          }}
        >
          <CodeLines lang={lang} text={text} marks={marks} />
        </div>
      )}
    </>
  );
}
