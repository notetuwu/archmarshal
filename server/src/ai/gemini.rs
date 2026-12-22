// What's particular to Google's Gemini behind its OpenAI-compatible address: the signature of its thinking that has to go
// back with a tool call, and which of the many models its key lists are worth showing.
use crate::base::*;
use crate::shared::types::ToolCall;
use std::collections::HashMap;

/// Google's own word for a call that has no signature (another model made it, or it wasn't kept).
const NO_SIGNATURE: &str = "skip_thought_signature_validator";

/// What goes back with a tool call: what Gemini gave with it, as it was (without the signature, Gemini 3 and later
/// refuse the whole conversation). Only the first of several calls made together has one. `unsigned`: none is trusted.
pub fn sent_back(i: usize, call: &ToolCall, unsigned: bool) -> Option<Value> {
    call.extra
        .clone()
        .filter(|_| !unsigned)
        .or_else(|| (i == 0).then(|| json!({ "google": { "thought_signature": NO_SIGNATURE } })))
}
/// Whether an error is about those signatures.
pub fn about_signature(error: &str) -> bool {
    re!(r"(?i)thought[_ ]?signature").is_match(error)
}

/// Google hands these on to a newer model that is listed itself, or lists one model twice
/// (aistudio.google.com/docs/deprecations, read on 2026-12-22).
const DOUBLES: [&str; 4] = ["gemini-3.5-flash", "gemini-3.7-flash", "gemini-4-argon", "gemini-4-helium"];

/// The ones to chat with, of all a key lists: from Gemini 3 on, the two newest of each kind (flash, flash-lite, pro...),
/// a preview only while its model isn't out. Not the live, picture, robot and other special ones.
pub fn worth_showing(ids: &[String]) -> Vec<String> {
    let model = re!(r"^gemini(?:-(\d+(?:\.\d+)?))?-(flash-lite|[a-z]+)(-preview)?$");
    let special = re!(r"^(live|omni|decision|robotics|embedding|computer|nano|latest|exp)$");
    let mut kinds: HashMap<String, Vec<(f64, bool, &String)>> = HashMap::new();
    for id in ids {
        let Some(c) = model.captures(id) else { continue };
        // (One without a number is the newest of its kind: Google left it out from Helium on.)
        let version = c.get(1).map_or(f64::MAX, |v| v.as_str().parse().unwrap_or(0.0));
        if version >= 3.0 && !special.is_match(&c[2]) && !DOUBLES.contains(&id.as_str()) {
            kinds.entry(c[2].to_string()).or_default().push((version, c.get(3).is_some(), id));
        }
    }
    let mut out = vec![];
    for mut all in kinds.into_values() {
        all.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        all.dedup_by(|b, a| a.0 == b.0);
        out.extend(all.iter().take(2).map(|x| x.2.clone()));
    }
    out
}
