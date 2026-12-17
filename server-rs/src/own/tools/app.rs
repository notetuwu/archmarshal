// Archmarshal's own tools as a built-in app (a plain chat in agent mode, the conductor) and as the MCP server lists
// them to a code chat.
use super::registry::{call_own, own_tools};
use super::types::*;
use crate::apps::{AskPerson, LiveApp, LiveTool, RunContext, ToolDone};
use crate::base::*;
use crate::own::{ChatAllow, Kind, OwnContext, OwnModel};
use crate::shared::protocol::ToolResult;
use crate::shared::types::Grants;

/// The tools as a built-in app, for a plain chat in agent mode or the conductor.
pub fn own_app(kind: Kind, by_person: bool, allow: Option<ChatAllow>, model: Option<OwnModel>) -> LiveApp {
    let tools = own_tools(kind)
        .into_iter()
        .map(|t| {
            let (said, name) = (t.saying, t.name);
            let label = t.label[1];
            let model = model.clone();
            LiveTool {
                name: name.into(),
                label: label.into(),
                description: t.description.clone(),
                parameters: t.parameters.clone(),
                hidden: false,
                listed: None,
                saying: Some(Rc::new(move |a: &Args| {
                    let s = said.map(|f| f(a)).unwrap_or_default();
                    if s.is_empty() { label.to_string() } else { s }
                })),
                run: Rc::new(move |args: Args, rc: RunContext| {
                    let ctx = OwnContext {
                        chat_id: rc.context.chat.clone(),
                        kind,
                        allow,
                        by_person,
                        model: model.clone(),
                        signal: Some(rc.signal.clone()),
                    };
                    Box::pin(async move {
                        match call_own(name, args, ctx, rc.ask.clone()).await {
                            Ok(r) => Ok(done_of(r)),
                            Err(e) if e.is("OwnRefused") => Err(e),
                            Err(e) => Err(Fail::new(format!("That didn't work: {}", e.message))),
                        }
                    })
                }),
            }
        })
        .collect();
    LiveApp {
        id: "archmarshal".into(),
        name: "Archmarshal".into(),
        description: "Archmarshal itself: its projects".into(),
        icon: "folder".into(),
        guide: super::guide::own_guide(kind),
        built_in: true,
        url: String::new(),
        page: String::new(),
        version: String::new(),
        enabled: true,
        running: true,
        problem: String::new(),
        wants: vec![],
        restart: false,
        examples: vec![],
        grants: Grants { models: false, gmail: false, drive: false, cloud: false },
        launch: None,
        offered_to: None,
        tools: Rc::new(tools),
    }
}
fn done_of(r: OwnResult) -> ToolDone {
    ToolDone {
        result: ToolResult { text: r.text, ..ToolResult::default() },
        made: r.made,
        pictures: r.pictures.unwrap_or_default(),
    }
}

/// The tools as the MCP server lists them to a code chat: { name, description, inputSchema }.
pub fn own_mcp_tools() -> Vec<Value> {
    own_tools(Kind::Code)
        .iter()
        .map(|t| json!({ "name": t.name, "description": t.description, "inputSchema": t.parameters }))
        .collect()
}
pub fn is_own_mcp(name: &str) -> bool {
    own_tools(Kind::Code).iter().any(|t| t.name == name)
}
/// A code chat's call (code/mcp): its answer; what it made also waits for the harness's step (ask.rs). `ask` None:
/// nobody can be asked, as in Keep going; `signal`: the run's end.
pub async fn own_mcp_call(
    chat_id: &str,
    name: &str,
    args: Args,
    ask: Option<AskPerson>,
    signal: Option<&Signal>,
) -> Res<ToolDone> {
    let ctx = OwnContext {
        chat_id: chat_id.into(),
        kind: Kind::Code,
        allow: None,
        by_person: crate::runs::turn_by_person(chat_id),
        model: None,
        signal: signal.cloned(),
    };
    let r = call_own(name, args, ctx, ask).await?;
    if let Some(m) = &r.made {
        crate::own::ask::note_made(chat_id, name, m.clone());
    }
    Ok(done_of(r))
}
