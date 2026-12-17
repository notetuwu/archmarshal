// Text in quotes, as the shell reads it (parse.rs): '…' taken as it is (PowerShell's '' is one quote), "…" with its
// escapes, variables and commands inside. Each returns where the quote ends, or why it can't be read.
use super::parse_state::{Lexer, u};
use super::types::Shell;

const OPEN: &str = "It has a quote that doesn't close.";

/// '…' opening at `i`.
pub(super) fn single_quoted(l: &mut Lexer, mut i: usize) -> Result<usize, &'static str> {
    l.put(&[], true, i);
    i += 1;
    loop {
        let Some(c) = l.at(i) else { return Err(OPEN) };
        if c == u('\'') {
            if l.shell == Shell::Ps && l.is(i + 1, '\'') {
                l.put(&[c], false, 0);
                i += 2;
                continue;
            }
            return Ok(i + 1);
        }
        l.put(&[c], false, 0);
        i += 1;
    }
}

/// "…" opening at `i`.
pub(super) fn double_quoted(l: &mut Lexer, mut i: usize) -> Result<usize, &'static str> {
    l.put(&[], true, i);
    i += 1;
    loop {
        let Some(d) = l.at(i) else { return Err(OPEN) };
        if d == u('"') {
            if l.shell != Shell::Bash && l.is(i + 1, '"') {
                l.put(&[d], false, 0);
                i += 2;
                continue;
            }
            return Ok(i + 1);
        }
        if l.shell == Shell::Bash
            && d == u('\\')
            && matches!(l.at(i + 1), Some(n) if "\"\\$`\n".encode_utf16().any(|c| c == n))
        {
            if !l.is(i + 1, '\n') {
                let n = l.src[i + 1];
                l.put(&[n], false, 0);
            }
            i += 2;
            continue;
        }
        if l.shell == Shell::Bash && d == u('`') {
            i = l.inner(i, true).ok_or("It runs a command inside the command (backticks), which can't be checked.")?;
            continue;
        }
        if l.shell == Shell::Ps && d == u('`') {
            let n = l.at(i + 1);
            l.put(n.as_slice(), false, 0);
            i += 2;
            continue;
        }
        if l.shell != Shell::Cmd && d == u('$') {
            if l.is(i + 1, '(') {
                i = l.inner(i, true).ok_or("It runs a command inside the command ($(…)), which can't be checked.")?;
                continue;
            }
            let n = l.variable(i);
            if n > 0 {
                i += n;
                continue;
            }
        }
        if l.shell == Shell::Cmd && d == u('%') {
            let n = l.cmd_variable(i, 0);
            if n > 0 {
                i += n;
                continue;
            }
        }
        l.put(&[d], false, 0);
        i += 1;
    }
}
