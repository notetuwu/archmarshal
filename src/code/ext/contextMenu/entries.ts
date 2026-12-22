// The menu's entries, in order, and whether each can work now (`off` says why not): the language server's
// (nav-entries.ts), then formatting, change all occurrences, cut, copy and paste, Archmarshal's own, the palette.
import { EditorSelection, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import i18n from "i18next";
import {
  AlignLeft,
  ClipboardPaste,
  Command,
  Copy,
  FileType,
  MessageCircleQuestion,
  MessageSquarePlus,
  Scissors,
  Search,
  TextSelect,
} from "lucide-react";
import { pageItems } from "../../../ContextMenu/PageItems";
import { fileOf, hostOf } from "../shared";
import { formatOff } from "../format";
import type { Plan, Probe } from "./probe";
import { navEntries } from "./nav-entries";

export interface Entry {
  id: string;
  icon: typeof Copy;
  title: string;
  /** The keys shown when the command has none of its own (the browser's, for cut, copy and paste). */
  keys?: string;
  /** Why it can't work now ("": it can). */
  off: string;
  /** What it does, for the entries whose name doesn't say it all. */
  tip?: string;
  /** Done to the text before the command runs. */
  before?: (view: EditorView) => void;
}
/** What "this" is: what's selected, else the name the cursor is on ("" for neither). */
export function subject(state: EditorState) {
  const sel = state.selection.main,
    word = sel.empty ? state.wordAt(sel.head) : null;
  return sel.empty ? (word ? state.sliceDoc(word.from, word.to) : "") : state.sliceDoc(sel.from, sel.to);
}

export function entriesFor(view: EditorView, probe: Probe, plan: Plan): (Entry | null)[] {
  const state = view.state,
    sel = state.selection.main;
  const word = state.wordAt(sel.head),
    has = !sel.empty,
    locked = state.readOnly ? i18n.t("codeTools:menu.readOnly") : "";
  const this_ = subject(state).split("\n")[0].trim(),
    short = this_.length > 24 ? `${this_.slice(0, 23)}…` : this_;
  const { nav, rename } = navEntries(view, probe, plan);
  return [
    ...nav,
    ...(nav.length ? [null] : []),
    ...rename,
    {
      id: "editor.format",
      icon: AlignLeft,
      title: i18n.t("codeTools:menu.format"),
      off: formatOff(state, view),
      tip: i18n.t("codeTools:menu.formatTip"),
    },
    ...(has
      ? [
          {
            id: "editor.formatSelection",
            icon: AlignLeft,
            title: i18n.t("codeTools:menu.formatSelection"),
            off: formatOff(state, view, true),
            tip: i18n.t("codeTools:menu.formatTip"),
          },
        ]
      : []),
    {
      id: "editor.allMatches",
      icon: TextSelect,
      title: i18n.t("codeTools:menu.allMatches"),
      off: locked || (has || word ? "" : i18n.t("codeTools:menu.selectFirst")),
      tip: i18n.t("codeTools:menu.allMatchesTip"),
      before: (v) => {
        const s = v.state.selection.main,
          w = s.empty ? v.state.wordAt(s.head) : null;
        if (w) v.dispatch({ selection: EditorSelection.single(w.from, w.to) });
      },
    },
    null,
    { id: "editor.cut", icon: Scissors, title: i18n.t("codeTools:menu.cut"), keys: "Ctrl+X", off: locked },
    { id: "editor.copy", icon: Copy, title: i18n.t("codeTools:menu.copy"), keys: "Ctrl+C", off: "" },
    { id: "editor.paste", icon: ClipboardPaste, title: i18n.t("codeTools:menu.paste"), keys: "Ctrl+V", off: locked },
    null,
    {
      id: "editor.searchSelection",
      icon: Search,
      title: short ? i18n.t("codeTools:menu.searchFor", { text: short }) : i18n.t("codeTools:menu.search"),
      off: this_ ? "" : i18n.t("codeTools:menu.selectFirst"),
    },
    {
      id: "editor.typeFromSelection",
      icon: FileType,
      title: i18n.t("codeTools:menu.makeType"),
      off: sel.empty || !state.sliceDoc(sel.from, sel.to).trim() ? i18n.t("codeTools:menu.makeTypeOff") : "",
      tip: i18n.t("codeTools:menu.makeTypeTip"),
    },
    {
      id: "chat.addRef",
      icon: MessageSquarePlus,
      title: i18n.t("codeTools:menu.addToChat"),
      off: state.facet(hostOf)?.hidden(state.facet(fileOf)) ? i18n.t("codeTools:menu.hiddenFile") : "",
      tip: has ? i18n.t("codeTools:menu.addLinesTip") : i18n.t("codeTools:menu.addFileTip"),
    },
    {
      id: "editor.ask",
      icon: MessageCircleQuestion,
      title: i18n.t("codeTools:menu.ask"),
      off: state.facet(hostOf)?.hidden(state.facet(fileOf)) ? i18n.t("codeTools:menu.hiddenFile") : "",
      tip: has ? i18n.t("codeTools:menu.askSelectionTip") : i18n.t("codeTools:menu.askLineTip"),
    },
    null,
    { id: "palette", icon: Command, title: i18n.t("codeTools:menu.palette"), off: "" },
    null,
    ...pageItems().map((p) => ({ id: p.id, icon: p.icon, title: i18n.t(`common:${p.words}`), off: "" })),
  ];
}
