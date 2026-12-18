// The person's words asking for a message's work to be split among helpers. The harness tells the model so with the
// message (code/harness, SWARM); Sharpen writes that every worker's brief repeats the shared rules.

/// The person's words asking for a message's work to be split among helpers: "swarm it", "zerg it", "split it into
/// helpers/agents", "use helpers", or "swarm"/"zerg" alone at the start or the end (and German: "teil es auf", "mit
/// Helfern"); never the word in passing ("a swarm of bees"). The model is then told so with the message itself
/// (SWARM), right where it reads the request, not in the instructions before the conversation (they'd change for one
/// message, and a model on this computer would have to read them all again).
pub fn asks_swarm(text: &str) -> bool {
    re!(r"(?i)\b(swarm|zerg)\s+(it|this|that|mode|rush)\b|^\W*(swarm|zerg)\b|\b(swarm|zerg)\W*$|\bsplit\s+(it|this|that|the\s+work)(\s+up)?\s+(into|among|between|across)\s+(several\s+)?(helpers|agents|sub-?agents)\b|\buse\s+(helpers|sub-?agents|several\s+agents)\b|\bteil\s+es\s+auf\b|\bmit\s+helfern\b").is_match(text)
}

#[cfg(test)]
mod tests {
    use super::asks_swarm;
    #[test]
    fn asking_for_helpers() {
        for yes in [
            "swarm it",
            "Fix the menus, the icons and the dialog. Swarm it!",
            "zerg it",
            "zerg rush this please",
            "swarm: the seven points below",
            "Do the list below. zerg",
            "split it into helpers",
            "split the work up among agents",
            "use helpers for this",
            "use subagents",
            "teil es auf",
            "mach das mit Helfern",
        ] {
            assert!(asks_swarm(yes), "should ask: {yes}");
        }
        for no in [
            "a swarm of bees on the map",
            "the zerg race in StarCraft is fast",
            "split it into two files",
            "use the helper function",
            "the swarming pattern",
        ] {
            assert!(!asks_swarm(no), "shouldn't ask: {no}");
        }
    }
}
