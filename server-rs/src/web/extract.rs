// A page's HTML as plain text: its title, date and the article (or main part), with headings and list items kept and
// menus and link lists dropped.
use crate::base::js;
use regex::{Captures, Regex};

pub struct Extracted {
    pub title: String,
    pub date: Option<String>,
    pub text: String,
}

fn named(e: &str) -> Option<&'static str> {
    Some(match e {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        "nbsp" => "\u{a0}",
        "ndash" => "–",
        "mdash" => "—",
        "hellip" => "…",
        "lsquo" => "‘",
        "rsquo" => "’",
        "ldquo" => "“",
        "rdquo" => "”",
        "laquo" => "«",
        "raquo" => "»",
        "bdquo" => "„",
        "euro" => "€",
        "pound" => "£",
        "copy" => "©",
        "reg" => "®",
        "deg" => "°",
        "middot" => "·",
        "bull" => "•",
        "auml" => "ä",
        "ouml" => "ö",
        "uuml" => "ü",
        "Auml" => "Ä",
        "Ouml" => "Ö",
        "Uuml" => "Ü",
        "szlig" => "ß",
        "eacute" => "é",
        "egrave" => "è",
        "agrave" => "à",
        "ccedil" => "ç",
        "ntilde" => "ñ",
        _ => return None,
    })
}
fn point(n: Option<u32>) -> String {
    n.filter(|n| *n > 0).and_then(char::from_u32).map(String::from).unwrap_or_default()
}
fn decode(s: &str) -> String {
    re!(r"(?i)&(#x[0-9a-f]+|#\d+|[a-z]+);")
        .replace_all(s, |c: &Captures| {
            let e = &c[1];
            if let Some(n) = e.strip_prefix('#') {
                let hex = n.strip_prefix('x').or_else(|| n.strip_prefix('X'));
                point(match hex {
                    Some(h) => u32::from_str_radix(h, 16).ok(),
                    None => n.parse().ok(),
                })
            } else {
                named(e).map_or_else(|| c[0].to_string(), str::to_string)
            }
        })
        .into_owned()
}

fn meta(html: &str, name: &str) -> String {
    let r: &Regex = match name {
        "og:title" => re!(r#"(?i)<meta[^>]+(?:property|name|itemprop)=["']og:title["'][^>]*>"#),
        "article:published_time" => {
            re!(r#"(?i)<meta[^>]+(?:property|name|itemprop)=["']article:published_time["'][^>]*>"#)
        }
        "datePublished" => re!(r#"(?i)<meta[^>]+(?:property|name|itemprop)=["']datePublished["'][^>]*>"#),
        _ => re!(r#"(?i)<meta[^>]+(?:property|name|itemprop)=["']date["'][^>]*>"#),
    };
    let tag = r.find(html).map_or("", |m| m.as_str());
    let content = re!(r#"(?i)content=["']([^"']*)["']"#).captures(tag).map_or("", |c| c.get(1).unwrap().as_str());
    js::trim(&decode(content)).to_string()
}

/// Takes out every element of these kinds with what's in it (`<(script|…)\b[\s\S]*?<\/\1>`, gi).
fn drop_elements(body: &str) -> String {
    let lower = body.to_ascii_lowercase();
    let open =
        re!(r"<(script|style|noscript|svg|template|iframe|nav|footer|aside|form|select|button|figcaption)\b");
    let (mut out, mut from, mut at) = (String::with_capacity(body.len()), 0, 0);
    while let Some(c) = open.captures_at(&lower, at) {
        let m = c.get(0).unwrap();
        let close = format!("</{}>", &c[1]);
        match lower[m.end()..].find(&close) {
            Some(i) => {
                let end = m.end() + i + close.len();
                out.push_str(&body[from..m.start()]);
                out.push(' ');
                from = end;
                at = end;
            }
            None => at = m.start() + 1,
        }
    }
    out.push_str(&body[from..]);
    out
}

/// What a page says, without what's around it: the article (or main part) when it's marked, as plain text with
/// headings and list items still recognizable.
pub fn extract(html: &str) -> Extracted {
    let mut title = meta(html, "og:title");
    if title.is_empty() {
        let t = re!(r"(?i)<title[^>]*>([\s\S]*?)</title>").captures(html);
        title = decode(t.as_ref().map_or("", |c| c.get(1).unwrap().as_str()));
    }
    let title = js::cut(&js::one_line(&title), 200).to_string();
    let mut when = meta(html, "article:published_time");
    for name in ["datePublished", "date"] {
        if when.is_empty() {
            when = meta(html, name);
        }
    }
    if when.is_empty() {
        let t = re!(r#"(?i)<time[^>]+datetime=["'](\d{4}-\d{2}-\d{2})"#).captures(html);
        when = t.map_or(String::new(), |c| c[1].to_string());
    }
    let body = re!(r"(?i)^[\s\S]*?<body\b[^>]*>").replace(html, "");
    let body = re!(r"<!--[\s\S]*?-->").replace_all(&body, " ");
    let mut body = drop_elements(&body);
    let mut marked = false;
    for tag in ["article", "main"] {
        let open = if tag == "article" { re!(r"(?i)<article\b") } else { re!(r"(?i)<main\b") };
        let Some(from) = open.find(&body).map(|m| m.start()) else { continue };
        // (A long page may have been cut before the part ends: then to where it was cut.)
        let to = body.to_ascii_lowercase().rfind(&format!("</{tag}>"));
        let to = to.filter(|&t| t >= from).unwrap_or(body.len());
        // (Only when it holds a good part of the page: some sites mark a teaser as the article.)
        if js::len(&body[from..to]) > 1500 {
            body = body[from..to].to_string();
            marked = true;
            break;
        }
    }
    if !marked {
        body = re!(r"(?i)<header\b[\s\S]*?</header>").replace_all(&body, " ").into_owned();
    }
    // (A tag ends at the first ">" that isn't inside one of its quoted values: some pages keep data with ">" in them.)
    let tagged = re!(r#"(?i)</?[a-z][\w:-]*(?:[^>"']|"[^"]*"|'[^']*')*>"#).replace_all(&body, |c: &Captures| {
        let tag = &c[0];
        let close = tag.as_bytes().get(1) == Some(&b'/');
        let name = re!(r"(?i)^</?([a-z][\w:-]*)").captures(tag).map_or(String::new(), |n| n[1].to_lowercase());
        if re!(r"^h[1-6]$").is_match(&name) {
            return if close { "\n" } else { "\n\n## " };
        }
        if name == "li" {
            return if close { "" } else { "\n- " };
        }
        if name == "br" || (close && re!(r"^(p|div|tr|section|article|blockquote|ul|ol|table)$").is_match(&name)) {
            "\n"
        } else {
            " "
        }
    });
    let plain = re!(r"<[^>]+>").replace_all(&tagged, " ");
    let decoded = decode(&plain);
    let spaced = re!(r"[ \t\r\x0c\x0b]+").replace_all(&decoded, " ");
    let joined = re!(r" ?\n ?").replace_all(&spaced, "\n");
    let lines: Vec<&str> = joined.split('\n').collect();
    // Menus, language pickers and link lists come out as long runs of list items of a word or two: dropped. (Items
    // with a number in them are kept: they may be the data.)
    let link = |l: &str| l == "-" || (l.starts_with("- ") && js::len(l) < 34 && !l.bytes().any(|b| b.is_ascii_digit()));
    let mut kept: Vec<&str> = Vec::with_capacity(lines.len());
    let mut i = 0;
    while i < lines.len() {
        let (mut j, mut items) = (i, 0);
        while j < lines.len() && (lines[j].is_empty() || link(lines[j])) {
            if !lines[j].is_empty() {
                items += 1;
            }
            j += 1;
        }
        if items >= 6 {
            i = j;
            kept.push("");
            continue;
        }
        kept.push(lines[i]);
        i += 1;
    }
    let text = re!(r"\n{3,}").replace_all(&kept.join("\n"), "\n\n").into_owned();
    let date = re!(r"^\d{4}-\d{2}-\d{2}").is_match(&when).then(|| js::cut(&when, 10).to_string());
    Extracted { title, date, text: js::trim(&text).to_string() }
}
