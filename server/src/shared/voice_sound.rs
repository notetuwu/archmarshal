// What a word sounds like and how far two are apart, for voice_names.rs; and JavaScript's \s and \p{L}\p{N} for
// the voice texts.
use unicode_normalization::UnicodeNormalization;

/// What JavaScript's \s is.
pub(crate) fn is_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}'
}
/// s.split(/\s+/) of a trimmed, non-empty text.
pub(crate) fn words(s: &str) -> Vec<String> {
    s.split(is_space).filter(|w| !w.is_empty()).map(String::from).collect()
}
/// A letter or a number (\p{L}, \p{N}).
pub(crate) fn letter_or_number(c: char) -> bool {
    let mut b = [0; 4];
    re!(r"^[\p{L}\p{N}]$").is_match(c.encode_utf8(&mut b))
}

pub(super) fn letters_of(s: &str) -> String {
    let t: String = s.nfd().filter(|c| !('\u{300}'..='\u{36F}').contains(c)).collect();
    t.to_lowercase().replace('ß', "ss").chars().filter(|c| c.is_ascii_lowercase()).collect()
}
/// What a word sounds like, roughly: its first letter and the consonants after it, with the usual confusions as one.
pub fn sound_of(s: &str) -> String {
    let mut t = letters_of(s);
    for (a, b) in [("sch", "s"), ("sh", "s"), ("ch", "k"), ("ck", "k"), ("qu", "kw"), ("ph", "f"), ("th", "t")] {
        t = t.replace(a, b);
    }
    let t = t.chars().map(|c| match c {
        'c' | 'q' | 'g' => 'k',
        'z' | 'x' => 's',
        'v' => 'f',
        'd' => 't',
        'b' => 'p',
        'y' => 'i',
        c => c,
    });
    // (An h after the first letter goes, then the vowels after it, then doubled letters.)
    let mut out = String::new();
    for (i, c) in t.enumerate().filter(|&(i, c)| i == 0 || c != 'h').map(|(_, c)| c).enumerate() {
        if (i > 0 && "aeiou".contains(c)) || out.ends_with(c) {
            continue;
        }
        out.push(c);
    }
    out
}
pub(super) fn distance(a: &str, b: &str) -> usize {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut d: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut prev = d[0];
        d[0] = i;
        for j in 1..=b.len() {
            let keep = d[j];
            d[j] = (d[j] + 1).min(d[j - 1] + 1).min(prev + usize::from(a[i - 1] != b[j - 1]));
            prev = keep;
        }
    }
    d[b.len()]
}
