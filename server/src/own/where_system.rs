// What may never be a project's folder, for wheres.rs: a name Windows can't give a folder, and the system's folders.
use super::paths::{WIN, is_absolute, resolve};
use crate::base::*;

/// A name Windows (and so this app, on any computer) can't give a folder; "" when it can.
pub fn bad_name(name: &str) -> String {
    if js::trim(name).is_empty() {
        return "Give the folder a name.".into();
    }
    if name == "." || name == ".." {
        return format!("\"{name}\" isn't a folder's name.");
    }
    if js::len(name) > 120 {
        return "That name is too long for a folder (120 characters at most).".into();
    }
    if re!(r#"[<>:"/\\|?*\x00-\x1f]"#).is_match(name) {
        return format!("\"{name}\" can't be a folder's name: it has one of < > : \" / \\ | ? * in it.");
    }
    if name.ends_with(['.', ' ']) {
        return format!("\"{name}\" can't be a folder's name on Windows: it ends in a dot or a space.");
    }
    if re!(r"(?i)^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$").is_match(name) {
        return format!("\"{name}\" is a name Windows keeps for itself.");
    }
    String::new()
}

/// The folders of the system and its programs (never a project, nor anything in them).
pub fn system_folders() -> Vec<String> {
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
    let list: Vec<Option<String>> = if WIN {
        vec![
            Some(env("SystemRoot").or_else(|| env("windir")).unwrap_or_else(|| "C:\\Windows".into())),
            env("ProgramFiles"),
            env("ProgramFiles(x86)"),
            env("ProgramW6432"),
            env("ProgramData"),
            env("CommonProgramFiles"),
            env("CommonProgramFiles(x86)"),
        ]
    } else {
        [
            "/bin",
            "/boot",
            "/dev",
            "/etc",
            "/lib",
            "/lib64",
            "/proc",
            "/sbin",
            "/sys",
            "/usr",
            "/var",
            "/opt",
            "/System",
            "/Library",
            "/Applications",
            "/private",
        ]
        .iter()
        .map(|s| Some(s.to_string()))
        .collect()
    };
    let mut out: Vec<String> = vec![];
    for p in list.into_iter().flatten().filter(|p| is_absolute(p)).map(|p| resolve(&p)) {
        if !out.contains(&p) {
            out.push(p);
        }
    }
    out
}
