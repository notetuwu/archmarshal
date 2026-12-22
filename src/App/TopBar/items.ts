// What the top bar's menus hold (data only): commands by id (../../commands), "-" a line between groups. The menus
// follow the page, as a Mac's do: a menu shows where it has something to do (`on`: the kinds of place, `needs`: a
// command that must be there), and in it only the commands that can be run now.
import type { View } from "../types";

export interface TopMenu {
  name: string;
  on?: View["kind"][];
  needs?: string;
  items: string[];
}
const GO = ["find", "-", "code.back", "code.forward", "-"];

export const MENUS: TopMenu[] = [
  // (Named after the app.)
  { name: "app", on: ["app"], items: ["app.reload", "app.restart"] },
  { name: "mail", on: ["mail"], needs: "mail.write", items: ["mail.write"] },
  {
    name: "project",
    on: ["project"],
    needs: "project.overview",
    items: [
      "project.overview",
      "project.goToChat",
      "project.last",
      "-",
      "code.browser",
      "project.shows",
      "project.tests",
      "project.automations",
    ],
  },
  { name: "chat", on: ["chat", "search"], items: ["chat.new", "chat.talk"] },
  {
    name: "file",
    needs: "code.close",
    items: [
      "code.save",
      "code.saveAll",
      "code.autoSave",
      "code.revert",
      "-",
      "code.split",
      "code.changes",
      "-",
      "code.close",
      "code.closeAll",
    ],
  },
  {
    name: "edit",
    needs: "code.close",
    items: [
      "editor.cut",
      "editor.copy",
      "editor.paste",
      "-",
      "editor.find",
      "editor.replace",
      "side.search",
      "-",
      "editor.comment",
      "editor.format",
      "editor.rename",
      "editor.ask",
    ],
  },
  {
    name: "view",
    items: [
      "view.sidebar",
      "view.leftBar",
      "view.terminal",
      "-",
      "side.chats",
      "side.files",
      "side.git",
      "side.problems",
      "side.todos",
      "-",
      "games.toggle",
      "palette",
      "window.reload",
      "window.inspect",
    ],
  },
  {
    name: "go",
    items: [
      ...GO,
      "chat.new",
      "project.goToChat",
      "code.goToFile",
      "editor.goToLine",
      "-",
      "editor.definition",
      "editor.references",
      "editor.nextProblem",
      "editor.prevProblem",
    ],
  },
];
