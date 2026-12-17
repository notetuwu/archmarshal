// The commands of the window as a whole (data only: names, groups and default keys).
import type { CommandRaw } from "./types";

export const WINDOW_COMMANDS: CommandRaw[] = [
  // ---- The window ----
  {
    id: "palette",
    titleKey: "commands.palette",
    categoryKey: "commandCategories.view",
    also: "command palette",
    when: "global",
    keys: ["Ctrl+Shift+P", "F1"],
    terminal: true,
  },
  {
    id: "window.reload",
    titleKey: "commands.window.reload",
    categoryKey: "commandCategories.view",
    also: "refresh developer",
    when: "global",
  },
  {
    id: "view.sidebar",
    titleKey: "commands.view.sidebar",
    categoryKey: "commandCategories.view",
    also: "toggle sidebar explorer files primary",
    when: "global",
    keys: ["Ctrl+B"],
  },
  {
    id: "view.leftBar",
    titleKey: "commands.view.leftBar",
    categoryKey: "commandCategories.view",
    also: "toggle sidebar navigation narrow",
    when: "global",
    keys: ["Ctrl+Alt+B"],
  },
  {
    id: "view.terminal",
    titleKey: "commands.view.terminal",
    categoryKey: "commandCategories.view",
    also: "toggle terminal panel console shell",
    when: "global",
    keys: ["Ctrl+`"],
    terminal: true,
  },
  {
    id: "chat.new",
    titleKey: "commands.chat.new",
    categoryKey: "commandCategories.chat",
    when: "global",
    keys: ["Ctrl+Alt+N"],
  },
  // (The chat in front gives it: voice/Talk.tsx.)
  {
    id: "chat.talk",
    titleKey: "commands.chat.talk",
    categoryKey: "commandCategories.chat",
    also: "voice conversation speak jarvis spoken replies background tasks toggle",
    when: "global",
  },
  // (ProjectView.tsx gives it while a project's page is shown.)
  {
    id: "project.goToChat",
    titleKey: "commands.project.goToChat",
    categoryKey: "commandCategories.chat",
    also: "switch open chats tabs sessions quick open editors",
    when: "global",
    keys: ["Alt+C"],
  },
  // (Only while a project with a test command is shown: projects/ProjectView.tsx.)
  {
    id: "project.tests",
    titleKey: "commands.project.tests",
    categoryKey: "commandCategories.project",
    also: "test npm jest vitest pytest check",
    when: "global",
  },
  {
    id: "games.toggle",
    titleKey: "commands.games.toggle",
    categoryKey: "commandCategories.view",
    also: "game mode gaming unload model free graphics card vram",
    when: "global",
  },
  {
    id: "settings.open",
    titleKey: "commands.settings.open",
    categoryKey: "commandCategories.preferences",
    when: "global",
    keys: ["Ctrl+,"],
  },
  {
    id: "settings.usage",
    titleKey: "commands.settings.usage",
    categoryKey: "commandCategories.preferences",
    also: "plan limit quota credit left cost",
    when: "global",
  },
  {
    id: "settings.keys",
    titleKey: "commands.settings.keys",
    categoryKey: "commandCategories.preferences",
    also: "keybindings hotkeys keys",
    when: "global",
    keys: ["Ctrl+K Ctrl+S"],
  },
  {
    id: "settings.editor",
    titleKey: "commands.settings.editor",
    categoryKey: "commandCategories.preferences",
    also: "theme colours snippets ai suggestions",
    when: "global",
  },
  {
    id: "settings.lsp",
    titleKey: "commands.settings.lsp",
    categoryKey: "commandCategories.preferences",
    also: "lsp install typescript python",
    when: "global",
  },
];
