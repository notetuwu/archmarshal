// Mail in the chat: the Gmail accounts connected in Settings → Accounts (google.ts), driven the way the person would
// drive the Mail page (src/MailView.tsx), by voice or in a typed chat. The tools find mail and show it in Mail (the
// list filtered, the search in Mail's search field), open one email in the reading view, go back to the list, open the
// compose window and fill it in while the person watches (and types into it themselves), read the draft back, and send
// it or archive and delete, which is always asked first (a mark as read or a star on a few is done at once): in a chat with the asking card (Deny, Allow), in conversation
// mode aloud, confirmed only by the person's next message (server/own/tools/ askFirst and change_confirm).
//
// The page is told through Mail's desk (server/mail-desk.ts): it does what it's told and says what it shows. Before a
// tool changes the email being written it reads the window as it is, and a field the person changed since is left as
// they wrote it. With no window open, a search still answers, and an email to write becomes a card that opens it.
//
// Mail is private in a way a trip isn't: the tools are only offered to models that run on this computer, unless
// Settings says models over the internet may read it too.
//
// The parts: app.ts (the app and what the model is told), one file per group of tools (search, read, write, fill,
// send, organize), query.ts and pick.ts (the search and the email meant), util.ts (what they share).
export { mailApp } from "./app";
export { mailQuery } from "./query";
