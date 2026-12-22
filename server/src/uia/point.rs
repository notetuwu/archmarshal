// Showing the person something on their screen (desktop_point): drawn by hand over it, with the speech bubble beside
// it (overlay/), for "where is that?", or a walkthrough that goes on by itself when they did a step (watch.rs). It never
// clicks or types: the person does.
use super::overlay::{self, How, Mark};
use super::tools::local;
use super::watch::{End, Step, meant, walk_through};
use super::{com, diff, front, hotkey, list, node::Tree, state};
use crate::base::*;
use crate::own::ChatAllow;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::types::StrataEffort;
use std::time::Duration;

/// How long something pointed out stays outlined.
const STAY: Duration = Duration::from_secs(45);

pub fn point_tool() -> OwnTool {
    OwnTool {
        name: "desktop_point",
        label: ["Show on the screen", "Showing on the screen", "Showed on the screen"],
        about: None,
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Shows the person something on their own screen: a speech bubble near it, with a line that grows out of the bubble to the control and an outline round it. Use it when they ask where something is, or to be walked through doing something themselves (it never clicks; desktop_act does). Read the window first (desktop_read). steps: in order, each with text (one short sentence for the bubble: \"Press Display.\") and node (the control's number from that read), or name (its words) for a control that only appears after an earlier step. By default it's a walkthrough: each step is marked, and the next comes by itself once the person did it; the answer comes when they're through, or when a control can't be found, with what changed, so you can go on from there. wait: false only points: all of them at once, numbered, and the answer comes right away; then a step may also be a drawing of your own (draw). Example: {\"steps\": [{\"node\": 12, \"text\": \"Press Display.\"}, {\"name\": \"Night light\", \"text\": \"Switch this on.\"}]}. Archmarshal asks the user itself when it must: just call it, don't ask first.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "steps": {
                    "type": "array",
                    "description": "The steps, in order. At most 12.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "text": str("What the bubble says: one short sentence."),
                            "node": { "type": "number", "description": "The control's number from the last desktop_read." },
                            "how": { "type": "string", "enum": ["point", "arrow", "underline", "cross"], "description": "How it's marked: point (a line from the bubble and an outline round it, the usual), arrow (the line alone), underline (words), cross (not this one)." },
                            "draw": { "type": "array", "description": "With wait: false, instead of node: strokes of your own, each a list of [x, y] points in pixels from the window's top left, as desktop_read with places: true gives them. A smooth line goes through them. Example: [[[40, 200], [120, 180], [220, 210]]].", "items": { "type": "array", "items": { "type": "array", "items": { "type": "number" } } } },
                            "name": str("Instead of node: words of the control, when it isn't there yet."),
                        },
                    },
                },
                "wait": { "type": "boolean", "description": "false: only point, don't wait for the person to do it." },
            },
            "required": ["steps"],
        }),
        run: run(|a, ctx| async move {
            let steps = parse(a.get("steps"))?;
            let wait = a.get("wait").and_then(Value::as_bool).unwrap_or(true);
            if wait && steps.iter().any(|s| s.how == How::Free) {
                refuse!("A drawing of your own (\"draw\") needs wait: false: there's nothing to press in it.");
            }
            let chat = ctx.chat_id.clone();
            let Some(saved) = state::last_tree(&chat) else {
                refuse!("Read a window first: call desktop_read, then point with the numbers it gave.");
            };
            if let Some(s) = steps.iter().find(|s| s.node != 0 && saved.find(s.node).is_none()) {
                refuse!("Control {} isn't in the tree this chat read last; read the window again.", s.node);
            }
            let Some(win) = list::again(saved.hwnd, saved.pid) else {
                refuse!("The window \"{}\" is gone since the last read; read the one you want.", saved.title);
            };
            hotkey::start();
            let sig = ctx.signal.clone();
            let mut p = Proposal::new(format!("Show you something in \"{}\", drawn on your screen?", win.title), async move {
                overlay::join(&chat);
                hotkey::clear();
                if !wait {
                    return Ok(OwnResult::text(heavy(move || point_out(&win, &saved, &steps)).await??));
                }
                let (before, w) = (saved.clone(), win.clone());
                let end = heavy(move || walk_through(&win, &saved, &steps, sig)).await??;
                let mut body = said(&end);
                // (Where that leaves the window, so the next steps can be given right away.)
                if matches!(end, End::Done | End::Missing(_)) {
                    if let Ok(Ok(mut now)) = heavy(move || com::tree(&w, false)).await {
                        now.keep_numbers(&before);
                        body.push_str(&format!("\n{}", diff::render(&before, &now)));
                        state::save_tree(&chat, now);
                    }
                    if let Some(f) = list::open()?.into_iter().find(|f| f.foreground && f.hwnd != before.hwnd) {
                        body.push_str(&format!("\nIn front now: \"{}\" ({}).", f.title, f.exe));
                    }
                }
                state::set_effort(&chat, (end == End::Done).then_some(StrataEffort::Off));
                Ok(OwnResult::text(body))
            });
            p.free = Some(if local(&ctx) { ChatAllow::Edits } else { ChatAllow::All });
            Ok(p.into())
        }),
    }
}

fn said(end: &End) -> String {
    match end {
        End::Done => "The person did every step.".into(),
        End::Closed => "The person closed the bubble: they don't want to be shown more. Don't start it again.".into(),
        End::Stopped => "Stopped by the person.".into(),
        End::Waited(n) => format!("Step {n}: the person hasn't done it in five minutes."),
        End::Missing(n) => {
            format!("Step {n}'s control isn't there (the steps before it are done). Read the window and go on from it.")
        }
    }
}

pub fn parse(v: Option<&Value>) -> Res<Vec<Step>> {
    let Some(items) = v.and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 12) else {
        refuse!("desktop_point needs \"steps\": a list of 1 to 12, each with text and node (or name).");
    };
    let mut out = vec![];
    for (i, it) in items.iter().enumerate() {
        let words = |k: &str| it.get(k).and_then(Value::as_str).unwrap_or("").trim().to_string();
        let node = it.get("node").and_then(Value::as_u64).unwrap_or(0) as u32;
        let path = drawn(it.get("draw"));
        let how = match words("how").as_str() {
            _ if !path.is_empty() => How::Free,
            "arrow" => How::Arrow,
            "underline" => How::Underline,
            "cross" => How::Cross,
            _ => How::Point,
        };
        let step = Step { node, name: words("name"), text: words("text"), how, path };
        if how != How::Free && (step.text.is_empty() || (step.node == 0 && step.name.is_empty())) {
            refuse!("Step {} needs \"text\", and \"node\" or \"name\".", i + 1);
        }
        out.push(step);
    }
    Ok(out)
}

/// The model's own strokes: those with at least two points, of 200 at most.
fn drawn(v: Option<&Value>) -> Vec<Vec<(f32, f32)>> {
    let point = |p: &Value| Some((p.get(0)?.as_f64()? as f32, p.get(1)?.as_f64()? as f32));
    let stroke = |s: &Value| -> Vec<_> { s.as_array().into_iter().flatten().take(200).filter_map(point).collect() };
    let all = v.and_then(Value::as_array).into_iter().flatten().take(40).map(stroke);
    all.filter(|s| s.len() > 1).collect()
}

/// The model's strokes as a mark on the screen, kept inside the window they're drawn over.
fn free(s: &Step, window: &super::node::Node) -> Mark {
    let put = |p: &(f32, f32)| {
        ((p.0.clamp(0.0, window.w as f32) + window.x as f32), (p.1.clamp(0.0, window.h as f32) + window.y as f32))
    };
    let path: Vec<Vec<_>> = s.path.iter().map(|one| one.iter().map(put).collect()).collect();
    let all = || path.iter().flatten();
    let (l, r) = all().fold((f32::MAX, f32::MIN), |a, p| (a.0.min(p.0), a.1.max(p.0)));
    let (t, b) = all().fold((f32::MAX, f32::MIN), |a, p| (a.0.min(p.1), a.1.max(p.1)));
    Mark { at: (l as i32, t as i32, (r - l) as i32, (b - t) as i32), how: How::Free, path }
}

/// All of them at once, each with its number when there are several.
pub fn point_out(win: &list::Win, saved: &Tree, steps: &[Step]) -> Res<String> {
    super::aware(|| {
        let _com = com::ComGuard::new();
        let _ = front::bring(win);
        let now = com::tree(win, false)?;
        let (mut marks, mut words, mut gone) = (vec![], vec![], vec![]);
        for s in steps {
            if let (How::Free, Some(window)) = (s.how, now.nodes.first()) {
                marks.push(free(s, window));
                words.extend((!s.text.is_empty()).then(|| s.text.clone()));
                continue;
            }
            let Some(n) = meant(s, saved, &now) else {
                gone.push(s.text.clone());
                continue;
            };
            marks.push(Mark { at: (n.x, n.y, n.w, n.h), how: s.how, path: vec![] });
            words.push(if steps.len() > 1 { format!("{}. {}", marks.len(), s.text) } else { s.text.clone() });
        }
        if marks.is_empty() {
            bail!("None of it is in the window now. Read it again (desktop_read).");
        }
        overlay::guide("", &words.join("\n"), marks, Some(STAY));
        Ok(match gone.len() {
            0 => "It's drawn on their screen now.".to_string(),
            _ => format!("Drawn, but these aren't in the window: {}.", gone.join("; ")),
        })
    })
}
