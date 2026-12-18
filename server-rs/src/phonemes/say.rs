// A word as Misaki's lexicon says it: special words first, then the dictionaries in the word's case or in lower case,
// then the word made from a stem.
use super::rules::*;
use super::words::{Words, but, last};
use crate::base::*;
use unicode_normalization::UnicodeNormalization;

impl Words<'_> {
    pub fn word(&self, word: &str, stress: Option<f64>, ctx: &Ctx) -> Found {
        if let Some(sp) = self.special(word, stress, ctx) {
            return sp;
        }
        let wl = lower(word);
        let Lexicon { gold, silver, .. } = self.lex;
        let truthy = |f: Found| f.is_some_and(|s| !s.is_empty());
        let mut word = word;
        if js::len(word) > 1
            && is_alpha(&word.replace('\'', ""))
            && word != wl
            && !gold.contains_key(word)
            && !silver.contains_key(word)
            && (word == upper(word) || js::from(word, 1) == lower(js::from(word, 1)))
            && (gold.contains_key(&wl)
                || silver.contains_key(&wl)
                || truthy(self.stem_s(&wl, stress, Some(ctx)))
                || truthy(self.stem_ed(&wl, stress, Some(ctx)))
                || truthy(self.stem_ing(&wl, stress, Some(ctx))))
        {
            word = &wl;
        }
        if self.known(word) {
            return self.lookup(word, stress, Some(ctx));
        }
        if let Some(w) = word.strip_suffix("s'") {
            let w = format!("{w}'s");
            if self.known(&w) {
                return self.lookup(&w, stress, Some(ctx));
            }
        }
        if let Some(w) = word.strip_suffix('\'') {
            if self.known(w) {
                return self.lookup(w, stress, Some(ctx));
            }
        }
        self.stem_s(word, stress, Some(ctx))
            .or_else(|| self.stem_ed(word, stress, Some(ctx)))
            .or_else(|| self.stem_ing(word, Some(stress.unwrap_or(0.5)), Some(ctx)))
    }

    /// A word as Misaki's lexicon says it: capitals give it stress ("Hello" a little, "HELLO" fully).
    pub fn say(&self, word: &str, ctx: &Ctx) -> Found {
        let word: String = word.replace(['‘', '’'], "'").nfkc().collect();
        let stress = if word == lower(&word) {
            None
        } else if word == upper(&word) {
            Some(2.0)
        } else {
            Some(0.5)
        };
        self.word(&word, stress, ctx)
    }
}

impl Words<'_> {
    fn ing(&self, stem: Found) -> Found {
        let stem = stem.filter(|s| !s.is_empty())?;
        let l = last(&stem);
        if self.lex.british {
            if "əː".contains(l) {
                return None;
            }
        } else if js::len(&stem) > 1 && l == 't' && us_tau(last(but(&stem, 1))) {
            return Some(format!("{}ɾɪŋ", but(&stem, 1)));
        }
        Some(format!("{stem}ɪŋ"))
    }
    pub fn stem_ing(&self, word: &str, stress: Option<f64>, ctx: Option<&Ctx>) -> Found {
        let n = js::len(word);
        if n < 5 || !word.ends_with("ing") {
            return None;
        }
        let base = but(word, 3);
        let stem = if n > 5 && self.known(base) {
            base.to_string()
        } else if self.known(&format!("{base}e")) {
            format!("{base}e")
        } else if n > 5 && doubled(word) && self.known(but(word, 4)) {
            but(word, 4).to_string()
        } else {
            return None;
        };
        self.ing(self.lookup(&stem, stress, ctx))
    }
}

/// /([bcdgklmnprstvxz])\1ing$|cking$/
fn doubled(word: &str) -> bool {
    if word.ends_with("cking") {
        return true;
    }
    let b = word.as_bytes();
    b.len() >= 5 && b[b.len() - 5] == b[b.len() - 4] && b"bcdgklmnprstvxz".contains(&b[b.len() - 4])
}
