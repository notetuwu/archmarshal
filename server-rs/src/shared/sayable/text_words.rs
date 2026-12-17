// Words for abbreviations, weekdays, file names and fractions.
use super::lang::Lang;

/// Abbreviations: the pattern, English, German.
pub const ABBR: [(&str, &str, &str); 22] = [
    (r"e\.\s?g\.", "for example", "zum Beispiel"),
    (r"i\.\s?e\.", "that is", "das heißt"),
    (r"etc\.", "et cetera", "et cetera"),
    (r"vs\.?(?=\s)", "versus", "versus"),
    (r"z\.\s?B\.", "for example", "zum Beispiel"),
    (r"d\.\s?h\.", "that is", "das heißt"),
    (r"u\.\s?a\.", "among others", "unter anderem"),
    (r"z\.\s?T\.", "partly", "zum Teil"),
    (r"usw\.", "and so on", "und so weiter"),
    (r"bzw\.", "or", "beziehungsweise"),
    (r"ca\.", "about", "circa"),
    (r"inkl\.", "including", "inklusive"),
    (r"incl\.", "including", "including"),
    (r"approx\.", "approximately", "ungefähr"),
    (r"evtl\.", "possibly", "eventuell"),
    (r"ggf\.", "if need be", "gegebenenfalls"),
    (r"vgl\.", "compare", "vergleiche"),
    (r"bzgl\.", "regarding", "bezüglich"),
    (r"Nr\.(?=\s?\d)", "number", "Nummer"),
    (r"No\.(?=\s?\d)", "number", "Nummer"),
    (r"Tel\.(?=\s?[:+\d])", "phone", "Telefon"),
    (r"Tsd\.", "thousand", "tausend"),
];
/// An abbreviation that can end a sentence too.
pub fn ends_sentence(s: &str) -> bool {
    s.ends_with("etc.") || s.ends_with("usw.")
}
pub fn weekday(w: &str) -> Option<[&'static str; 2]> {
    Some(match w {
        "Mo" | "Mon" => ["Monday", "Montag"],
        "Di" | "Tue" => ["Tuesday", "Dienstag"],
        "Mi" | "Wed" => ["Wednesday", "Mittwoch"],
        "Do" | "Thu" => ["Thursday", "Donnerstag"],
        "Fr" | "Fri" => ["Friday", "Freitag"],
        "Sa" | "Sat" => ["Saturday", "Samstag"],
        "So" | "Sun" => ["Sunday", "Sonntag"],
        _ => return None,
    })
}

/// File extensions said as a word; every other known one is spelled.
const EXT_WORD: [&str; 21] = [
    "zip", "lock", "log", "yaml", "toml", "env", "go", "rar", "tar", "wav", "ini", "gif", "jar", "vue", "svelte", "swift",
    "dart", "lua", "java", "png", "sass",
];
pub const EXT: &str = "tsx?|jsx?|mjs|cjs|json|md|mdx|txt|py|rs|go|java|kt|swift|c|cpp|h|hpp|cs|css|scss|sass|less|html?|xml|ya?ml|toml|ini|env|sh|ps1|bat|cmd|exe|dll|so|zip|tar|gz|rar|7z|pdf|png|jpe?g|gif|svg|webp|ico|mp3|mp4|wav|ogg|csv|tsv|xlsx?|docx?|pptx?|log|lock|sql|db|sqlite|onnx|wasm|vue|svelte|rb|php|lua|dart|jar|bin|iso|dmg|apk|ipa";
pub fn folder(p: &str) -> Option<&'static str> {
    Some(match p {
        "src" => "source",
        "tmp" => "temp",
        "lib" => "lib",
        "docs" => "docs",
        "node_modules" => "node modules",
        "pkg" => "package",
        "cfg" => "config",
        _ => return None,
    })
}
/// s.replace(/[_-]+/g, " ")
pub fn spaced(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut run = false;
    for c in s.chars() {
        if c == '_' || c == '-' {
            if !run {
                out.push(' ');
            }
            run = true;
        } else {
            out.push(c);
            run = false;
        }
    }
    out
}
/// A known file extension, alone.
fn ext_only(p: &str) -> bool {
    static R: std::sync::LazyLock<regress::Regex> =
        std::sync::LazyLock::new(|| regress::Regex::with_flags(&format!("^(?:{EXT})$"), "i").expect("EXT"));
    R.find(p).is_some()
}
pub fn file_words(name: &str, lang: Lang) -> String {
    let dot = if lang.is_de() { "Punkt" } else { "dot" };
    let all: Vec<&str> = name.split('.').collect();
    let words: Vec<String> = all
        .iter()
        .enumerate()
        .map(|(i, p)| {
            if i == 0 {
                return spaced(p);
            }
            let spell = i == all.len() - 1 && ext_only(p) && !EXT_WORD.contains(&p.to_lowercase().as_str());
            let w = if spell {
                p.to_uppercase().chars().map(String::from).collect::<Vec<_>>().join(" ")
            } else {
                spaced(p)
            };
            format!("{dot} {w}")
        })
        .collect();
    crate::base::js::trim(&words.join(" ")).to_string()
}

/// [alone in English, after a whole number in English, alone in German, after a whole number in German]
pub fn fraction(f: &str) -> [&'static str; 4] {
    match f {
        "½" => ["one half", "and a half", "ein halb", "einhalb"],
        "¼" => ["one quarter", "and a quarter", "ein Viertel", "einviertel"],
        "¾" => ["three quarters", "and three quarters", "drei Viertel", "dreiviertel"],
        "⅓" => ["one third", "and a third", "ein Drittel", "eindrittel"],
        "⅔" => ["two thirds", "and two thirds", "zwei Drittel", "zweidrittel"],
        "⅛" => ["one eighth", "and an eighth", "ein Achtel", "einachtel"],
        "⅕" => ["one fifth", "and a fifth", "ein Fünftel", "einfünftel"],
        _ => ["one tenth", "and a tenth", "ein Zehntel", "einzehntel"],
    }
}
pub fn slash_fraction(k: &str) -> Option<[&'static str; 2]> {
    Some(match k {
        "1/2" => ["one half", "ein halb"],
        "1/3" => ["one third", "ein Drittel"],
        "2/3" => ["two thirds", "zwei Drittel"],
        "1/4" => ["one quarter", "ein Viertel"],
        "3/4" => ["three quarters", "drei Viertel"],
        "1/8" => ["one eighth", "ein Achtel"],
        _ => return None,
    })
}
