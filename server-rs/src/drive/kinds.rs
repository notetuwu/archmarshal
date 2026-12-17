// What kind of file a name is, by its ending (a picture, a video, a text…): the page picks its icon and viewer by it.
use super::safe::ext_name;

pub const IMAGE_EXT: &[&str] =
    &[".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".heic", ".heif", ".tif", ".tiff"];
pub const VIDEO_EXT: &[&str] = &[".mp4", ".webm", ".mov", ".mkv", ".m4v", ".avi"];
pub const TEXT_EXT: &[&str] = &[
    ".txt",
    ".md",
    ".json",
    ".csv",
    ".log",
    ".yml",
    ".yaml",
    ".toml",
    ".ini",
    ".xml",
    ".html",
    ".css",
    ".js",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".jsx",
    ".sh",
    ".bat",
    ".ps1",
    ".gitignore",
    ".env",
];
pub fn kind_of(name: &str) -> String {
    let ext = ext_name(name).to_lowercase();
    let e = ext.as_str();
    if IMAGE_EXT.contains(&e) {
        "image".into()
    } else if VIDEO_EXT.contains(&e) {
        "video".into()
    } else if e == ".pdf" {
        "pdf".into()
    } else if TEXT_EXT.contains(&e) {
        "text".into()
    } else if e.is_empty() {
        "file".into()
    } else {
        e[1..].to_string()
    }
}
