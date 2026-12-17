// Finding Claude Code's CLI on this computer, and the environment it's started with (the plan's login, never a key).
use crate::base::{files, js, natural, proc};
use std::cell::RefCell;
use std::path::{Path, PathBuf};

thread_local! {
    static FOUND: RefCell<Option<(Option<String>, i64)>> = const { RefCell::new(None) };
    /// A test's own answer, so no test finds (and starts) the real one.
    static TESTING: RefCell<Option<Option<String>>> = const { RefCell::new(None) };
}
/// For tests: Claude Code is at `bin` (None: not on this computer), for this thread.
#[cfg(test)]
pub fn pretend(bin: Option<&str>) {
    TESTING.set(Some(bin.map(Into::into)));
}

/// The CLI: CLAUDE_BIN, the PATH, the usual install folders, then the one that comes with the VS Code extension.
/// Remembered: found for as long as it's there, not found for half a minute (it may be installed meanwhile).
pub fn find_claude() -> Option<String> {
    if let Some(t) = TESTING.with_borrow(|t| t.clone()) {
        return t;
    }
    // (Found: kept while the file is still there. The one that comes with the VS Code extension goes when that updates.)
    let kept = FOUND.with_borrow(|f| f.clone());
    if let Some((bin, at)) = kept {
        let still = match &bin {
            Some(b) => Path::new(b).exists() || std::env::var_os("CLAUDE_BIN").is_some(),
            None => js::now() - at < 30_000,
        };
        if still {
            return bin;
        }
    }
    let bin = look_up();
    FOUND.set(Some((bin.clone(), js::now())));
    bin
}

fn look_up() -> Option<String> {
    if let Some(b) = std::env::var_os("CLAUDE_BIN").filter(|b| !b.is_empty()) {
        return Some(b.to_string_lossy().into_owned());
    }
    // (Where `where claude` / `which claude` would look: the PATH, an .exe first.)
    if let Some(p) = proc::on_path("claude", if proc::WIN { Some(&[".exe"]) } else { None }) {
        return Some(files::text(p));
    }
    if let Some(p) = proc::on_path("claude", None) {
        return Some(files::text(p));
    }
    let home = files::home();
    let usual: Vec<PathBuf> = if proc::WIN {
        vec![home.join(".local/bin/claude.exe"), home.join(".claude/local/claude.exe")]
    } else {
        vec![
            home.join(".local/bin/claude"),
            home.join(".claude/local/claude"),
            "/opt/homebrew/bin/claude".into(),
            "/usr/local/bin/claude".into(),
        ]
    };
    if let Some(hit) = usual.into_iter().find(|p| p.exists()) {
        return Some(files::text(files::resolve(hit)));
    }
    let ext = home.join(".vscode").join("extensions");
    let mut dirs: Vec<String> = std::fs::read_dir(&ext)
        .ok()?
        .flatten()
        .map(|d| d.file_name().to_string_lossy().into_owned())
        .filter(|d| d.starts_with("anthropic.claude-code-"))
        .collect();
    dirs.sort_by(|a, b| natural::compare(b, a));
    let bin = if proc::WIN { "claude.exe" } else { "claude" };
    dirs.iter()
        .map(|d| ext.join(d).join("resources").join("native-binary").join(bin))
        .find(|p| p.exists())
        .map(files::text)
}

/// The plan's login, never an API key from the environment (that would be billed per use): the whole environment
/// Claude Code is started with.
pub fn plan_env() -> Vec<(String, String)> {
    std::env::vars().filter(|(k, _)| k != "ANTHROPIC_API_KEY" && k != "ANTHROPIC_AUTH_TOKEN").collect()
}
/// The same on a command about to start it.
pub fn with_plan_env(c: &mut tokio::process::Command) {
    c.env_remove("ANTHROPIC_API_KEY").env_remove("ANTHROPIC_AUTH_TOKEN");
}
