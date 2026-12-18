// The shares themselves and the overrides over them, kept in data/drive-shares.json (the Archmarshal data folder,
// like store/ and the drive's own store) as { shares, overrides }. Every read goes to the file: a share that was
// removed must fail on the very next request, so nothing here is cached in memory. A share names a drive by its id
// (drive.json, read fresh too) and the path of a folder or a file inside it; the path itself is resolved through
// drive's safe functions, so a share can never name a path outside its drive.
// The parts: file.rs (the file), read.rs (reading it), shares.rs and overrides.rs (changing it), target.rs and never.rs
// (what a share is about, and what never is), ids.rs and override_at.rs (which override holds where).
pub mod checks;
pub mod file;
pub mod ids;
pub mod never;
pub mod override_at;
pub mod overrides;
pub mod read;
pub mod seen;
pub mod shares;
pub mod target;

pub use file::{clean_email, drive_root, email_ok, fold, real, shares_damaged};
pub use ids::{Seen, fid_of, new_seen};
pub use never::{holds_drive, never_shared, never_shared_in};
pub use override_at::{closed_above, grants, override_at};
pub use overrides::{remove_override, set_override};
pub use read::{list_overrides, list_shares, overrides_of, share_of, shares_with_email};
pub use seen::touch_share;
pub use shares::{create_share, follow_move, remove_all_shares, remove_share, set_share_access, set_share_role};
pub use target::{Target, contained_in, covers, share_folder, share_target, shareable_folder, target_of};
