// Which of the files a model changes can be seen on a page: styles, markup, and scripts of a page (not a server's,
// not tests, not settings).
use crate::base::*;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sort {
    Style,
    /// HTML, and what has markup in it (TSX, Vue, …).
    Markup,
    /// A script beside a page: what it does shows there.
    Script,
}

/// What a changed file is, when a person could see the change on a page. `folder`: the chat's folder.
pub fn sort_of(file: &str, folder: &str) -> Option<Sort> {
    let full = files::text(files::resolve(file)).replace('\\', "/");
    let root = files::text(files::resolve(folder)).replace('\\', "/");
    let inside = full.get(..root.len()).filter(|s| s.eq_ignore_ascii_case(&root)).map(|_| &full[root.len()..]);
    let rel = inside.filter(|r| r.starts_with('/')).unwrap_or(&full).to_lowercase();
    if re!(r"/(tests?|__tests__|__mocks__|e2e|node_modules|docs)/|\.(test|spec|stories|config|d)\.[a-z]+$")
        .is_match(&rel)
    {
        return None;
    }
    let name = rel.rsplit('/').next().unwrap_or("");
    match name.rsplit_once('.').map_or("", |(_, e)| e) {
        "css" | "scss" | "sass" | "less" => Some(Sort::Style),
        "html" | "htm" | "tsx" | "jsx" | "vue" | "svelte" | "astro" => Some(Sort::Markup),
        "js" | "mjs" | "ts" => {
            let elsewhere = re!(r"/(server|api|backend|cli|bin|scripts?)/.*\.(ts|mjs)$|/(server|backend|api|cli|bin)/")
                .is_match(&rel)
                || re!(r"^(server|cli|build|gulpfile)\.").is_match(name);
            (!elsewhere && beside_a_page(&full, &root)).then_some(Sort::Script)
        }
        _ => None,
    }
}
/// Whether an index.html lies beside the file or in a folder above it, up to the chat's folder (or in its public/).
fn beside_a_page(full: &str, root: &str) -> bool {
    let has = |d: &Path| d.join("index.html").is_file() || d.join("public").join("index.html").is_file();
    let root = Path::new(root);
    let mut at = Path::new(full).parent();
    while let Some(d) = at.filter(|d| d.starts_with(root)) {
        if has(d) {
            return true;
        }
        at = d.parent();
    }
    false
}

/// How the project's page is opened, in words, as far as the folder says ("" when it doesn't).
pub fn how_to_open(folder: &str) -> String {
    let at = Path::new(folder);
    let read = |f: &str| std::fs::read_to_string(at.join(f)).ok();
    let package: Value = read("package.json").and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let runner = if at.join("pnpm-lock.yaml").exists() {
        "pnpm"
    } else if at.join("yarn.lock").exists() {
        "yarn"
    } else {
        "npm"
    };
    if let Some(s) = ["dev", "start", "serve", "preview"].iter().find(|s| package["scripts"][**s].is_string()) {
        return format!(
            "The project's own command for it is `{runner} run {s}` (start it with run_in_background, and read in its output which address it has)."
        );
    }
    if at.join("index.html").is_file() {
        return r#"The page is a plain file: browser_open {"url": "index.html"} opens it without a server."#.into();
    }
    String::new()
}
