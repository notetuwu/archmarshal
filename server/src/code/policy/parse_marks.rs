// Two marks of a command that take more than a character to read (parse.rs): a PowerShell block { … } (or a table
// @{ … }), and a redirect (< > >> 2>&1 <<<). Each returns where reading goes on, or why it can't be read.
use super::parse_state::{Lexer, text, u};

/// PowerShell: the block that opens at `i`.
pub(super) fn ps_block(l: &mut Lexer, i: usize) -> Result<usize, &'static str> {
    let (mut depth, mut j, mut q) = (0i64, i, 0u16);
    while j < l.src.len() {
        let d = l.src[j];
        if q != 0 {
            if d == q {
                q = 0;
            }
        } else if d == u('\'') || d == u('"') {
            q = d;
        } else if d == u('{') {
            depth += 1;
        } else if d == u('}') {
            depth -= 1;
            if depth == 0 {
                break;
            }
        }
        j += 1;
    }
    if j >= l.src.len() {
        return Err("It has a block ({) that doesn't close.");
    }
    let inner = l.src[i + 1..j].to_vec();
    if l.w.is_some() && l.word_text() == "@" {
        if let Some(w) = l.w.as_mut() {
            w.data = true;
        }
        l.wt.push(u('{'));
        l.wt.extend_from_slice(&inner);
        l.wt.push(u('}'));
    } else {
        l.end_word(i);
        l.put(&inner, true, i);
        if let Some(w) = l.w.as_mut() {
            w.block = true;
        }
        l.end_word(j + 1);
    }
    Ok(j + 1)
}

/// A redirect at `i` (`c` is "<" or ">").
pub(super) fn redirect_at(l: &mut Lexer, mut i: usize, c: u16) -> Result<usize, &'static str> {
    // (A number just before it says which output: "2>".)
    let fd = l.w.as_ref().is_some_and(|w| !w.quoted) && {
        let t = l.word_text();
        t == "*" || (t.len() == 1 && t.as_bytes()[0].is_ascii_digit())
    };
    if fd {
        l.w = None;
        l.wt.clear();
    } else {
        l.end_word(i);
    }
    if l.redirect.is_some() {
        l.bad = "It has a redirect (>) that leads nowhere.";
        return Ok(i);
    }
    if l.is(i + 1, '(') {
        return Err("It runs a command inside the command (<(…)), which can't be checked.");
    }
    if c == u('<') {
        if l.is(i + 1, '<') && l.is(i + 2, '<') {
            l.redirect = Some("<<<");
            return Ok(i + 3);
        }
        if l.is(i + 1, '<') {
            return Err("It has a text block (<<) that can't be read.");
        }
        l.redirect = Some("<");
        return Ok(i + 1);
    }
    let mut op = ">";
    i += 1;
    if l.is(i, '>') {
        op = ">>";
        i += 1;
    }
    if l.is(i, '|') {
        i += 1;
    }
    if l.is(i, '&') {
        // (To another output of its own, "2>&1": nothing is written anywhere.)
        let s = text(&l.src[i..(i + 6).min(l.src.len())]);
        if let Some(m) = crate::re!(r"^&(\d+|-)").find(&s) {
            return Ok(i + m.as_str().len());
        }
        i += 1;
    }
    l.redirect = Some(op);
    Ok(i)
}
