// Regular expressions as JavaScript writes them.
//   re!(r"…")        the `regex` crate (fast, no look-around or back-references), the pattern read as JavaScript reads it
//                    without the u flag: \d \w \b are ASCII, "." stops at \r too, "[" inside a class is itself. Flags go
//                    in front: re!(r"(?i)…"), (?m), (?s).
//   rx!(r"…", "iu")  the `regress` crate, JavaScript's own engine, for look-around and back-references (slower).
use regex::{Regex, RegexBuilder};

#[macro_export]
macro_rules! re {
    ($p:expr) => {{
        static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| $crate::base::re::build($p));
        &*R
    }};
}
#[macro_export]
macro_rules! rx {
    ($p:expr) => {
        $crate::rx!($p, "")
    };
    ($p:expr, $f:expr) => {{
        static R: std::sync::LazyLock<regress::Regex> =
            std::sync::LazyLock::new(|| regress::Regex::with_flags($p, $f).expect($p));
        &*R
    }};
}

/// For a pattern known when the program is built (a wrong one is a mistake in the program).
pub fn build(pattern: &str) -> Regex {
    try_build(pattern).unwrap_or_else(|e| panic!("{pattern}: {e}"))
}
/// For a pattern made at run time.
pub fn try_build(pattern: &str) -> Result<Regex, regex::Error> {
    // (Each keeps a table of what it has seen: a small one is enough here, and there are hundreds of them.)
    RegexBuilder::new(&translate(pattern)).dfa_size_limit(128 << 10).build()
}
/// Text to be matched as it is, inside a pattern.
pub fn escape(text: &str) -> String {
    regex::escape(text)
}

fn translate(p: &str) -> String {
    let dot_all = p.strip_prefix("(?").and_then(|r| r.split([')', ':']).next()).is_some_and(|f| f.contains('s'));
    let c: Vec<char> = p.chars().collect();
    let mut out = String::with_capacity(p.len() + 16);
    let (mut i, mut class) = (0, false);
    while i < c.len() {
        match c[i] {
            '\\' if i + 1 < c.len() => {
                match (c[i + 1], class) {
                    ('d', _) => out.push_str("[0-9]"),
                    ('D', _) => out.push_str("[^0-9]"),
                    ('w', _) => out.push_str("[0-9A-Za-z_]"),
                    ('W', _) => out.push_str("[^0-9A-Za-z_]"),
                    ('s', _) => out.push_str(r"[\s\u{FEFF}]"),
                    ('S', _) => out.push_str(r"[^\s\u{FEFF}]"),
                    ('b', false) => out.push_str(r"(?-u:\b)"),
                    ('b', true) => out.push_str(r"\x08"),
                    ('/' | '"' | '\'' | '`' | '<' | '>' | '@' | ',' | ':' | ';' | '=' | '!' | '%', _) => {
                        out.push(c[i + 1]);
                    }
                    (x, _) => {
                        out.push('\\');
                        out.push(x);
                    }
                }
                i += 2;
                continue;
            }
            '[' if class => out.push_str(r"\["),
            '[' => {
                class = true;
                out.push('[');
                if c.get(i + 1) == Some(&'^') {
                    out.push('^');
                    i += 1;
                }
            }
            ']' if class => {
                class = false;
                out.push(']');
            }
            '&' | '~' if class => {
                out.push('\\');
                out.push(c[i]);
            }
            '-' if class && c.get(i + 1) == Some(&'-') => out.push_str(r"\-"),
            '.' if !class && !dot_all => out.push_str(r"[^\n\r\u{2028}\u{2029}]"),
            x => out.push(x),
        }
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_patterns_as_javascript_does() {
        assert!(!re!(r"^\d$").is_match("٣"));
        assert!(re!(r"^[\w-]{3}$").is_match("a-_"));
        assert!(re!(r"[[a]").is_match("["));
        assert_eq!(re!(r"a.*").find("ab\r\nc").unwrap().as_str(), "ab");
        assert!(re!(r"(?s)a.c").is_match("a\nc"));
        assert!(re!(r#"^[^\s"'&~]+\/$"#).is_match("ab/"));
        assert!(re!(r"\bé").is_match("aé"));
        assert!(rx!(r"(?<=a)b(?!c)").find("abd").is_some());
    }
}
