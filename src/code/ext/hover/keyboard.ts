// "Show what's under the cursor" (Ctrl+K Ctrl+I): the same box at the cursor, for the keyboard; pressed again, it
// goes into the box. Escape closes it.
import i18n from "i18next";
import { StateEffect, StateField } from "@codemirror/state";
import { showTooltip, type Command, type Tooltip } from "@codemirror/view";
import { setEditorCommands } from "../../../commands";
import { hostOf } from "../shared";
import { boxAt } from "./box";

export const setPinned = StateEffect.define<Tooltip | null>();
export const pinned = StateField.define<Tooltip | null>({
  create: () => null,
  update(t, tr) {
    for (const e of tr.effects) if (e.is(setPinned)) return e.value;
    return t && (tr.docChanged || tr.selection) ? null : t;
  },
  provide: (f) => showTooltip.from(f),
});
const showHover: Command = (view) => {
  const say = (text: string) => view.state.facet(hostOf)?.say(text);
  if (view.state.field(pinned, false) === undefined) {
    say(i18n.t("codeTools:hover.noServer"));
    return true;
  }
  // Pressed again while the box shows: the keyboard goes into it.
  const open = view.state.field(pinned, false) && view.dom.querySelector<HTMLElement>(".cs-hover-pinned");
  if (open) {
    open.focus();
    return true;
  }
  const head = view.state.selection.main.head,
    doc = view.state.doc;
  void boxAt(view, head, 1).then((t) => {
    if (view.state.doc !== doc || view.state.selection.main.head !== head) return;
    if (!t) return say(i18n.t("codeTools:hover.nothing"));
    const create = t.create;
    // (The box can be scrolled with the keyboard once Tab has gone into it.)
    view.dispatch({
      effects: setPinned.of({
        ...t,
        create: (v) => {
          const made = create(v);
          made.dom.classList.add("cs-hover-pinned");
          made.dom.tabIndex = 0;
          made.dom.setAttribute("aria-label", i18n.t("codeTools:hover.aria"));
          // (Escape inside the box: it goes, and the keyboard is back in the text.)
          made.dom.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              v.dispatch({ effects: setPinned.of(null) });
              v.focus();
            }
          });
          return made;
        },
      }),
    });
  });
  return true;
};
setEditorCommands({ "editor.hover": showHover });
