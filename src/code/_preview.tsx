// TEMPORARY: a page to try CodeSpace on its own (code-preview.html), with a stand-in for the chat and buttons that
// play the harness. Not part of the app; the lead removes it.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import { PRESETS, themeVars, type Theme } from "../../shared/theme";
import { CodeSpace, type CodeSpaceProps } from "./CodeSpace";

const params = new URLSearchParams(location.search);
function applyTheme(name: string) {
  const t = { ...(PRESETS[name] || PRESETS["planner-dark"]).theme, preset: name, brand: "Archmarshal", tagline: "" } as Theme;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(themeVars(t))) root.style.setProperty(k, v);
  root.dataset.scheme = t.scheme;
}
type Fake = Pick<CodeSpaceProps, "folder" | "locked" | "activity" | "open" | "busy">;

function Preview() {
  const [theme, setTheme] = useState(params.get("theme") || "planner-dark");
  const [p, setP] = useState<Fake>({ folder: params.get("folder"), locked: false, activity: null, open: null, busy: false });
  const [file, setFile] = useState("src/app.ts");
  const [line, setLine] = useState("12");
  useEffect(() => applyTheme(theme), [theme]);
  // For the test driver: window.__cs({ busy: true }), window.__theme("planner-light")
  useEffect(() => { Object.assign(window, { __cs: (next: Partial<Fake>) => setP((was) => ({ ...was, ...next })), __theme: setTheme }); }, []);
  const n = () => Date.now();
  const act = (kind: "read" | "edit", live: boolean) => setP((was) => ({ ...was, busy: live || was.busy, activity: { n: n(), file, line: Number(line) || undefined, kind, live } }));
  return (
    <div className={`shell${params.has("wide") ? " narrow" : ""}`}>
      <nav className="side"><div className="side-top"><span className="brand">Archmarshal</span></div><span className="nav on"><span className="grow">A chat in code mode</span></span></nav>
      <main style={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
        <CodeSpace {...p} onFolder={(folder) => setP((was) => ({ ...was, folder }))}>
          <div className="chat">
            <div className="chat-main">
              <div className="chat-log"><div className="chat-col">
                <div className="rc-msg me">Make the greeting friendlier, and add a test for it.</div>
                <div className="rc-msg ai"><div className="md"><p>This is a stand-in for the chat. The buttons below play the harness.</p></div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                    <input style={{ width: 150 }} value={file} onChange={(e) => setFile(e.target.value)} aria-label="File" />
                    <input style={{ width: 60 }} value={line} onChange={(e) => setLine(e.target.value)} aria-label="Line" />
                    <button className="btn small" id="pv-read" onClick={() => act("read", true)}>Reading…</button>
                    <button className="btn small" id="pv-edit" onClick={() => act("edit", true)}>Editing…</button>
                    <button className="btn small" id="pv-done" onClick={() => setP((was) => ({ ...was, activity: was.activity ? { ...was.activity, live: false } : null }))}>Step done</button>
                    <button className="btn small" id="pv-busy" onClick={() => setP((was) => ({ ...was, busy: !was.busy }))}>{p.busy ? "Stop working" : "Work"}</button>
                    <button className="btn small" id="pv-open" onClick={() => setP((was) => ({ ...was, open: { n: n(), file, line: Number(line) || undefined } }))}>Open it</button>
                    <button className="btn small" id="pv-diff" onClick={() => setP((was) => ({ ...was, open: { n: n(), file, diff: true } }))}>Open its changes</button>
                    <button className="btn small" id="pv-lock" onClick={() => setP((was) => ({ ...was, locked: !was.locked }))}>{p.locked ? "Unlock" : "Lock"}</button>
                    <button className="btn small" id="pv-none" onClick={() => setP((was) => ({ ...was, folder: null }))}>No folder</button>
                    {Object.keys(PRESETS).map((k) => <button key={k} className="btn small" onClick={() => setTheme(k)}>{k}</button>)}
                  </div>
                </div>
              </div></div>
              <div className="chat-foot"><div className="chat-col"><form className="cp-box" onSubmit={(e) => e.preventDefault()}><textarea rows={1} placeholder="Ask for a change…" /><div className="cp-tools"><span className="cp-tools-fill" /></div></form></div></div>
            </div>
          </div>
        </CodeSpace>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Preview />);
