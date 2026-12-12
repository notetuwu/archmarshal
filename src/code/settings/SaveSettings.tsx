// Settings → Code editor → Saving: when a file's changes are written to disk, and whether it's formatted then; and
// Formatting: which Prettier formats files (a folder's own, else the one downloaded here: server/code/format.ts).
import { useCallback, useEffect, useState } from "react";
import { Download, LoaderCircle, Trash2, TriangleAlert } from "lucide-react";
import { autoSave, setAutoSave, useAutoSave } from "../autosave";
import { formatInfo, installPrettier, removePrettier, type FormatInfo } from "../ext/format-store";
import { forgetPrettier } from "../ext/format-choice";
import { FormatterKinds } from "../ext/format-menu";
import { keysOf, label } from "../../commands";

export function SaveSettings() {
  const s = useAutoSave();
  return (
    <>
      <div className="box">
        <div className="row">
          <div className="seg" role="group" aria-label="When files are saved">
            <button type="button" className={s.mode === "off" ? "on" : ""} title="Nothing is saved until you press the Save key (Ctrl+S unless you changed it)" onClick={() => setAutoSave({ mode: "off" })}>By hand</button>
            <button type="button" className={s.mode === "delay" ? "on" : ""} title="A file is saved by itself a moment after you stop typing" onClick={() => setAutoSave({ mode: "delay" })}>After a pause</button>
            <button type="button" className={s.mode === "leave" ? "on" : ""} title="A file is saved when you go to another file, another part of the page, or another window" onClick={() => setAutoSave({ mode: "leave" })}>When I leave the file</button>
          </div>
          {s.mode === "delay" && <label className="row save-delay">after <input type="number" min={0.2} max={60} step={0.1} value={s.delay / 1000} onChange={(e) => setAutoSave({ delay: Math.round(Number(e.target.value) * 1000) || autoSave().delay })} /> {s.delay === 1000 ? "second" : "seconds"} without a key</label>}
        </div>
        <span className="muted small">{s.mode === "off" ? "Files with changes show a dot on their tab until you save them." : "A file that changed on disk meanwhile isn't overwritten: you're asked which to keep. Ctrl+S still saves at once."}</span>
        <label className="check" title="On: the kind of file's formatter (by itself Prettier, or for a kind of file Prettier doesn't know, the language server) formats a file each time it's saved, by hand or by itself. When it can't (a mistake in the code), the file is saved as it is, and a note says why. Off: files are formatted only when you ask."><input type="checkbox" checked={s.format} onChange={(e) => setAutoSave({ format: e.target.checked })} /> Format a file when it's saved</label>
      </div>
      <h2>Formatting</h2>
      <PrettierSettings />
      <FormatterKinds />
    </>
  );
}

/** Which Prettier formats files: a folder's own, else the downloaded one (installed or removed here). */
function PrettierSettings() {
  const [info, setInfo] = useState<FormatInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => formatInfo().then(setInfo, (e) => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  const act = async (how: "install" | "remove") => {
    setBusy(true); setError("");
    try { setInfo(how === "install" ? await installPrettier() : await removePrettier()); }
    catch (e) { setError((e as Error).message); }
    // (The status bar's formatter asks again which Prettier there is.)
    forgetPrettier();
    setBusy(false);
  };
  const d = info?.download, keys = keysOf("editor.format")[0];
  return (
    <>
      <p className="muted small">Format the file ({keys ? label(keys) : "in the command palette"}) uses Prettier for the kinds of file it knows (JavaScript, TypeScript, JSON, CSS, HTML, Markdown, YAML and more), with the folder's settings (.prettierrc, package.json, .editorconfig, .prettierignore); other files are formatted by their language server.</p>
      {!info && !error && <p className="muted"><LoaderCircle className="spin" /> Looking…</p>}
      {info && d && <div className="box links">
        <div className="lsp-row">
          <span className="lsp-name"><b>A folder's own Prettier</b><small className="muted">in its node_modules</small></span>
          <span className="lsp-state">
            {info.folders.length ? info.folders.map((f) => <small key={f.root} className="muted" title={f.root}>{f.root.split(/[\\/]/).pop()}: {f.own ? `its own ${f.own}` : "has none"}</small>)
              : <small className="muted">Used first, with its version and its plugins, when the folder (or one above it) has one.</small>}
          </span>
          <span className="lsp-acts" />
        </div>
        <div className="lsp-row">
          <span className="lsp-name"><b>Downloaded Prettier</b><small className="muted">for folders without their own</small></span>
          <span className="lsp-state">
            {d.installing || busy ? <span className="state"><LoaderCircle className="spin" /> {d.installing ? "Installing…" : "One moment…"}</span>
              : d.ready ? <span className="state up">installed</span> : <span className="state">not installed</span>}
            <small className="muted">{d.ready ? `prettier ${d.version || ""}` : `A download of about ${d.size} MB, with npm. Without it (and without a folder's own), the language server formats.`}</small>
            {d.error && !d.installing && <small className="msg-error"><TriangleAlert /> {d.error}</small>}
          </span>
          <span className="lsp-acts">
            {!d.ready && !d.installing && <button className="btn small" disabled={busy || !info.npm} title={info.npm ? "Downloads Prettier into this app's data folder" : "It needs npm, which comes with Node.js: install Node.js from nodejs.org first."} onClick={() => act("install")}><Download /> Install</button>}
            {d.ready && !d.installing && <button className="icon-btn" disabled={busy} title="Remove the downloaded Prettier (a folder's own stays in use)" onClick={() => { if (confirm("Remove the downloaded Prettier?")) act("remove"); }}><Trash2 /></button>}
          </span>
        </div>
      </div>}
      {info && !info.npm && !d?.ready && <p className="muted small">Installing needs npm, which comes with Node.js, and Node.js isn't on this computer's PATH.</p>}
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
    </>
  );
}
