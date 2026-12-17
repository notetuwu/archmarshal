// Keeping every path the browser sends inside a drive (Drive, routes/). Nothing else touches the disk with a browser path.
//
// What is refused: `..` segments (in any encoding — the path is decoded again and again until it stops changing, and
// looked at; but what's used is the path as it was given, or a folder really called "My%20files" would be taken for
// "My files", and closed to a guest under a name it doesn't have), absolute paths and drive letters, backslashes as
// separators (Windows names can't contain one, so a backslash only ever means "try to escape"), null bytes, and any
// link or junction (a symlink, or a Windows junction) on the way: such a link could point out of the Drive folder, so
// it is refused outright. On Windows also what Windows quietly turns into another name — a trailing dot or space
// ("Beta." is "Beta"), and the device names (CON, NUL, COM1…, also as "CON .txt") — so a name always means the one
// thing it says. Where a path is compared rather than opened (the sharing overrides), canonical_rel gives its real
// spelling on the disk: Windows matches names whatever their case and by their short 8.3 forms too ("BETAFO~1"), and
// only the real spelling can be compared safely.
//
// (Paths are put together here by joining the names as they were sent, never with files::resolve, which on Windows
// drops a dot or a space at the end of a name.)
use crate::base::*;
use std::path::{MAIN_SEPARATOR, Path, PathBuf};

fn fail(why: impl Into<String>) -> Fail {
    Fail::kind("PathError", why)
}

/// Decode a URL-encoded string until it stops changing (at most a few times), so %2e%2e and %252e%252e both end up seen.
fn fully_decoded(s: &str) -> String {
    let mut cur = s.to_string();
    for _ in 0..5 {
        // (A lone % or broken sequence stays as typed.)
        let Some(next) = js::decode(&cur) else { return cur };
        if next == cur {
            return cur;
        }
        cur = next;
    }
    cur
}

/// path.isAbsolute
fn absolute(s: &str) -> bool {
    if cfg!(windows) {
        s.starts_with('/') || s.starts_with('\\') || re!(r"^[A-Za-z]:[\\/]").is_match(s)
    } else {
        s.starts_with('/')
    }
}

/// A browser path → its name segments, checked, spelled as given. "" or "." gives []. Refuses (PathError) anything
/// that could leave.
pub fn segments(rel: &Value) -> Res<Vec<String>> {
    match rel {
        Value::Null => Ok(vec![]),
        Value::String(s) => segments_of(s),
        _ => Err(fail("That isn't a path.")),
    }
}
/// The same for a path that is text already.
pub fn segments_of(s: &str) -> Res<Vec<String>> {
    if s.is_empty() {
        return Ok(vec![]);
    }
    if s.contains('\0') {
        return Err(fail("That path isn't allowed."));
    }
    if re!(r"^\w+:").is_match(s) || s.starts_with('/') || s.starts_with('\\') || absolute(s) {
        return Err(fail("Only paths inside the Drive folder are allowed."));
    }
    // Decode fully; a decoded path may reveal separators or dots the raw one hid.
    let bare = fully_decoded(s);
    if bare.contains('\0') {
        return Err(fail("That path isn't allowed."));
    }
    if re!(r"[/\\]+").split(&bare).any(|p| p == "..") {
        return Err(fail("That path would leave the Drive folder."));
    }
    // Both / and \ count as separators: a name with a backslash can't exist on Windows, and on other systems the
    // server refuses it, so accepting "\" as a separator only ever closes an escape route.
    let mut out = vec![];
    for p in re!(r"[/\\]+").split(s) {
        if p.is_empty() || p == "." {
            continue;
        }
        if p == ".." {
            return Err(fail("That path would leave the Drive folder."));
        }
        if p.contains('\0') || p.contains(':') {
            return Err(fail("That path isn't allowed."));
        }
        // Windows names can't hold these; refusing keeps the same rules on every system.
        if re!(r#"[<>:"|?*]"#).is_match(p) || re!(r"[\x00-\x1f]").is_match(p) {
            return Err(fail(format!("\"{p}\" can't be a name here.")));
        }
        if cfg!(windows) && windows_alias(p) {
            return Err(fail(format!("\"{p}\" can't be a name here.")));
        }
        out.push(p.to_string());
    }
    Ok(out)
}
/// A name Windows takes for another: one ending in a dot or a space, or a device ("nul", "COM1.txt", "con .txt").
pub fn windows_alias(p: &str) -> bool {
    p.ends_with('.')
        || p.ends_with(' ')
        || re!(r"(?i)^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\..*)?$").is_match(p)
}

/// The real (link-free) path of a folder or file, as Node's realpath gives it (without Windows' "\\?\").
pub fn real(p: &Path) -> Res<PathBuf> {
    match std::fs::canonicalize(p) {
        Ok(r) => Ok(strip_verbatim(r)),
        // (A disk whose driver can't say its final path: as it was given, when it's there.)
        Err(_) if p.exists() => Ok(files::resolve(p)),
        Err(e) => Err(e.into()),
    }
}
pub fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = files::text(&p);
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    match s.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => p,
    }
}
/// The real path of a drive's folder, for comparing against.
pub fn real_root(root: &str) -> Res<PathBuf> {
    real(Path::new(root))
}

/// Resolve a checked browser path under `root` to an absolute one inside it. Refuses links and junctions on the way.
/// The result may be a file or folder that does not exist yet (a new name); its last segment need not exist.
pub fn resolve(root: &str, rel: &str) -> Res<String> {
    resolve_parts(root, &segments_of(rel)?)
}
pub fn resolve_parts(root: &str, parts: &[String]) -> Res<String> {
    let base = real_root(root)?;
    let mut cur = base.clone();
    for (i, p) in parts.iter().enumerate() {
        cur.push(p);
        // (Not there yet: the rest are new names.)
        let Ok(st) = std::fs::symlink_metadata(&cur) else { continue };
        if st.file_type().is_symlink() {
            return Err(fail("Links and junctions inside the Drive folder aren't used."));
        }
        if st.is_dir() {
            continue;
        }
        // A file in the way: later segments can't be inside it. The last one may be the file itself.
        if i < parts.len() - 1 {
            return Err(fail("That path isn't a folder."));
        }
    }
    // The last existing part must really be under the root (a junction further up would have shown as a link already,
    // but check the resolved path as well: it costs nothing).
    let resolved = if cur.exists() { real(&cur)? } else { cur.clone() };
    let (b, r) = (files::text(&base), files::text(&resolved));
    // (A whole disk's root, "C:\", already ends with its separator: it is the prefix itself.)
    let inside = if b.ends_with(MAIN_SEPARATOR) { b.clone() } else { format!("{b}{MAIN_SEPARATOR}") };
    if r != b && !r.starts_with(&inside) {
        return Err(fail("That path would leave the Drive folder."));
    }
    Ok(files::text(cur))
}

/// A checked browser path under `root`, spelled as it really is on the disk (its case, its long names; "/" between
/// them): the part that exists is read back from the disk, the rest (new names) is kept as given. Refuses what
/// segments refuses, and a path whose real place isn't under the root. For comparing paths — never for opening them
/// (resolve does that, with its checks for links).
pub fn canonical_rel(root: &str, rel: &str) -> Res<String> {
    let parts = segments_of(rel)?;
    let base = real_root(root)?;
    let (mut cur, mut i) = (base.clone(), 0);
    while i < parts.len() {
        let next = cur.join(&parts[i]);
        if !next.exists() {
            break;
        }
        cur = real(&next)?;
        i += 1;
    }
    // (Only what really lies under the root: a name that merely starts with "..", like "..notes", is fine.)
    let Ok(real) = cur.strip_prefix(&base) else { return Err(fail("That path would leave the Drive folder.")) };
    let mut out: Vec<String> =
        real.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).filter(|s| !s.is_empty()).collect();
    out.extend(parts[i..].iter().cloned());
    Ok(out.join("/"))
}

/// Like resolve, but the answer must be an existing folder.
pub fn resolve_dir(root: &str, rel: &str) -> Res<String> {
    let p = resolve(root, rel)?;
    match std::fs::metadata(&p) {
        Err(_) => Err(fail("That folder isn't there.")),
        Ok(st) if !st.is_dir() => Err(fail("That isn't a folder.")),
        Ok(_) => Ok(p),
    }
}

/// path.extname: the last ".x" of a name, but not of one that only starts with a dot.
pub fn ext_name(name: &str) -> &str {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    match base.rfind('.') {
        Some(0) | None => "",
        Some(_) if base == ".." => "",
        Some(i) => &base[i..],
    }
}

/// A name for a new file or folder: "name", "name (2)", "name (3)"… as long as those don't exist. The extension
/// stays at the end ("photo (2).jpg"), and a name that already carries a counter gets a new one.
pub fn unique_name(dir: &str, name: &str) -> String {
    try_unique_name(dir, name).unwrap_or_else(|_| name.to_string())
}
pub fn try_unique_name(dir: &str, name: &str) -> Res<String> {
    if !Path::new(dir).join(name).exists() {
        return Ok(name.to_string());
    }
    let ext = ext_name(name);
    let mut stem = &name[..name.len() - ext.len()];
    if let Some(c) = re!(r"^(.*) \((\d+)\)$").captures(stem) {
        stem = c.get(1).map_or(stem, |m| &stem[m.range()]);
    }
    // (The folder's names are read once: asking the disk for each number held the program up for a fifth of a second.)
    let fold = |s: &str| if cfg!(windows) { s.to_lowercase() } else { s.to_string() };
    let taken: std::collections::HashSet<String> =
        std::fs::read_dir(dir)?.flatten().map(|d| fold(&d.file_name().to_string_lossy())).collect();
    for n in 2..10000 {
        let cand = format!("{stem} ({n}){ext}");
        if !taken.contains(&fold(&cand)) && !Path::new(dir).join(&cand).exists() {
            return Ok(cand);
        }
    }
    Err(fail("Too many names taken."))
}
