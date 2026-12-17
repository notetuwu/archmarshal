// Mail: the connected Gmail accounts as a mail client, part of Archmarshal (server's mail routes do the work).
//   view/          — the page (MailView.tsx): search, places, the list, the reading view, the chat beside it
//   compose/       — writing an email (MailCompose.tsx)
//   subscriptions/ — Mail → Subscriptions: leaving newsletters and lists
//   search/        — the search box with suggestions for Gmail's search words
//   types.ts, places.ts, langs.ts, format.ts — what the parts share
export { MailView } from "./view/MailView";
export type { MailTarget } from "./types";
