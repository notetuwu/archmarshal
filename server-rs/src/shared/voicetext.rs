// Voice input's text where two pieces of it meet (server/voice/; conversation mode's two goes sent as one, Talk.tsx).
// While the person speaks, the stretches heard one by one are joined; a dictation longer than the model hears at once
// is heard in a few long windows and joined the same way. Each piece comes from the model as a sentence of its own (a
// capital in front, a full stop at the end), so a join in the middle of what was said would read "how much would That
// cost"; and a cut that had to fall inside a word (nobody paused for 14 s) can give its word to both sides.
use crate::base::js;
use crate::shared::voice_names::words;
use std::collections::HashSet;
use std::sync::LazyLock;

pub use crate::shared::voice_names::{KnownName, correct_names, sound_of};

/// Words that start a sentence only now and then: after a piece that didn't end one, they're written small. (No German
/// nouns, which keep their capital, and no names.)
static SMALL: LazyLock<HashSet<&str>> = LazyLock::new(|| {
    concat!(
        "and but or so because then the a an to of in on at for with from that which who what when where if as is are ",
        "was were it this these those there here my your our his her their me you we they not no just also than about ",
        "into over after before like do does did ",
        "und oder aber denn dass weil wenn als dann also der die das den dem des ein eine einen einem einer mit von zu ",
        "im in am an auf für aus bei nach noch auch nicht ist sind war waren wie was wo ob es ich du er wir ihr mich mir ",
        "dich dir uns euch"
    )
    .split(' ')
    .collect()
});
/// Words that a sentence hardly ever ends on: after one, more is coming ("I think we should", "I was thinking about",
/// "and", "ich wollte"). Conversation mode waits longer after one (src/voice/listen/, endAfter).
static GOES_ON: LazyLock<HashSet<&str>> = LazyLock::new(|| {
    concat!(
        "and or but so because then the a an to of with that if when uh um erm like ",
        "about for from in on at into my your our his her their should would could must might wanted ",
        "und oder aber also weil dann der die das den dem ein eine einen mit dass wenn äh ähm ",
        "über für von zu im am an auf in mein meine meinen dein deine unser sollte sollten würde würden könnte möchte ",
        "wollte muss"
    )
    .split(' ')
    .collect()
});

/// The end of a sentence.
fn ends(w: &str) -> bool {
    re!(r#"[.!?…]["')\]]*$"#).is_match(w)
}
/// w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "")
fn bare(w: &str) -> String {
    w.to_lowercase().chars().filter(|&c| c == '\'' || crate::shared::voice_names::letter_or_number(c)).collect()
}
/// The word with its first letter small.
fn small_first(w: &str) -> String {
    let mut c = w.chars();
    c.next().map_or(String::new(), |f| f.to_lowercase().chain(c).collect())
}

/// `a` and then `b`, said in one go. `forced`: the cut between them fell where no pause was, so the word it went
/// through may be in both: written once.
pub fn join_text(a: &str, b: &str, forced: bool) -> String {
    let (a, b) = (js::trim(a), js::trim(b));
    if a.is_empty() || b.is_empty() {
        return if a.is_empty() { b } else { a }.into();
    }
    let (mut aw, mut bw) = (words(a), words(b));
    let end = bare(&aw[aw.len() - 1]);
    if forced && !end.is_empty() && end == bare(&bw[0]) {
        aw.pop();
    }
    let Some(last) = aw.last().cloned() else { return b.into() };
    // A piece that ended without its sentence ending: the next one goes on in small letters, and the full stop the
    // model put at the cut (it hears every piece as a sentence) goes when the next piece plainly goes on.
    let first = bw[0].clone();
    let first_bare = bare(&first);
    let goes_on = SMALL.contains(first_bare.as_str())
        && rx!(r"^\p{Lu}\p{Ll}*['’]?\p{Ll}*[,]?$", "u").find(first.trim_end_matches(['.', '!', '?', '…'])).is_some()
        && first_bare != "i";
    if goes_on && (!ends(&last) || (forced && last.ends_with('.') && !last.ends_with(".."))) {
        if forced {
            let n = aw.len() - 1;
            aw[n] = last.strip_suffix('.').unwrap_or(&last).into();
        }
        bw[0] = small_first(&first);
    }
    format!("{} {}", aw.join(" "), bw.join(" "))
}

/// Words that a sentence hardly ever ends on: after one, more is coming.
pub fn goes_on(word: &str) -> bool {
    GOES_ON.contains(word)
}

/// What conversation mode heard in two goes because the person paused, sent as one message (Talk.tsx): `a` said first.
/// The model wrote each as a sentence of its own; where `a` plainly didn't end ("I think we should."), the full stop it
/// put there goes and `b` goes on in small letters ("I think we should move the release"), never for German, whose
/// nouns keep their capitals (there only the small words: "und", "die"), and never "I".
pub fn join_said(a: &str, b: &str) -> String {
    let (a, b) = (js::trim(a), js::trim(b));
    if a.is_empty() || b.is_empty() {
        return if a.is_empty() { b } else { a }.into();
    }
    let (mut aw, mut bw) = (words(a), words(b));
    let (last, first) = (aw[aw.len() - 1].clone(), bw[0].clone());
    let letter_on = last.trim_start_matches(|c: char| !re!(r"^\p{L}$").is_match(c.encode_utf8(&mut [0; 4])));
    let open =
        GOES_ON.contains(bare(&last).as_str()) && re!(r"^[^.!?…]*\.?$").is_match(letter_on) && !last.ends_with("..");
    let plain_word = rx!(r"^\p{Lu}\p{Ll}+['’]?\p{Ll}*[,]?$", "u").find(&first).is_some()
        && bare(&first) != "i"
        && !re!(r"^[iI]['’]").is_match(&first);
    let small = SMALL.contains(bare(&first).as_str()) && plain_word;
    // Looks German: a word only German has, or its letters.
    let german = rx!(
        r"\b(ich|und|nicht|ist|sind|der|die|das|den|dem|ein|eine|mit|von|für|auf|wie|was|wir|bitte|möchte|wollte|kannst)\b|[äöüß]",
        "iu"
    );
    if plain_word && (open || (small && !ends(&last))) && (small || german.find(&format!("{a} {b}")).is_none()) {
        let n = aw.len() - 1;
        aw[n] = last.strip_suffix('.').unwrap_or(&last).into();
        bw[0] = small_first(&first);
    }
    format!("{} {}", aw.join(" "), bw.join(" "))
}

#[cfg(test)]
#[path = "voicetext_tests.rs"]
mod tests;
