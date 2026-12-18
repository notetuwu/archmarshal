// A whole text into Kokoro's phonemes: tokens looked up word by word, the app's own words first, the network's guess
// last, with stress and the little words ("a", "the", "to") said by what follows.
use super::own_words::Said;
use super::rules::*;
use super::tokens::*;
use super::words::Words;
use crate::base::*;
use unicode_normalization::UnicodeNormalization;

struct Say<'a> {
    w: Words<'a>,
    guess: &'a Guess,
    own_words: bool,
}
impl Say<'_> {
    fn own(&self, word: &str) -> Found {
        if !self.own_words {
            return None;
        }
        let lex = self.w.lex;
        let said_as = |said: &Said| -> Found {
            match said {
                Said::Sounds(gb, us) => Some(if lex.british { gb } else { us }.to_string()),
                Said::Words(w) => {
                    let p = phonemize(w, lex, self.guess, false);
                    let p = re!(r"[.!?]$").replace(&p, "").into_owned();
                    Some(p).filter(|p| !p.is_empty())
                }
            }
        };
        if let Some(said) = own_word(word) {
            return said_as(said);
        }
        // ("Archmarshal's", "Qwens".)
        let stem = re!(r"^(.+?)(?:'s|’s|s)$").captures(word).map(|c| c.get(1).unwrap().as_str());
        match stem.and_then(own_word) {
            Some(s) => self.w.s(said_as(s)),
            None => None,
        }
    }
    fn one(&self, word: &str, ctx: &Ctx) -> String {
        if let Some(o) = self.own(word).filter(|o| !o.is_empty()) {
            return o;
        }
        if let Some(k) = self.w.say(word, ctx) {
            return k;
        }
        if re!(r"^\d+$").is_match(word) {
            let digit = |d: char| self.w.say(DIGITS[d as usize - '0' as usize], ctx).unwrap_or_default();
            return word.chars().map(digit).collect::<Vec<_>>().join(" ");
        }
        // (Not in the dictionaries: guessed, its letters stripped of accents first.)
        let plain: String = word
            .nfkd()
            .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
            .filter(|c| c.is_ascii_alphabetic() || "'.-".contains(*c))
            .collect();
        if plain.is_empty() { String::new() } else { (self.guess)(&plain).unwrap_or_default() }
    }
}

/// Text (sayable already: no digits) as Kokoro's phonemes, in the voice's accent. `own_words`: false for the words
/// OWN_WORDS says another word for (they aren't looked up again).
pub fn phonemize(text: &str, lex: &Lexicon, guess: &Guess, own_words: bool) -> String {
    let s = Say { w: Words { lex }, guess, own_words };
    let mut toks = tokens(text);
    for t in toks.iter_mut() {
        if punct(&t.text) || t.text == "(" || t.text == ")" {
            t.ps = Some(t.text.clone());
            continue;
        }
        if t.text == "-" || t.text == "–" || t.text == "—" {
            t.ps = Some("—".into());
            continue;
        }
        if !re!(r"[\p{L}\d]").is_match(&t.text) {
            t.ps = Some(t.text.chars().filter(|c| punct(c.encode_utf8(&mut [0; 4]))).collect());
            continue;
        }
        let parts = subtokens(&t.text);
        let stripped = re!(r"(?:'s|’s|s)$").replace(&lower(&t.text), "").into_owned();
        if parts.len() > 1
            && !(own_words && OWN_LOWER.contains_key(&stripped))
            && !(own_words && OWN_LOWER.contains_key(&lower(&t.text)))
            && !re!(r"^(?:\p{L}\.){2,}$").is_match(&t.text)
        {
            t.group = Some(parts.into_iter().map(|p| Tok { text: p.into(), ..Tok::default() }).collect());
        }
    }
    // From the end to the start, so each word knows what follows it (a vowel: "the apple", "to it").
    let mut ctx = Ctx { future_vowel: None, future_to: false };
    for t in toks.iter_mut().rev() {
        if let Some(ps) = &t.ps {
            ctx = Ctx { future_vowel: vowel_ahead(ps, ctx.future_vowel), future_to: false };
            continue;
        }
        match t.group.as_mut() {
            None => t.ps = Some(s.one(&t.text, &ctx)),
            Some(g) => t.ps = Some(s.pieces(g, &mut ctx)),
        }
        let ps = t.ps.as_deref().unwrap_or("");
        ctx = Ctx { future_vowel: vowel_ahead(ps, ctx.future_vowel), future_to: t.text == "to" || t.text == "To" };
    }
    let mut out = String::new();
    for t in &toks {
        if let Some(ps) = &t.ps {
            out.push_str(ps);
        }
        out.push_str(t.space);
    }
    // (Kokoro 1.0 was trained without the American tap and glottal stop: Misaki's own last step.)
    let out = re!(r"\s+").replace_all(&out, " ");
    let out = re!(r" ([,.;:!?…”)])").replace_all(&out, "$1");
    js::trim(&out).replace('ɾ', "T").replace('ʔ', "t")
}

impl Say<'_> {
    /// A word in pieces: the longest run of pieces the lexicon knows, from the right; a piece it doesn't know is guessed.
    fn pieces(&self, g: &mut [Tok], ctx: &mut Ctx) -> String {
        let (mut left, mut right) = (0, g.len());
        while left < right {
            let text: String = g[left..right].iter().map(|x| x.text.as_str()).collect();
            let ps = if right - left == g.len() || right - left > 1 {
                self.own(&text).or_else(|| self.w.say(&text, ctx))
            } else {
                None
            };
            if let Some(ps) = ps.filter(|_| right - left > 1) {
                *ctx = Ctx { future_vowel: vowel_ahead(&ps, ctx.future_vowel), future_to: false };
                g[left].ps = Some(ps);
                for x in &mut g[left + 1..right] {
                    x.ps = Some(String::new());
                }
                right = left;
                left = 0;
            } else if left + 1 < right {
                left += 1;
            } else {
                right -= 1;
                let x = &g[right];
                let ps = if x.text.chars().all(junk) { String::new() } else { self.one(&x.text, ctx) };
                if !ps.is_empty() {
                    *ctx = Ctx { future_vowel: vowel_ahead(&ps, ctx.future_vowel), future_to: false };
                }
                g[right].ps = Some(ps);
                left = 0;
            }
        }
        // (Two stressed pieces: the lighter ones lose their main stress, as in "well-known".)
        let said: Vec<usize> = (0..g.len()).filter(|&i| g[i].ps.as_ref().is_some_and(|p| !p.is_empty())).collect();
        let ps = |i: usize| g[i].ps.clone().unwrap_or_default();
        let marked: Vec<(usize, usize, usize)> =
            said.iter().enumerate().map(|(k, &i)| (ps(i).contains(PRIMARY) as usize, weight(&ps(i)), k)).collect();
        let n = marked.len();
        if n == 2 && js::len(&g[said[0]].text) == 1 {
            g[said[1]].ps = apply_stress(g[said[1]].ps.take(), Some(-0.5));
        } else if n >= 2 && marked.iter().map(|m| m.0).sum::<usize>() > n.div_ceil(2) {
            let mut sorted = marked.clone();
            sorted.sort();
            for m in &sorted[..n / 2] {
                let i = said[m.2];
                g[i].ps = apply_stress(g[i].ps.take(), Some(-0.5));
            }
        }
        g.iter().filter_map(|x| x.ps.as_deref()).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" ")
    }
}
