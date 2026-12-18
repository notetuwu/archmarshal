// The text of an office file's XML, read in one pass forward (never a pattern that can be made to take minutes):
// a document's paragraphs and a sheet's rows.
use super::text::{COLS, ROWS};
use crate::shared::drive::DocBlock;

fn entities(s: &str) -> String {
    let s = s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'");
    let s = re!(r"&#(\d{1,7});").replace_all(&s, |c: &regex::Captures| {
        let n: u32 = c[1].parse().unwrap_or(u32::MAX);
        if n <= 0x10ffff { char::from_u32(n).unwrap_or('\u{fffd}').to_string() } else { String::new() }
    });
    s.replace("&amp;", "&")
}
/// A tag's name where it starts (after "<"), "/" included for a closing one; at most 39 characters, as was looked at.
fn name_at(xml: &str, from: usize, gt: usize) -> &str {
    let m = re!(r"^/?[\w:.-]+").find(&xml[from..gt]).map_or("", |m| m.as_str());
    &m[..m.len().min(39)]
}

/// The text of a piece of XML, in one pass forward (as elems below, and for the same reason: a pattern that looks for
/// a tag's ">" from every "<" took over a minute on a crafted file of 790 bytes). `only`: just what's inside this
/// element (the runs of a paragraph); `gaps`: tags that stand for a space.
pub fn text(xml: &str, only: &str, gaps: &[&str]) -> String {
    let (mut out, mut i, mut inside) = (String::new(), 0, only.is_empty());
    while i < xml.len() {
        let lt = xml[i..].find('<').map(|x| x + i);
        if inside {
            out.push_str(&xml[i..lt.unwrap_or(xml.len())]);
        }
        let Some(lt) = lt else { break };
        let Some(gt) = xml[lt..].find('>').map(|x| x + lt) else { break };
        let name = name_at(xml, lt + 1, gt);
        if gaps.contains(&name) {
            out.push(' ');
        }
        if !only.is_empty() {
            inside = name == only && xml.as_bytes()[gt - 1] != b'/';
        }
        i = gt + 1;
    }
    entities(&out)
}
pub fn unxml(s: &str) -> String {
    text(s, "", &[])
}

pub struct Elem<'a> {
    pub attrs: &'a str,
    pub inner: &'a str,
    pub at: usize,
}
/// The elements `<tag …>…</tag>` (or `<tag …/>`) of a piece of XML, in order, at most `max`: their attributes, what's
/// inside, and where they start. One pass forward — never a lazy pattern over the whole text, which a crafted file
/// (opening tags with no closing one) could make take quadratic time. A nested element of the same name ends its
/// parent early: good enough for a preview.
pub fn elems<'a>(xml: &'a str, tag: &str, max: usize) -> Vec<Elem<'a>> {
    let (open, close) = (format!("<{tag}"), format!("</{tag}>"));
    let (mut out, mut i) = (vec![], 0);
    while out.len() < max {
        let Some(at) = xml[i..].find(&open).map(|x| x + i) else { break };
        let after = xml[at + open.len()..].chars().next();
        if !after.is_some_and(|c| c == '>' || c == '/' || c.is_whitespace()) {
            i = at + 1; // (a longer name: <w:pPr for w:p)
            continue;
        }
        let Some(gt) = xml[at..].find('>').map(|x| x + at) else { break };
        if xml.as_bytes()[gt - 1] == b'/' {
            let attrs = if gt > at + open.len() { &xml[at + open.len()..gt - 1] } else { "" };
            out.push(Elem { attrs, inner: "", at });
            i = gt + 1;
            continue;
        }
        let Some(end) = xml[gt..].find(&close).map(|x| x + gt) else { break };
        out.push(Elem { attrs: &xml[at + open.len()..gt], inner: &xml[gt + 1..end], at });
        i = end + close.len();
    }
    out
}

/// A docx's paragraphs (word/document.xml) or an odt's (content.xml), headings marked.
pub fn doc_blocks(xml: &str, odt: bool) -> Vec<DocBlock> {
    let mut found: Vec<(Elem, bool)> = if odt {
        let mut f: Vec<(Elem, bool)> = elems(xml, "text:p", 400).into_iter().map(|e| (e, false)).collect();
        f.extend(elems(xml, "text:h", 400).into_iter().map(|e| (e, true)));
        f.sort_by_key(|e| e.0.at);
        f
    } else {
        elems(xml, "w:p", 400).into_iter().map(|e| (e, false)).collect()
    };
    let mut out = vec![];
    for (m, h) in found.drain(..) {
        if out.len() >= 40 {
            break;
        }
        let words = if odt {
            text(m.inner, "", &["text:tab", "text:s", "text:line-break"])
        } else {
            text(m.inner, "w:t", &["w:tab"])
        };
        let words = crate::base::js::trim(&words).to_string();
        if words.is_empty() {
            continue;
        }
        let head = if odt { h } else { re!(r#"(?i)<w:pStyle w:val="(Heading|Title|berschrift)"#).is_match(m.inner) };
        out.push(DocBlock { text: words, head: head.then_some(true) });
    }
    out
}

/// An xlsx's first sheet as rows of cells (shared strings resolved), and whether there are more.
pub fn sheet_rows(xml: &str, strings: &[String]) -> (Vec<Vec<String>>, bool) {
    let (mut rows, mut more) = (vec![], false);
    for m in elems(xml, "row", ROWS * 4) {
        if rows.len() >= ROWS {
            more = true;
            break;
        }
        let mut row: Vec<String> = vec![];
        for e in elems(m.inner, "c", 200) {
            let r = re!(r#"\br="([A-Z]{1,3})\d+""#).captures(e.attrs).map_or(String::new(), |c| c[1].to_string());
            let col =
                if r.is_empty() { row.len() as i64 } else { r.bytes().fold(0i64, |n, ch| n * 26 + ch as i64 - 64) - 1 };
            if col >= COLS as i64 {
                continue;
            }
            let kind = re!(r#"\bt="(\w+)""#).captures(e.attrs).map(|c| c[1].to_string());
            let v = elems(e.inner, "v", 1).first().map(|x| x.inner);
            let val = match kind.as_deref() {
                Some("s") if v.is_none() => String::new(),
                Some("s") => {
                    let n = crate::base::js::number(&serde_json::Value::String(v.unwrap_or("").into()));
                    if n >= 0.0 && n.fract() == 0.0 {
                        strings.get(n as usize).cloned().unwrap_or_default()
                    } else {
                        String::new()
                    }
                }
                Some("inlineStr") => unxml(elems(e.inner, "is", 1).first().map_or("", |x| x.inner)),
                _ => unxml(v.unwrap_or("")),
            };
            let col = col.max(0) as usize;
            while row.len() < col {
                row.push(String::new());
            }
            if row.len() == col {
                row.push(val);
            } else {
                row[col] = val;
            }
        }
        if row.iter().any(|x| !x.is_empty()) {
            rows.push(row);
        }
    }
    (rows, more)
}
