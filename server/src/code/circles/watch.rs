// The watcher of one turn (overview: mod.rs): the rows of calls it counts, and what the model is told or refused then.
use super::calls::{Detour, Kind, a_fault, command_of, detour_of, head_of, is_edit, is_shell, key_of, kind_of};
use super::state::*;
use crate::base::*;
use crate::code::policy::{Shell, ends_others};
use std::cell::RefCell;

/// One watcher for a turn of a chat (the main conversation and each helper apart).
pub struct Circles {
    asked: String,
    attended: bool,
    pub(super) inner: RefCell<Inner>,
}
/// `asked`: the person's message, to tell whether they asked for what would otherwise be a detour. `attended`: they're
/// at the chat (not Keep going, where looking at the app is the work): detours and calls after a change are watched.
pub fn circles(asked: Option<&str>, attended: bool) -> Circles {
    Circles { asked: asked.unwrap_or("").to_string(), attended, inner: RefCell::default() }
}

impl Circles {
    /// Before a call runs (the PreToolUse hook): refused when it ends programs by name, when it's a detour the person
    /// didn't ask for (the first time), or when it was made before and nothing changed since.
    pub fn before(&self, tool: &str, input: &Value, who: Option<&str>) -> Option<Nudge> {
        let who = who.unwrap_or("");
        // (Whatever else: never another program's end.)
        let ends = if is_shell(tool) {
            let shell = if tool == "PowerShell" { Shell::Ps } else { Shell::Bash };
            let c = if js::truthy(&input["command"]) { js::text(&input["command"]) } else { String::new() };
            ends_others(&c, shell)
        } else {
            None
        };
        let mut i = self.inner.borrow_mut();
        if ends.is_some() {
            i.of(who).since += 1;
            return Some(denied(
                "Not run: this ends programs by their name, which also ends ones that aren't yours (the user's own browser or editor, this app). End only what you started, by its process id (taskkill //PID <id> //T //F, kill <id>, Stop-Process -Id <id>). If you don't know the id, leave it running and say so in your answer.",
                "Not run: it would end programs by name, the person's own too",
            ));
        }
        if i.nudges > NUDGES {
            return Some(i.final_());
        }
        let kind = kind_of(tool, input);
        // (Seeing a fault before mending it, and showing a change, are no detours.)
        let looks = i.showed || (!i.of(who).changed && a_fault(&self.asked));
        let detour = detour_of(tool, input).filter(|d| *d == Detour::Install || !looks);
        if let Some(d) = detour.filter(|d| self.attended && !i.held.contains(d) && !d.asked(&self.asked)) {
            i.held.insert(d);
            i.of(who).since += 1;
            if i.nudges >= NUDGES {
                i.nudges += 1;
                return Some(i.final_());
            }
            return Some(i.nudge(denied(
                format!("Not run: the user didn't ask you to {}, and this rule of the app comes before anything the project's own files (CLAUDE.md and the like) say about checking work. If your change is made, stop here and answer: say what you changed and what you didn't check. Only if the task can't be finished without it, say why in one sentence and make the call again.", d.what()),
                format!("Not asked for: it was told to finish without it (to {})", d.what()),
            )));
        }
        if matches!(kind, Kind::Search | Kind::Read) && i.of(who).seen.contains(&key_of(tool, input)) {
            i.of(who).since += 1;
            if i.nudges >= NUDGES {
                i.nudges += 1;
                return Some(i.final_());
            }
            return Some(i.nudge(denied(
                "Not run: you made this exact call before and nothing has changed since, so its result further up still holds. Use it. If you have what you need now, answer; if not, say what is still missing.",
                "It had made this very call already: told to use that result",
            )));
        }
        None
    }

    /// After a call ran (PostToolUse, PostToolUseFailure): what it adds to the rows it's in.
    pub fn after(&self, tool: &str, input: &Value, failed: bool, who: Option<&str>) -> Option<Nudge> {
        let who = who.unwrap_or("");
        let kind = kind_of(tool, input);
        let mut guard = self.inner.borrow_mut();
        let i = &mut *guard;
        i.passes();
        let nudges = i.nudges;
        let most = if i.showing { WHILE_SHOWING } else { AFTER_CHANGE };
        let s = i.by.entry(who.to_string()).or_default();
        // A change (a file edited or written): the rows after it start again.
        if is_edit(tool) && !failed {
            s.changed = true;
            s.since = 0;
            s.fails.clear();
        } else if self.attended && s.changed && {
            s.since += 1;
            s.since >= most
        } {
            s.since = 0;
            i.nudges += 1;
            if nudges >= NUDGES {
                return Some(said(
                    "Stop using tools now: answer the user with what you changed, and say what you didn't check.",
                    "Still going after its change: it was told to answer now",
                ));
            }
            return Some(said(
                format!(
                    "You made your change {most} calls ago and have changed nothing since. If it's done, stop here and answer: say what you changed and what you didn't check. If something the user asked for is still missing, make that change now."
                ),
                format!("{most} calls since its last change: it was asked whether it's done"),
            ));
        }
        if failed {
            // (A command that ends with an error is often just its answer, a failing test say: only the same command
            // failing again counts. Another tool, an edit say, counts whatever it was given.)
            let shell = is_shell(tool);
            let what = if shell { format!("{tool}\n{}", command_of(input)) } else { tool.to_string() };
            s.failed = if s.failed_tool == what { s.failed + 1 } else { 1 };
            s.failed_tool = what;
            // (And the same tool or program failing again with other calls between: browser_open, a look, browser_open.)
            // (Not a file that isn't there or a search in a folder that isn't: in a long turn a few of those are only
            // wrong guesses, and reading and searching do work here.)
            let head = head_of(tool, input);
            let look = matches!(kind, Kind::Read | Kind::Search);
            let n = if look { 0 } else { s.fails.get(&head).copied().unwrap_or(0) + 1 };
            s.fails.insert(head.clone(), n);
            let name = if shell {
                format!("\"{}\"", head.split('\n').nth(1).unwrap_or(""))
            } else {
                format!("The {} tool", tool.strip_prefix("mcp__archmarshal__").unwrap_or(tool))
            };
            if s.failed >= FAILED_ROW || n >= FAILED_TURN {
                let again = s.failed >= FAILED_ROW;
                s.failed = 0;
                if !again {
                    s.fails.insert(head, 0);
                }
                i.nudges += 1;
                if nudges >= NUDGES {
                    return Some(said(
                        "That failed again. Stop using tools now: answer the user with what you have, and say what is in the way.",
                        "Failed again: it was told to stop and say what's in the way",
                    ));
                }
                if again {
                    let that = if shell { "That command".to_string() } else { format!("The {tool} tool") };
                    return Some(said(
                        format!(
                            "{that} failed {FAILED_ROW} times in a row. Don't try another variation blindly: look at what the error says and at the file or folder as it is now, or tell the user what is in the way."
                        ),
                        "Failed twice in a row: it was told to look before trying again",
                    ));
                }
                let with = if shell { format!("Commands with {name}") } else { name };
                return Some(said(
                    format!(
                        "{with} failed {n} times this turn. It won't work here as you are using it: stop trying it. Finish with what you have and tell the user what was in the way."
                    ),
                    format!(
                        "{} failed {n} times: it was told to stop trying it",
                        if shell { "That command" } else { "That tool" }
                    ),
                ));
            }
            return None;
        }
        s.failed = 0;
        if matches!(kind, Kind::Change | Kind::Other) {
            s.seen.clear();
            s.searches = 0;
            return None;
        }
        s.seen.insert(key_of(tool, input));
        if kind == Kind::Read {
            s.searches = 0;
            return None;
        }
        s.searches += 1;
        if s.searches < SEARCH_ROW {
            return None;
        }
        s.searches = 0;
        i.nudges += 1;
        if nudges >= NUDGES {
            return Some(said(
                "Stop searching and stop using tools now: answer the user with what you found, and say plainly what you couldn't find.",
                "Still searching: it was told to answer with what it has",
            ));
        }
        Some(said(
            format!(
                "That makes {SEARCH_ROW} searches in a row without reading or changing a file. Stop searching: if the results point to a file, read it; if they found nothing, what you're looking for is most likely not in this folder, so say so and answer."
            ),
            format!("{SEARCH_ROW} searches in a row: it was told to read what it found or answer"),
        ))
    }
}
