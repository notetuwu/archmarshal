// Reading a command as the shell would: its parts (what's joined by && || ; | & and new lines), each as words with
// the quotes taken off, and its redirects. Quotes, blocks and redirects are read in parse_quotes.rs and parse_marks.rs.
use super::parse_marks::{ps_block, redirect_at};
use super::parse_quotes::{double_quoted, single_quoted};
use super::parse_state::{Lexer, text, u};
use super::parse_text::{MARK, lift_heredocs};
use super::types::{Seg, Shell};

/// JavaScript's \s, for one unit.
pub(super) fn space(c: u16) -> bool {
    matches!(c, 0x09..=0x0D | 0x20 | 0xA0 | 0x1680 | 0x2000..=0x200A | 0x2028 | 0x2029 | 0x202F | 0x205F | 0x3000 | 0xFEFF)
}

/// A command as its parts: what's joined by && || ; | & and new lines, each part as words (quotes taken off) and
/// redirects. Err: why it can't be read.
pub(super) fn parse(src: &str, shell: Shell, loose: bool) -> Result<Vec<Seg>, &'static str> {
    // (The mark parse_text leaves where a text block began can't come from the command itself: such a command could
    // hide its words behind it.)
    if src.contains(MARK) {
        return Err("It has a control character (\\u0001) that can't be read.");
    }
    let mut heredocs = Vec::new();
    let lifted;
    let src = if shell == Shell::Bash && src.contains("<<") {
        lifted = lift_heredocs(src, &mut heredocs).ok_or("It has a text block (<<) that doesn't end.")?;
        &lifted
    } else {
        src
    };
    let mut l = Lexer::new(src.encode_utf16().collect(), shell, loose, heredocs);
    let mut i = 0;
    while i < l.src.len() && l.bad.is_empty() {
        let c = l.src[i];
        let next = l.at(i + 1);
        let is_next = |ch: char| next == Some(u(ch));
        if c == 1 {
            let end = l.src[i + 1..].iter().position(|&c| c == 1).map_or(l.src.len(), |n| n + i + 1);
            let n: usize = text(&l.src[i + 1..end]).parse().unwrap_or(usize::MAX);
            l.seg.heredoc = l.heredocs.get(n).cloned();
            i = end + 1;
            continue;
        }
        if (c == u('\'') && l.shell != Shell::Cmd) || c == u('"') {
            i = if c == u('"') { double_quoted(&mut l, i)? } else { single_quoted(&mut l, i)? };
            continue;
        }
        if c == u('\\') && l.shell == Shell::Bash {
            if is_next('\n') {
                i += 2;
                continue;
            }
            if is_next('\r') && l.is(i + 2, '\n') {
                i += 3;
                continue;
            }
            // (Before anything else it is part of a Windows path, and stays.)
            if let Some(n) = next
                && (space(n) || "\"'\\;|&<>()$#*?[]{}~!`".encode_utf16().any(|x| x == n))
            {
                l.put(&[n], true, i);
                i += 2;
                continue;
            }
            l.put(&[c], false, i);
            i += 1;
            continue;
        }
        if c == u('`') {
            if l.shell == Shell::Bash {
                i = l
                    .inner(i, false)
                    .ok_or("It runs a command inside the command (backticks), which can't be checked.")?;
                continue;
            }
            if l.shell == Shell::Ps {
                if is_next('\n') {
                    i += 2;
                } else if is_next('\r') && l.is(i + 2, '\n') {
                    i += 3;
                } else {
                    l.put(next.as_slice(), true, i);
                    i += 2;
                }
                continue;
            }
        }
        if c == u('^') && l.shell == Shell::Cmd {
            if is_next('\n') {
                i += 2;
            } else {
                l.put(next.as_slice(), true, i);
                i += 2;
            }
            continue;
        }
        if c == u('$') && l.shell != Shell::Cmd {
            if is_next('(') {
                i = l.inner(i, false).ok_or("It runs a command inside the command ($(…)), which can't be checked.")?;
                continue;
            }
            let n = l.variable(i);
            if n > 0 {
                i += n;
                continue;
            }
            l.put(&[c], false, i);
            i += 1;
            continue;
        }
        if c == u('%') && l.shell == Shell::Cmd {
            let n = l.cmd_variable(i, i);
            if n > 0 {
                i += n;
                continue;
            }
        }
        if c == u(' ') || c == u('\t') || (c == u(',') && l.shell == Shell::Ps) {
            l.end_word(i);
            i += 1;
            continue;
        }
        if c == u('\n') || c == u('\r') {
            l.end_seg(";", i);
            i += 1;
            continue;
        }
        if c == u('#') && l.w.is_none() && l.shell != Shell::Cmd {
            while i < l.src.len() && l.src[i] != u('\n') {
                i += 1;
            }
            continue;
        }
        if c == u(';') {
            l.end_seg(";", i);
            i += 1;
            continue;
        }
        if c == u('&') {
            if is_next('&') {
                l.end_seg("&&", i);
                i += 2;
                continue;
            }
            if is_next('>') && l.shell == Shell::Bash {
                l.end_word(i);
                let op = if l.is(i + 2, '>') { "&>>" } else { "&>" };
                l.redirect = Some(op);
                i += op.len();
                continue;
            }
            // (PowerShell's "run this": & "C:\path\program.exe" …)
            if l.shell == Shell::Ps && l.w.is_none() && l.seg.words.is_empty() {
                i += 1;
                continue;
            }
            l.end_seg("&", i);
            i += 1;
            continue;
        }
        if c == u('|') {
            if is_next('|') {
                l.end_seg("||", i);
                i += 2;
            } else {
                l.end_seg("|", i);
                i += if is_next('&') { 2 } else { 1 };
            }
            continue;
        }
        // (PowerShell: ".Delete(" right after something is a call on it, not a look at it.)
        if c == u('(') && l.shell == Shell::Ps && l.w.is_some() && crate::re!(r"^\.\w+$").is_match(&l.word_text()) {
            return Err("It calls a method on something (.Name(…)), which can't be checked.");
        }
        if c == u('(') || c == u(')') {
            l.end_seg(if c == u('(') { "(" } else { ")" }, i);
            i += 1;
            continue;
        }
        if (c == u('{') && l.shell == Shell::Ps) || c == u('<') || c == u('>') {
            i = if c == u('{') { ps_block(&mut l, i)? } else { redirect_at(&mut l, i, c)? };
            continue;
        }
        l.put(&[c], false, i);
        i += 1;
    }
    if !l.bad.is_empty() {
        return Err(l.bad);
    }
    let end = l.src.len();
    l.end_seg("", end);
    if !l.bad.is_empty() {
        return Err(l.bad);
    }
    Ok(l.segs)
}
