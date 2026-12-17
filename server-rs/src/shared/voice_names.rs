// Names voice input should know (Archmarshal, the models' names), put right where the model heard them wrong;
// part of voicetext.rs, which joins voice input's pieces of text.

// ---- Names it should know -------------------------------------------------------------------------------------------
//
// Parakeet can't be told which words to expect, so a name it doesn't know comes out as what it sounds like ("Arc
// Marshall", "the Quinn model", "Quenmodell"). What it wrote is put right afterwards, only where that is safe:
//   - it's written with a capital (the model took it for a name; "queen", "whisper" and "strata" in small letters are
//     words, and stay);
//   - it sounds the same: the same consonants in the same order, after the usual confusions (ch/k, sch/sh/s, qu/kw, d/t,
//     b/p, v/f, doubled letters), and differs by few letters (2; 3 for a long name, whose sounds may differ by one);
//   - a short name (five letters or fewer: "Qwen") only where it fits: a model's name before "model" or in "…modell";
//   - never a number, never across a sentence's end, never into another name of the list.
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[path = "voice_sound.rs"]
mod sound;
pub use sound::sound_of;
use sound::{distance, letters_of};
pub(crate) use sound::{is_space, letter_or_number, words};

/// A name, and whether it's a model's (it fits before "model").
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct KnownName {
    pub word: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<bool>,
}

fn model_word(w: &str) -> bool {
    ["model", "models", "modell", "modells", "modelle", "modellen"].iter().any(|m| w.eq_ignore_ascii_case(m))
}
/// /^(.{3,}?)(-?)(modell|modells|modelle|model)$/i: the name and the "model" it was run into.
fn compound(core: &str) -> Option<(&str, &str)> {
    let mut units = 0;
    for (i, c) in core.char_indices() {
        if units >= 3 {
            let rest = &core[i..];
            let m = rest.strip_prefix('-').unwrap_or(rest);
            if ["modell", "modells", "modelle", "model"].iter().any(|x| m.eq_ignore_ascii_case(x)) {
                return Some((&core[..i], m));
            }
        }
        units += c.len_utf16();
    }
    None
}

struct Name<'a> {
    word: &'a str,
    model: bool,
    letters: String,
    sound: String,
}
struct Word {
    i: usize,
    pre: String,
    core: String,
    post: String,
}
/// /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u
fn word_of(i: usize, t: &str) -> Word {
    let start = t.find(letter_or_number).unwrap_or(t.len());
    let rest = &t[start..];
    let end = rest.char_indices().rev().find(|&(_, c)| letter_or_number(c)).map_or(0, |(j, c)| j + c.len_utf8());
    Word { i, pre: t[..start].into(), core: rest[..end].into(), post: rest[end..].into() }
}
/// text.split(/(\s+)/): the words and the spaces between, in turn.
fn tokens(text: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    for c in text.chars() {
        if (out.len() % 2 == 1) == is_space(c) {
            out.push(String::new());
        }
        if let Some(t) = out.last_mut() {
            t.push(c);
        }
    }
    if out.len() % 2 == 0 {
        out.push(String::new());
    }
    out
}

/// The names in `text` that sound like one of `names` but aren't written so, put right (see above).
pub fn correct_names(text: &str, names: &[KnownName]) -> String {
    let list: Vec<Name> = names
        .iter()
        .map(|n| Name {
            word: &n.word,
            model: n.model == Some(true),
            letters: letters_of(&n.word),
            sound: sound_of(&n.word),
        })
        .filter(|n| n.letters.len() >= 3)
        .collect();
    if list.is_empty() {
        return text.into();
    }
    let known: HashSet<&str> = list.iter().map(|n| n.letters.as_str()).collect();
    let mut toks = tokens(text);
    let words: Vec<Word> =
        toks.iter().enumerate().filter(|(_, t)| !t.chars().all(is_space)).map(|(i, t)| word_of(i, t)).collect();
    // `short`: a short name in a place where it fits, which may differ by a letter more ("Quinn" for "Qwen").
    let like = |span: &str, n: &Name, short: bool| {
        let l = letters_of(span);
        if l == n.letters || known.contains(l.as_str()) || l.len() < 3 {
            return false;
        }
        let s = sound_of(span);
        let (sd, ld) = (distance(&s, &n.sound), distance(&l, &n.letters));
        if n.letters.len() >= 9 { sd <= 1 && ld <= 3 } else { sd == 0 && ld <= if short { 3 } else { 2 } }
    };
    let digit = |s: &str| s.bytes().any(|b| b.is_ascii_digit());
    let mut w = 0;
    while w < words.len() {
        let first = &words[w];
        if !re!(r"^\p{Lu}").is_match(&first.core) || digit(&first.core) {
            w += 1;
            continue;
        }
        let mut done = false;
        // Two or three words heard for one name ("Arc Marshall", "Git Hub"): the longest that fits.
        for n in (1..=3.min(words.len() - w)).rev() {
            if done {
                break;
            }
            let span = &words[w..w + n];
            if span[..n - 1].iter().any(|x| !x.post.is_empty())
                || span[1..].iter().any(|x| !x.pre.is_empty())
                || span.iter().any(|x| digit(&x.core))
            {
                continue;
            }
            // (A name already written right, with a word after it, is two words: "the Quartermaster app".)
            if n > 1 && span.iter().any(|x| known.contains(letters_of(&x.core).as_str())) {
                continue;
            }
            let said = span.iter().map(|x| x.core.as_str()).collect::<Vec<_>>().join(" ");
            for name in &list {
                let next = words.get(w + n);
                let short = name.letters.len() <= 5;
                let fits = name.model && span[n - 1].post.is_empty() && next.is_some_and(|x| model_word(&x.core));
                let exact = n > 1 && letters_of(&said) == name.letters;
                // (Heard as two or three words: only a long name, or the very letters of one.)
                if !exact && ((n > 1 && name.letters.len() < 9) || !like(&said, name, short && fits)) {
                    continue;
                }
                if short && !fits {
                    continue;
                }
                toks[first.i] = format!("{}{}{}", first.pre, name.word, span[n - 1].post);
                for x in &span[1..] {
                    toks[x.i].clear();
                    toks[x.i - 1].clear();
                }
                w += n - 1;
                done = true;
                break;
            }
        }
        // A model's name run into "Modell" ("Quenmodell", "Quinn-Modell").
        if let Some((said, m)) = compound(&first.core).filter(|_| !done)
            && let Some(name) = list.iter().find(|n| n.model && like(said, n, true))
        {
            toks[first.i] = format!("{}{}-{}{}{}", first.pre, name.word, m[..1].to_uppercase(), &m[1..], first.post);
        }
        w += 1;
    }
    toks.concat()
}
