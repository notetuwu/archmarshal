// The branch picker of the Source control tab (the branch's name at its top, and the ⋯ menu's branch entries): a .menu
// with a find field, as the model menu has, listing the local branches and the remote ones. What a pick does depends
// on why it was opened: switch to it, merge it into the branch you're on, delete it, or make a new branch from it. A
// new branch's name, and a new name for the current one, are typed into the same menu.
import { useEffect, useMemo, useState } from "react";
import { Check, GitBranch, GitBranchPlus, GitMerge, LoaderCircle, Pencil, Trash2 } from "lucide-react";
import { ago } from "../api";
import { Pop, type Place } from "./git-menu";
import { gitBranches, type GitBranch as Branch, type GitStatus } from "./git-types";

export type PickMode = "switch" | "merge" | "delete" | "from" | "name" | "rename";
/** Runs a doing (GitPanels' `run`): true when it worked, else why not (said under the message box, unless `unless`
 *  matches it: the caller says it itself). */
export type Run = (what: string, body: Record<string, unknown>, doing: string, o?: { unless?: RegExp }) => Promise<true | string>;

const counts = (b: { ahead?: number; behind?: number }) => `${b.behind ? `${b.behind}↓` : ""}${b.ahead ? `${b.behind ? " " : ""}${b.ahead}↑` : ""}`;

export function BranchPicker({ root, status, at, mode: first, from: firstFrom, onClose, run }: {
  root: string; status: GitStatus; at: Place; mode: PickMode;
  /** For a new branch: what it starts from (a branch's name or a commit), when not the current one. */
  from?: { ref: string; label: string };
  onClose: () => void; run: Run;
}) {
  const [mode, setMode] = useState(first);
  const [from, setFrom] = useState(firstFrom);
  const [list, setList] = useState<Branch[] | null>(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [name, setName] = useState(first === "rename" ? status.branch : "");
  useEffect(() => { gitBranches(root).then((b) => setList(b.branches), (e) => setError((e as Error).message)); }, [root]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => (list || []).filter((b) => words.every((w) => b.name.toLowerCase().includes(w))
    && (mode === "delete" ? !b.remote && !b.current : mode === "merge" ? !b.current : true)), [list, find, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const local = shown.filter((b) => !b.remote), remote = shown.filter((b) => b.remote);

  const pick = async (b: Branch) => {
    if (mode === "from") { setFrom({ ref: b.name, label: b.name }); setMode("name"); setName(""); return; }
    onClose();
    if (mode === "switch") { if (!b.current) await run("checkout", { branch: b.name }, `Switching to ${b.name}`); }
    else if (mode === "merge") await run("merge", { name: b.name }, `Merging ${b.name}`);
    else if (mode === "delete") {
      if (!confirm(`Delete the branch ${b.name}? Its commits stay where other branches (or the remote) have them.`)) return;
      // Not merged anywhere: asked again, plainly, before it's forced.
      const r = await run("delete", { name: b.name }, `Deleting ${b.name}`, { unless: /no other branch has/ });
      if (r !== true && /no other branch has/.test(r) && confirm(`${b.name} has commits that no other branch has. Deleting it anyway loses them (unless the remote has them). Delete it anyway?`))
        await run("delete", { name: b.name, force: true }, `Deleting ${b.name}`);
    }
  };
  const make = async () => {
    const n = name.trim();
    if (!n) return;
    onClose();
    if (mode === "rename") await run("rename", { name: n }, "Renaming the branch");
    else await run("branch", { name: n, ...(from ? { from: from.ref } : {}) }, `Making ${n}`);
  };

  const title = { switch: "Switch to a branch", merge: `Merge into ${status.branch || "HEAD"}`, delete: "Delete a branch", from: "New branch from…", name: "New branch", rename: `Rename ${status.branch}` }[mode];
  const row = (b: Branch) => (
    <button type="button" key={(b.remote ? "r:" : "l:") + b.name} role="menuitem" className={`menu-item${b.current && mode === "switch" ? " on" : ""}`}
      title={`${b.name}\n${b.short} ${b.subject}\n${ago(b.at)}${b.upstream ? `\nFollows ${b.upstream}${b.gone ? " (gone from the remote)" : ""}` : ""}`} onClick={() => pick(b)}>
      {mode === "merge" ? <GitMerge /> : mode === "delete" ? <Trash2 /> : <GitBranch />}
      <span className="grow">{b.name}<small className="menu-hint"> {b.subject}</small></span>
      {(b.ahead || b.behind) ? <span className="cap gt-ab">{counts(b)}</span> : null}
      {b.current && mode === "switch" ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
  if (mode === "name" || mode === "rename") return (
    <Pop at={at} onClose={onClose} label={title} className="gt-branches">
      <div className="menu-head"><span>{title}</span>{mode === "name" && <small>from {from?.label || status.branch || status.head}</small>}</div>
      <input className="menu-find" autoFocus value={name} spellCheck={false} placeholder={mode === "rename" ? "New name" : "Name of the new branch"} aria-label={mode === "rename" ? "The branch's new name" : "The new branch's name"}
        onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void make(); } }} />
      <button type="button" className="menu-item foot" disabled={!name.trim() || (mode === "rename" && name.trim() === status.branch)} onClick={make}>
        {mode === "rename" ? <Pencil /> : <GitBranchPlus />}<span className="grow">{mode === "rename" ? "Rename it" : "Make it and switch to it"}</span><span className="cap">Enter</span>
      </button>
    </Pop>
  );
  return (
    <Pop at={at} onClose={onClose} label={title} className="gt-branches">
      <div className="menu-head"><span>{title}</span></div>
      <input className="menu-find" autoFocus placeholder="Find a branch…" value={find} spellCheck={false} aria-label="Find a branch" onChange={(e) => setFind(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const b = local[0] || remote[0]; if (b) void pick(b); else if (mode === "switch" && find.trim()) { setName(find.trim()); setMode("name"); } } }} />
      <div className="menu-list">
        {mode === "switch" && <>
          <button type="button" role="menuitem" className="menu-item" title={`A new branch from where you are (${status.branch || status.head}), switched to at once`} onClick={() => { setName(find.trim()); setFrom(undefined); setMode("name"); }}><GitBranchPlus /><span className="grow">New branch…</span></button>
          <button type="button" role="menuitem" className="menu-item" title="A new branch from another branch: pick which" onClick={() => { setFind(""); setMode("from"); }}><GitBranchPlus /><span className="grow">New branch from…</span></button>
        </>}
        {error && <div className="menu-ask warn">{error}</div>}
        {!list && !error && <div className="menu-empty"><LoaderCircle className="spin" /> Reading the branches…</div>}
        {list && local.length > 0 && <><div className="menu-head"><span>Branches</span></div>{local.map(row)}</>}
        {list && remote.length > 0 && <><div className="menu-head"><span>Remote branches</span></div>{remote.map(row)}</>}
        {list && !shown.length && <div className="menu-empty">{find ? "No branch matches." : mode === "delete" ? "There's no other local branch to delete." : mode === "merge" ? "There's no other branch to merge." : "No branches yet."}</div>}
      </div>
    </Pop>
  );
}
