// Staying inside the folder a request names (as the tree does, `inside::at`), and what moving asks of a folder or a
// name.
use crate::base::*;
use crate::code::workspace::common::{bad, is_dir};
use crate::code::workspace::inside::{At, Opts, at};

pub use crate::code::workspace::inside::root_of;

pub const LINK: Opts = Opts { top: false, link: true };

/// The folder a request names, from a JSON field.
pub fn root_in(v: &Value) -> Res<String> {
    root_of(v.as_str())
}
/// A folder in the root that is there ("": the root itself).
pub fn folder_at(root: &str, raw: &Value) -> Res<At> {
    let d = at(root, Some(raw.as_str().unwrap_or("")), Opts { top: true, link: false })?;
    if !is_dir(&d.full) {
        return Err(bad(404, "That folder isn't there (anymore)."));
    }
    Ok(d)
}
/// One name (no folders in it), as text.
pub fn name_of(raw: &Value) -> Res<&str> {
    match raw.as_str() {
        Some(s) if !s.is_empty() && js::len(s) <= 255 && !s.contains(['\\', '/', '\0']) && s != "." && s != ".." => {
            Ok(s)
        }
        _ => Err(bad(400, "That name can't be used.")),
    }
}
