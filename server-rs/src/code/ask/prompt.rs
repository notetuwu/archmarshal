// What the model is told: the code a question is about, the file around it, and the turns so far.
use super::common::*;
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole};

pub const SYSTEM: &str = "You answer quick questions about code, inline in the user's code editor, right under the code they asked about. Be brief and to the point: a few sentences or a short list. No preamble, don't repeat the question, no summary at the end. Use Markdown, and fenced code blocks with the language for code. When the user asks you to change, fix or rewrite the code they asked about, give the complete new version of exactly that code in one fenced block, with its indentation as in the file and nothing left out, so it can replace that code as it is; then at most two sentences on what changed. Don't rewrite the code when the question doesn't ask for a change.";

/// A text the page sent, with its line ends made plain, at most `max` long ("" when it isn't one).
pub fn str_of(v: &Value, max: usize) -> String {
    match v.as_str() {
        Some(s) => js::cut(&re!(r"\r\n?").replace_all(s, "\n"), max).to_string(),
        None => String::new(),
    }
}
/// A line number the page sent (1 when it isn't one).
pub fn num(v: &Value) -> i64 {
    let n = js::number(v);
    if n.is_finite() && n >= 1.0 { n.floor() as i64 } else { 1 }
}
/// A fence that the text in it can't end early.
fn fence(s: &str) -> String {
    let mut f = String::from("```");
    while s.contains(&f) {
        f.push('`');
    }
    f
}
fn block(lang: &str, s: &str) -> String {
    let f = fence(s);
    format!("{f}{lang}\n{s}\n{f}")
}
pub fn lines_of(from: i64, to: i64) -> String {
    if from == to { format!("line {from}") } else { format!("lines {from}–{to}") }
}

/// The code a question is about, as the page sent it.
pub struct About {
    pub path: String,
    pub root: Value,
    pub rel: Option<String>,
    pub language: String,
    pub from: i64,
    pub to: i64,
    /// "function", "line" or "selection".
    pub kind: &'static str,
    pub name: String,
    pub code: String,
}
pub fn about_of(b: &Value) -> Res<About> {
    let (Some(path), Some(_)) = (b["path"].as_str().filter(|p| !p.is_empty()), b["code"].as_str()) else {
        return Err(fail!(400; "A question needs the code it's about and its file's name."));
    };
    let from = num(&b["lines"]["from"]);
    let to = from.max(num(&b["lines"]["to"]));
    Ok(About {
        path: js::cut(path, 400).to_string(),
        root: if b["root"].is_string() { b["root"].clone() } else { Value::Null },
        rel: b["rel"].as_str().map(String::from),
        language: re!(r"[^\w+#.-]").replace_all(&str_of(&b["language"], 40), "").into_owned(),
        from,
        to,
        kind: match b["kind"].as_str() {
            Some("function") => "function",
            Some("line") => "line",
            _ => "selection",
        },
        name: re!(r"\s+").replace_all(&str_of(&b["name"], 80), " ").into_owned(),
        code: str_of(&b["code"], MAX_CODE),
    })
}
impl About {
    /// The file's name as it's shown: relative to its folder when the page said so.
    pub fn shown(&self) -> &str {
        self.rel.as_deref().filter(|r| !r.is_empty()).unwrap_or(&self.path)
    }
}

/// The first message: the file, the code the questions are about, the file around it, then the first question.
fn context_of(a: &About, b: &Value, question: &str) -> String {
    let lang = a.language.to_lowercase();
    let at = lines_of(a.from, a.to);
    let what = match a.kind {
        "function" => {
            format!("the function {}({at})", if a.name.is_empty() { String::new() } else { format!("{} ", a.name) })
        }
        "line" => at,
        _ => format!("the code I selected ({at})"),
    };
    let before = str_of(&b["before"], MAX_BEFORE * 2);
    let before = js::from(&before, -(MAX_BEFORE as isize));
    let after = str_of(&b["after"], MAX_AFTER * 2);
    let after = js::cut(&after, MAX_AFTER);
    let (before_from, after_from) = (num(&b["beforeFrom"]), num(&b["afterFrom"]));
    let language = if a.language.is_empty() { String::new() } else { format!(" ({})", a.language) };
    let mut parts =
        vec![format!("I'm looking at {}{language}. My question is about {what}:", a.shown()), block(&lang, &a.code)];
    if !js::trim(before).is_empty() {
        parts.push(format!(
            "For context, the file before it (lines {before_from}–{}):\n{}",
            a.from - 1,
            block(&lang, before)
        ));
    }
    if !js::trim(after).is_empty() {
        let last = after_from + after.split('\n').count() as i64 - 1;
        parts.push(format!("And after it (lines {after_from}–{last}):\n{}", block(&lang, after)));
    }
    parts.push(format!("My question: {question}"));
    parts.join("\n\n")
}

/// What the model is asked: the instructions, the turns so far (the code with the first), and the question now.
pub fn messages_of(a: &About, b: &Value) -> Res<Vec<ModelMessage>> {
    let question = js::trim(&str_of(&b["question"], MAX_Q)).to_string();
    if question.is_empty() {
        return Err(fail!(400; "Type a question first."));
    }
    let all = b["turns"].as_array().map_or(&[][..], |t| &t[..]);
    let turns: Vec<(String, String)> = all[all.len().saturating_sub(MAX_TURNS)..]
        .iter()
        .map(|t| (js::trim(&str_of(&t["q"], MAX_Q)).to_string(), js::trim(&str_of(&t["a"], MAX_A)).to_string()))
        .filter(|(q, a)| !q.is_empty() && !a.is_empty())
        .collect();
    let say = |role: ModelRole, content: String| ModelMessage { role, content, ..Default::default() };
    let mut out = vec![say(ModelRole::System, SYSTEM.into())];
    // (The code goes with the first question, as it is now: it may have changed since, by an answer put in.)
    for (i, (q, answer)) in turns.iter().enumerate() {
        out.push(say(ModelRole::User, if i == 0 { context_of(a, b, q) } else { q.clone() }));
        out.push(say(ModelRole::Assistant, answer.clone()));
    }
    let last = if turns.is_empty() { context_of(a, b, &question) } else { question };
    out.push(say(ModelRole::User, last));
    Ok(out)
}
