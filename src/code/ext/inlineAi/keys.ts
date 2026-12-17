// The keys that only mean something while a suggestion is shown: Tab takes it, Ctrl+Right its next word, Escape
// drops it.
import type { Command } from "@codemirror/view";
import { setGhost, shownIn } from "./ghost";
import { asker } from "./asker";

/** Tab: the whole suggestion goes into the text. */
export const take: Command = (view) => {
  const g = shownIn(view);
  if (!g || view.state.readOnly) return false;
  view.dispatch({
    changes: { from: g.pos, insert: g.text },
    selection: { anchor: g.pos + g.text.length },
    effects: setGhost.of(null),
    userEvent: "input.complete",
    scrollIntoView: true,
  });
  return true;
};
/** Ctrl+Right: its next word goes in, the rest stays suggested. */
export const takeWord: Command = (view) => {
  const g = shownIn(view);
  if (!g || view.state.readOnly) return false;
  const word = /^\s*(?:[\w$]+|[^\w\s$]+)|^\s+/.exec(g.text)![0],
    rest = g.text.slice(word.length);
  view.dispatch({
    changes: { from: g.pos, insert: word },
    selection: { anchor: g.pos + word.length },
    effects: setGhost.of(rest ? { pos: g.pos + word.length, text: rest } : null),
    userEvent: "input.complete",
    scrollIntoView: true,
  });
  return true;
};
/** Escape: it goes away (and so does one that's still being asked for). */
export const drop: Command = (view) => {
  const plugin = view.plugin(asker),
    g = shownIn(view);
  if (!g && !plugin?.under) return false;
  plugin?.stop();
  if (g) view.dispatch({ effects: setGhost.of(null) });
  return !!g;
};
