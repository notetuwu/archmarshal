// Addresses and paths: whether an address is this computer's, where a path a command names lies (the chat's copy,
// its other folders, outside), and where keys and sign-ins are kept.
use super::npath;
use super::types::{PolicyCtx, Shell, St, Verdict, ask, short70};
use crate::base::js;

const WIN: bool = cfg!(windows);
const SEP: &str = if WIN { "\\" } else { "/" };

/// Whether an address is this computer's own.
pub fn is_local_url(url: &str) -> bool {
    let full = if is_url(url) { url.to_string() } else { format!("http://{url}") };
    let Ok(u) = url::Url::parse(&full) else { return false };
    if !u.username().is_empty() || u.password().is_some_and(|p| !p.is_empty()) {
        return false;
    }
    let h = u.host_str().unwrap_or("").to_lowercase();
    let h = h.strip_prefix('[').unwrap_or(&h);
    let h = h.strip_suffix(']').unwrap_or(h);
    h == "localhost"
        || h.ends_with(".localhost")
        || crate::re!(r"^127(\.\d{1,3}){3}$").is_match(h)
        || h == "::1"
        || h == "0.0.0.0"
}
pub(super) fn is_url(t: &str) -> bool {
    crate::re!(r"(?i)^[a-z][a-z0-9+.-]*://").is_match(&crate::code::policy::ci(t))
}
const DEVICES: [&str; 9] =
    ["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin", "/dev/tty", "nul", "con", "$null", "-"];

/// os.homedir()
pub(super) fn home_dir() -> String {
    crate::base::files::text(crate::base::files::home())
}
/// os.tmpdir()
pub(super) fn tmp_dir() -> String {
    let var = |n: &str| std::env::var(n).ok().filter(|v| !v.is_empty());
    if WIN {
        let p = var("TEMP")
            .or_else(|| var("TMP"))
            .unwrap_or_else(|| format!("{}\\temp", var("SystemRoot").or_else(|| var("windir")).unwrap_or_default()));
        if p.len() > 1 && p.ends_with('\\') && !p.ends_with(":\\") { p[..p.len() - 1].to_string() } else { p }
    } else {
        let p = var("TMPDIR").or_else(|| var("TMP")).or_else(|| var("TEMP")).unwrap_or_else(|| "/tmp".into());
        if p.len() > 1 && p.ends_with('/') { p[..p.len() - 1].to_string() } else { p }
    }
}
pub(super) fn home_of(ctx: &PolicyCtx) -> String {
    ctx.home.clone().filter(|h| !h.is_empty()).unwrap_or_else(home_dir)
}
pub(super) fn temp_of(ctx: &PolicyCtx) -> String {
    ctx.temp.clone().filter(|h| !h.is_empty()).unwrap_or_else(tmp_dir)
}

/// url.fileURLToPath (None where it throws).
fn file_url_to_path(t: &str) -> Option<String> {
    let u = url::Url::parse(t).ok()?;
    let host = u.host_str().unwrap_or("");
    // (WHATWG reads a drive written "C|" as "C:".)
    let mut path = u.path().to_string();
    let b = path.as_bytes();
    if b.len() >= 3
        && b[0] == b'/'
        && b[1].is_ascii_alphabetic()
        && b[2] == b'|'
        && matches!(b.get(3), None | Some(b'/'))
    {
        path.replace_range(2..3, ":");
    }
    let path = path.as_str();
    if WIN {
        let b = path.as_bytes();
        for n in 0..b.len() {
            if b[n] == b'%' {
                let third = b.get(n + 2).map_or(0, |c| c | 0x20);
                if (b.get(n + 1) == Some(&b'2') && third == b'f') || (b.get(n + 1) == Some(&b'5') && third == b'c') {
                    return None;
                }
            }
        }
        let path = js::decode(&path.replace('/', "\\"))?;
        if !host.is_empty() {
            return Some(format!("\\\\{host}{path}"));
        }
        let mut c = path.chars().skip(1);
        let letter = c.next().map_or(0, |l| l as u32 | 0x20);
        if !(b'a' as u32..=b'z' as u32).contains(&letter) || c.next() != Some(':') {
            return None;
        }
        Some(path[1..].to_string())
    } else {
        if !host.is_empty() {
            return None;
        }
        if crate::re!(r"(?i)%2f").is_match(&crate::code::policy::ci(path)) {
            return None;
        }
        js::decode(path)
    }
}

/// A word of a command as a full path (None: not a file, an address or a device).
pub(super) fn to_path(t: &str, st: &St) -> Option<String> {
    if DEVICES.contains(&t.to_lowercase().as_str()) {
        return None;
    }
    if crate::re!(r"(?i)^file:").is_match(&crate::code::policy::ci(t)) {
        return Some(match file_url_to_path(t) {
            Some(p) => npath::resolve(&[&p]),
            None => npath::resolve(&["/", "not-a-path"]),
        });
    }
    if is_url(t) {
        return None;
    }
    let home = home_of(st.ctx);
    if t == "~" {
        return Some(home);
    }
    if t.starts_with("~/") || t.starts_with("~\\") {
        return Some(npath::resolve(&[&home, &t[2..]]));
    }
    if let Some(rest) = t.strip_prefix('~') {
        return Some(npath::resolve(&[&home, "..", rest]));
    }
    // (Git Bash writes a drive as /c/…, and the temporary folder as /tmp.)
    if WIN && st.shell == Shell::Bash && (t == "/tmp" || t.starts_with("/tmp/")) {
        return Some(npath::resolve(&[&temp_of(st.ctx), js::from(t, 5)]));
    }
    let mut t = t.to_string();
    if WIN && st.shell == Shell::Bash {
        let b = t.as_bytes();
        if b.len() >= 2 && b[0] == b'/' && b[1].is_ascii_alphabetic() && (b.len() == 2 || b[2] == b'/') {
            let rest = if b.len() > 2 { &t[3..] } else { "" };
            t = format!("{}:/{rest}", &t[1..2]);
        }
    }
    // ("C:file" is relative to that drive's own current folder: read as its top.)
    let b = t.as_bytes();
    if WIN && b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && !matches!(b.get(2), Some(b'\\' | b'/')) {
        t = format!("{}/{}", &t[..2], &t[2..]);
    }
    Some(npath::resolve(&[&st.cwd, &t]))
}

pub(super) fn inside(root: &str, full: &str) -> bool {
    let rel = npath::relative(&npath::resolve(&[root]), full);
    rel.is_empty() || (rel != ".." && !rel.starts_with(&format!("..{SEP}")) && !npath::is_absolute(&rel))
}

#[derive(PartialEq)]
enum Region {
    Copy,
    Roots,
    Outside,
}
/// Where a path is: in the chat's copy, in another of its folders (to read), or outside them.
fn region(full: &str, ctx: &PolicyCtx) -> Region {
    if inside(&ctx.cwd, full) {
        Region::Copy
    } else if ctx.roots.iter().any(|r| inside(r, full)) {
        Region::Roots
    } else {
        Region::Outside
    }
}
/// The output of a background command the harness itself started for the chat (it keeps those as
/// <temp>/claude/…/tasks/<id>.output, and the model reads them to see whether its server is up). Reading only.
fn task_output(full: &str, ctx: &PolicyCtx) -> bool {
    let rel = npath::relative(&npath::resolve(&[&temp_of(ctx), "claude"]), full);
    !rel.is_empty()
        && rel != ".."
        && !rel.starts_with(&format!("..{SEP}"))
        && !npath::is_absolute(&rel)
        && crate::re!(r"(^|[\\/])tasks[\\/][\w.-]+\.output$").is_match(&rel)
}

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Mode {
    Read,
    Write,
}

/// One path given to a program: may it be read (anywhere in the chat's folders) or changed (the copy only)?
pub(super) fn check_path(t: &str, mode: Mode, st: &St) -> Option<Verdict> {
    if t.is_empty() {
        return None;
    }
    let ctx = st.ctx;
    if ctx.hides(t) {
        return Some(ask("It names a file that's kept from the model (the project's settings)."));
    }
    let full = to_path(t, st)?;
    if ctx.hides(&full) {
        return Some(ask("It names a file that's kept from the model (the project's settings)."));
    }
    // (Braces are spread out by the shell before the program sees them: "{..,x}" is two paths, one of them outside.)
    if t.contains(['{', '}', ',', ';']) && t.contains("..") {
        return Some(ask(format!("It names a path that can't be read with certainty: {}", short70(t))));
    }
    let at = region(&full, ctx);
    if at == Region::Outside && mode == Mode::Read && task_output(&full, ctx) {
        return None;
    }
    if ctx.loose() {
        if mode == Mode::Read {
            return (at == Region::Outside && is_private(&full))
                .then(|| ask(format!("It reads a place where keys and sign-ins are kept: {}", short70(&full))));
        }
        let mut writable = ctx.writable.iter();
        let fits = if ctx.writable.is_empty() { inside(&ctx.cwd, &full) } else { writable.any(|r| inside(r, &full)) };
        if fits || inside(&temp_of(ctx), &full) {
            return None;
        }
        return Some(ask(format!("It would change something outside this chat's folders: {}", short70(&full))));
    }
    if at == Region::Outside {
        return Some(ask(format!("It names a path outside this chat's folders: {}", short70(&full))));
    }
    if at == Region::Roots && mode == Mode::Write && !ctx.writable.iter().any(|r| inside(r, &full)) {
        return Some(ask(format!("It would change something outside its own copy: {}", short70(&full))));
    }
    None
}

/// Where keys and sign-ins are kept on a computer (by the path's own words).
pub(super) fn is_private(p: &str) -> bool {
    crate::re!(
        r"(?i)(^|/)(\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.config/(gh|gcloud|op)|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.env(\.[\w.-]+)?|id_(rsa|ed25519|ecdsa|dsa)[^/]*|[^/]*\.(pem|key|pfx|p12|kdbx|ppk)|\.?credentials(\.\w+)?|secrets?(\.\w+)?|login data|cookies|microsoft/(credentials|protect|vault)|etc/(shadow|sudoers)|keychains?)(/|$)"
    )
    .is_match(&crate::code::policy::ci(&p.replace('\\', "/")))
}
/// A setting's name that tells it holds a key.
pub(super) fn secret_name(v: &str) -> bool {
    crate::re!(r"(?i)key|token|secret|passw|credential|auth|cookie|session").is_match(&crate::code::policy::ci(v))
}
