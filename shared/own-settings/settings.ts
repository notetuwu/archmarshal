// The whole table of settings a chat may read and change, in the order Settings shows them, gathered from its parts.
import { CHAT } from "./chat";
import { CONVERSATION } from "./conversation";
import { EDITOR } from "./editor";
import { GENERAL, UPDATES } from "./general";
import { LOCAL_MODELS } from "./local-models";
import { LOOK } from "./look";
import type { SettingDef } from "./types";
import { VOICE } from "./voice";

export const SETTINGS: SettingDef[] = [
  ...LOCAL_MODELS,
  ...CHAT,
  ...VOICE,
  ...CONVERSATION,
  ...EDITOR,
  ...GENERAL,
  ...LOOK,
  ...UPDATES,
];

/** The browser-kept ones' ids (what the page reports with each turn). */
export const BROWSER_IDS = SETTINGS.filter((s) => s.where === "browser").map((s) => s.id);
