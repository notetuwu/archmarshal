// Looking into files, off the server's thread: a batch at a time, several files at once on at most 4 threads, the
// matches in the files' order. Plain text is found in the whole file and then matched in its line; a regular expression
// is tried on each line by itself, so that "^" and "$" mean the line's ends (with "\r\n" too) and nothing found reaches
// past a line. The matching is the same as in src/code/side/search-core.ts: change both together.
use super::pattern::Pat;
use crate::base::js;
use serde::Serialize;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};

pub const MAX_FILE: u64 = 1024 * 1024;
const MAX_LINE: usize = 20_000;
const BEFORE: usize = 24;
const AFTER: usize = 160;
const MAX_SHOWN: usize = 200;
const THREADS: usize = 4;

/// One match: its line and columns (from 1; `endCol` is just past it), and the line cut around it: `text`, in which
/// the match starts at `at` and is `len` long (`cut`: something other than blanks was left off the front).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub line: usize,
    pub col: usize,
    pub end_col: usize,
    pub text: String,
    pub at: usize,
    pub len: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cut: Option<bool>,
}

/// What a search's threads share: the pattern, whether it's tried line by line, and the word to stop.
pub struct Looker {
    pub pat: Pat,
    pub by_line: bool,
    pub stop: Arc<AtomicBool>,
}
/// A file to look into: where it is, and its text when it's open in the editor.
pub struct File {
    pub full: String,
    pub text: Option<String>,
}

/// The batch's matches, in its order (None: not a file to search), each at most `room` long.
pub fn look(l: &Looker, files: &[File], room: usize) -> Vec<Option<Vec<Match>>> {
    let slots: Vec<std::sync::OnceLock<Option<Vec<Match>>>> = files.iter().map(|_| Default::default()).collect();
    let next = AtomicUsize::new(0);
    let work = || {
        loop {
            let i = next.fetch_add(1, Relaxed);
            if i >= files.len() || l.stop.load(Relaxed) {
                break;
            }
            let _ = slots[i].set(one(l, &files[i], room));
        }
    };
    let n = THREADS.min(files.len());
    if n <= 1 {
        work();
    } else {
        std::thread::scope(|s| {
            for _ in 1..n {
                s.spawn(work);
            }
            work();
        });
    }
    slots.into_iter().map(|s| s.into_inner().flatten()).collect()
}

fn one(l: &Looker, f: &File, room: usize) -> Option<Vec<Match>> {
    if let Some(text) = &f.text {
        if js::len(text) as u64 > MAX_FILE * 2 {
            return None;
        }
        return Some(matches_in(l, text, room));
    }
    let st = std::fs::symlink_metadata(&f.full).ok()?;
    if !st.is_file() || st.len() > MAX_FILE || st.len() == 0 {
        return None;
    }
    let buf = std::fs::read(&f.full).ok()?;
    if buf[..buf.len().min(8192)].contains(&0) {
        return Some(Vec::new());
    }
    let text = String::from_utf8_lossy(&buf);
    Some(matches_in(l, text.strip_prefix('\u{FEFF}').unwrap_or(&text), room))
}

/// A line's end without its "\r".
fn line_end(text: &str, from: usize, to: usize) -> usize {
    if to > from && text.as_bytes()[to - 1] == b'\r' { to - 1 } else { to }
}
fn short(seg: &str) -> bool {
    seg.len() <= MAX_LINE || js::len(seg) <= MAX_LINE
}

pub fn matches_in(l: &Looker, text: &str, room: usize) -> Vec<Match> {
    let mut out = Vec::new();
    let (mut from, mut line) = (0, 1);
    if l.by_line {
        while from <= text.len() && out.len() < room && !l.stop.load(Relaxed) {
            let to = text[from..].find('\n').map_or(text.len(), |k| from + k);
            let end = line_end(text, from, to);
            if end > from && short(&text[from..end]) {
                in_line(&l.pat, &text[from..end], line, &mut out, room);
            }
            from = to + 1;
            line += 1;
        }
        return out;
    }
    let (mut pos, mut counted) = (0, 0);
    while pos <= text.len() && out.len() < room && !l.stop.load(Relaxed) {
        let Some((at, _)) = l.pat.find(text, pos) else { break };
        from = text[..at].rfind('\n').map_or(0, |k| k + 1);
        let to = text[at..].find('\n').map_or(text.len(), |k| at + k);
        if from > counted {
            line += text[counted..from].bytes().filter(|&b| b == b'\n').count();
            counted = from;
        }
        let end = line_end(text, from, to);
        if short(&text[from..end]) {
            in_line(&l.pat, &text[from..end], line, &mut out, room);
        }
        pos = to + 1;
    }
    out
}

/// Every match in one line, each with the line cut around it.
fn in_line(pat: &Pat, s: &str, line: usize, out: &mut Vec<Match>, room: usize) {
    let lead = js::len(
        &s[..s.len() - s.trim_start_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}').len()],
    );
    let (mut pos, mut seen_byte, mut seen_unit) = (0, 0, 0);
    while out.len() < room && pos <= s.len() {
        let Some((a, b)) = pat.find(s, pos) else { break };
        if a == b {
            // (An empty match: looked for again one further on.)
            pos = s[a..].chars().next().map_or(s.len() + 1, |c| a + c.len_utf8());
            continue;
        }
        seen_unit += js::len(&s[seen_byte..a]);
        seen_byte = a;
        let (idx, len0) = (seen_unit, js::len(&s[a..b]));
        let start = lead.min(idx).max(idx.saturating_sub(BEFORE));
        let shown = js::slice(s, start as isize, (idx + len0.min(MAX_SHOWN) + AFTER) as isize);
        let at = idx - start;
        out.push(Match {
            line,
            col: idx + 1,
            end_col: idx + len0 + 1,
            text: shown.to_string(),
            at,
            len: len0.min(js::len(shown).saturating_sub(at)),
            cut: (start > lead).then_some(true),
        });
        pos = b;
    }
}
