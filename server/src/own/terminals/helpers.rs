// The terminal tools' shared helpers: reading what a model said, the limits of a command, and a terminal's output as
// plain text.
use crate::base::*;
use crate::shared::term::SavedTerm;

pub use crate::own::project_pick::text;
pub use crate::own::tools::str;

pub fn ssh_of(k: &SavedTerm) -> String {
    format!(
        "{}@{}{}",
        k.user.as_deref().unwrap_or(""),
        k.host.as_deref().unwrap_or(""),
        k.port.filter(|p| *p != 0).map_or(String::new(), |p| format!(":{p}"))
    )
}

/// How much of what a command printed comes back to the model, and how long it may run at most.
pub const MOST_OUT: usize = 12_000;
pub const MOST_WAIT: i64 = 300;

/// The computer's folder for temporary files, as Node's os.tmpdir() says it (no separator at its end).
pub fn tmpdir() -> String {
    let t = std::env::temp_dir().to_string_lossy().into_owned();
    let t = t.trim_end_matches(['\\', '/']);
    if t.is_empty() || t.ends_with(':') { format!("{t}{}", std::path::MAIN_SEPARATOR) } else { t.to_string() }
}

/// A terminal's output as it would read on screen, roughly: its escape codes (colours, the cursor) taken out, a jump
/// of the cursor to a line made a new line, a move to the right made spaces, and a line that was written over (\r) as
/// it ended up.
pub fn plain(raw: &str) -> String {
    let s = re!(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)").replace_all(raw, "");
    let s = re!(r"\x1b\[[0-9;?]*[Hf]").replace_all(&s, "\n");
    let s = re!(r"\x1b\[(\d*)C").replace_all(&s, |c: &regex::Captures| {
        let n = c[1].parse::<usize>().ok().filter(|n| *n != 0).unwrap_or(1);
        " ".repeat(n.min(200))
    });
    let s = re!(r"\x1b\[[0-9;?<>=!]*[A-Za-z@`]").replace_all(&s, "");
    let s = re!(r"\x1b[()*+][A-Za-z0-9]").replace_all(&s, "");
    let s = re!(r"\x1b[=>78DEMNOc]").replace_all(&s, "");
    let s = re!(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]").replace_all(&s, "");
    let lines: Vec<&str> = s
        .split('\n')
        .map(|line| line.split('\r').filter(|p| !p.is_empty()).next_back().unwrap_or("").trim_end())
        .collect();
    re!(r"\n{3,}").replace_all(&lines.join("\n"), "\n\n").into_owned()
}
