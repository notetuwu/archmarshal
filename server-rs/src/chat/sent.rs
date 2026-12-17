// What the model is sent in a turn's rounds, kept from round to round.

use super::prompt::sent_of;
use crate::base::*;
use crate::shared::types::{Chat, ModelMessage, ModelRole};
/// What the model is sent, kept from round to round: only what the history gained is added (a long conversation isn't
/// copied again for every round), unless something earlier in it changed.
#[derive(Default)]
pub struct Sent {
    msgs: Rc<Vec<ModelMessage>>,
    upto: usize,
    from: usize,
}
impl Sent {
    pub fn sync(&mut self, chat: &Chat, system: String, fresh: bool) -> Rc<Vec<ModelMessage>> {
        let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(chat.history.len());
        if fresh || self.msgs.is_empty() || from != self.from || chat.history.len() < self.upto {
            let mut v = Vec::with_capacity(chat.history.len() - from + 1);
            v.push(ModelMessage { role: ModelRole::System, content: system, ..ModelMessage::default() });
            v.extend(chat.history[from..].iter().map(sent_of));
            self.msgs = Rc::new(v);
        } else {
            let v = Rc::make_mut(&mut self.msgs);
            if v[0].content != system {
                v[0].content = system;
            }
            v.extend(chat.history[self.upto..].iter().map(sent_of));
        }
        (self.upto, self.from) = (chat.history.len(), from);
        self.msgs.clone()
    }
}
