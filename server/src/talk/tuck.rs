// The conversation's tools with the rarely needed ones tucked into a list (tools_show, tools_use), so a spoken answer
// waits less on reading them.
use super::app::{said, str_param, tool};
use crate::apps::{LiveApp, LiveTool};
use crate::base::*;

/// Archmarshal's own tools the conversation has at hand; the others are in the list (tuck).
const AT_HAND: &[&str] = &[
    "go_to",
    "terminal_run",
    "screen_look",
    "chats_list",
    "chat_read",
    "chat_send",
    "chat_stop",
    "projects_list",
    "settings_read",
    "setting_change",
    "change_confirm",
    // (The desktop's: a conversation is often had while working in another program, and these must be quick.)
    "desktop_read",
    "desktop_act",
    "desktop_open",
    "desktop_point",
    "desktop_windows",
    "desktop_window",
];
/// An app whose tools' descriptions are longer than this (in characters) has them in the list.
const BIG_APP: usize = 8000;
fn size_of(t: &LiveTool) -> usize {
    js::len(&t.name) + js::len(&t.description) + js::len(&js::json(&t.parameters))
}
/// A tool's description's first sentence, short.
fn first(t: &LiveTool) -> String {
    let d = &t.description;
    let mut prev = ' ';
    let end = d
        .char_indices()
        .find(|&(_, c)| {
            let cut = c == '\n' || (c.is_whitespace() && matches!(prev, '.' | ':' | ';'));
            prev = c;
            cut
        })
        .map_or(d.len(), |(i, _)| i);
    let s = &d[..end];
    let s = s.strip_suffix(['.', ':', ';']).unwrap_or(s);
    js::cut(s, 70).to_string()
}

/// The conversation's tools, with the ones it rarely needs kept as a list of names: what the model reads before its
/// first word is most of what a spoken answer waits for (93 tools were 27,000 tokens on 2026-12-14, 13 s of reading,
/// the trip planner's half of it). Nothing is taken away: `tools_show` tells how a listed tool is called, and
/// `tools_use` calls it (chat/ takes it for a call of that tool itself, so it's shown, asked and answered as ever). The
/// answer of tools_show is added at the end, where adding costs little; the tools given never change because of it.
pub fn tuck(apps: Vec<LiveApp>) -> Vec<LiveApp> {
    let mut listed: Vec<(String, Vec<LiveTool>)> = vec![];
    let out: Vec<LiveApp> = apps
        .into_iter()
        .map(|a| {
            let shown = a.tools.iter().filter(|t| !t.hidden);
            let away: Vec<&LiveTool> = if a.id == "archmarshal" {
                shown.filter(|t| !AT_HAND.contains(&t.name.as_str())).collect()
            } else if a.id == "skills" || (a.id != "tasks" && shown.clone().map(size_of).sum::<usize>() > BIG_APP) {
                shown.collect()
            } else {
                vec![]
            };
            if away.is_empty() {
                return a;
            }
            let names: Vec<String> = away.iter().map(|t| t.name.clone()).collect();
            listed.push((a.name.clone(), away.into_iter().cloned().collect()));
            let tools = a
                .tools
                .iter()
                .map(|t| {
                    if !t.hidden && names.contains(&t.name) {
                        LiveTool { listed: Some(true), ..t.clone() }
                    } else {
                        t.clone()
                    }
                })
                .collect();
            LiveApp { tools: Rc::new(tools), ..a }
        })
        .collect();
    if listed.is_empty() {
        return out;
    }
    let all: Rc<Vec<LiveTool>> = Rc::new(listed.iter().flat_map(|(_, t)| t.iter().cloned()).collect());
    let list: Vec<String> = listed
        .iter()
        .map(|(name, tools)| {
            let each: Vec<String> = tools.iter().map(|t| format!("- {}: {}", t.name, first(t))).collect();
            format!("{name}:\n{}", each.join("\n"))
        })
        .collect();
    let mut show = tool(
        "tools_show",
        "Looking up a tool",
        format!(
            "Tells how tools of this list are called, before you use them with tools_use. You have all of these, too: never say you can't do something that is in here.\n{}",
            list.join("\n")
        ),
        json!({
            "type": "object",
            "properties": { "tools": { "type": "array", "items": { "type": "string" }, "description": "The names, one to four." } },
            "required": ["tools"],
        }),
        Rc::new(move |a, _| {
            let all = all.clone();
            Box::pin(async move {
                let names: Vec<String> = match a.get("tools") {
                    Some(Value::Array(l)) => l.iter().map(js::text).collect(),
                    v => re!(r"[\s,]+")
                        .split(&js::text(v.filter(|v| js::truthy(v)).unwrap_or(&Value::Null)))
                        .map(str::to_string)
                        .collect(),
                };
                let hit: Vec<&LiveTool> =
                    names.iter().take(4).filter_map(|n| all.iter().find(|t| &t.name == n)).collect();
                if hit.is_empty() {
                    bail!("None of those is in the list. Take the names as they stand there.");
                }
                let each: Vec<String> = hit
                    .iter()
                    .map(|t| {
                        format!("{}: {}\nArguments (JSON Schema): {}", t.name, t.description, js::json(&t.parameters))
                    })
                    .collect();
                Ok(said(format!(
                    "{}\n\nCall one with tools_use: its name as tool, its arguments as args.",
                    each.join("\n\n")
                )))
            })
        }),
    );
    let mut use_ = tool(
        "tools_use",
        "Using a tool",
        "Calls a tool of the list of tools_show. Look up how it's called first (tools_show), unless you did so earlier in this conversation.".into(),
        json!({
            "type": "object",
            "properties": {
                "tool": str_param("Its name."),
                "args": { "type": "object", "description": "Its arguments, as tools_show told them." },
            },
            "required": ["tool"],
        }),
        Rc::new(|_, _| Box::pin(async { Err(fail!("Say which tool (tool): a name from the list of tools_show.")) })),
    );
    let moment: crate::apps::Saying = Rc::new(|_| "One moment".to_string());
    show.saying = Some(moment.clone());
    use_.saying = Some(moment);
    let more = LiveApp {
        id: "tools".into(),
        name: "More tools".into(),
        description: "The tools used less often".into(),
        icon: "wrench".into(),
        guide: String::new(),
        tools: Rc::new(vec![show, use_]),
        ..out[0].clone()
    };
    let mut out = out;
    out.push(more);
    out
}
