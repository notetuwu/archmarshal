// What the harness is given of a scope: its own rules never to read or change what's kept from the model, and what
// the model is told about its folders.
use super::Scope;
use crate::base::*;

/// A path as the harness's permission rules want it: from the top of the disk, forward slashes, "//c/Users/…" on Windows.
fn rule_path(p: &str) -> String {
    let posix = super::paths::resolve(std::path::Path::new(p)).replace(std::path::MAIN_SEPARATOR, "/");
    if cfg!(windows) {
        let b = posix.as_bytes();
        if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
            return format!("//{}{}", posix[..1].to_lowercase(), &posix[2..]);
        }
    }
    format!("/{posix}")
}

/// The harness's settings for this chat: its own rules never to read or change what's kept from the model. None:
/// nothing is.
pub fn deny_settings(scope: &Scope) -> Option<Value> {
    if scope.hide.is_empty() {
        return None;
    }
    let mut deny = vec![];
    for root in &scope.roots {
        for p in &scope.hide {
            let p = p.replace('\\', "/");
            let p = p.strip_prefix("./").or_else(|| p.strip_prefix('/')).unwrap_or(&p);
            let at = format!("{}/{p}", rule_path(root));
            deny.push(format!("Read({at})"));
            deny.push(format!("Edit({at})"));
        }
    }
    Some(json!({ "permissions": { "deny": deny } }))
}

/// What the model is told about its folders, and that some files are kept from it.
pub fn scope_words(scope: &Scope, copy: bool) -> String {
    if scope.extras.is_empty() && scope.hide.is_empty() {
        return String::new();
    }
    let mut out = String::new();
    if !scope.extras.is_empty() {
        let others: Vec<String> = scope.extras.iter().map(|e| format!("\"{}\" ({})", e.name, e.path)).collect();
        let one = scope.extras.len() == 1;
        let mine = if copy {
            format!(
                "; mind that only the main folder is a copy of your own: changes in {} are made directly in that folder, where the other chats and the user see them at once",
                if one { format!("\"{}\"", scope.extras[0].name) } else { "the other folders".into() }
            )
        } else {
            String::new()
        };
        out.push_str(&format!(
            "\n\nThis project has {} besides the one you work in ({}): {}. You can read and change files there too, by their full paths{mine}.",
            if one { "another folder" } else { "other folders" },
            scope.folder,
            others.join(", ")
        ));
    }
    if !scope.hide.is_empty() {
        out.push_str("\n\nSome files of the project are kept from you by the user's settings (keys and credentials, .env files, databases and their backups): reading or changing them is refused. Don't try to get at their contents another way (a shell command, a copy); work without them, and say so if something can't be done without one.");
    }
    out
}
