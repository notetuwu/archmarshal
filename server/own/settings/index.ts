// Archmarshal's own tools: its settings, from the one table in shared/own-settings/. Reading them (settings_read),
// changing one (setting_change, asked with its title and the old and new value in plain words), downloading or
// removing a part (download_part: a language server, a voice-input model, the reading voices; "changes the computer"),
// and the model a new chat starts with (model_default). What the table's NEVER holds is refused before anything else,
// with where in Settings the person does it.
//
// Where each is kept: settings.json (server/store/), one of Archmarshal's own routes (reached over the loopback,
// reach.ts), or the browser. The browser's: the page sends what it has with each turn (TurnRequest.browser, kept here
// by chat with noteBrowser), and a change is a "setting" event of the chat's running turn, which the page that follows
// it carries out (src/ownSettings.ts). No new connection: the turn's own stream is the one the page already reads.
import type { OwnTool } from "../tools";
import { problems } from "./which";
import { read, change } from "./read-change";
import { download, defaultModel } from "./download";
import { readOne } from "./read-one";
import { valueOf } from "./value";

export const settingTools: OwnTool[] = problems.length ? [] : [read, change, download, defaultModel];
/** For tests: the same checks the tools make. */
export const settingsInternals = { readOne, valueOf };
export { noteBrowser } from "./browser";
export { neverOf, settingOf } from "./which";
