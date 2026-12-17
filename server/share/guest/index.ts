// The share server's front: what answers a guest's browser. It runs in a process of its own (front.ts) that can read what's
// shared and the built page, write nothing, and start nothing; so it decides nothing either. Who a visitor is and what
// they may reach is asked of Archmarshal for every request (desk.ts, where the routes are), and what's done here is what
// a visitor's bytes touch: reading the request, the checks of where it comes from, sending files, reading folders, and
// previews of documents guests may have uploaded.
//
// The page a guest opens is Archmarshal's own Drive (dist/guest.html, src/guest.tsx), so its requests are Drive's. Here:
//   GET    /                        the guest's page (dist/guest.html)
//   GET    /assets/…, /icons/…      the built page's files
//   GET    /app                     a link for apps opened in a browser (its token is after the #, never sent): the same
//                                   page, saying it's for an app
//   GET    /inv/:token              an invite link opened: the same page, with a button. Nothing is used up yet: chat and
//                                   mail programs open every link themselves first, to show a preview of it
//   everything else                 desk.ts
//
// Every request: its Host, Origin and where the browser says it comes from are checked first.
//
// The parts: handle.ts (one request), checks.ts (where it comes from), files.ts (the page and its rules), send.ts
// (lists and files), upload.ts (uploads streamed on).
export { handleShareRequest } from "./handle";
