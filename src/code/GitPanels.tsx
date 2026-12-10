// Git, at the bottom of code mode's side bar: two parts that fold, each as high as it's dragged (both remembered).
// "Source control": the files changed since the last commit; a click shows what changed in one. "Timeline": the
// commits that touched the file that's open; a click shows what one changed in it. With no file open it's the
// folder's own history, and a commit unfolds to its files.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, GitCommitHorizontal, LoaderCircle, PencilLine } from "lucide-react";
import type { GitCommit, GitCommitInfo, GitLog, GitState } from "../../shared/code";
import { ago } from "../api";
import { baseName, dirName, fileKind, getCommit, getLog, kept } from "./files";

type Mark = "M" | "A" | "D";
const MARK_TITLE: Record<Mark, string> = { M: "Changed since the last commit", A: "New: not in the last commit", D: "Deleted since the last commit" };

/** One part that folds: a head to click, and under it a list as high as its upper edge is dragged. */
function Section({ id, title, hint, count, children }: { id: string; title: string; hint?: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(() => kept.get(`code-sec-open:${id}`, false));
  const [h, setH] = useState(() => kept.get(`code-sec-h:${id}`, 170));
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget, y0 = e.clientY, h0 = h, room = (el.closest(".cs-side")?.clientHeight || 600) - 220;
    let now = h0;
    el.setPointerCapture(e.pointerId); el.classList.add("on");
    const move = (ev: PointerEvent) => { now = Math.max(60, Math.min(Math.max(60, room), h0 - (ev.clientY - y0))); setH(now); };
    const up = () => { el.classList.remove("on"); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); kept.set(`code-sec-h:${id}`, now); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  return (
    <div className={`cs-sec${open ? " open" : ""}`}>
      <div className="cs-sec-grip" onPointerDown={drag} title={open ? "Drag to make this part higher or lower" : undefined} />
      <button type="button" className="cs-sec-head" aria-expanded={open} onClick={() => { setOpen(!open); kept.set(`code-sec-open:${id}`, !open); }}>
        <ChevronRight className={`cs-chev${open ? " open" : ""}`} /><span>{title}</span>{hint && <small>{hint}</small>}{!!count && <b>{count}</b>}
      </button>
      {open && <div className="cs-sec-body" style={{ height: h }}>{children}</div>}
    </div>
  );
}

interface Props {
  root: string; git: GitState | null;
  /** A number that changes whenever git's state did (the timeline is read again). */
  gitN: number;
  /** The file that's open (the timeline is its history), if one is. */
  file: string | null;
  /** Shows what changed in a file since the last commit. */
  onChange: (path: string, mark: Mark) => void;
  /** Shows what a commit changed in a file. */
  onCommitFile: (file: string, commit: GitCommit) => void;
}

export function GitPanels({ root, git, gitN, file, onChange, onCommitFile }: Props) {
  if (!git?.repo) return null;
  const changes = git.changes;
  return (
    <>
      <Section id="changes" title="Source control" hint={git.branch} count={changes.length}>
        {!changes.length && <div className="cs-note"><span>Nothing changed since the last commit.</span></div>}
        {changes.map((c) => {
          const path = c.path.replace(/\/+$/, ""), { Icon, tint } = fileKind(baseName(path)), isDir = c.path.endsWith("/");
          return (
            <div key={c.path} role="button" tabIndex={0} className={`cs-row git-${c.git}`} title={`${path}\n${MARK_TITLE[c.git]}${isDir ? "" : ". Click to see what changed."}`}
              onClick={() => { if (!isDir) onChange(path, c.git); }} onKeyDown={(e) => { if (e.key === "Enter" && !isDir) onChange(path, c.git); }}>
              <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{baseName(path)}{isDir ? "/" : ""}</span><small>{dirName(path)}</small><b className="cs-git">{c.git}</b>
            </div>
          );
        })}
      </Section>
      <Section id="timeline" title="Timeline" hint={file ? baseName(file) : "the folder"}>
        <Timeline root={root} file={file} gitN={gitN} changed={file ? changes.find((c) => c.path === file)?.git : undefined} onChange={onChange} onCommitFile={onCommitFile} />
      </Section>
    </>
  );
}

function Timeline({ root, file, gitN, changed, onChange, onCommitFile }: { root: string; file: string | null; gitN: number; changed?: Mark; onChange: Props["onChange"]; onCommitFile: Props["onCommitFile"] }) {
  const [log, setLog] = useState<GitLog | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  /** The folder's history: the commit that's unfolded, and its files. */
  const [open, setOpen] = useState("");
  const [info, setInfo] = useState<GitCommitInfo | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    setError("");
    getLog(root, file || "").then((l) => { if (mine === seq.current) setLog(l); }).catch((e) => { if (mine === seq.current) { setLog(null); setError((e as Error).message); } });
  }, [root, file, gitN]);
  useEffect(() => { setLog(null); setOpen(""); setInfo(null); }, [root, file]);
  const older = () => {
    if (!log || more) return;
    setMore(true);
    const mine = seq.current;
    getLog(root, file || "", log.commits.length).then((l) => { if (mine === seq.current) setLog({ ...l, commits: [...log.commits, ...l.commits] }); }).catch(() => { /* stays as it is */ }).finally(() => setMore(false));
  };
  const unfold = (c: GitCommit) => {
    if (open === c.id) return setOpen("");
    setOpen(c.id); setInfo(null);
    getCommit(root, c.id).then((i) => setInfo((was) => (was?.id === c.id ? was : i))).catch(() => setOpen(""));
  };
  if (error) return <div className="cs-note warn"><span>{error}</span></div>;
  if (!log) return <div className="cs-note"><LoaderCircle className="spin" /><span>Reading the history…</span></div>;
  return (
    <>
      {file && changed && changed !== "D" && (
        <div role="button" tabIndex={0} className="cs-row cs-commit" title="What changed in this file since the last commit" onClick={() => onChange(file, changed)} onKeyDown={(e) => { if (e.key === "Enter") onChange(file, changed); }}>
          <PencilLine className="cs-ico" /><span className="cs-label">Not committed yet</span><small>now</small>
        </div>
      )}
      {!log.commits.length && !(file && changed) && <div className="cs-note"><span>{file ? "No commit has this file yet." : "No commits yet."}</span></div>}
      {log.commits.map((c) => (
        <div key={c.id}>
          <div role="button" tabIndex={0} className={`cs-row cs-commit${open === c.id ? " on" : ""}`} title={`${c.subject}\n${c.author}, ${new Date(c.at).toLocaleString()} (${c.short})${file ? "\nClick to see what it changed in this file." : "\nClick to see the files it changed."}`}
            onClick={() => (file ? onCommitFile(file, c) : unfold(c))} onKeyDown={(e) => { if (e.key === "Enter") { if (file) onCommitFile(file, c); else unfold(c); } }}>
            {file ? <GitCommitHorizontal className="cs-ico" /> : <ChevronRight className={`cs-chev${open === c.id ? " open" : ""}`} />}
            <span className="cs-label">{c.subject || "(no message)"}</span><small>{c.author} · {ago(c.at)}</small>
          </div>
          {!file && open === c.id && (info?.id === c.id
            ? info.changes.map((ch) => { const { Icon, tint } = fileKind(baseName(ch.path)); return (
              <div key={ch.path} role="button" tabIndex={0} className={`cs-row git-${ch.git}`} title={`${ch.path}\nClick to see what the commit changed in it.`} onClick={() => onCommitFile(ch.path, c)} onKeyDown={(e) => { if (e.key === "Enter") onCommitFile(ch.path, c); }}>
                <i className="cs-guide" /><Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{baseName(ch.path)}</span><small>{dirName(ch.path)}</small><b className="cs-git">{ch.git}</b>
              </div>
            ); })
            : <div className="cs-row note"><i className="cs-guide" /><LoaderCircle className="cs-ico spin" /><span className="cs-label">Reading…</span></div>)}
        </div>
      ))}
      {log.more && <button type="button" className="link-btn cs-older" disabled={more} onClick={older}>{more ? "Reading…" : "Show older ones"}</button>}
    </>
  );
}
