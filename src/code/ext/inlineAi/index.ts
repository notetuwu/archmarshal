// Suggestions from a model as you type: a moment after typing stops, what the model thinks comes next is shown
// after the cursor in quiet letters (one line or several). Tab takes it, Escape drops it, Ctrl+Right takes its next
// word, and typing what it says keeps the rest. Off until switched on (Settings → Code editor, or the status bar);
// Alt+\ asks for one right now, switched on or not.
//
// Nothing is asked in a file that can't be changed, while something is selected or there are several cursors, or
// while the completion list is open (a suggestion that's there is hidden behind it). A request under way is dropped
// as soon as typing goes on or the cursor moves. A file kept from the model (the project's patterns) is never sent.
// The asking itself and what was chosen are in store.ts; the server's side is server/code/complete/. The parts:
// ghost.ts (the suggestion shown), asker.ts (asking for one), keys.ts (taking it), AiStatus.tsx (the status bar).
import i18n from "i18next";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { run, setEditorCommands } from "../../../commands";
import { hostOf } from "../shared";
import { loadSuggest, setSuggest, suggestNow } from "./store";
import { ghostField, ghostShown, setGhost } from "./ghost";
import { asker } from "./asker";
import { drop, take, takeWord } from "./keys";

// The two that are commands (../../../commands): asking for one now, and switching them on or off.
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
