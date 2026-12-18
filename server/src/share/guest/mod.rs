// The share server's front: what answers a guest's browser. It runs in a process of its own (front.rs starts it, locked:
// locked/) that can open no file, no connection and no program; so it decides nothing either. Who a visitor is and what
// they may reach is asked of Archmarshal for every request (desk/, where the routes are), and so is every byte of a file;
// what's done here is what a visitor's bytes touch: reading the request (HTTP itself, listen.rs) and the checks of where
// it comes from.
//
// The page a guest opens is Archmarshal's own Drive (dist/guest.html), so its requests are Drive's. Here:
//   GET    /                        the guest's page (dist/guest.html)
//   GET    /assets/…, /icons/…      the built page's files
//   GET    /app                     a link for apps opened in a browser (its token is after the #, never sent): the
//                                   same page, saying it's for an app
//   GET    /inv/:token              an invite link opened: the same page, with a button. Nothing is used up yet: chat
//                                   and mail programs open every link themselves first, to show a preview of it
//   everything else                 desk/
//
// Every request: its Host, Origin and where the browser says it comes from are checked first.
//
// The parts: handle.rs (one request), checks.rs (where it comes from), files.rs (the page and its rules), send.rs
// (answers and files), upload.rs (uploads streamed on), link.rs (the pipes to Archmarshal); the process itself is front_child.rs.
pub mod checks;
pub mod files;
pub mod handle;
pub mod link;
pub mod send;
pub mod upload;
