// The whole list of commands, with their names and groups in the language shown, and a lookup by id.
import i18n from "i18next";
import type { CommandDef } from "./types";
import { WINDOW_COMMANDS } from "./table-window";
import { CODE_COMMANDS } from "./table-code";
import { TEXT_COMMANDS } from "./table-text";
import { MORE_TEXT_COMMANDS } from "./table-text-more";
import { MENU_COMMANDS } from "./table-menu";

const RAW = [...WINDOW_COMMANDS, ...CODE_COMMANDS, ...TEXT_COMMANDS, ...MORE_TEXT_COMMANDS, ...MENU_COMMANDS];
export const COMMANDS: CommandDef[] = RAW.map(({ titleKey, categoryKey, ...c }) =>
  Object.defineProperties({ ...c } as CommandDef, {
    title: { get: () => i18n.t(titleKey, { ns: "common" }), enumerable: true },
    category: { get: () => i18n.t(categoryKey, { ns: "common" }), enumerable: true },
  }),
);
export const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));
