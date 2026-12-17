// The scan: a sentence in pieces, each said by the first rule that matches there.
use super::context::{Ctx, M};
use super::lang::Lang;
use super::parse::number_style;
use super::rules::RULES;
use crate::base::js;
use serde::Serialize;

/// A piece of a sentence and what's said for it: the sentence's text from `from` to `to` (UTF-16 indexes), said as
/// `say` (the text itself where no rule changed it). Together the pieces cover the sentence.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Said {
    pub from: usize,
    pub to: usize,
    pub say: String,
}
/// JavaScript's \s.
fn space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{B}' | '\u{C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}')
        || matches!(c, '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}')
}
/// /[\p{L}\d]/u
fn wordy(c: char) -> bool {
    c.is_ascii_digit()
        || (!c.is_ascii() || c.is_ascii_alphabetic()) && re!(r"^\p{L}$").is_match(c.encode_utf8(&mut [0; 4]))
}
/// Where a rule may start: a digit, a sign or a symbol, or where a word starts.
fn may_start(c: char, prev: Option<char>) -> bool {
    c.is_ascii_digit()
        || space(c)
        || "+-−#€$£½¼¾⅓⅔⅛⅕⅒×÷=<>≤≥≠^*±~≈&/–—.:QH".contains(c)
        || prev.is_none_or(|p| !wordy(p))
}
/// Where a rule's next match is, from the last place it was looked for: as the scan only goes on, a rule whose next
/// match lies ahead needn't be asked again until the scan gets there.
enum Next {
    Unknown,
    At(regress::Match),
    None,
}

/// A sentence in pieces, each with what's said for it.
pub fn spoken(text: &str, lang: Lang) -> Vec<Said> {
    let c = Ctx { lang, style: number_style(text, lang), text };
    let mut next: Vec<Next> = RULES.iter().map(|_| Next::Unknown).collect();
    let mut out: Vec<Said> = vec![];
    // (UTF-16 indexes, counted as the scan goes.)
    let (mut counted, mut units) = (0, 0);
    let mut unit = |byte: usize| {
        units += js::len(&text[counted..byte]);
        counted = byte;
        units
    };
    let (mut plain, mut i, mut prev) = (0, 0, None::<char>);
    while let Some(ch) = text[i..].chars().next() {
        let mut hit: Option<(usize, String)> = None;
        if may_start(ch, prev) {
            for (k, r) in RULES.iter().enumerate() {
                if match &next[k] {
                    Next::Unknown => true,
                    Next::At(m) => m.start() < i,
                    Next::None => false,
                } {
                    next[k] = r.re.find_from(text, i).next().map_or(Next::None, Next::At);
                }
                let Next::At(m) = &next[k] else { continue };
                if m.start() != i || m.end() == i {
                    continue;
                }
                let m = M { text, m: m.clone() };
                if let Some(say) = (r.say)(&m, &c) {
                    hit = Some((m.m.end(), say));
                    break;
                }
            }
        }
        let Some((end, mut say)) = hit else {
            prev = Some(ch);
            i += ch.len_utf8();
            continue;
        };
        if i > plain {
            let (from, to) = (unit(plain), unit(i));
            out.push(Said { from, to, say: text[plain..i].into() });
        }
        // (Words don't run into the letters around them.)
        let after = text[end..].chars().next().unwrap_or(' ');
        if prev.is_some_and(wordy) && say.chars().next().is_some_and(wordy) {
            say.insert(0, ' ');
        }
        if wordy(after) && say.chars().last().is_some_and(|l| l == '.' || wordy(l)) {
            say.push(' ');
        }
        // ("five p.m." at a sentence's end: one stop.)
        if after == '.' && text.len() > end && say.ends_with('.') {
            say.pop();
        }
        let (from, to) = (unit(i), unit(end));
        out.push(Said { from, to, say });
        prev = text[..end].chars().next_back();
        i = end;
        plain = i;
    }
    if text.len() > plain {
        let (from, to) = (unit(plain), unit(text.len()));
        out.push(Said { from, to, say: text[plain..].into() });
    }
    out
}

/// A sentence as the words a person would say: numbers, dates, money and the rest written out (see rules.rs).
pub fn sayable(text: &str, lang: Lang) -> String {
    let said: String = spoken(text, lang).into_iter().map(|p| p.say).collect();
    re!(r" {2,}").replace_all(&said, " ").into_owned()
}
/// How many letters are said for a text (pacing: a written "1.964,55 €" lasts as long as its forty-odd letters).
pub fn spoken_length(text: &str, lang: Lang) -> usize {
    spoken(text, lang).iter().map(|p| js::len(&p.say)).sum()
}
/// Where in a written text the voice is, once `n` of its said letters are said: in the piece being said, as far
/// into its written text as into what's said for it.
pub fn written_at(text: &str, lang: Lang, mut n: usize) -> usize {
    for p in spoken(text, lang) {
        let len = js::len(&p.say);
        if n < len {
            return p.from + (n as f64 / len.max(1) as f64 * (p.to - p.from) as f64).floor() as usize;
        }
        n -= len;
    }
    js::len(text)
}
