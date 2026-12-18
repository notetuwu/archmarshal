// One word into phonemes the way Misaki does it: looked up in the dictionaries (gold, then silver), spelled out, or
// made from a word that is in them (-s, -ed, -ing, stress moved for its place in the sentence).
use super::rules::*;
use crate::base::*;

pub struct Words<'a> {
    pub lex: &'a Lexicon,
}
pub(super) fn last(s: &str) -> char {
    s.chars().next_back().unwrap_or_default()
}
/// s.slice(0, -n)
pub(super) fn but(s: &str, n: isize) -> &str {
    js::slice(s, 0, -n)
}

impl Words<'_> {
    /// A word spelled out, letter by letter ("GPU", "p.m.").
    pub fn spelled(&self, word: &str) -> Found {
        let mut ps = String::new();
        for c in word.chars() {
            if !re!(r"\p{L}").is_match(c.encode_utf8(&mut [0; 4])) {
                continue;
            }
            ps.push_str(self.lex.gold.get(&upper(&c.to_string()))?.as_str()?);
        }
        let s = apply_stress(Some(ps), Some(0.0))?;
        Some(match s.rfind(SECONDARY) {
            None => s,
            Some(i) => format!("{}{PRIMARY}{}", &s[..i], &s[i + SECONDARY.len_utf8()..]),
        })
    }

    fn gold_text(&self, k: &str) -> Option<String> {
        self.lex.gold.get(k).and_then(Value::as_str).map(str::to_string)
    }

    pub fn special(&self, word: &str, stress: Option<f64>, ctx: &Ctx) -> Option<Found> {
        if let Some(s) = symbol(word) {
            return Some(self.lookup(s, None, Some(ctx)));
        }
        let inner = word.trim_matches('.');
        if inner.contains('.')
            && is_alpha(&word.replace('.', ""))
            && word.split('.').map(js::len).max().unwrap_or(0) < 3
        {
            return Some(self.spelled(word));
        }
        // ("a" before a word is the article; alone, "plan A", the letter.)
        Some(match word {
            "a" | "A" => Some(if ctx.future_vowel.is_some() { "ɐ" } else { "ˈA" }.into()),
            "am" | "Am" | "AM" => {
                if ctx.future_vowel.is_none() || word != "am" || stress.is_some_and(|s| s > 0.0) {
                    // (Missing from the dictionary: not a word of its own after all.)
                    return self.gold_text("am").map(Some);
                } else {
                    Some("ɐm".into())
                }
            }
            "an" | "An" => Some("ɐn".into()),
            "I" => Some(format!("{SECONDARY}I")),
            "to" | "To" => match ctx.future_vowel {
                None => return self.gold_text("to").map(Some),
                Some(true) => Some("tʊ".into()),
                Some(false) => Some("tə".into()),
            },
            "in" | "In" => Some(format!("{}ɪn", if ctx.future_vowel.is_none() { "ˈ" } else { "" })),
            "the" | "The" => Some(if ctx.future_vowel == Some(true) { "ði" } else { "ðə" }.into()),
            "used" | "Used" | "USED" => {
                let u = self.lex.gold.get("used");
                let k = if ctx.future_to { "VBD" } else { "DEFAULT" };
                return u.and_then(|u| u.get(k)).and_then(Value::as_str).map(|s| Some(s.to_string()));
            }
            _ => return None,
        })
    }

    pub fn known(&self, word: &str) -> bool {
        let Lexicon { gold, silver, .. } = self.lex;
        if gold.contains_key(word) || symbol(word).is_some() || silver.contains_key(word) {
            return true;
        }
        if !is_alpha(word) || !word.chars().all(is_lex_char) {
            return false;
        }
        if js::len(word) == 1 {
            return true;
        }
        if word == upper(word) && gold.contains_key(&lower(word)) {
            return true;
        }
        let rest = js::from(word, 1);
        rest == upper(rest)
    }

    pub fn lookup(&self, word: &str, stress: Option<f64>, ctx: Option<&Ctx>) -> Found {
        let mut word = word.to_string();
        if word == upper(&word) && !self.lex.gold.contains_key(&word) {
            word = lower(&word);
        }
        let ps = self.lex.gold.get(&word).or_else(|| self.lex.silver.get(&word));
        let ps = match ps {
            Some(Value::Object(o)) => {
                let none = ctx.is_some_and(|c| c.future_vowel.is_none()) && o.contains_key("None");
                let pick = if none { o.get("None") } else { o.get("DEFAULT") };
                pick.filter(|v| !v.is_null()).or_else(|| o.get("DEFAULT")).and_then(Value::as_str)
            }
            Some(v) => v.as_str(),
            None => None,
        };
        match ps {
            None => self.spelled(&word),
            Some(ps) => apply_stress(Some(ps.to_string()), stress),
        }
    }

    pub fn s(&self, stem: Found) -> Found {
        let stem = stem.filter(|s| !s.is_empty())?;
        let l = last(&stem);
        if "ptkfθ".contains(l) {
            return Some(format!("{stem}s"));
        }
        if "szʃʒʧʤ".contains(l) {
            return Some(format!("{stem}{}z", if self.lex.british { "ɪ" } else { "ᵻ" }));
        }
        Some(format!("{stem}z"))
    }
    pub fn stem_s(&self, word: &str, stress: Option<f64>, ctx: Option<&Ctx>) -> Found {
        if js::len(word) < 3 || !word.ends_with('s') {
            return None;
        }
        let n = js::len(word);
        let stem = if !word.ends_with("ss") && self.known(but(word, 1)) {
            but(word, 1).to_string()
        } else if (word.ends_with("'s") || (n > 4 && word.ends_with("es") && !word.ends_with("ies")))
            && self.known(but(word, 2))
        {
            but(word, 2).to_string()
        } else if n > 4 && word.ends_with("ies") && self.known(&format!("{}y", but(word, 3))) {
            format!("{}y", but(word, 3))
        } else {
            return None;
        };
        self.s(self.lookup(&stem, stress, ctx))
    }
    fn ed(&self, stem: Found) -> Found {
        let stem = stem.filter(|s| !s.is_empty())?;
        let (l, b) = (last(&stem), self.lex.british);
        if "pkfθʃsʧ".contains(l) {
            return Some(format!("{stem}t"));
        }
        if l == 'd' {
            return Some(format!("{stem}{}d", if b { "ɪ" } else { "ᵻ" }));
        }
        if l != 't' {
            return Some(format!("{stem}d"));
        }
        if b || js::len(&stem) < 2 {
            return Some(format!("{stem}ɪd"));
        }
        if us_tau(last(but(&stem, 1))) {
            return Some(format!("{}ɾᵻd", but(&stem, 1)));
        }
        Some(format!("{stem}ᵻd"))
    }
    pub fn stem_ed(&self, word: &str, stress: Option<f64>, ctx: Option<&Ctx>) -> Found {
        let n = js::len(word);
        if n < 4 || !word.ends_with('d') {
            return None;
        }
        let stem = if !word.ends_with("dd") && self.known(but(word, 1)) {
            but(word, 1)
        } else if n > 4 && word.ends_with("ed") && !word.ends_with("eed") && self.known(but(word, 2)) {
            but(word, 2)
        } else {
            return None;
        };
        self.ed(self.lookup(stem, stress, ctx))
    }
}
