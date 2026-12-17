// Google, for Gmail: the person's own sign-in ID (a free OAuth client from the Google Cloud Console, as in the trip
// planner, whose way of doing this it follows) and the Gmail accounts connected with it: for the portal's own Mail
// (reading, organising, sending what the person writes), and read-only for the apps opened inside, which use these
// accounts instead of connecting their own (share.ts).
//
// Sign-in is Google's flow for desktop apps: the browser opens Google's page, and Google sends it back to a one-off
// server on this computer (127.0.0.1, a free port) with a code, which is swapped for a token. PKCE and a random
// `state` make sure only the sign-in started here is accepted.
//
// Safety: the tokens are kept in data/google.json and never go to the page. An embedded app's server gets a
// short-lived access token for one account when it asks (never the stored sign-in), and that token can only read.
// The permission asked for is Gmail's "modify": read, label, move to the bin, send. Nothing can be deleted for good.
// An email is only ever sent by sendMail, which only the Mail page's Send button reaches (and its Unsubscribe button,
// for a sender that asks to be written to for that: subscriptions.ts). The chat's mail_send has the page press Send
// for the email its window shows, and only after the person said yes to it (apps/mail.ts).
// (An account connected before Mail could send has the read-only permission, until it's connected again.)
//
// The parts: store.ts (the sign-in ID and accounts), signin.ts, token.ts, gmail.ts (the API), parse.ts, messages.ts,
// threads.ts, contacts.ts, and for writing mime.ts, compose.ts and send.ts.
export { clientForCopy, cloudAccount, driveAccount, gmailAccounts, parseClient, setDriveAccount } from "./store";
export { SignedOut, gmailSignOut, gmailToken, setClient } from "./token";
export { googleStatus, startGmailSignIn } from "./signin";
export { gmailApi } from "./gmail";
export { listMail, mailAttachment, mailInline, readMail, searchMail } from "./messages";
export type { Mail } from "./messages";
export { BOXES, listLabels, listThreads, moveThread, readThread, unreadCount } from "./threads";
export type { Thread } from "./threads";
export { contacts } from "./contacts";
export type { Outgoing } from "./mime";
export { deleteDraft, readDraft, saveDraft, sendMail } from "./send";
