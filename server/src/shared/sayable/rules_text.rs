// The rules for abbreviations, weekday ranges and paths (the first ones tried).
use super::context::{Rule, rule};
use super::text_words::{ABBR, EXT, ends_sentence, file_words, folder, spaced, weekday};
use std::sync::LazyLock;

/// A known file extension at a name's end.
fn file_ext(name: &str) -> bool {
    static R: LazyLock<regress::Regex> =
        LazyLock::new(|| regress::Regex::with_flags(&format!(r"\.(?:{EXT})$"), "i").expect("FILE_EXT"));
    R.find(name).is_some()
}

pub fn text_rules() -> Vec<Rule> {
    // Abbreviations: "e.g.", "z. B.", "usw.", "Nr." …
    let mut rules: Vec<Rule> = ABBR
        .iter()
        .map(|&(re, en, de)| {
            rule(&format!(r"(?<![\p{{L}}])(?:{re})(?![\p{{L}}])"), "u", move |m, c| {
                let w = if c.de() { de } else { en };
                // (The end of a sentence too: its stop stays.)
                let ends = ends_sentence(m.all()) && rx!(r"^\s*(?:$|[A-ZÄÖÜ])").find(m.after()).is_some();
                Some(if ends { format!("{w}.") } else { w.into() })
            })
        })
        .collect();
    // Weekday ranges: "Mo–So", "Mon-Fri".
    rules.push(rule(
        r"(?<![\p{L}])(Mo|Mon|Di|Tue|Mi|Wed|Do|Thu|Fr|Fri|Sa|Sat|So|Sun)\.?\s?[–—-]\s?(Mo|Mon|Di|Tue|Mi|Wed|Do|Thu|Fr|Fri|Sa|Sat|So|Sun)\.?(?![\p{L}])",
        "u",
        |m, c| {
            let k = usize::from(c.de());
            let (a, b) = (weekday(m.s(1))?, weekday(m.s(2))?);
            Some(format!("{} {} {}", a[k], if c.de() { "bis" } else { "to" }, b[k]))
        },
    ));
    // Paths and file names: "src/voice/speak/" → "speak dot T S in source voice".
    rules.push(rule(
        r"(?<![\p{L}\d.:/\\@-])(?:[A-Za-z]:[\/\\]|\.{1,2}[\/\\]|~[\/\\]|[\/\\])?(?:[\w.-]+[\/\\])+[\w-]*(?:\.[\w-]+)*(?![\w\/\\]|\.\w)",
        "u",
        |m, c| {
            let parts: Vec<&str> =
                m.all().split(['/', '\\']).filter(|p| !p.is_empty() && !matches!(*p, "." | ".." | "~")).collect();
            let last = parts.last().copied().unwrap_or("");
            let file = file_ext(last);
            if !file && parts.len() < 3 {
                return None;
            }
            if parts.iter().any(|p| p.bytes().all(|b| b.is_ascii_digit())) {
                return None;
            }
            let dirs = if file { &parts[..parts.len() - 1] } else { &parts[..] };
            let folders: Vec<String> = dirs
                .iter()
                .map(|p| folder(p).map_or_else(|| spaced(p.strip_suffix(':').unwrap_or(p)), String::from))
                .collect();
            if !file {
                return Some(folders.join(" "));
            }
            Some(format!("{} in {}", file_words(last, c.lang), folders.join(" ")))
        },
    ));
    rules.push(rule(
        &format!(r"(?<![\p{{L}}\d.\/\\@-])[\p{{L}}\w-]+(?:\.[\w-]+)*\.(?:{EXT})(?!\w|\.\w)"),
        "u",
        |m, c| Some(file_words(m.all(), c.lang)),
    ));
    rules
}
