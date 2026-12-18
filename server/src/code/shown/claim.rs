// Whether what a model wants to confirm is about its change: a page that opens, or a heading that was there before,
// shows nothing. It must name something that's in the files it changed, and, when the change brought words a person
// would see or only styles, one of those.
use super::files::Sort;
use super::state::Changed;
use super::words::{kept_names, properties, seen_words};
use crate::base::*;

/// What the model says is on the page now (browser_confirm's arguments).
#[derive(Clone, Debug, Default)]
pub struct Claim {
    pub selector: String,
    pub text: String,
    pub style: Vec<(String, String)>,
    /// It's to be gone; `beside`: words that still stand where it was.
    pub gone: bool,
    pub beside: String,
}
impl Claim {
    pub fn read(a: &Value) -> Claim {
        let text = |k: &str| if js::truthy(&a[k]) { js::one_line(&js::text(&a[k])) } else { String::new() };
        // (A small model sometimes writes an object as a text.)
        let given = a["style"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok());
        let style = given.as_ref().unwrap_or(&a["style"]).as_object().into_iter().flatten();
        Claim {
            selector: text("selector"),
            text: text("text"),
            style: style.map(|(k, v)| (kebab(k), js::trim(&js::text(v)).to_string())).collect(),
            gone: a["gone"] == Value::Bool(true) || a["gone"] == "true",
            beside: text("beside"),
        }
    }
    pub fn to_json(&self) -> Value {
        let style: Map<String, Value> = self.style.iter().map(|(k, v)| (k.clone(), json!(v))).collect();
        json!({ "selector": self.selector, "text": self.text, "style": style, "gone": self.gone, "beside": self.beside })
    }
}
/// backgroundColor → background-color
fn kebab(k: &str) -> String {
    if k.starts_with("--") { k.into() } else { re!(r"([A-Z])").replace_all(k, "-$1").to_lowercase() }
}

/// The classes, ids and attribute values a selector names ("button" alone names none).
fn names_of(selector: &str) -> Vec<String> {
    re!(r#"[.#]([\w-]{2,})|=\s*["']?([^"'\]]{2,})"#)
        .captures_iter(selector)
        .map(|m| m.get(1).or(m.get(2)).map_or("", |x| x.as_str()).to_lowercase())
        .collect()
}
/// Whether most of a text's words stand in the files (all of a short one's).
fn mostly_in(text: &str, files: &str) -> bool {
    let text = text.to_lowercase();
    let words: Vec<&str> = re!(r"[a-zà-ÿ]{3,}").find_iter(&text).map(|m| m.as_str()).collect();
    let there = words.iter().filter(|w| has_word(files, w)).count();
    !words.is_empty() && there * 3 >= words.len() * 2
}
fn has_word(files: &str, word: &str) -> bool {
    files.match_indices(word).any(|(i, _)| {
        let letter = |c: Option<char>| c.is_some_and(char::is_alphabetic);
        !letter(files[..i].chars().next_back()) && !letter(files[i + word.len()..].chars().next())
    })
}
/// "background" and "background-color" are about the same.
fn akin(a: &str, b: &str) -> bool {
    a == b || a.starts_with(&format!("{b}-")) || b.starts_with(&format!("{a}-"))
}
fn lower(lines: &[String]) -> String {
    lines.join("\n").to_lowercase()
}

/// Why this claim doesn't show the change (None: it does, if the page agrees).
pub fn beside_the_point(c: &Claim, changed: &[Changed]) -> Option<String> {
    if c.selector.is_empty() && c.text.is_empty() {
        return Some("Say what to look for: a selector of the element your change is about, or the words on it (text), as your change made them.".into());
    }
    let files = changed.iter().map(|f| f.now.to_lowercase()).collect::<Vec<_>>().join("\n");
    let names = names_of(&c.selector);
    let about = |files: &str| names.iter().any(|n| files.contains(n.as_str())) || mostly_in(&c.text, files);
    let only_styles = changed.iter().all(|f| f.sort == Sort::Style);
    if c.gone {
        let was = changed.iter().map(|f| lower(&f.removed)).collect::<Vec<_>>().join("\n");
        if c.beside.is_empty() {
            return Some("To confirm that something is gone, also say what still stands on the page where it was (beside: some words there), so that it's clear this is the right place.".into());
        }
        if !about(&was) && !about(&files) {
            return Some("Nothing you took out has that name or those words. Name what your change removed.".into());
        }
        if !only_styles && !mostly_in(&c.beside, &files) && !files.contains(&c.beside.to_lowercase()) {
            return Some("What you give as beside isn't in the files you changed, so this may be another part of the app. Give words that stand next to where it was, from the file you changed.".into());
        }
        return None;
    }
    // Only styles changed: the style is what shows it, not that the element is there.
    let styles = || changed.iter().filter(|x| x.sort == Sort::Style);
    let mut props: Vec<String> = styles().flat_map(|x| properties(&x.added)).collect();
    if props.is_empty() {
        props = styles().flat_map(|x| properties(&x.removed)).collect();
    }
    let var = props.iter().any(|p| p.starts_with("--"));
    let styled = !c.style.is_empty() && (var || c.style.iter().any(|(k, _)| props.iter().any(|p| akin(k, p))));
    if only_styles && !styled && !props.is_empty() {
        return Some(format!(
            "You changed styles, so say which style the element must have now (style), with one you changed: {}. That the element is there was true before.",
            props.iter().take(8).cloned().collect::<Vec<_>>().join(", ")
        ));
    }
    if !styled && !about(&files) {
        return Some("Nothing in the files you changed has that name or those words, so it doesn't show your change: a page that opens isn't proof. Go to the place in the app where your change shows (click there), and confirm the element you changed, by its class, its id or its words.".into());
    }
    if c.style.is_empty() { was_there(c, &names, changed) } else { None }
}

/// The change brought words a person sees: the claim must have one of them, or a class it brought.
fn was_there(c: &Claim, names: &[String], changed: &[Changed]) -> Option<String> {
    let new = |of: fn(&[String], Sort) -> Vec<String>| {
        let before: Vec<String> = changed.iter().flat_map(|x| of(&x.removed, x.sort)).collect();
        let now = changed.iter().flat_map(|x| of(&x.added, x.sort));
        now.filter(|w| !before.contains(w)).collect::<Vec<_>>()
    };
    let words = new(seen_words);
    let text = c.text.to_lowercase();
    let hit = |w: &String| {
        let w = w.to_lowercase();
        !text.is_empty() && (text.contains(&w) || (js::len(&text) > 2 && w.contains(&text)))
    };
    let of_selector = |w: &String| names.contains(&w.to_lowercase());
    if words.is_empty() || words.iter().any(|w| hit(w) || of_selector(w)) || new(kept_names).iter().any(of_selector) {
        return None;
    }
    let some: Vec<String> = words.iter().take(6).map(|w| format!("“{}”", js::cut(w, 60))).collect();
    Some(format!("That was there before your change too. Confirm something your change brought: {}.", some.join(", ")))
}
