// Suggestions from a model as you type: a moment after typing stops, what the model thinks comes next is shown
// after the cursor in quiet letters (one line or several). Tab takes it, Escape drops it, Ctrl+Right takes its next
// word, and typing what it says keeps the rest. Off until switched on (Settings → Code editor, or the status bar);
// Alt+\ asks for one right now, switched on or not.
//
// Nothing is asked in a file that can't be changed, while something is selected or there are several cursors, or
// while the completion list is open (a suggestion that's there is hidden behind it). A request under way is dropped
// as soon as typing goes on or the cursor moves. A file kept from the model (the project's patterns) is never sent.
// The asking itself and what was chosen are in inlineAi-store.ts; the server's side is server/code/complete.ts.
import i18n from "i18next";
import { Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type Command,
  type ViewUpdate,
} from "@codemirror/view";
import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { language } from "@codemirror/language";
import { run, setEditorCommands } from "../../commands";
import { fileOf, hostOf } from "./shared";
import { askSuggestion, loadSuggest, onSuggest, setSuggest, suggestNow, suggestRests } from "./inlineAi-store";

/** How much of the file goes to the model: the text before the cursor and after it, in characters. */
const BEFORE = 8000,
  AFTER = 2000;

/** What's suggested: the text, and where it would go (the cursor's place when it came). */
interface Ghost {
  pos: number;
  text: string;
}
const setGhost = StateEffect.define<Ghost | null>();
const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(g, tr) {
    for (const e of tr.effects) if (e.is(setGhost)) return e.value;
    if (!g) return null;
    const sel = tr.newSelection;
    if (tr.docChanged) {
      // Typing what it says keeps the rest of it; any other change to the text drops it.
      const was = g,
        rest: Ghost[] = [];
      let n = 0;
      tr.changes.iterChanges((fromA, toA, _fromB, toB, ins) => {
        const text = ins.toString();
        if (
          ++n === 1 &&
          fromA === was.pos &&
          toA === was.pos &&
          text.length < was.text.length &&
          was.text.startsWith(text)
        )
          rest.push({ pos: toB, text: was.text.slice(text.length) });
      });
      if (n !== 1 || !rest.length) return null;
      g = rest[0];
    }
    return sel.ranges.length === 1 && sel.main.empty && sel.main.head === g.pos ? g : null;
  },
});

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: GhostWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-ghost";
    el.textContent = this.text;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  ignoreEvent() {
    return false;
  }
}
/** The suggestion in the text: after the cursor, and not while the completion list is open. */
const ghostShown = EditorView.decorations.of((view) => {
  const g = view.state.field(ghostField, false);
  if (!g || completionStatus(view.state) === "active") return Decoration.none;
  return Decoration.set(Decoration.widget({ widget: new GhostWidget(g.text), side: 1 }).range(g.pos));
});
const shownIn = (view: EditorView) => {
  const g = view.state.field(ghostField, false);
  return g && completionStatus(view.state) !== "active" ? g : null;
};

const asker = ViewPlugin.fromClass(
  class {
    timer = 0;
    under: AbortController | null = null;
    /** One was due while the completion list was open: it's asked for when the list closes with nothing changed. */
    held = false;
    gone = false;
    off: () => void;
    constructor(readonly view: EditorView) {
      // A file's state is kept while another file is in front, and with it a suggestion that was showing when it
      // was left: coming back, that one is gone (this runs for every state the view is given).
      if (view.state.field(ghostField, false))
        queueMicrotask(() => {
          if (!this.gone && view.state.field(ghostField, false)) view.dispatch({ effects: setGhost.of(null) });
        });
      // Switched off (here, in Settings, in another view): what's waited for and what's shown go.
      let was = suggestNow().settings.on;
      this.off = onSuggest(() => {
        const on = suggestNow().settings.on;
        if (was && !on) {
          this.stop();
          if (this.view.state.field(ghostField, false)) this.view.dispatch({ effects: setGhost.of(null) });
        }
        was = on;
      });
    }
    update(u: ViewUpdate) {
      const s = suggestNow().settings;
      if (!u.docChanged && !u.selectionSet && !(u.focusChanged && !u.view.hasFocus)) {
        if (this.held && !completionStatus(u.state)) {
          this.held = false;
          if (s.on && u.view.hasFocus) this.soon(0);
        }
        return;
      }
      this.stop();
      const typed = u.transactions.some((t) => t.docChanged && (t.isUserEvent("input") || t.isUserEvent("delete")));
      // (While what's typed is what was suggested, the rest of it stays and nothing new is asked.)
      if (typed && s.on && !suggestRests() && !u.state.field(ghostField, false)) this.soon(s.delay);
    }
    soon(ms: number) {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        void this.ask(false);
      }, ms);
    }
    stop() {
      this.held = false;
      clearTimeout(this.timer);
      this.timer = 0;
      this.under?.abort();
      this.under = null;
    }
    /** Asks for a suggestion at the cursor. `asked`: the person asked for it (then it says why when none comes). */
    async ask(asked: boolean) {
      const view = this.view,
        st = view.state,
        host = st.facet(hostOf),
        path = st.facet(fileOf);
      const say = (text: string) => {
        if (asked) host?.say(text);
      };
      this.stop();
      if (st.readOnly) return say(i18n.t("codeTools:menu.readOnly"));
      if (st.selection.ranges.length > 1 || !st.selection.main.empty)
        return say(i18n.t("codeTools:inlineAi.singleCursor"));
      if (completionStatus(st)) {
        if (!asked) {
          this.held = true;
          return;
        }
        closeCompletion(view);
      }
      const where = host && path ? host.locate(path) : null;
      if (!host || !where) return say(i18n.t("codeTools:inlineAi.notInFolder"));
      if (host.hidden(path)) return say(i18n.t("codeTools:inlineAi.hiddenFile", { file: path.split("/").pop() }));
      const pos = st.selection.main.head,
        doc = st.doc;
      let before = doc.sliceString(Math.max(0, pos - BEFORE), pos),
        after = doc.sliceString(pos, Math.min(doc.length, pos + AFTER));
      // (Whole lines at the far ends of a long file, so the model doesn't start or stop in the middle of a word.)
      if (pos > BEFORE && before.includes("\n")) before = before.slice(before.indexOf("\n") + 1);
      if (pos + AFTER < doc.length && after.lastIndexOf("\n") > 0) after = after.slice(0, after.lastIndexOf("\n"));
      // (In the middle of a word there's nothing sensible to add; an empty file gives the model nothing to go by.)
      if (!asked && (/^[\w$]/.test(after) || !doc.length)) return;
      const under = (this.under = new AbortController());
      let text = "";
      try {
        text = await askSuggestion(
          { path, root: where.root, rel: where.rel, language: st.facet(language)?.name || "", before, after },
          under.signal,
        );
      } catch (e) {
        say((e as Error).message);
        return;
      } finally {
        if (this.under === under) this.under = null;
      }
      // (Only for the text and the place it was asked for: anything typed since has dropped it already.)
      if (
        under.signal.aborted ||
        view.state.doc !== doc ||
        view.state.selection.main.head !== pos ||
        !view.state.selection.main.empty
      )
        return;
      if (!text) return say(i18n.t("codeTools:inlineAi.nothing"));
      if (!asked && !view.hasFocus) return;
      view.dispatch({ effects: setGhost.of({ pos, text }) });
    }
    destroy() {
      this.gone = true;
      this.stop();
      this.off();
    }
  },
);

/** Tab: the whole suggestion goes into the text. */
const take: Command = (view) => {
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
const takeWord: Command = (view) => {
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
const drop: Command = (view) => {
  const plugin = view.plugin(asker),
    g = shownIn(view);
  if (!g && !plugin?.under) return false;
  plugin?.stop();
  if (g) view.dispatch({ effects: setGhost.of(null) });
  return !!g;
};

// The two that are commands (../../commands.ts): asking for one now, and switching them on or off.
setEditorCommands({
  "editor.aiSuggest": (view) => {
    void view.plugin(asker)?.ask(true);
    return true;
  },
  "editor.aiToggle": (view) => {
    const host = view.state.facet(hostOf);
    void loadSuggest().then(() => {
      const s = suggestNow().settings;
      // (Without a model there's nothing to switch on: Settings is where one is picked.)
      if (!s.on && !s.model) {
        run("settings.editor");
        return;
      }
      void setSuggest({ on: !s.on }).then((err) => {
        if (err)
          host?.say(
            s.on
              ? i18n.t("codeTools:inlineAi.offError", { error: err })
              : i18n.t("codeTools:inlineAi.onError", { error: err }),
          );
      });
    });
    return true;
  },
});

export const inlineAi: Extension = [
  ghostField,
  ghostShown,
  asker,
  // (These three keys only mean something while a suggestion is shown, so they aren't commands of their own: Tab
  // indents, Escape closes and Ctrl+Right moves by a word otherwise.)
  Prec.highest(
    keymap.of([
      { key: "Tab", run: take },
      { key: "Escape", run: drop },
      { key: "Mod-ArrowRight", run: takeWord },
    ]),
  ),
  // (Escape that closes the completion list, which takes the key before this does, also ends the suggestion that
  // was waiting for the list to close.)
  EditorView.domEventObservers({
    keydown(e, view) {
      if (e.key === "Escape") view.plugin(asker)?.stop();
    },
  }),
  // Away from the editor, a suggestion that was shown is gone.
  EditorView.domEventHandlers({
    blur(_e, view) {
      if (view.state.field(ghostField, false))
        setTimeout(() => {
          if (!view.hasFocus && view.state.field(ghostField, false)) view.dispatch({ effects: setGhost.of(null) });
        }, 150);
      return false;
    },
  }),
];
