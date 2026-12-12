// Settings → Keyboard shortcuts: every command (commands.ts) with its keys, found by name or by key; a click on the
// keys records new ones (two keys one after the other make a two-step shortcut, like Ctrl+K Ctrl+S). Saved as they're
// changed, on the server, like every setting.
import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, Search, TriangleAlert, Undo2, X } from "lucide-react";
import { COMMANDS, comboOf, isChanged, keysOf, label, resetAllKeys, setKeys, setRecording, usedBy, useKeysVersion, type When } from "./commands";

const WHERE: Record<When, string> = { global: "Everywhere", code: "In a code view", editor: "In a file's text" };

export function KeysTab() {
  useKeysVersion();
  const [query, setQuery] = useState("");
  /** The command whose keys are being recorded: in place of them (`add`: besides them). */
  const [rec, setRec] = useState<{ id: string; add: boolean } | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const done = useRef(0);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => COMMANDS.filter((c) => !q || `${c.category} ${c.title} ${keysOf(c.id).map(label).join(" ")} ${keysOf(c.id).join(" ")}`.toLowerCase().includes(q)), [q, rec]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = COMMANDS.some((c) => isChanged(c.id));

  // Recording: the keys pressed are the shortcut (nothing else on the page gets them). Enter keeps what was pressed;
  // a moment without a key after the first keeps it too, unless a second follows; Escape gives up.
  useEffect(() => {
    if (!rec) return;
    setRecording(true);
    let got: string[] = [];
    const keep = () => {
      if (got.length) setKeys(rec.id, rec.add ? [...keysOf(rec.id).filter((k) => k !== got.join(" ")), got.join(" ")] : [got.join(" ")]);
      setRec(null); setSteps([]);
    };
    const key = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) { setRec(null); setSteps([]); return; }
      if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.shiftKey && got.length) return keep();
      const c = comboOf(e);
      if (!c) return;
      got = got.length >= 2 ? [c] : [...got, c];
      setSteps(got);
      clearTimeout(done.current);
      done.current = window.setTimeout(keep, got.length === 2 ? 600 : 1600);
    };
    addEventListener("keydown", key, true);
    return () => { removeEventListener("keydown", key, true); setRecording(false); clearTimeout(done.current); };
  }, [rec]);

  return (
    <>
      <p className="lead">The keys of every command, as in a code editor. Ctrl+Shift+P lists the commands that can be run where you are, with their keys. Click a command's keys to press new ones.</p>
      <div className="row keys-top">
        <label className="keys-find"><Search /><input value={query} spellCheck={false} placeholder="Find a command, or a key (ctrl+b)" onChange={(e) => setQuery(e.target.value)} /></label>
        {changed && <button className="btn small" title="Every command gets back the keys it came with" onClick={() => { if (confirm("Give every command back the keys it came with?")) resetAllKeys(); }}><Undo2 /> Reset all</button>}
      </div>
      <div className="box keys-list">
        <div className="keys-row keys-head"><span>Command</span><span>Keys</span><span>Where</span><span /></div>
        {rows.map((c) => {
          const keys = keysOf(c.id), on = rec?.id === c.id, own = isChanged(c.id);
          const clash = on && steps.length ? usedBy(steps.join(" "), c.id) : [];
          return (
            <div key={c.id} className={`keys-row${on ? " on" : ""}`}>
              <span className="keys-name"><span className="muted">{c.category}:</span> {c.title}{own && <i className="keys-own" title="You changed its keys">changed</i>}</span>
              <span className="keys-keys">
                {on ? <span className="keys-rec">{steps.length ? <kbd>{label(steps.join(" "))}</kbd> : <span className="muted">Press the keys…</span>}<span className="muted small">{steps.length ? "Enter keeps them; another key makes it a two-step shortcut" : "Escape gives up"}</span>
                  {clash.length > 0 && <span className="keys-clash"><TriangleAlert /> Also {clash.map((x) => x.title.toLowerCase()).join(", ")}</span>}</span>
                  : <button className="keys-btn" title="Press other keys for it" onClick={() => { setSteps([]); setRec({ id: c.id, add: false }); }}>{keys.length ? keys.map((k) => <kbd key={k}>{label(k)}</kbd>) : <span className="muted">None</span>}</button>}
              </span>
              <span className="muted small">{WHERE[c.when]}</span>
              <span className="keys-acts">
                {!on && <button className="icon-btn" title="Press other keys for it" onClick={() => { setSteps([]); setRec({ id: c.id, add: false }); }}><Pencil /></button>}
                {!on && <button className="icon-btn" title="Add more keys for it (the ones it has stay)" onClick={() => { setSteps([]); setRec({ id: c.id, add: true }); }}><Plus /></button>}
                {!on && keys.length > 0 && <button className="icon-btn" title="Take its keys away (it stays in the command palette)" onClick={() => setKeys(c.id, [])}><X /></button>}
                {!on && own && <button className="icon-btn" title="Give it back the keys it came with" onClick={() => setKeys(c.id, null)}><Undo2 /></button>}
                {on && <button className="icon-btn" title="Stop (Escape)" onClick={() => { setRec(null); setSteps([]); }}><X /></button>}
              </span>
            </div>
          );
        })}
        {!rows.length && <div className="empty">No command fits that.</div>}
      </div>
    </>
  );
}
