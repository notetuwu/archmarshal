// A tool call a model wrote into its text instead of calling it: Qwen on llama.cpp does now and then, as
// <tool_call><function=name><parameter=key>value</parameter></function></tool_call> (or a JSON object in the tags), and
// the turn then ended with that as its answer, as if the model had stopped listening. What's written so is held back
// from the text as it streams (Hold) and taken for the call it is (calls).
use super::ToolCall;
use crate::base::*;

const OPEN: &str = "<tool_call>";

/// What of the text may be shown as it comes: all but a tool call, or the start of one that may be arriving.
#[derive(Default)]
pub struct Hold {
    shown: usize,
}
impl Hold {
    pub fn next<'a>(&mut self, all: &'a str) -> &'a str {
        let mut end = all.find(OPEN).unwrap_or(all.len());
        if end == all.len() {
            // (The end may be the start of the tag: "<tool".)
            for n in (1..OPEN.len()).rev() {
                if all.len() >= n && all.is_char_boundary(all.len() - n) && OPEN.starts_with(&all[all.len() - n..]) {
                    end = all.len() - n;
                    break;
                }
            }
        }
        let from = self.shown.min(end);
        self.shown = self.shown.max(end);
        &all[from..end]
    }
}

/// The text without the calls in it, and the calls.
pub fn calls(text: &str) -> (String, Vec<ToolCall>) {
    let mut out = vec![];
    for c in re!(r"<tool_call>\s*([\s\S]*?)\s*(?:</tool_call>|$)").captures_iter(text) {
        let body = c.get(1).map_or("", |m| m.as_str());
        if let Some(call) = xml(body).or_else(|| json_call(body)) {
            out.push(call);
        }
    }
    let rest = re!(r"<tool_call>[\s\S]*?(?:</tool_call>|$)").replace_all(text, "");
    (js::trim(&rest).to_string(), out)
}

fn xml(body: &str) -> Option<ToolCall> {
    let name = re!(r"<function=([^>\s]+)\s*>").captures(body)?.get(1)?.as_str().to_string();
    let mut args = Map::new();
    for p in re!(r"<parameter=([^>\s]+)\s*>\s*([\s\S]*?)\s*</parameter>").captures_iter(body) {
        let raw = p.get(2).map_or("", |m| m.as_str());
        let v = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| Value::String(raw.to_string()));
        args.insert(p[1].to_string(), v);
    }
    Some(ToolCall { id: js::uuid()[..8].to_string(), name, args, extra: None })
}

fn json_call(body: &str) -> Option<ToolCall> {
    let v: Value = serde_json::from_str(body).ok()?;
    let name = v.get("name")?.as_str()?.to_string();
    let args =
        v.get("arguments").or_else(|| v.get("parameters")).and_then(Value::as_object).cloned().unwrap_or_default();
    Some(ToolCall { id: js::uuid()[..8].to_string(), name, args, extra: None })
}

#[test]
fn a_written_call_is_taken_for_one() {
    let text = "Now I'll paste it.<tool_call>\n<function=desktop_act>\n<parameter=window>\nPaint\n</parameter>\n<parameter=actions>\n[{\"do\": \"key\", \"key\": \"ctrl+v\"}]\n</parameter>\n</function>\n</tool_call>";
    let (rest, calls) = calls(text);
    assert_eq!(rest, "Now I'll paste it.");
    assert_eq!(calls[0].name, "desktop_act");
    assert_eq!(calls[0].args["window"], "Paint");
    assert_eq!(calls[0].args["actions"][0]["key"], "ctrl+v");
    let (_, j) =
        calls_of("<tool_call>{\"name\": \"desktop_read\", \"arguments\": {\"window\": \"Paint\"}}</tool_call>");
    assert_eq!(j[0].args["window"], "Paint");
    let mut h = Hold::default();
    assert_eq!(h.next("Hi <tool"), "Hi ");
    assert_eq!(h.next("Hi <tool_call><function=x>"), "");
    assert_eq!(h.next("Hi <tool_call><function=x>"), "", "nothing of a call, however long it gets");
    let mut h = Hold::default();
    assert_eq!(h.next("Hello"), "Hello");
    assert_eq!(h.next("Hello there"), " there");
}
#[cfg(test)]
fn calls_of(t: &str) -> (String, Vec<ToolCall>) {
    calls(t)
}
