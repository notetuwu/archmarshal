// Talking to the harness during a turn: a line written to it, a message of ours handed to the model, a question
// about itself (control), and a step shown to the page.
use super::state::Turn;
use crate::base::*;
use crate::shared::code::CodeStep;
use crate::shared::runs::Queued;
use crate::shared::types::{ChatEvent, Part, Picture};
use tokio::sync::oneshot;

pub fn write(t: &Turn, o: &Value) {
    t.input.write(o);
}

/// A step as the answer keeps it.
pub fn step(t: &Turn, id: &str) -> Option<CodeStep> {
    t.r.parts.borrow().iter().rev().find_map(|p| match p {
        Part::Code(s) if s.id == id => Some(s.clone()),
        _ => None,
    })
}
/// Changes a step where the answer keeps it (taken out meanwhile: nothing is borrowed while `f` runs).
pub fn edit<R>(t: &Turn, id: &str, f: impl FnOnce(&mut CodeStep) -> R) -> Option<R> {
    let (at, mut s) = {
        let mut parts = t.r.parts.borrow_mut();
        let at = parts.iter().rposition(|p| matches!(p, Part::Code(s) if s.id == id))?;
        let Part::Code(s) = &mut parts[at] else { return None };
        (at, std::mem::take(s))
    };
    let out = f(&mut s);
    let mut parts = t.r.parts.borrow_mut();
    match parts.get_mut(at) {
        Some(Part::Code(p)) if p.id.is_empty() => *p = s,
        // (Moved meanwhile: found again.)
        _ => {
            if let Some(Part::Code(p)) = parts.iter_mut().rev().find(|p| matches!(p, Part::Code(x) if x.id.is_empty()))
            {
                *p = s;
            }
        }
    }
    Some(out)
}
pub fn show(t: &Turn, id: &str) {
    if let Some(part) = step(t, id) {
        (t.r.send)(ChatEvent::Code { part });
    }
}

pub fn say(t: &Turn, content: Vec<Value>, q: Option<Queued>) {
    let uuid = js::uuid();
    {
        let mut s = t.s.borrow_mut();
        s.sent.insert(uuid.clone(), q);
        s.untaken.push(uuid.clone());
    }
    write(t, &json!({ "type": "user", "message": { "role": "user", "content": content }, "uuid": uuid }));
}

pub fn pictures(images: Option<&[Picture]>) -> Vec<Value> {
    images
        .unwrap_or(&[])
        .iter()
        .map(|i| json!({ "type": "image", "source": { "type": "base64", "media_type": i.kind, "data": i.data } }))
        .collect()
}

/// Asks the harness something about itself; its answer, or None when none comes within `wait` ms.
pub async fn control(t: &Rc<Turn>, request: Value, wait: u64) -> Option<Value> {
    let id = js::uuid();
    let (tx, rx) = oneshot::channel();
    t.s.borrow_mut().asks.insert(id.clone(), tx);
    write(t, &json!({ "type": "control_request", "request_id": id, "request": request }));
    let said = tokio::time::timeout(std::time::Duration::from_millis(wait), rx).await;
    t.s.borrow_mut().asks.remove(&id);
    said.ok().and_then(Result::ok).flatten()
}
