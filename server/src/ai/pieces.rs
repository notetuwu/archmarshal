// The tool calls of an answer from the OpenAI chat API, pieced together from the deltas they stream in.
use super::ToolCall;
use crate::base::*;

#[derive(Default)]
struct Slot {
    index: u64,
    id: String,
    name: String,
    args: String,
    extra: Option<Value>,
}
#[derive(Default)]
pub struct Pieces(Vec<Slot>);

impl Pieces {
    pub fn add(&mut self, delta: &Value) {
        for c in delta.get("tool_calls").and_then(Value::as_array).into_iter().flatten() {
            let index = c.get("index").and_then(Value::as_u64).unwrap_or(0);
            let said = |at: &str| c.pointer(at).filter(|x| js::truthy(x)).map(js::text).unwrap_or_default();
            let (id, name) = (said("/id"), said("/function/name"));
            // (Gemini gives calls made together one index: a name with another id is a call of its own.)
            let had = self.0.iter().rposition(|s| s.index == index).filter(|i| {
                let s = &self.0[*i];
                name.is_empty() || id.is_empty() || s.id.is_empty() || s.id == id
            });
            let at = had.unwrap_or_else(|| {
                self.0.push(Slot { index, ..Slot::default() });
                self.0.len() - 1
            });
            let slot = &mut self.0[at];
            if !id.is_empty() {
                slot.id = id;
            }
            slot.name.push_str(&name);
            slot.args.push_str(&said("/function/arguments"));
            if let Some(x) = c.get("extra_content").filter(|x| js::truthy(x)) {
                slot.extra = Some(x.clone());
            }
        }
    }
    pub fn done(mut self) -> Vec<ToolCall> {
        self.0.sort_by_key(|s| s.index);
        let named = self.0.into_iter().filter(|c| !c.name.is_empty());
        named
            .map(|c| {
                // (Arguments that can't be read are left empty: the tool says what's missing.)
                let text = if c.args.is_empty() { "{}" } else { &c.args };
                let args = serde_json::from_str::<Value>(text).ok().and_then(|v| v.as_object().cloned());
                let id = if c.id.is_empty() { js::uuid()[..8].to_string() } else { c.id };
                ToolCall { id, name: c.name, args: args.unwrap_or_default(), extra: c.extra }
            })
            .collect()
    }
}
