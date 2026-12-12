// Settings → Language servers: what makes the code editor understand a kind of file (completion, problems as you
// type, go to definition, rename). Those that are a download are installed here (or from the editor's status bar);
// the others are programs of the person's own, found on the PATH. server/code/editor.ts does the work.
import { useCallback, useEffect, useState } from "react";
import { Check, Download, LoaderCircle, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import type { LspList, LspServerInfo } from "../shared/editor";
import { api, post } from "./api";

export function LspTab() {
  const [list, setList] = useState<LspList | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api<LspList>("/api/code/lsp").then(setList, (e) => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  // (While one is installed elsewhere, from the editor's status bar, this follows it.)
  useEffect(() => {
    if (!list?.servers.some((s) => s.installing)) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [list, load]);
  const act = async (s: LspServerInfo, how: "install" | "remove") => {
    setBusy(s.id); setError("");
    try { setList(how === "install" ? await post<LspList>(`/api/code/lsp/${s.id}/install`, {}) : await api<LspList>(`/api/code/lsp/${s.id}`, { method: "DELETE" })); }
    catch (e) { setError((e as Error).message); }
    setBusy("");
  };
  // (Several share one download: the web one is CSS, HTML and JSON.)
  const shares = (s: LspServerInfo) => list?.servers.filter((x) => x.id !== s.id && x.source === "download" && x.what === s.what).map((x) => x.name) || [];

  return (
    <>
      <p className="lead">A language server is what makes the code editor understand a kind of file: completion as you type, problems underlined, the type of a name on hover, go to definition (F12, or Ctrl+click), find references and rename (F2). Each one starts when a file of its kind is opened.</p>
      <div className="row"><span className="fill" /><button className="icon-btn" title="Look again" onClick={load}><RefreshCw /></button></div>
      {!list && !error && <p className="muted"><LoaderCircle className="spin" /> Looking…</p>}
      {list && <div className="box links">
        {list.servers.map((s) => {
          const other = shares(s);
          return (
            <div key={s.id} className="lsp-row">
              <span className="lsp-name"><b>{s.name}</b><small className="muted">.{s.exts.join(", .")}</small></span>
              <span className="lsp-state">
                {s.installing || busy === s.id ? <span className="state"><LoaderCircle className="spin" /> {s.installing ? "Installing…" : "One moment…"}</span>
                  : s.ready ? <span className="state up">{s.source === "path" ? "found" : "installed"}</span>
                  : <span className="state">{s.source === "path" ? "not found" : "not installed"}</span>}
                <small className="muted">{s.source === "path" ? (s.ready ? `${s.what}, from the PATH` : `Install ${s.what} yourself, so it's on the PATH, and it's used.`) : s.ready ? s.what : `A download of about ${s.size} MB${other.length ? `, with ${other.join(" and ")}` : ""}, with npm.`}</small>
                {s.error && !s.installing && s.source === "download" && <small className="msg-error"><TriangleAlert /> {s.error}</small>}
              </span>
              <span className="lsp-acts">
                {s.source === "download" && !s.ready && !s.installing && <button className="btn small" disabled={!!busy || !list.npm} title={list.npm ? "Downloads it into this app's data folder" : "It needs npm, which comes with Node.js: install Node.js from nodejs.org first."} onClick={() => act(s, "install")}><Download /> Install</button>}
                {s.source === "download" && s.ready && !s.installing && <button className="icon-btn" disabled={!!busy} title={`Remove it${other.length ? ` (and ${other.join(" and ")}, which come in the same download)` : ""}`} onClick={() => { if (confirm(`Remove the ${s.name} language server${other.length ? `, and ${other.join(" and ")} with it` : ""}?`)) act(s, "remove"); }}><Trash2 /></button>}
                {s.ready && s.source === "path" && <Check className="lsp-tick" />}
              </span>
            </div>
          );
        })}
      </div>}
      {list && !list.npm && <p className="muted small">Installing needs npm, which comes with Node.js, and Node.js isn't on this computer's PATH.</p>}
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
    </>
  );
}
