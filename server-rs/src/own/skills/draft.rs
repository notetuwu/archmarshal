// What skill_write checks and shows: the size, scripts, the lines that change, and the whole SKILL.md.
use crate::base::*;
use crate::refuse;
use crate::skills::read_skill_file;

/// How long a chat's skill may be: small enough that the question shows all of it.
pub const MAX_SKILL: usize = 20_000;
pub const MAX_EXTRA: usize = 40_000;
pub const MAX_EXTRA_FILES: usize = 10;
pub fn is_script(file: &str) -> bool {
    re!(r"(?i)\.(py|sh|js|mjs|cjs|ts|rb|ps1|psm1|bat|cmd|exe|dll)$").is_match(file)
}

/// The lines that differ between two texts, with two lines around each change ("- " gone, "+ " new).
pub fn line_diff(before: &str, after: &str) -> String {
    let a: Vec<&str> = before.split('\n').collect();
    let b: Vec<&str> = after.split('\n').collect();
    let (n, m) = (a.len(), b.len());
    // (The longest lines in common, from the end: the texts are small, at most a few hundred lines.)
    let mut lcs = vec![vec![0u32; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            lcs[i][j] = if a[i] == b[j] { lcs[i + 1][j + 1] + 1 } else { lcs[i + 1][j].max(lcs[i][j + 1]) };
        }
    }
    let mut rows: Vec<(char, &str)> = vec![];
    let (mut i, mut j) = (0, 0);
    while i < n || j < m {
        if i < n && j < m && a[i] == b[j] {
            rows.push((' ', a[i]));
            i += 1;
            j += 1;
        } else if j < m && (i == n || lcs[i][j + 1] >= lcs[i + 1][j]) {
            rows.push(('+', b[j]));
            j += 1;
        } else {
            rows.push(('-', a[i]));
            i += 1;
        }
    }
    let near: Vec<bool> = (0..rows.len())
        .map(|x| rows[x.saturating_sub(2)..(x + 3).min(rows.len())].iter().any(|r| r.0 != ' '))
        .collect();
    let mut out: Vec<String> = vec![];
    for (x, r) in rows.iter().enumerate() {
        if near[x] {
            out.push(format!("{} {}", r.0, r.1));
        } else if x > 0 && near[x - 1] {
            out.push("  …".into());
        }
    }
    out.join("\n")
}

/// The skill's whole SKILL.md: as given when it has front matter (which must say the same name and description), else
/// front matter made from the name and description over the given instructions.
pub fn whole_text(name: &str, description: &str, given: &str) -> Res<String> {
    let t = given.strip_prefix('\u{feff}').unwrap_or(given).replace("\r\n", "\n").replace('\r', "\n");
    let t = js::trim(&t);
    // (Quoted when YAML would read it otherwise: a colon and space, a comment, a leading sign.)
    let said = if re!(r#"(:\s|\s#|^[-?:,\[\]{}#&*!|>'"%@`])"#).is_match(description) {
        format!("\"{}\"", description.replace('\\', "\\\\").replace('"', "\\\""))
    } else {
        description.to_string()
    };
    if !t.starts_with("---") {
        return Ok(format!("---\nname: {name}\ndescription: {said}\n---\n\n{t}\n"));
    }
    let head = read_skill_file(t).unwrap_or_default();
    if !head.name.is_empty() && head.name != name {
        refuse!(
            "The text's front matter names the skill \"{}\", but name is \"{name}\": make them the same.",
            head.name
        );
    }
    if !head.description.is_empty() && js::trim(&re!(r"\s+").replace_all(&head.description, " ")) != description {
        refuse!(
            "The text's front matter has another description than description: make them the same (or leave the front matter out, and it's made from name and description)."
        );
    }
    Ok(format!("{t}\n"))
}
