// Settings → Code editor → Code colours: the code themes as cards, each with a few lines of code in its own
// colours, the chosen one marked; a click (or the arrow keys) applies one at once to every editor and to the code in
// the chat. A switch says whether the theme's background and the editor's other colours come with it. The palette
// has the same choice ("Pick the code colours…", ../ext/codeTheme.ts). After the app's themes come the person's
// own: "Make your own" starts one as a copy of the chosen theme and opens its editor under the cards
// (CodeThemeEditor.tsx); the pencil on one of theirs opens it again.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, Pencil, Plus, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  SAMPLE,
  allThemes,
  loadThemes,
  matcherOf,
  newOwn,
  sampleKind,
  sampleStack,
  setCodeTheme,
  themeName,
  useCodeTheme,
} from "../ext/codeTheme-store";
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
            if (!m) {
              const k = sampleKind(scopes);
              return (
                <span key={j} className={k ? `k-${k}` : undefined}>
                  {text}
                </span>
              );
            }
            const l = m.look(sampleStack(scopes)),
              br = m.ui.brackets;
            const color = depth !== undefined && br.length ? br[depth % br.length] : l.color || undefined;
            return (
              <span
                key={j}
                style={{
                  color,
                  fontStyle: l.style & 1 ? "italic" : undefined,
                  fontWeight: l.style & 2 ? 700 : undefined,
                  textDecoration: l.style & 4 ? "underline" : undefined,
                }}
              >
                {text}
              </span>
            );
          })}
          {line.length === 0 && " "}
        </div>
      ))}
    </pre>
  );
}

export function CodeThemeSettings() {
  const { t } = useTranslation("codeTools");
  const { choice, themes, failed, own } = useCodeTheme();
  /** Which of the person's own themes is open in the editor under the cards. */
  const [editing, setEditing] = useState("");
  const edited = own.find((th) => th.id === editing);
  const editor = useRef<HTMLDivElement>(null);
  const edit = (id: string) => {
    setEditing(id);
    requestAnimationFrame(() => editor.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    loadThemes().catch(() => {});
  }, []);
  const listed = allThemes();
  const all: { id: string; name: string; kind: "dark" | "light" | ""; own?: true }[] = [
    { id: "", name: t("themes.app"), kind: "" },
    ...listed,
  ];
  const chosen = listed.find((th) => th.id === choice.id);
  const scheme = document.documentElement.dataset.scheme === "light" ? "light" : "dark";

  // The cards are one group of choices: the arrow keys go from one to the next and choose it.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -99, End: 99 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = all.findIndex((th) => th.id === choice.id);
    const next = all[Math.max(0, Math.min(all.length - 1, at + step))];
    setCodeTheme({ id: next.id });
    grid.current?.querySelector<HTMLButtonElement>(`[data-id="${next.id}"]`)?.focus();
  };

  return (
    <div className="box">
      <div className="ct-themes" role="radiogroup" aria-label={t("themes.aria")} ref={grid} onKeyDown={onKey}>
        {all.map((th) => {
          const on = th.id === choice.id;
          const m = th.id ? matcherOf(th.id) : null;
          return (
            <div key={th.id || "app"} className="ct-card">
              <button
                type="button"
                role="radio"
                aria-checked={on}
                data-id={th.id}
                tabIndex={on ? 0 : -1}
                className={`ct-theme${on ? " on" : ""}`}
                title={th.id ? undefined : t("themes.appTip")}
                onClick={() => setCodeTheme({ id: th.id })}
              >
                {th.id && !m ? (
                  <div className="ct-sample wait">
                    {failed ? t("themes.loadError") : <span className="dots">{t("themes.loading")}</span>}
                  </div>
                ) : (
                  <Sample m={m} />
                )}
                <span className="ct-name">
                  <b>{th.name}</b>
                  {th.kind && (
                    <span className="muted">
                      {th.own ? t("themes.custom") : th.kind === "dark" ? t("themes.dark") : t("themes.light")}
                    </span>
                  )}
                  {on && <Check aria-label={t("themes.selected")} />}
                </span>
              </button>
              {th.own && (
                <button
                  type="button"
                  className={`icon-btn ct-edit${editing === th.id ? " on" : ""}`}
                  title={t("themes.editTip", { name: th.name })}
                  onClick={() => {
                    setCodeTheme({ id: th.id });
                    edit(th.id);
                  }}
                >
                  <Pencil />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="ct-theme ct-new"
          title={t("themes.customizeTip", { name: chosen ? chosen.name : "Atom One Dark" })}
          onClick={() => {
            const made = newOwn(choice.id || "one-dark");
            setCodeTheme({ id: made.id });
            edit(made.id);
          }}
        >
          <span className="ct-sample ct-plus">
            <Plus />
          </span>
          <span className="ct-name">
            <b>{t("themes.customize")}</b>
          </span>
        </button>
      </div>
      <div ref={editor}>
        {edited && <CodeThemeEditor key={edited.id} theme={edited} onClose={() => setEditing("")} onEdit={edit} />}
      </div>
      <div className="ct-opts">
        <label className="check" title={chosen ? t("themes.surfaceTip") : t("themes.surfaceOffTip")}>
          <input
            type="checkbox"
            checked={!!chosen && choice.surface}
            disabled={!chosen}
            onChange={(e) => setCodeTheme({ surface: e.target.checked })}
          />
          {t("themes.surface")}
        </label>
      </div>
      {failed && !themes && (
        <p className="ct-note warn">
          <TriangleAlert size="1em" /> {t("themes.loadErrorLong")}
        </p>
      )}
      {chosen && !choice.surface && chosen.kind !== scheme && (
        <p className="ct-note muted small">
          {chosen.kind === "dark"
            ? t("themes.madeForDark", { name: themeName(chosen.id) })
            : t("themes.madeForLight", { name: themeName(chosen.id) })}
        </p>
      )}
      <p className="ct-note muted small">{t("themes.appliesHint")}</p>
    </div>
  );
}
