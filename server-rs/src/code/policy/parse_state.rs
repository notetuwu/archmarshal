// Where the reading of a command stands (parse.rs): the parts read so far, the part and the word being read, a
// redirect waiting for its target, and the steps that add to them. The text is read in UTF-16 units, as JavaScript
// reads it.
use super::parse_text::closing;
use super::types::{Heredoc, Redirect, Seg, Shell, Word};

pub(super) const fn u(c: char) -> u16 {
    c as u16
}
pub(super) fn text(units: &[u16]) -> String {
    String::from_utf16_lossy(units)
}

fn strong(b: &str) -> bool {
    b == "(" || b == ")" || b == "||"
}

pub(super) struct Lexer {
    pub src: Vec<u16>,
    pub shell: Shell,
    pub loose: bool,
    pub heredocs: Vec<Heredoc>,
    pub segs: Vec<Seg>,
    pub seg: Seg,
    /// The word being read, and its text so far (in units).
    pub w: Option<Word>,
    pub wt: Vec<u16>,
    pub start: usize,
    pub redirect: Option<&'static str>,
    pub bad: &'static str,
}

impl Lexer {
    pub fn new(src: Vec<u16>, shell: Shell, loose: bool, heredocs: Vec<Heredoc>) -> Lexer {
        Lexer {
            src,
            shell,
            loose,
            heredocs,
            segs: Vec::new(),
            seg: Seg::default(),
            w: None,
            wt: Vec::new(),
            start: 0,
            redirect: None,
            bad: "",
        }
    }
    pub fn at(&self, i: usize) -> Option<u16> {
        self.src.get(i).copied()
    }
    pub fn is(&self, i: usize, c: char) -> bool {
        self.at(i) == Some(u(c))
    }
    /// The word's text so far.
    pub fn word_text(&self) -> String {
        text(&self.wt)
    }

    pub fn put(&mut self, c: &[u16], quoted: bool, at: usize) {
        if self.w.is_none() {
            self.w = Some(Word::default());
            self.wt.clear();
            self.start = at;
        }
        if quoted && let Some(w) = self.w.as_mut() {
            w.quoted = true;
        }
        self.wt.extend_from_slice(c);
    }

    pub fn end_word(&mut self, at: usize) {
        let Some(mut w) = self.w.take() else { return };
        w.text = text(&std::mem::take(&mut self.wt));
        w.raw = text(&self.src[self.start.min(at)..at.min(self.src.len())]);
        match self.redirect.take() {
            Some(op) => self.seg.redirects.push(Redirect { op: op.into(), target: w }),
            None => self.seg.words.push(w),
        }
    }

    pub fn end_seg(&mut self, next: &'static str, at: usize) {
        self.end_word(at);
        if self.redirect.is_some() {
            self.bad = "It has a redirect (>) that leads nowhere.";
        }
        let empty = self.seg.words.is_empty() && self.seg.redirects.is_empty() && self.seg.heredoc.is_none();
        let before = if empty && strong(self.seg.before) && !strong(next) { self.seg.before } else { next };
        let seg = std::mem::replace(&mut self.seg, Seg { before, ..Default::default() });
        if !empty {
            self.segs.push(seg);
        }
    }

    /// (Attended.) A command inside the command, opening at `i` ("$(" or a backtick): kept with its word, to be judged
    /// as the command it is; what comes out of it isn't known, like a variable's value. Returns where it ends (None: it
    /// can't be read). "$((1 + 2))" is a sum: a number.
    pub fn inner(&mut self, i: usize, quoted: bool) -> Option<usize> {
        if !self.loose {
            return None;
        }
        let tick = self.is(i, '`');
        let open = if tick { i } else { i + 1 };
        let end = if tick {
            self.src[i + 1..].iter().position(|&c| c == u('`')).map(|n| n + i + 1)
        } else {
            closing(&self.src, open)
        }?;
        let body = &self.src[open + 1..end];
        if body.contains(&1) {
            return None;
        }
        let body = text(body);
        if !tick && crate::re!(concat!(r"^\([\w", sp!(), r"+\-*\/%$<>=!&|^~?:,()]*\)$")).is_match(&body) {
            self.put(&[u('1')], quoted, i);
            return Some(end + 1);
        }
        self.put(&"$(…)".encode_utf16().collect::<Vec<_>>(), quoted, i);
        let w = self.w.as_mut()?;
        w.vars.push("(…)".into());
        w.subs.push(body);
        Some(end + 1)
    }

    /// A variable at `i` ("$NAME", "${NAME}", "$env:NAME", "$?"): its length, 0 when there is none.
    pub fn variable(&mut self, i: usize) -> usize {
        let s = text(&self.src[i..(i + 200).min(self.src.len())]);
        let m = if self.shell == Shell::Ps {
            crate::re!(r"^\$(\{[^}]*\}|[A-Za-z_][\w:]*|[?$^])").captures(&s)
        } else {
            crate::re!(r"^\$(\{[^}]*\}|[A-Za-z_]\w*|[?!$@*#0-9-])").captures(&s)
        };
        let Some(m) = m else { return 0 };
        let all: Vec<u16> = m[0].encode_utf16().collect();
        let name = &m[1];
        let name = name.strip_prefix('{').unwrap_or(name);
        let name = name.strip_suffix('}').unwrap_or(name).to_string();
        self.put(&all, false, i);
        if let Some(w) = self.w.as_mut() {
            w.vars.push(name);
        }
        all.len()
    }

    /// cmd's %NAME% at `i`: its length, 0 when there is none.
    pub fn cmd_variable(&mut self, i: usize, at: usize) -> usize {
        let s = text(&self.src[i..(i + 80).min(self.src.len())]);
        let Some(m) = crate::re!(r"^%([A-Za-z_~][\w()~]*)%?").captures(&s) else { return 0 };
        let all: Vec<u16> = m[0].encode_utf16().collect();
        let name = m[1].to_string();
        self.put(&all, false, at);
        if let Some(w) = self.w.as_mut() {
            w.vars.push(name);
        }
        all.len()
    }
}
