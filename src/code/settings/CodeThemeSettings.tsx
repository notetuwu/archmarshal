// Settings → Code editor → Code colours: the code themes as cards, each with a few lines of code in its own
// colours, the chosen one marked; a click (or the arrow keys) applies one at once to every editor and to the code in
// the chat. A switch says whether the theme's background and the editor's other colours come with it. The palette
// has the same choice ("Pick the code colours…", ../ext/codeTheme.ts).
import { useEffect, useRef, type KeyboardEvent } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { CODE_THEMES, SAMPLE, loadThemes, matcherOf, sampleKind, sampleStack, setCodeTheme, themeName, useCodeTheme } from "../ext/codeTheme-store";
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
  const { choice, themes, failed } = useCodeTheme();
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { loadThemes().catch(() => {}); }, []);
  const all = [{ id: "", name: "Follow the app's theme", kind: "" as const }, ...CODE_THEMES];
  const chosen = CODE_THEMES.find((t) => t.id === choice.id);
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
            <button key={t.id || "app"} type="button" role="radio" aria-checked={on} data-id={t.id} tabIndex={on ? 0 : -1} className={`ct-theme${on ? " on" : ""}`}
              title={t.id ? `Colour the code as ${t.name} does in VS Code` : "Colour the code with the app's own colours, which follow its theme"}
              onClick={() => setCodeTheme({ id: t.id })}>
              {t.id && !m
                ? <div className="ct-sample wait">{failed ? "Couldn't load the colours." : <span className="dots">Loading the colours</span>}</div>
                : <Sample m={m} />}
              <span className="ct-name">
                <b>{t.name}</b>
                {t.kind && <span className="muted">{t.kind === "dark" ? "Dark" : "Light"}</span>}
                {on && <Check aria-label="chosen" />}
              </span>
            </button>
          );
        })}
      </div>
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
