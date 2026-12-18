// The picture behind the portal, as it's set and as it's sent to a page: a large one (a PNG straight from a screenshot
// is often 4 MB) goes as a WebP of at most SIDE pixels on its longer side, made once in the pictures' locked process
// (drive's draw) and kept next to it as wallpaper-<which>.view.webp. It's made again when the picture is newer than
// it. The picture itself stays as it was set. A GIF goes as it is (it may move), and so does one that's small already.
use super::WallFile;
use super::respond::{error, json};
use crate::base::task::{Shared, shared};
use crate::base::{Handled, Value, go, js, json};
use crate::drive::{Whose, Wish, draw};
use crate::store::data;
use base64::Engine;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Longer side of what's sent: a 1440p screen's width; it's drawn under frosted glass, often blurred.
const SIDE: u32 = 2560;
/// Up to this many bytes, the picture goes as it is.
const SMALL: u64 = 400_000;

thread_local! {
    /// (Several pages asking at once wait for the one being made.)
    static MAKING: RefCell<HashMap<String, Shared<WallFile>>> = RefCell::new(HashMap::new());
}
pub fn view_file(which: &str) -> PathBuf {
    data().join(format!("wallpaper-{which}.view.webp"))
}
fn type_of(ext: &str) -> String {
    if ext.starts_with("jp") { "image/jpeg".into() } else { format!("image/{ext}") }
}

/// What a page gets for /api/wallpaper/<which>.<ext>: the file to send and its type, or None when there's none.
pub async fn wallpaper_file(dark: bool, ext: &str) -> Option<WallFile> {
    let which = if dark { "dark" } else { "light" };
    let file = data().join(format!("wallpaper-{which}.{ext}"));
    let st = std::fs::metadata(&file).ok().filter(|m| m.is_file())?;
    let orig = WallFile { file: file.clone(), kind: type_of(ext), size: st.len() };
    if ext == "gif" || st.len() <= SMALL {
        return Some(orig);
    }
    let view = view_file(which);
    let mtime = js::ms(st.modified());
    if let Ok(vst) = std::fs::metadata(&view) {
        if js::ms(vst.modified()) >= mtime {
            return Some(if vst.len() < st.len() {
                WallFile { file: view, kind: "image/webp".into(), size: vst.len() }
            } else {
                orig
            });
        }
    }
    let key = format!("{}|{mtime}", view.display());
    let job = MAKING.with_borrow(|m| m.get(&key).cloned());
    let job = job.unwrap_or_else(|| {
        let k = key.clone();
        let job = shared(async move {
            let r = make_view(&file, &view, orig).await;
            MAKING.with_borrow_mut(|m| m.remove(&k));
            r
        });
        MAKING.with_borrow_mut(|m| m.insert(key, job.clone()));
        job
    });
    Some(job.await)
}

async fn make_view(file: &Path, view: &Path, orig: WallFile) -> WallFile {
    let tmp = PathBuf::from(format!("{}.tmp", view.display()));
    let made = async {
        let bytes = tokio::fs::read(file).await?;
        let webp = draw(Whose::Owner, Wish { bytes, heic: false, side: SIDE, square: false, webp: true }).await?;
        write_private(&tmp, &webp)?;
        std::fs::rename(&tmp, view)?;
        Ok::<_, crate::base::Fail>(webp.len() as u64)
    };
    match made.await {
        Ok(n) if n < orig.size => WallFile { file: view.to_path_buf(), kind: "image/webp".into(), size: n },
        Ok(_) => orig,
        // (One that can't be read here goes as it is: the browser may still show it.)
        Err(_) => {
            let _ = std::fs::remove_file(&tmp);
            orig
        }
    }
}
fn write_private(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    std::io::Write::write_all(&mut o.open(file)?, bytes)
}

/// POST /api/wallpaper { which, data }: a data URL of a picture, kept as wallpaper-<which>.<its real format>.
pub fn save_wallpaper(b: &Value) -> Handled {
    let which = match b.get("which").and_then(Value::as_str) {
        Some("light") => Some("light"),
        Some("dark") => Some("dark"),
        _ => None,
    };
    let m = b
        .get("data")
        .and_then(Value::as_str)
        .and_then(|d| re!(r"^data:image/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$").captures(d));
    let (Some(which), Some(m)) = (which, m) else {
        return error(400, "Send `which` (dark or light) and a `data` URL of a JPEG, PNG, WebP or GIF picture.");
    };
    // (As Buffer.from(…, "base64") reads it: padding or not.)
    let lenient = base64::engine::GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        base64::engine::GeneralPurposeConfig::new()
            .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent)
            .with_decode_allow_trailing_bits(true),
    );
    let text = m[2].split('=').next().unwrap_or("");
    let buf = lenient.decode(text).unwrap_or_default();
    if buf.is_empty() || buf.len() > 18_000_000 {
        return error(413, "That picture is empty or over 18 MB; pick a smaller one.");
    }
    // The format is what the bytes say, not what they were sent as.
    let kind = if buf.len() > 3 && buf[..3] == [0xff, 0xd8, 0xff] {
        "jpg"
    } else if buf.starts_with(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) {
        "png"
    } else if buf.starts_with(b"RIFF") && buf.get(8..12) == Some(b"WEBP") {
        "webp"
    } else if buf.starts_with(b"GIF87a") || buf.starts_with(b"GIF89a") {
        "gif"
    } else {
        return error(400, "That isn't a JPEG, PNG, WebP or GIF picture.");
    };
    for ext in ["jpg", "png", "webp", "gif", "view.webp"] {
        let _ = std::fs::remove_file(data().join(format!("wallpaper-{which}.{ext}")));
    }
    std::fs::create_dir_all(data())?;
    write_private(&data().join(format!("wallpaper-{which}.{kind}")), &buf)?;
    // (Its smaller copy made now, before the page asks.)
    go(wallpaper_file(which == "dark", kind));
    json(200, &json!({ "url": format!("/api/wallpaper/{which}.{kind}") }))
}
