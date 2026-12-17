// The commands of the text's right-click menu (data only).
import type { CommandRaw } from "./types";

export const MENU_COMMANDS: CommandRaw[] = [
  // ---- The text's right-click menu (code/ext/contextMenu.tsx). Cut, copy and paste have no keys of their own: Ctrl+X, C and V are the browser's ----
  {
    id: "editor.contextMenu",
    titleKey: "commands.editor.contextMenu",
    categoryKey: "commandCategories.edit",
    also: "context menu right click",
    when: "editor",
    keys: ["Shift+F10"],
  },
  {
    id: "editor.cut",
    titleKey: "commands.editor.cut",
    categoryKey: "commandCategories.edit",
    also: "clipboard",
    when: "editor",
  },
  {
    id: "editor.copy",
    titleKey: "commands.editor.copy",
    categoryKey: "commandCategories.edit",
    also: "clipboard",
    when: "editor",
  },
  {
    id: "editor.paste",
    titleKey: "commands.editor.paste",
    categoryKey: "commandCategories.edit",
    also: "clipboard insert",
    when: "editor",
  },
  {
    id: "editor.searchSelection",
    titleKey: "commands.editor.searchSelection",
    categoryKey: "commandCategories.edit",
    also: "find selection word in files grep",
    when: "editor",
  },
  {
    id: "editor.typeFromSelection",
    titleKey: "commands.editor.typeFromSelection",
    categoryKey: "commandCategories.language",
    also: "json to typescript interface convert",
    when: "editor",
  },
  // (code/ext/inlineAsk.tsx: a small box under the code to ask a model about it.)
  {
    id: "editor.ask",
    titleKey: "commands.editor.ask",
    categoryKey: "commandCategories.chat",
    also: "inline chat question explain ai model selection quick",
    when: "editor",
    keys: ["Ctrl+I"],
  },
];
