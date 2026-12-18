// What the share server's front (guest/) asks of Archmarshal: who a visitor is, what they may reach, and everything that
// reads or writes something. The front answers the internet from a process of its own that can open no file at all
// (locked/); so every decision is made here, on Archmarshal's side, and what the front says is taken as a visitor's own
// word: each question comes with the visitor's cookies and is checked from the start.
//
//   GET    /api/theme               the owner's colours
//   POST   /inv/:token              the invite is spent, and sets the session cookie
//   GET    /api/known               the address this device had access as, or none
//   POST   /request-code            a six-digit code mailed to that address, ten minutes
//   POST   /verify-code             { code } → the session cookie, like an invite
//          (Only from a device that had access before, tokens.rs: anyone else can ask for nothing, and needs an invite.)
//   POST   /sign-out                this device's session ended, its cookie cleared
//   Signed in:
//   GET    /api/me                  the guest's address             GET /api/wallpaper/…   the owner's background
//   GET    /api/drive/state         the shares, as drives
//   GET    /api/drive/list?drive=&dir=&q=  · /children?drive=&dir=      a folder, and whether they may upload into it
//   GET    /api/drive/file?drive=&path=[&download=1]  · /preview · /thumb   a file
//   GET    /api/drive/notes?drive=&rel=  · /folder-colours?drive=  · /activity (always empty)
//   POST   /api/drive/upload?drive=&dir=&name=   a new file, where an "upload" share or override says so
//   POST   /api/drive/delete { items } · /rename { dir, from, to } · /move { from, items, to } · /mkdir { dir, name }
//          where the share or an override grants that (edits.rs)
//
//   GET    /api/applinks · POST /api/applinks { drive, dir, label?, role? } · DELETE /api/applinks/:id   the guest's own
//          links for apps
//
// A link for apps (applinks.rs) is a second kind of credential: `Authorization: Bearer <token>` (Ask.bearer), and then
// the cookies are never looked at. It reaches state, list (with each file's `etag`), children, file (with an ETag),
// thumb, preview, meta and upload only, and PUT file: a new version of a .json file, where it may upload and delete; as
// the guest it was made by (or the owner's share of its folder), under its folder: `/state` answers one drive (the
// link's id) whose top is that folder. A wrong token counts as a failed try, like a wrong invite.
//
// The shares and overrides are read fresh from the store for every question: a share taken away fails on the very next
// request. Errors say nothing of this computer (its paths, its user).
//
// The parts: answer.rs (the questions), drive.rs (a guest's Drive), own_links.rs (their links for apps), targets.rs
// and replace.rs (where uploads and new versions go), visitor.rs (who asks), reply.rs (the types), open.rs (the desk),
// sent.rs (what's read from the disk for the front), serve.rs (the front's questions as they come over its pipes).
pub mod answer;
pub mod drive;
pub mod open;
pub mod own_links;
pub mod replace;
pub mod reply;
pub mod sent;
pub mod serve;
pub mod targets;
pub mod visitor;
pub use open::{Desk, open_desk};
pub use reply::{Ask, Reply, json, json_with, no, refusal};
pub use visitor::UPDATE_MAX;
