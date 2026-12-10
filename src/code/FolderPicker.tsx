// Picking the folder a chat in code mode works in: a window to walk this computer's folders (the trip planner's
// folder browser, for local folders only). The places down the left (home, Documents, the drives, the folders used
// lately), the path along the top, the folders in the one you're in. A click selects a folder, a double-click (or its
// arrow, or Enter) goes into it; the field at the bottom holds what will be opened, and takes a pasted path.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronRight, Clock, CornerLeftUp, Folder, FolderGit2, HardDrive, House, LoaderCircle, Monitor, TriangleAlert, X } from "lucide-react";
import type { FolderList, Place } from "../../shared/code";
import { baseName, crumbsOf, getFolders, getPlaces } from "./files";

const PLACE_ICON = { home: House, folder: Folder, drive: HardDrive } as const;
const same = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

export function FolderPicker({ start, recent, onPick, onClose }: { /** Where it opens (the folder in use), if anywhere. */ start?: string | null; recent: string[]; onPick: (folder: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), listRef = useRef<HTMLDivElement>(null), seq = useRef(0);
  const [places, setPlaces] = useState<Place[] | null>(null);
  /** The folder we're in ("": the list of places), and where we were before (for Back). */
  const [at, setAt] = useState<string | null>(null), atRef = useRef<string | null>(null);
  const [back, setBack] = useState<string[]>([]);
  const [list, setList] = useState<FolderList | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  /** What's typed into the path field (null: it shows what would be opened). */
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); listRef.current?.focus(); }, []);

  // A long path shows its end: where you are.
  useEffect(() => { const el = dialog.current?.querySelector(".cs-pick-path"); if (el) el.scrollLeft = el.scrollWidth; }, [at]);
  const go = useCallback((path: string, remember = true) => {
    const was = atRef.current;
    if (remember && was != null && was !== path) setBack((b) => [...b, was]);
    atRef.current = path; setAt(path);
    setSelected(""); setTyped(null); setError(""); setList(null);
    const mine = ++seq.current;
    if (!path) return;
    getFolders(path).then((r) => { if (mine === seq.current) { setList(r); if (r.path) { atRef.current = r.path; setAt(r.path); } } }).catch((e) => { if (mine === seq.current) setError((e as Error).message); });
  }, []);
  // The places, then the first list: the folder in use, else the last one used's parent, else home.
  useEffect(() => {
    let on = true;
    getPlaces().catch(() => [] as Place[]).then((p) => {
      if (!on) return;
      setPlaces(p);
      go(start || p.find((x) => x.kind === "home")?.path || p[0]?.path || "", false);
    });
    return () => { on = false; };
  }, [start, go]);

  const folders = at === "" ? (places || []).map((p) => ({ name: p.name, path: p.path })) : list?.folders || [];
  const target = selected || at || "";
  const crumbs = at ? crumbsOf(at) : [];
  const up = () => { if (at) go(list?.parent ?? (crumbs.length > 1 ? crumbs[crumbs.length - 2].path : "")); };
  const goBack = () => { const prev = back[back.length - 1]; if (prev == null) return; setBack((b) => b.slice(0, -1)); go(prev, false); };
  // Which place on the left is lit: the one this folder is in (the longest place path it starts with).
  const lit = at ? (places || []).filter((p) => at.toLowerCase().startsWith(p.path.toLowerCase())).sort((a, b) => b.path.length - a.path.length)[0]?.path : "";
  const pick = () => { if (typed != null && typed.trim() && !same(typed, target)) return go(typed.trim()); if (target) { onPick(target); dialog.current?.close(); } };
  const keys = (e: React.KeyboardEvent) => {
    const i = folders.findIndex((f) => f.path === selected);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = folders[Math.max(0, Math.min(folders.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) { setSelected(next.path); setTyped(null); requestAnimationFrame(() => listRef.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" })); }
    } else if (e.key === "Enter") { e.preventDefault(); if (i >= 0) go(folders[i].path); else pick(); }
    else if (e.key === "Backspace" && at) { e.preventDefault(); up(); }
  };

  return createPortal(
    <dialog ref={dialog} className="dialog wide cs-pick" onClose={onClose} onClick={(e) => { e.stopPropagation(); if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>Open a folder</h3>
          <button type="button" className="icon-btn" title="Close (Esc)" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        <div className="cs-pick-main">
          <nav className="cs-pick-places">
            <div className="menu-head">This computer</div>
            {places === null && <span className="cs-pick-note"><LoaderCircle className="spin" /> Looking…</span>}
            {places?.map((p) => { const Icon = PLACE_ICON[p.kind] || Folder; return <button type="button" key={p.path} className={`cs-pick-place${p.path === lit ? " on" : ""}`} title={p.path} onClick={() => go(p.path)}><Icon /><span>{p.name}</span></button>; })}
            {recent.length > 0 && <div className="menu-head">Used lately</div>}
            {recent.slice(0, 8).map((r) => <button type="button" key={r} className={`cs-pick-place${at && same(at, r) ? " on" : ""}`} title={r} onClick={() => go(r)}><Clock /><span>{baseName(r)}</span></button>)}
          </nav>
          <div className="cs-pick-pane">
            <div className="cs-pick-bar">
              <button type="button" className="icon-btn" title="Back to where you were" disabled={!back.length} onClick={goBack}><ArrowLeft /></button>
              <button type="button" className="icon-btn" title="Up one folder (Backspace)" disabled={!at} onClick={up}><CornerLeftUp /></button>
              <div className="cs-pick-path">
                <button type="button" className={at ? "" : "on"} onClick={() => go("")}><Monitor /> This computer</button>
                {crumbs.map((c, i) => <span key={c.path}><ChevronRight className="sep" /><button type="button" className={i === crumbs.length - 1 ? "on" : ""} title={c.path} onClick={() => { if (i < crumbs.length - 1) go(c.path); }}>{c.name}</button></span>)}
              </div>
              {list?.git && <span className="chip ok" title="This folder is a git repository: what changes in it can be shown, and taken back"><FolderGit2 /> git</span>}
            </div>
            <div className="cs-pick-list" ref={listRef} tabIndex={0} role="listbox" aria-label="Folders" onKeyDown={keys}>
              {error ? <p className="cs-pick-msg warn"><TriangleAlert /> {error}</p>
                : at === null || (at !== "" && !list) ? <p className="cs-pick-msg"><LoaderCircle className="spin" /> Looking…</p>
                : !folders.length ? <p className="cs-pick-msg">{at ? "No folders in this one. It can still be opened." : "Nothing here."}</p>
                : folders.map((f) => (
                  <div key={f.path} role="option" aria-selected={f.path === selected} className={`cs-pick-row${f.path === selected ? " on" : ""}`} title={f.path}
                    onClick={() => { setSelected(f.path); setTyped(null); }} onDoubleClick={() => go(f.path)}>
                    <Folder /><span>{f.name}</span>
                    <button type="button" className="icon-btn" tabIndex={-1} title={`Go into “${f.name}”`} onClick={(e) => { e.stopPropagation(); go(f.path); }}><ChevronRight /></button>
                  </div>
                ))}
            </div>
          </div>
        </div>
        <div className="dialog-foot">
          <input className="cs-pick-field" spellCheck={false} aria-label="The folder to open" title="The folder that will be opened. Paste or type a path and press Enter to go there." placeholder="Paste a folder's path…"
            value={typed ?? target} onChange={(e) => setTyped(e.target.value)} onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); pick(); } }} />
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="btn primary" disabled={!target && !typed?.trim()} onClick={pick}>{typed != null && typed.trim() && !same(typed, target) ? "Go there" : "Open this folder"}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
