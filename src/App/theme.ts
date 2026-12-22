// The theme put on the page: its variables on the root element, the background, the title, and a copy in the
// browser for the next start.
import { themeVars, type Theme } from "../../shared/theme";

export function applyTheme(t: Theme) {
  const vars = themeVars(t),
    root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.scheme = t.scheme;
  // How an answer's words come in and whether the text cursor glides (css and ChatView/words.ts read these).
  root.dataset.words = t.layout.words;
  root.dataset.caret = t.layout.caret ? "smooth" : "";
  // Grey for what's chosen, with the project's own side bar (quiet.css).
  root.dataset.look = t.layout.side === "project" ? t.layout.look : "";
  // The page wears the solid background: with a picture behind the portal the surfaces are translucent, and something
  // has to be behind them (the picture layer is under everything, above this).
  root.style.background = vars["--bg-solid"];
  document.title = t.brand;
  try {
    localStorage.setItem("portal-theme-vars", JSON.stringify(vars));
  } catch {
    /* storage blocked */
  }
}
