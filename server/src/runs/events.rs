// Reading a turn's events: what its helpers and the chat are doing, and keeping them short for pages that come later.
use super::state::{Live, Patch, state, tell};
use crate::base::*;
use crate::shared::code::{CodeStep, StepKind, StepStatus};
use crate::shared::projects::{HelperRun, HelperState, RunState};
use crate::shared::types::{ChatEvent, ToolStatus};

/// A turn's helpers as they stand, from its events: what each is called, whether it works, waits, is through or
/// failed, and the step it's on (its steps say whose they are with `parent`). `was`: as they were told last.
pub fn helpers_in(events: &[ChatEvent], was: &[HelperRun]) -> Vec<HelperRun> {
    let steps: Vec<&CodeStep> =
        events.iter().filter_map(|e| if let ChatEvent::Code { part } = e { Some(part) } else { None }).collect();
    steps
        .iter()
        .filter(|s| {
            s.kind == StepKind::Agent && (s.tool == "Task" || s.tool == "Agent") && s.status != StepStatus::Asking
        })
        .map(|s| {
            let own: Vec<&&CodeStep> = steps.iter().filter(|x| x.parent.as_deref() == Some(&s.id)).collect();
            let asks = own.iter().find(|x| x.status == StepStatus::Asking);
            let on = asks.or_else(|| own.iter().rev().find(|x| x.status == StepStatus::Running)).or(own.last());
            let state = match s.status {
                StepStatus::Running if asks.is_some() => HelperState::Waiting,
                StepStatus::Running => HelperState::Working,
                StepStatus::Done => HelperState::Done,
                _ => HelperState::Error,
            };
            let had = was.iter().find(|x| x.id == s.id);
            let doing = match state {
                HelperState::Error => s.note.clone(),
                HelperState::Done => None,
                _ if on.is_some_and(|o| o.tool == "SubagentHandback") => Some("Reporting back".to_string()),
                _ => on.map(|o| o.label.clone()),
            };
            let name = s.name.as_deref().filter(|n| !n.is_empty()).unwrap_or(&s.label);
            HelperRun {
                id: s.id.clone(),
                name: js::cut(name, 100).to_string(),
                state,
                doing: doing.filter(|d| !d.is_empty()).map(|d| js::cut(&d, 200).to_string()),
                since: had.filter(|h| h.state == state).map_or_else(js::now, |h| h.since),
            }
        })
        .collect()
}

fn waiting(doing: String) -> Patch {
    Patch { state: Some(RunState::Waiting), doing: Some(Some(doing)), ..Patch::default() }
}
fn working(doing: Option<String>) -> Patch {
    Patch { state: Some(RunState::Working), doing: Some(doing), ..Patch::default() }
}

/// What an event says the chat is doing.
pub fn doing_of(run: &Live, ev: &ChatEvent) {
    let id = run.id();
    let Some(s) = state(&id) else { return };
    if s.state != RunState::Working && s.state != RunState::Waiting {
        return;
    }
    let is_waiting = s.state == RunState::Waiting;
    let asks = |tools: bool| {
        run.events.borrow().iter().any(|e| match e {
            ChatEvent::Code { part } => part.status == StepStatus::Asking,
            ChatEvent::Tool { part } => tools && part.status == ToolStatus::Asking,
            _ => false,
        })
    };
    match ev {
        ChatEvent::Code { part: p } => {
            if p.kind == StepKind::Agent || p.parent.is_some() {
                let helpers = helpers_in(&run.events.borrow(), s.helpers.as_deref().unwrap_or_default());
                tell(&id, Patch { helpers: Some(Some(helpers)), ..Patch::default() });
            }
            if p.status == StepStatus::Asking {
                tell(
                    &id,
                    waiting(match p.kind {
                        StepKind::Question => "Waiting for your answer".into(),
                        StepKind::Plan => "Waiting for you to look at its plan".into(),
                        _ => format!("Waiting for your OK: {}", p.label),
                    }),
                );
            } else if p.status == StepStatus::Running {
                if !is_waiting {
                    tell(&id, Patch::doing(Some(p.label.clone())));
                }
            }
            // (Answered, or done: it works on, unless another step still asks.)
            else if is_waiting && !asks(false) {
                tell(&id, working(None));
            }
        }
        ChatEvent::Tool { part } if part.status == ToolStatus::Asking => {
            let what = part.ask.as_deref().filter(|a| !a.is_empty()).unwrap_or(&part.label);
            tell(&id, waiting(format!("Waiting for your OK: {what}")));
        }
        // (One of Archmarshal's own tools was answered, own/tools.ts: it works on.)
        ChatEvent::Tool { part } if is_waiting && !asks(true) => tell(&id, working(Some(part.label.clone()))),
        _ if is_waiting => {}
        ChatEvent::Tool { part } if part.status == ToolStatus::Running => {
            tell(&id, Patch::doing(Some(part.label.clone())))
        }
        ChatEvent::Research { part } if part.status.as_str() == "running" => {
            let note = part.note.as_deref().filter(|n| !n.is_empty()).unwrap_or("Researching");
            tell(&id, Patch::doing(Some(note.to_string())))
        }
        ChatEvent::Rate { doing: Some(d), .. } if !d.is_empty() => tell(&id, Patch::doing(Some(d.clone()))),
        ChatEvent::Text { .. } if s.doing.as_deref() != Some("Writing") => {
            tell(&id, Patch::doing(Some("Writing".into())))
        }
        ChatEvent::Thinking { .. } if !matches!(s.doing.as_deref(), Some("Thinking" | "Writing")) => {
            tell(&id, Patch::doing(Some("Thinking".into())))
        }
        _ => {}
    }
}

/// Keeps an event for pages that come later, without the list growing with every word: text is joined to the text
/// before it, a step's newer state takes the place of its older one, only the last speed is kept.
pub fn keep(events: &mut Vec<ChatEvent>, ev: &ChatEvent) {
    match (ev, events.last_mut()) {
        (ChatEvent::Text { delta }, Some(ChatEvent::Text { delta: d }))
        | (ChatEvent::Thinking { delta }, Some(ChatEvent::Thinking { delta: d })) => {
            d.push_str(delta);
            return;
        }
        _ => {}
    }
    let same = |e: &ChatEvent| match (e, ev) {
        (ChatEvent::Code { part: a }, ChatEvent::Code { part: b }) => a.id == b.id,
        (ChatEvent::Tool { part: a }, ChatEvent::Tool { part: b }) => a.id == b.id,
        (ChatEvent::Research { part: a }, ChatEvent::Research { part: b }) => a.id == b.id,
        (ChatEvent::Rate { .. }, ChatEvent::Rate { .. }) | (ChatEvent::Context { .. }, ChatEvent::Context { .. }) => {
            true
        }
        _ => false,
    };
    let at = events.iter().position(same);
    match ev {
        ChatEvent::Code { .. } | ChatEvent::Tool { .. } | ChatEvent::Research { .. } => match at {
            Some(at) => events[at] = ev.clone(),
            None => events.push(ev.clone()),
        },
        _ => {
            if let Some(at) = at {
                events.remove(at);
            }
            events.push(ev.clone());
        }
    }
}
