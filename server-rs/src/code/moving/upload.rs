// Files dropped in from the computer's file manager, written into a folder.
use super::common::*;
use super::paths::*;
use crate::base::*;
use crate::code::workspace::common::{bad, dirname, is_absolute};
use crate::code::workspace::inside::{At, Opts, at};
use base64::Engine;
use std::io::Write;
use std::path::Path;

/// Buffer.from(text, "base64"): what isn't base64 is passed over, padding or not, the URL-safe letters too.
pub fn base64_bytes(text: &str) -> Vec<u8> {
    let mut clean: Vec<u8> = text
        .bytes()
        .take_while(|&b| b != b'=')
        .filter_map(|b| match b {
            b'-' => Some(b'+'),
            b'_' => Some(b'/'),
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'+' | b'/' => Some(b),
            _ => None,
        })
        .collect();
    if clean.len() % 4 == 1 {
        clean.pop();
    }
    let engine = base64::engine::GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        base64::engine::GeneralPurposeConfig::new()
            .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent)
            .with_decode_allow_trailing_bits(true),
    );
    engine.decode(&clean).unwrap_or_default()
}

/// Writes each file under `dir` (its `path` may have folders, which are made). A file that's already there is left
/// as it is and named in `skipped`: the page asks about taken names before it sends.
pub fn upload(root: &str, b: &Value) -> Res<Value> {
    let d = folder_at(root, &b["dir"])?;
    let files = b["files"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let dirs = b["dirs"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    if files.len() + dirs.len() > MAX_FILES {
        return Err(bad(413, &format!("That's too many files at once (more than {MAX_FILES}).")));
    }
    let in_dir = |raw: &Value| -> Res<At> {
        match raw.as_str() {
            Some(r) if !r.is_empty() && !is_absolute(r) && !r.starts_with(['\\', '/']) => {
                at(root, Some(&join(&d.full, r)), Opts::default())
            }
            _ => Err(bad(400, "Say which path.")),
        }
    };
    // Everything is checked before anything is written: one path that's refused means nothing of this request is made.
    let folders = dirs.iter().map(in_dir).collect::<Res<Vec<_>>>()?;
    let mut todo = Vec::with_capacity(files.len());
    for file in files {
        let f = in_dir(&file["path"])?;
        let Some(data) = file["data"].as_str() else { return Err(bad(400, "A file came without what's in it.")) };
        // (Four letters of base64 are three bytes: too big is seen before it's unpacked.)
        if data.len() as f64 > (MAX_FILE as f64 * 4.0) / 3.0 + 8.0 {
            let name = Path::new(&f.full).file_name().map(files::text).unwrap_or_default();
            return Err(bad(
                413,
                &format!(
                    "\"{name}\" is too big to bring in this way (over 25 MB). Copy it in the file manager instead."
                ),
            ));
        }
        todo.push((f, data));
    }
    for f in folders {
        std::fs::create_dir_all(&f.full)?;
    }
    let (mut made, mut skipped) = (Vec::new(), Vec::new());
    for (f, text) in todo {
        let data = base64_bytes(text);
        std::fs::create_dir_all(dirname(&f.full))?;
        let wrote =
            std::fs::OpenOptions::new().write(true).create_new(true).open(&f.full).and_then(|mut o| o.write_all(&data));
        match wrote {
            Ok(()) => made.push(f.rel),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => skipped.push(f.rel),
            Err(e) => return Err(e.into()),
        }
    }
    Ok(json!({ "ok": true, "made": made, "skipped": skipped }))
}
