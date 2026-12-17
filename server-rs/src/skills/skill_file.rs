// A SKILL.md: its front matter read (name, description, license) and its text; and what's wrong with one a chat wrote,
// by the rules of Anthropic's skill-creator.
use super::SkillFile;
use crate::base::*;
use std::collections::HashMap;

/// The name and description on top of a SKILL.md (its YAML front matter: plain, quoted, or a folded block), and the
/// text under them.
pub fn read_skill_file(text: &str) -> Res<SkillFile> {
    let t = text.strip_prefix('\u{FEFF}').unwrap_or(text);
    let m = re!(r"(?s)^---\r?\n(.*?)\r?\n---\r?\n?(.*)$").captures(t);
    let mut fields: HashMap<String, String> = HashMap::new();
    if let Some(m) = &m {
        let lines: Vec<&str> = re!(r"\r?\n").split(m.get(1).map_or("", |g| g.as_str())).collect();
        let mut i = 0;
        while i < lines.len() {
            let Some(kv) = re!(r"^([A-Za-z][\w-]*):\s*(.*)$").captures(lines[i]) else {
                i += 1;
                continue;
            };
            let mut value = js::trim(&kv[2]).to_string();
            // A block (`>` or `|`, or nothing after the colon): the indented lines that follow.
            if re!(r"^[>|][+-]?$").is_match(&value) || value.is_empty() {
                let mut block: Vec<&str> = vec![];
                while i + 1 < lines.len()
                    && (re!(r"^\s+\S").is_match(lines[i + 1]) || js::trim(lines[i + 1]).is_empty())
                {
                    i += 1;
                    block.push(js::trim(lines[i]));
                }
                value = js::one_line(&block.join(" "));
            } else if re!(r#"^".*"$"#).is_match(&value) || re!(r"^'.*'$").is_match(&value) {
                value = js::slice(&value, 1, -1).replace("\\\"", "\"");
            }
            fields.insert(kv[1].to_lowercase(), value);
            i += 1;
        }
    }
    let field = |k: &str, n: usize| js::cut(fields.get(k).map_or("", |s| s.as_str()), n).to_string();
    Ok(SkillFile {
        name: field("name", 80),
        description: field("description", 1200),
        license: field("license", 120),
        body: js::trim(m.as_ref().and_then(|m| m.get(2)).map_or(text, |g| g.as_str())).to_string(),
    })
}
fn head(text: &str) -> SkillFile {
    read_skill_file(text).unwrap_or_default()
}

// ---- Written by a chat ----------------------------------------------------------------------------------------------
// A chat drafts a skill with skill_write (server/own/skills/); it's kept only after the person read the whole text.
// What a valid SKILL.md is follows Anthropic's skill-creator (its scripts/quick_validate.py): YAML front matter with
// a kebab-case name of at most 64 characters and a description of at most 1024, without angle brackets.

const ALLOWED_KEYS: [&str; 6] = ["name", "description", "license", "allowed-tools", "metadata", "compatibility"];
/// What's wrong with a SKILL.md, in words a model can fix it by ([] when nothing).
pub fn check_skill_file(text: &str) -> Vec<String> {
    let t = re!(r"\r\n?").replace_all(text.strip_prefix('\u{FEFF}').unwrap_or(text), "\n").into_owned();
    let mut wrong = vec![];
    let Some(m) = re!(r"(?s)^---\n(.*?)\n---(?:\n|$)").captures(&t) else {
        return vec![
            "It has no front matter: it must start with a line ---, then name: and description: lines, then a line ---."
                .into(),
        ];
    };
    let front = m.get(1).map_or("", |g| g.as_str());
    let keys: Vec<&str> = front
        .split('\n')
        .filter_map(|l| re!(r"^([A-Za-z][\w-]*):").captures(l).and_then(|c| c.get(1)).map(|g| g.as_str()))
        .collect();
    let odd: Vec<&str> = keys.iter().copied().filter(|k| !ALLOWED_KEYS.contains(k)).collect();
    if !odd.is_empty() {
        wrong.push(format!(
            "Its front matter has key(s) a skill can't have: {}. Allowed: {}.",
            odd.join(", "),
            ALLOWED_KEYS.join(", ")
        ));
    }
    let h = head(&t);
    if !keys.contains(&"name") || h.name.is_empty() {
        wrong.push("Its front matter has no name.".into());
    } else {
        let name = &h.name;
        if !re!(r"^[a-z0-9-]+$").is_match(name) {
            wrong.push(format!("Its name \"{name}\" must be kebab-case: lowercase letters, digits and hyphens."));
        }
        if re!(r"^-|-$|--").is_match(name) {
            wrong.push(format!("Its name \"{name}\" can't start or end with a hyphen or have two in a row."));
        }
        if js::len(name) > 64 {
            wrong.push(format!("Its name is {} characters long; at most 64.", js::len(name)));
        }
    }
    // (Measured on the front matter itself: read_skill_file cuts what it returns.)
    let raw =
        re!(r"(?m)^description:[ \t]*(.*(?:\n[ \t]+.*)*)").captures(front).map_or("", |c| c.get(1).unwrap().as_str());
    let raw = re!(r"^[>|][+-]?\s*").replace(raw, "");
    let raw = js::trim(&re!(r"\s+").replace_all(&raw, " ")).to_string();
    let raw = unquote(&raw);
    if !keys.contains(&"description") || raw.is_empty() {
        wrong.push("Its front matter has no description (what the skill does and when to use it).".into());
    } else {
        if raw.contains(['<', '>']) {
            wrong.push("Its description can't contain angle brackets (< or >).".into());
        }
        if js::len(raw) > 1024 {
            wrong.push(format!("Its description is {} characters long; at most 1024.", js::len(raw)));
        }
    }
    // (A YAML reader, as skill-creator's, can't read a plain value with ": " or " #" in it: it must be quoted.)
    for l in front.split('\n') {
        if let Some(kv) = re!(r"^(name|description):[ \t]*(.+)$").captures(l)
            && !re!(r#"^["'>|]"#).is_match(js::trim(&kv[2]))
            && re!(r":\s|\s#").is_match(&kv[2])
        {
            wrong.push(format!("Its {} has \": \" or \" #\" in it: put it in double quotes.", &kv[1]));
        }
    }
    if js::trim(&h.body).is_empty() {
        wrong.push("It has no instructions under the front matter.".into());
    }
    wrong
}
/// s.replace(/^(["'])([\s\S]*)\1$/, "$2")
fn unquote(s: &str) -> &str {
    let mut c = s.chars();
    match (c.next(), c.next_back()) {
        (Some(a @ ('"' | '\'')), Some(b)) if a == b && s.len() >= 2 => &s[1..s.len() - 1],
        _ => s,
    }
}
