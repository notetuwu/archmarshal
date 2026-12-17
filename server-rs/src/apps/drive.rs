// Drive, part of the portal like Mail: folders on this computer as a file explorer (drive/, the page's drive). It's
// a place with a page of its own in the left bar's apps; it has no tools for the chat yet.
use super::{LiveApp, built_in};

pub fn drive_app() -> LiveApp {
    built_in(
        "drive",
        "Drive",
        "Folders on this computer as a file explorer: drives, pinned folders, upload, previews, and deleting into a trash.",
        "folder",
        vec![],
    )
}
