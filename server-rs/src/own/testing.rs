// For the own tools' tests: a context, a person who says yes or no (and what they were asked), and a call by name.
use super::tools::{Args, OwnResult, call_own};
use super::{Kind, OwnContext};
use crate::apps::AskPerson;
use crate::base::*;
use std::cell::RefCell;

pub fn ctx(chat_id: &str, kind: Kind, by_person: bool) -> OwnContext {
    OwnContext { chat_id: chat_id.into(), kind, allow: None, by_person, model: None, signal: None }
}
/// What the person was asked, in order.
#[derive(Clone, Default)]
pub struct Asked(pub Rc<RefCell<Vec<String>>>);
impl Asked {
    /// A person who answers `yes` to everything, noting the question.
    pub fn says(&self, yes: bool) -> Option<AskPerson> {
        let me = self.0.clone();
        Some(Rc::new(move |q: String| {
            me.borrow_mut().push(q);
            Box::pin(async move { Ok(yes) })
        }))
    }
    pub fn get(&self, i: usize) -> String {
        self.0.borrow().get(i).cloned().unwrap_or_default()
    }
    pub fn len(&self) -> usize {
        self.0.borrow().len()
    }
    pub fn clear(&self) {
        self.0.borrow_mut().clear();
    }
}
pub fn args(v: Value) -> Args {
    v.as_object().cloned().unwrap_or_default()
}
pub async fn call(name: &str, a: Value, c: OwnContext, ask: Option<AskPerson>) -> Res<OwnResult> {
    call_own(name, args(a), c, ask).await
}
/// The message of a call that failed (and that it was a refusal); "" when it didn't fail.
pub async fn refusal(name: &str, a: Value, c: OwnContext, ask: Option<AskPerson>) -> String {
    match call(name, a, c, ask).await {
        Ok(r) => format!("(not refused: {})", r.text),
        Err(e) if e.is("OwnRefused") => e.message,
        Err(e) => format!("(failed otherwise: {})", e.message),
    }
}

/// A project written straight into the data folder (making one through crate::projects reaches code's workspace).
pub fn seed_project(id: &str, name: &str, folder: &str) {
    let dir = crate::store::data().join("projects");
    std::fs::create_dir_all(&dir).unwrap();
    let p = json!({ "id": id, "name": name, "folder": folder, "chats": [], "createdAt": 1, "updatedAt": 1, "defaults": { "model": "", "allow": "ask" } });
    std::fs::write(dir.join(format!("{id}.json")), p.to_string()).unwrap();
}
