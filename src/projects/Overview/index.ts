// A project's home, the Overview tab: what someone with several chats in one folder wants on arriving. Where was I
// (the chats and files opened last), what needs me (the chats that wait, failed or were cut off, first in the list),
// what happened since (a line that counts what finished meanwhile, and a dot on each chat that did). Its head names the
// project (renamed in place), its folders, the branch and what changed since the last commit, and how many chats work
// right now; the message box that starts a new chat stands under it (ChatView's), and under that the rest. It reads in
// a narrow tile (one column) and a wide one (cards side by side); the tab scrolls by itself.
//   OverviewHead.tsx — the head;  Overview.tsx — the rest, with RecentCards, ChatRow, SortMenu and Files
//   helpers.ts — where a chat stands, sorting, how long ago;  types.ts — what they're given
export { agoWords, deleteChat } from "./helpers";
export { Overview } from "./Overview";
export { OverviewHead } from "./OverviewHead";
export type { HomeProps } from "./types";
