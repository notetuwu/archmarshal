// The brief Sharpen asks for (its system prompt), and the model's answer cleaned into it, with the workers' rule.
use crate::base::*;
use crate::code::asks_swarm;

/// The rule a brief that splits the work among workers carries, so none of them works without the shared rules.
pub const WORKER_RULE: &str = "Every worker brief repeats the shared rules (UI kit, paths, conventions).";

pub const SYSTEM: &str = include_str!("system.txt");

/// The model's answer as the brief: what some models put around it comes off; a brief that splits the work carries
/// the workers' rule (put before what counts as finished when the model left it out).
pub fn finish_brief(answer: &str, text: &str) -> String {
    // (A fence or a "Here is…" line around it, which some models add all the same, comes off.)
    let out = re!(r"(?i)^(here(’|')?s|here is|sure|okay|ok)[^\n]{0,80}:\s*\n+").replace(js::trim(answer), "");
    let out = js::trim(&out).to_string();
    let out = re!(r"^```[\w-]*\n([\s\S]*?)\n```$").replace(&out, "$1");
    let out = js::trim(&out).to_string();
    // (And a title line, or a label before the goal.)
    let out = re!(r"^#+ [^\n]*\n+").replace(&out, "").into_owned();
    let out = match re!(r"^\*\*[^*\n]{1,20}:\*\*\s*").find(&out) {
        // (Only when something follows it: `(?=\S)`.)
        Some(m) if out[m.end()..].chars().next().is_some_and(|c| !c.is_whitespace()) => out[m.end()..].to_string(),
        _ => out,
    };
    let mut out = js::trim(&out).to_string();
    if !out.is_empty() && asks_swarm(text) && !re!(r"(?i)worker brief|repeats the shared rules").is_match(&out) {
        // (At the end of the constraints, which the label after them ends; else before what counts as finished; else last.)
        let labels: Vec<(usize, String)> = re!(r"\n\*\*[^*\n]{1,30}:\*\*")
            .find_iter(&out)
            .map(|m| {
                let u = js::unit(&out, m.start()) as isize;
                (m.start(), js::slice(&out, u + 3, u + 33).to_string())
            })
            .collect();
        let rules =
            labels.iter().position(|l| re!(r"(?i)^(constraints|einschränkungen|vorgaben|rahmen)").is_match(&l.1));
        let before = match rules {
            Some(i) => labels.get(i + 1),
            None => labels.iter().find(|l| re!(r"(?i)^(done when|fertig wenn)").is_match(&l.1)),
        };
        out = match (before, rules) {
            (Some((at, _)), _) => format!("{}\n- {WORKER_RULE}\n{}", out[..*at].trim_end(), &out[*at..]),
            (None, Some(_)) => format!("{out}\n- {WORKER_RULE}"),
            (None, None) => format!("{out}\n\n{WORKER_RULE}"),
        };
    }
    out
}
