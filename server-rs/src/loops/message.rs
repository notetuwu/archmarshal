// The round's message to the builder.
use super::base::{E, cut_to};
use super::tools::list_text;
use crate::base::js;

/// The round's message to the builder. Its start is the same every round (the goal, how to work); what changes comes
/// after: the list as it stands, the last checks, the judge's findings, the person's notes.
pub fn round_message(e: &E, r: usize, again: &str) -> String {
    let list = list_text(e);
    e.with(|s| {
        let (l, m) = (&s.l, &s.mine);
        let n = l.rounds[r].n;
        let left = ((l.max_minutes - l.worked_minutes + 0.5).floor()).max(1.0);
        let last = l.rounds.iter().enumerate().rev().find(|(i, x)| *i != r && x.checks.as_ref().is_some_and(|c| !c.is_empty()));
        let judged = l.rounds.iter().rev().find(|x| x.verdict.is_some());
        let checks = last.and_then(|(_, x)| x.checks.as_ref());
        let bad: Vec<_> = checks.iter().copied().flatten().filter(|c| !c.ok).collect();
        let good: Vec<_> = checks.iter().copied().flatten().filter(|c| c.ok).collect();
        let mut parts = vec![
            format!(
                "You are building this by yourself, in rounds, until it is complete. Nobody is there to answer questions. The goal:\n\n{}",
                js::trim(&l.goal)
            ),
            // (How to work in a loop is said once, in the harness's own instructions: here only what this round is about.)
            "Each round: pick the open items of the checklist below that matter most, build them properly, look at the result, and end with one or two sentences on what you did.".to_string(),
            format!(
                "Round {n} of {}, about {} minute{} of work left. The checklist:\n{list}",
                l.max_rounds,
                js::num(left),
                if left == 1.0 { "" } else { "s" }
            ),
        ];
        if !bad.is_empty() || !good.is_empty() {
            let mut said: Vec<String> = bad
                .iter()
                .map(|c| {
                    let detail = c.detail.as_deref().filter(|d| !d.is_empty());
                    format!("{} FAILED{}", c.name, detail.map_or(String::new(), |d| format!(" ({})", cut_to(d, 400))))
                })
                .collect();
            if !good.is_empty() {
                let names: Vec<&str> = good.iter().map(|c| c.name.as_str()).collect();
                said.push(format!("passed: {}", names.join(", ")));
            }
            parts.push(format!("The checks after round {}: {}", last.map_or(0, |(_, x)| x.n), said.join("; ")));
        }
        if let Some(v) = judged.and_then(|x| x.verdict.as_ref()).filter(|v| !v.missing.is_empty()) {
            let list: Vec<String> =
                v.missing.iter().take(6).enumerate().map(|(i, x)| format!("{}. {}", i + 1, cut_to(x, 320))).collect();
            parts.push(format!(
                "The judge after round {}, most important first:\n{}",
                judged.map_or(0, |x| x.n),
                list.join("\n")
            ));
        }
        if !m.says.is_empty() {
            let says: Vec<String> = m.says.iter().map(|s| format!("- {s}")).collect();
            parts.push(format!("From the person, since the last round:\n{}", says.join("\n")));
        }
        if let Some(nudge) = m.nudge.as_ref().filter(|x| x.round == n) {
            parts.push(format!(
                "IMPORTANT: {} What you were doing isn't getting anywhere, so change your approach this round: read the open items and the findings above again, find out why your last attempts changed nothing (run it, look at it, read the errors), and go at it another way. If an item can't be met at all, say exactly why with loop_note.",
                nudge.why
            ));
        }
        if !again.is_empty() {
            parts.push(format!("({again})"));
        }
        parts.join("\n\n")
    })
}
