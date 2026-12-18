// What the builder did in its browser in a round, in the browser's tools' own words, for the judge.
use super::base::{E, cut_to};
use crate::base::js;
use crate::shared::code::StepStatus;
use crate::shared::types::{Part, Role};
use crate::store::read_chat;

/// What the builder did in its browser in this round and what the browser's tools answered, step by step: the tools'
/// own words (a click, what the console said), not the builder's.
pub fn browser_trail(e: &E, r: usize, folder: &str) -> Vec<String> {
    let started = e.round(r, |r| r.started_at);
    let here = url::Url::from_file_path(folder).map(String::from).unwrap_or_default();
    let here = if here.ends_with('/') { here } else { format!("{here}/") };
    let mut lines = Vec::new();
    for msg in read_chat(&e.chat_id).map(|c| c.messages).unwrap_or_default() {
        if msg.role != Role::Assistant || msg.at < started - 1000 {
            continue;
        }
        for p in msg.parts.iter().flatten() {
            let Part::Code(p) = p else { continue };
            if !p.tool.contains("browser_") || p.status != StepStatus::Done {
                continue;
            }
            let out = p.output.as_deref().unwrap_or("");
            let kept: Vec<&str> = out
                .split('\n')
                .filter(|l| !js::trim(l).is_empty() && !re!(r"^\[|^Take a picture|^Measure").is_match(l))
                .take(3)
                .collect();
            let said = kept.join(" ").split(here.as_str()).collect::<Vec<_>>().join("");
            let arrow = if said.is_empty() { String::new() } else { format!(" → {said}") };
            lines.push(cut_to(&format!("{}{arrow}", p.label), 260));
        }
    }
    let from = lines.len().saturating_sub(36);
    lines.split_off(from)
}
