// Settings and chats, kept as files in data/ next to the project (git-ignored). API keys stay in settings.json and
// never go to the page.
// Parts: paths.ts (where), defaults.ts and clean.ts (what settings may hold), settings.ts, chats.ts, and
// chat-index.ts with chat-info.ts (what each chat is without its messages, kept in memory for the lists).
export { DATA } from "./paths";
export { STRATA_CTX } from "./defaults";
export { readSettings, settingsView, writeSettings } from "./settings";
export { deleteChat, listChats, newChat, readChat, writeChat } from "./chats";
export { chatInfo, chatInfos } from "./chat-index";
export type { ChatInfo } from "./chat-info";
