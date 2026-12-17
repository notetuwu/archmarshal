// Asking for a suggestion: a moment after typing stops (or at once when the person asks), with the text around the
// cursor; dropped as soon as typing goes on or the cursor moves.
import i18n from "i18next";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { language } from "@codemirror/language";
import { fileOf, hostOf } from "../shared";
import { askSuggestion, onSuggest, suggestNow, suggestRests } from "./store";
import { ghostField, setGhost } from "./ghost";

/** How much of the file goes to the model: the text before the cursor and after it, in characters. */
const BEFORE = 8000,
  AFTER = 2000;

export const asker = ViewPlugin.fromClass(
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
