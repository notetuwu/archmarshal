// Settings → Code editor → Code colours: the code themes as cards, each with a few lines of code in its own
// colours, the chosen one marked; a click (or the arrow keys) applies one at once to every editor and to the code in
// the chat. A switch says whether the theme's background and the editor's other colours come with it. The palette
// has the same choice ("Pick the code colours…", ../ext/codeTheme.ts). After the app's themes come the person's
// own: "Make your own" starts one as a copy of the chosen theme and opens its editor under the cards
// (CodeThemeEditor.tsx); the pencil on one of theirs opens it again.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, Pencil, Plus, TriangleAlert } from "lucide-react";
import { SAMPLE, allThemes, loadThemes, matcherOf, newOwn, sampleKind, sampleStack, setCodeTheme, themeName, useCodeTheme } from "../ext/codeTheme-store";
import { CodeThemeEditor } from "./CodeThemeEditor";
import type { Matcher } from "../ext/codeTheme-match";
import "../css/codetheme.css";

/** The sample in a theme's colours, on its own background whatever the switch says (a light theme can't be judged on
 *  a dark page); with no theme, in the app's own (its --code-* colours by kind). */
function Sample({ m }: { m: Matcher | null }) {
  const own = m ? { background: m.ui.bg, color: m.ui.fg } : undefined;
  return (
    <pre className="ct-sample" style={own} aria-hidden="true">
      {SAMPLE.map((line, i) => (
        <div key={i}>
          {line.map(([text, scopes, depth], j) => {
            if (!m) { const k = sampleKind(scopes); return <span key={j} className={k ? `k-${k}` : undefined}>{text}</span>; }
            const l = m.look(sampleStack(scopes)), br = m.ui.brackets;
            const color = depth !== undefined && br.length ? br[depth % br.length] : l.color || undefined;
            return <span key={j} style={{ color, fontStyle: l.style & 1 ? "italic" : undefined, fontWeight: l.style & 2 ? 700 : undefined, textDecoration: l.style & 4 ? "underline" : undefined }}>{text}</span>;
          })}
          {line.length === 0 && " "}
        </div>
      ))}
    </pre>
  );
}

export function CodeThemeSettings() {
  const { choice, themes, failed, own } = useCodeTheme();
  /** Which of the person's own themes is open in the editor under the cards. */
  const [editing, setEditing] = useState("");
  const edited = own.find((t) => t.id === editing);
  const editor = useRef<HTMLDivElement>(null);
  const edit = (id: string) => { setEditing(id); requestAnimationFrame(() => editor.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })); };
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { loadThemes().catch(() => {}); }, []);
  const listed = allThemes();
  const all: { id: string; name: string; kind: "dark" | "light" | ""; own?: true }[] = [{ id: "", name: "Follow the app's theme", kind: "" }, ...listed];
  const chosen = listed.find((t) => t.id === choice.id);
  const scheme = document.documentElement.dataset.scheme === "light" ? "light" : "dark";

  // The cards are one group of choices: the arrow keys go from one to the next and choose it.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -99, End: 99 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = all.findIndex((t) => t.id === choice.id);
    const next = all[Math.max(0, Math.min(all.length - 1, at + step))];
    setCodeTheme({ id: next.id });
    grid.current?.querySelector<HTMLButtonElement>(`[data-id="${next.id}"]`)?.focus();
  };

  return (
    <div className="box">
      <div className="ct-themes" role="radiogroup" aria-label="Code colours" ref={grid} onKeyDown={onKey}>
        {all.map((t) => {
          const on = t.id === choice.id;
          const m = t.id ? matcherOf(t.id) : null;
          return (
            <div key={t.id || "app"} className="ct-card">
            <button type="button" role="radio" aria-checked={on} data-id={t.id} tabIndex={on ? 0 : -1} className={`ct-theme${on ? " on" : ""}`}
              title={t.own ? `Colour the code with your theme ${t.name}` : t.id ? `Colour the code as ${t.name} does in VS Code` : "Colour the code with the app's own colours, which follow its theme"}
              onClick={() => setCodeTheme({ id: t.id })}>
              {t.id && !m
                ? <div className="ct-sample wait">{failed ? "Couldn't load the colours." : <span className="dots">Loading the colours</span>}</div>
                : <Sample m={m} />}
              <span className="ct-name">
                <b>{t.name}</b>
                {t.kind && <span className="muted">{t.own ? "Yours" : t.kind === "dark" ? "Dark" : "Light"}</span>}
                {on && <Check aria-label="chosen" />}
              </span>
            </button>
            {t.own && <button type="button" className={`icon-btn ct-edit${editing === t.id ? " on" : ""}`} title={`Change ${t.name}'s colours`} onClick={() => { setCodeTheme({ id: t.id }); edit(t.id); }}><Pencil /></button>}
            </div>
          );
        })}
        <button type="button" className="ct-theme ct-new" title={`Make a theme of your own. It starts as a copy of ${chosen ? chosen.name : "Atom One Dark"}, and you change the colour of each kind of code.`}
          onClick={() => { const t = newOwn(choice.id || "one-dark"); setCodeTheme({ id: t.id }); edit(t.id); }}>
          <span className="ct-sample ct-plus"><Plus /></span>
          <span className="ct-name"><b>Make your own</b></span>
        </button>
      </div>
      <div ref={editor}>{edited && <CodeThemeEditor key={edited.id} theme={edited} onClose={() => setEditing("")} onEdit={edit} />}</div>
      <div className="ct-opts">
        <label className="check" title={chosen ? "On: the editor takes the theme's background, line numbers, selection and the like, as in VS Code. Off: only the code's colours change" : "Choose a theme first"}>
          <input type="checkbox" checked={!!chosen && choice.surface} disabled={!chosen} onChange={(e) => setCodeTheme({ surface: e.target.checked })} />
          Use the theme's background too
        </label>
      </div>
      {failed && !themes && <p className="ct-note warn"><TriangleAlert size="1em" /> The themes' colours couldn't be loaded. Reload the window to try again.</p>}
      {chosen && !choice.surface && chosen.kind !== scheme && (
        <p className="ct-note muted small">{themeName(chosen.id)} is made for a {chosen.kind} background, and the page is {scheme}: some code may be hard to read. Switch “Use the theme's background too” on to see it as it's meant.</p>
      )}
      <p className="ct-note muted small">Every open file and the code in the chat change at once. The command palette has it too: “Pick the code colours…”.</p>
    </div>
  );
}
