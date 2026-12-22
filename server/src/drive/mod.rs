// Drive: folders on this computer as a file explorer inside Archmarshal (src/drive/), its routes under /api/drive/
// (routes/). Every path from a page or a guest goes through safe.rs; what's too private to hand out is private.rs's;
// the drives and pins are store.rs's. Files are listed and changed by files.rs and files_write.rs, sent by send.rs,
// previewed by preview/, and drawn small (thumb.rs) in a locked program of their own (pictures.rs, pictures_main.rs,
// draw.rs). What happened to each thing is activity.rs's; its description notes.rs's; folders' colours
// folder_colours.rs's. Drives on somebody else's computer, shared with the person: remote.rs and remote_ask.rs.
mod activity;
mod draw;
mod drives;
mod files;
mod files_write;
mod folder_colours;
mod kinds;
mod listing;
mod names;
mod notes;
mod pictures;
mod pictures_main;
mod pictures_run;
mod preview;
mod private;
mod remote;
mod remote_ask;
mod routes;
mod safe;
mod send;
mod store;
#[cfg(test)]
mod tests;
mod thumb;

pub use activity::{ACTIVITY_CAP, NewEvent, activity_for, last_opened, record_activity, record_all, under};
pub use files::{Entry, ListOpts, TRASH, entry_of, list, trash, trash_one};
pub use files_write::save_upload;
pub use folder_colours::folder_colours;
pub use kinds::kind_of;
pub use notes::{Note, get_note};
pub use pictures::{PIXELS_MAX, Whose, Wish, draw};
pub use pictures_main::pictures_main;
pub use preview::preview;
pub use private::{SYSTEM_DISK, is_private, is_private_root, is_system_disk};
pub use remote::{Remote, remote_of, remotes};
pub use remote_ask::{ask_file, ask_json};
pub use routes::handle_drive;
pub use safe::{canonical_rel, resolve, resolve_dir, segments, segments_of, unique_name};
pub use send::{send_file, try_send_file};
pub use store::{drive_of, settings};
pub use thumb::thumbnail;
#[cfg(test)]
pub use {drives::add_drive, store::forget};
