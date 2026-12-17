// A pattern of what's kept from the model ("**/.env", "*.key", "data/backups/**") as a test of a path relative to a
// folder (forward slashes), case-insensitive on Windows; the patterns made are kept for the next time.
use regex::Regex;
use std::cell::RefCell;
use std::collections::HashMap;

fn matcher(pattern: &str) -> Option<Regex> {
    let p = pattern.replace('\\', "/");
    let p = p.strip_prefix("./").or_else(|| p.strip_prefix('/')).unwrap_or(&p);
    let c: Vec<char> = p.chars().collect();
    let mut re = String::new();
    let mut i = 0;
    while i < c.len() {
        match c[i] {
            '*' if c.get(i + 1) == Some(&'*') => {
                // "**/": any folders, or none; "**" at the end: everything below.
                if c.get(i + 2) == Some(&'/') {
                    re.push_str("(?:.*/)?");
                    i += 2;
                } else {
                    re.push_str(".*");
                    i += 1;
                }
            }
            '*' => re.push_str("[^/]*"),
            '?' => re.push_str("[^/]"),
            x if ".+^${}()|[]\\".contains(x) => {
                re.push('\\');
                re.push(x);
            }
            x => re.push(x),
        }
        i += 1;
    }
    let flags = if cfg!(windows) { "(?i)" } else { "" };
    crate::base::re::try_build(&format!("{flags}^{re}$")).ok()
}

thread_local! {
    static MADE: RefCell<HashMap<String, Option<Regex>>> = RefCell::new(HashMap::new());
}
/// Whether `rel` is what `pattern` names.
pub fn test(pattern: &str, rel: &str) -> bool {
    MADE.with_borrow_mut(|made| {
        if !made.contains_key(pattern) {
            if made.len() > 500 {
                made.clear();
            }
            made.insert(pattern.to_string(), matcher(pattern));
        }
        made[pattern].as_ref().is_some_and(|m| m.is_match(rel))
    })
}
