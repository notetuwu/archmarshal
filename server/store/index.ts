// Settings and chats, kept as files in data/ next to the project (git-ignored). API keys stay in settings.json and
// never go to the page.
// Parts: paths.ts (where), defaults.ts and clean.ts (what settings may hold), settings.ts, chats.ts.
export { DATA } from "./paths";
export { STRATA_CTX } from "./defaults";
export { readSettings, settingsView, writeSettings } from "./settings";
export { allChats, deleteChat, listChats, newChat, readChat, writeChat } from "./chats";
