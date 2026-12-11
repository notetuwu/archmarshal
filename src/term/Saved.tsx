// The terminals saved to the sidebar: opened with a click from anywhere, an SSH session with one click (its password
// asked for in the terminal itself). Made and changed in a dialog of their own; the list is the sidebar's.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, Pencil, Server, Terminal as TerminalIcon, Trash2, TriangleAlert, X } from "lucide-react";
import type { SavedTerm, ShellInfo } from "../../shared/term";
import { api, post } from "../api";
import { FolderPicker } from "../code/FolderPicker";
import type { Tab } from "./Term";

/** The sidebar's list: one line each — its icon (an SSH one wears a server), its name, and whether a session of it
 *  is running; its actions under the pointer. */
export function SavedList({ saved, live, onOpen, onEdit, onDelete }: {
  saved: SavedTerm[]; /** Which saved terminals have a session running (by their id). */ live: Record<string, boolean>;
  onOpen: (t: SavedTerm) => void; onEdit: (t: SavedTerm) => void; onDelete: (t: SavedTerm) => void;
}) {
  return (
    <div className="side-list terms">
      {!saved.length && <span className="nav row quiet"><span className="grow">None saved — the + keeps one here</span></span>}
      {saved.map((t) => (
        <div key={t.id} role="button" tabIndex={0} className="nav row" title={`${t.kind === "ssh" ? `SSH to ${t.user}@${t.host}${t.port && t.port !== 22 ? `, port ${t.port}` : ""}` : "A shell on this computer"}${t.folder ? `\n${t.folder}` : ""}${live[t.id] ? "\nA session of it is running" : ""}`}
          onClick={() => onOpen(t)} onKeyDown={(e) => { if (e.target === e.currentTarget && e.key === "Enter") onOpen(t); }}>
          {t.kind === "ssh" ? <Server /> : <TerminalIcon />}
          <span className="grow">{t.name}</span>
          <span className={`dot${live[t.id] ? " up" : ""}`} />
          <span className="row-acts">
            <button className="icon-btn" title="Change this terminal" onClick={(e) => { e.stopPropagation(); onEdit(t); }}><Pencil /></button>
            <button className="icon-btn" title="Remove it from the sidebar (a session it started keeps running)" onClick={(e) => { e.stopPropagation(); onDelete(t); }}><Trash2 /></button>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Making or changing a saved terminal. `entry`: the one being changed; `tab`: a session in the terminal drawer it
 *  was asked for from (its shell and folder fill in); `hasSecret`: an SSH one with a password already kept. */
export function SavedDialog({ entry, tab, hasSecret, onSaved, onSecrets, onClose }: {
  entry?: SavedTerm; tab?: Tab; hasSecret?: boolean;
  onSaved: (list: SavedTerm[]) => void; /** The ids of the terminals that keep a password, after a save or a forget. */ onSecrets?: (ids: string[]) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shells, setShells] = useState<ShellInfo[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState(entry?.name || "");
  const [kind, setKind] = useState<"local" | "ssh">(entry?.kind || (tab?.kind === "ssh" ? "ssh" : "local"));
  const [shell, setShell] = useState(entry?.shell || tab?.shell || "");
  const [folder, setFolder] = useState(entry?.folder || tab?.folder || "");
  const [host, setHost] = useState(entry?.host || "");
  const [user, setUser] = useState(entry?.user || "");
  const [port, setPort] = useState(String(entry?.port ?? 22));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  useEffect(() => {
    api<{ shells: ShellInfo[] }>("/api/term/shells").then((s) => setShells(s.shells)).catch(() => {});
    if (!entry) api<{ recent: string[] }>("/api/code").then((c) => setRecent(c.recent || [])).catch(() => {});
  }, [entry]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const body = { name, kind, ...(kind === "local" ? { shell, folder } : { host, user, port: Number(port) || 22, ...(password ? { password } : {}) }) };
    try {
      const r = entry
        ? await api<{ saved: SavedTerm[]; ids?: string[] }>(`/api/term/saved/${entry.id}`, { method: "PATCH", body: JSON.stringify(body) })
        : await post<{ saved: SavedTerm[]; ids?: string[] }>("/api/term/saved", body);
      onSaved(r.saved); if (r.ids) onSecrets?.(r.ids); onClose();
    } catch (err) { setError((err as Error).message); }
  };

  /** Forgets the kept password (the terminal itself stays). */
  const forget = async () => {
    if (!entry) return;
    const r = await api<{ ok: boolean; ids: string[] }>(`/api/term/secrets/${entry.id}`, { method: "DELETE" }).catch(() => null);
    if (r) { setPassword(""); onSecrets?.(r.ids); }
  };

  return createPortal(
    <dialog ref={dialog} className="dialog term-dlg" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog-in" onSubmit={save}>
        <div className="dialog-head"><h3>{entry ? `Change "${entry.name}"` : "A terminal to keep"}</h3><button type="button" className="icon-btn" title="Close" onClick={onClose}><X /></button></div>
        <p className="muted term-dlg-say">Saved terminals sit in the sidebar and open with a click from any page — an SSH session with one click; its password is asked for in the terminal.</p>
        <label className="field"><span>Name (empty: a name of its own)</span>
          <input value={name} maxLength={60} placeholder={kind === "ssh" ? "user@host" : "PowerShell"} onChange={(e) => setName(e.target.value)} autoFocus /></label>
        <div className="field term-dlg-kind"><span>It opens</span>
          <div className="seg">
            <button type="button" className={kind === "local" ? "on" : ""} onClick={() => setKind("local")}><TerminalIcon /> A shell here</button>
            <button type="button" className={kind === "ssh" ? "on" : ""} onClick={() => setKind("ssh")}><Server /> SSH to a computer</button>
          </div>
        </div>
        {kind === "local" ? (
          <>
            <label className="field"><span>Shell</span>
              <select value={shell} onChange={(e) => setShell(e.target.value)}>
                <option value="">The first found{shells.length ? ` (${shells[0].label})` : ""}</option>
                {shells.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select></label>
            <div className="field term-dlg-folder"><span>Folder it starts in (empty: home)</span>
              <div className="term-dlg-row">
                <input value={folder} spellCheck={false} placeholder="C:\Users\me\project" onChange={(e) => setFolder(e.target.value)} />
                <button type="button" className="btn" title="Pick the folder" onClick={() => setPicking(true)}><FolderOpen /> Pick…</button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="term-dlg-ssh">
              <label className="field"><span>Address (a name or an IP)</span>
                <input value={host} spellCheck={false} placeholder="grace.example.com" onChange={(e) => setHost(e.target.value)} /></label>
              <label className="field"><span>User</span>
                <input value={user} spellCheck={false} placeholder="root" onChange={(e) => setUser(e.target.value)} /></label>
              <label className="field term-dlg-port"><span>Port</span>
                <input value={port} inputMode="numeric" onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, ""))} /></label>
            </div>
            <label className="field"><span>{hasSecret ? "Password (one is kept — type a new one to change it)" : "Password (kept encrypted on this computer; Enter types it at the question)"}</span>
              <div className="term-dlg-row">
                <input type="password" value={password} autoComplete="new-password" placeholder={hasSecret ? "••••••••" : "empty: none kept"} onChange={(e) => setPassword(e.target.value)} />
                {hasSecret && <button type="button" className="btn" title="Forget the kept password (the terminal stays)" onClick={forget}><Trash2 /> Forget</button>}
              </div>
            </label>
          </>
        )}
        {error && <div className="msg-error"><TriangleAlert /> <span>{error}</span></div>}
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary">{entry ? "Save" : "Keep it"}</button>
        </div>
      </form>
      {picking && <FolderPicker start={folder || null} recent={recent} onPick={(f) => { setFolder(f); setPicking(false); }} onClose={() => setPicking(false)} />}
    </dialog>,
    document.body,
  );
}