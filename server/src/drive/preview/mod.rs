// What the Drive sidebar's preview card shows of a file that isn't a picture, a video, a PDF or a font (those the page
// draws from the file itself): GET /api/drive/preview answers a DrivePreview (shared/drive.rs). Everything is capped —
// a text file is read for its first 16 KB, an office file's part for its first 8 MB unpacked, a zip's directory for its
// first entries — so a preview of a huge file is as quick as of a small one. Office files and zips are read with the
// small zip reader of zip.rs: its central directory, and one entry at a time.
//
// The parts: build.rs (the preview itself), text.rs (texts and tables), zip.rs (the zip reader), xml.rs (office XML).
mod build;
#[cfg(test)]
mod tests;
mod text;
mod xml;
mod zip;

use crate::base::*;
use crate::shared::drive::DrivePreview;

/// The preview of one file (read on a thread of its own).
pub async fn preview(file: &str) -> Res<DrivePreview> {
    let file = file.to_string();
    heavy(move || build::build(&file)).await?
}
