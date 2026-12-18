// For a model's review: the diff numbered as the new version is, and the findings read back from its answer.
use super::types::ReviewFinding;
use crate::base::*;

pub struct Part {
    pub file: String,
    pub text: String,
}
/// A unified diff with every line numbered as it is in the new version (removed lines unnumbered), per file.
pub fn numbered(diff: &str) -> Vec<Part> {
    let mut out = vec![];
    let mut cur: Option<(String, Vec<String>)> = None;
    let mut n: i64 = 0;
    for raw in diff.split('\n') {
        let l = raw.strip_suffix('\r').unwrap_or(raw);
        if l.starts_with("diff --git ") {
            if let Some((file, lines)) = cur.take() {
                out.push(Part { file, text: lines.join("\n") });
            }
            cur = Some((String::new(), vec![]));
            continue;
        }
        let Some((file, lines)) = cur.as_mut() else { continue };
        if let Some(p) = l.strip_prefix("+++ ") {
            let p = p.strip_suffix('\t').unwrap_or(p);
            if p != "/dev/null" {
                *file = p.strip_prefix("b/").unwrap_or(p).to_string();
            }
            lines.insert(0, format!("File: {file}"));
            continue;
        }
        if let Some(p) = l.strip_prefix("--- ") {
            let p = p.strip_suffix('\t').unwrap_or(p);
            if p == "/dev/null" {
                lines.push("(a new file)".into());
            } else if file.is_empty() {
                *file = p.strip_prefix("a/").unwrap_or(p).to_string();
            }
            continue;
        }
        if re!(r"^(index |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to)")
            .is_match(l)
        {
            if l.starts_with("deleted file") {
                lines.push("(the file is deleted)".into());
            }
            continue;
        }
        if l.starts_with("Binary files") {
            lines.push("(a binary file: not shown)".into());
            continue;
        }
        if let Some(h) = re!(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$").captures(l) {
            n = h[1].parse().unwrap_or(0);
            let rest = js::trim(&h[2]);
            lines.push(if h[2].is_empty() { "@@".into() } else { format!("@@ {rest}") });
            continue;
        }
        if let Some(t) = l.strip_prefix('+') {
            lines.push(format!("{n:>5} +{t}"));
            n += 1;
        } else if let Some(t) = l.strip_prefix('-') {
            lines.push(format!("      -{t}"));
        } else if let Some(t) = l.strip_prefix(' ') {
            lines.push(format!("{n:>5}  {t}"));
            n += 1;
        }
    }
    if let Some((file, lines)) = cur.take() {
        out.push(Part { file, text: lines.join("\n") });
    }
    // (A file whose head named no "+++" line, deleted or binary, takes its name from the "diff --git" line's.)
    out.retain(|f| !f.file.is_empty());
    out
}

fn severity(s: &str) -> &'static str {
    match s {
        "high" | "critical" | "blocker" | "error" | "major" | "bug" => "high",
        "medium" | "moderate" | "warning" => "medium",
        "low" | "minor" | "info" | "nit" | "suggestion" | "note" => "low",
        _ => "medium",
    }
}
/// The first of these keys that isn't null or missing (`a ?? b ?? c`).
fn first<'a>(f: &'a Value, keys: &[&str]) -> &'a Value {
    keys.iter().map(|k| &f[*k]).find(|v| !v.is_null()).unwrap_or(&Value::Null)
}
/// The findings in a model's answer, when it gave the JSON asked for (in a fence, or with words around it, it's still
/// found); None when there's none to read.
pub fn findings_of(answer: &str) -> Option<Vec<ReviewFinding>> {
    let t = rx!(r"<think>[\s\S]*?<\/think>", "gi").replace_all(answer, "");
    let t = js::trim(&t);
    let unfenced = re!(r"\n?```\s*$").replace(&re!(r"^```[\w-]*\s*\n?").replace(t, ""), "").into_owned();
    let mut tries = vec![t.to_string(), unfenced];
    for (a, z) in [('{', '}'), ('[', ']')] {
        if let (Some(i), Some(j)) = (t.find(a), t.rfind(z))
            && j > i
        {
            tries.push(t[i..=j].to_string());
        }
    }
    for s in tries {
        let Ok(v) = serde_json::from_str::<Value>(&s) else { continue };
        let list = match &v {
            Value::Array(a) => a,
            _ => match (&v["findings"], &v["issues"]) {
                (Value::Array(a), _) | (_, Value::Array(a)) => a,
                _ => continue,
            },
        };
        let mut out = vec![];
        for f in list.iter().take(50) {
            if !f.is_object() {
                continue;
            }
            let issue = js::trim(&js::text(first(f, &["issue", "message", "problem", "description"]))).to_string();
            if issue.is_empty() {
                continue;
            }
            let line = js::number(first(f, &["line", "lineNumber"])).floor();
            let file = js::text(first(f, &["file", "path"]));
            let file = js::trim(&file);
            let file = re!(r"^[ab]/").replace(file, "");
            let file = file.strip_prefix("./").unwrap_or(&file).to_string();
            out.push(ReviewFinding {
                file,
                line: if line.is_finite() && line > 0.0 { line as i64 } else { 0 },
                severity: severity(js::trim(&js::text(&f["severity"]).to_lowercase())),
                issue: js::cut(&issue, 800).to_string(),
            });
        }
        let rank = |s: &str| ["high", "medium", "low"].iter().position(|x| *x == s).unwrap_or(1);
        out.sort_by_key(|f| rank(f.severity));
        return Some(out);
    }
    None
}
