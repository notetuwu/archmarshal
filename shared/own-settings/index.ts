// The settings a chat may read and change for the person (server/own/settings/: settings_read, setting_change,
// download_part), in one table: each one's id, its title as Settings shows it, where in Settings it is, where it's
// kept, what it may be, and how risky a change is. The page (src/ownSettings.ts) sets and reports the ones kept in the
// browser by the same ids. Settings' own search (INDEX in src/Settings/) is checked against this table by
// tests/own-settings.test.ts: each of its entries is here, or in NEVER, or in LEFT_OUT with why.
//
// NEVER is the guard: what no model is offered, in any mode, whatever it asks (keys, sign-ins, accounts, addresses
// that carry keys or could send chats elsewhere, and everything that weakens the asking or the safety rules). A
// request for one is answered with where in Settings the person does it themselves. `tableProblems` says when an entry
// of SETTINGS reaches into one of those (the test runs it, and the server refuses to offer a table that has any).
//
// The table is split by the parts of Settings (local-models.ts, basalt.ts, chat.ts, voice.ts, conversation.ts, editor.ts,
// general.ts, look.ts) and gathered in settings.ts; never.ts and left-out.ts hold the rest, checks.ts the checks.
export type { NeverDef, SettingDef, SettingKind, SettingWhere } from "./types";
export { BROWSER_IDS, SETTINGS } from "./settings";
export { NEVER } from "./never";
export { LEFT_OUT } from "./left-out";
export { neverAnswer, sayValue, tableProblems } from "./checks";
