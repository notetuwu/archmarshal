// Every one of Archmarshal's own tools, and calling one for a chat: asked first when it changes something (in the
// chat, in code mode's step, or aloud by the conductor, confirmed with change_confirm).
use super::confirm::{aloud, confirm, propose};
use super::types::*;
use crate::apps::AskPerson;
use crate::base::*;
use crate::own::{ChatAllow, Kind, OwnContext};
use crate::refuse;
use crate::shared::code::CodeAllow;
use crate::store::read_chat;
use std::cell::RefCell;

thread_local! {
    static TOOLS: RefCell<Option<Rc<Vec<Rc<OwnTool>>>>> = const { RefCell::new(None) };
}
/// Every one of Archmarshal's own tools (made once).
pub fn all_tools() -> Rc<Vec<Rc<OwnTool>>> {
    if let Some(t) = TOOLS.with_borrow(Clone::clone) {
        return t;
    }
    let mut all = vec![];
    all.extend(crate::own::projects::tools());
    all.extend(crate::own::chats::tools());
    all.extend(crate::own::git::tools());
    all.extend(crate::own::automations::tools());
    all.extend(crate::own::models::tools());
    all.extend(crate::own::settings::tools());
    all.extend(crate::own::apps::tools());
    all.extend(crate::own::terminals::tools());
    all.extend(crate::own::websearch::tools());
    all.extend(crate::own::skills::tools());
    all.extend(crate::own::screen::tools());
    all.extend(crate::uia::tools());
    all.push(confirm());
    let all = Rc::new(all.into_iter().map(Rc::new).collect::<Vec<_>>());
    TOOLS.set(Some(all.clone()));
    all
}

/// The tools a kind of chat is given.
pub fn own_tools(kind: Kind) -> Vec<Rc<OwnTool>> {
    all_tools()
        .iter()
        .filter(|t| {
            t.kinds.contains(&kind)
                && (t.name != "screen_look" || crate::own::screen::camera().ready())
                // (The desktop tools are Windows' UI Automation; elsewhere they aren't offered at all.)
                && (!t.name.starts_with("desktop_") || crate::uia::ready())
        })
        .cloned()
        .collect()
}

/// Calls a tool for a chat, asking the person first when it changes something (see mod.rs). `ask`: how this chat asks
/// and waits (chat, code); the conductor's way needs none.
pub async fn call_own(name: &str, args: Args, ctx: OwnContext, ask: Option<AskPerson>) -> Res<OwnResult> {
    let Some(tool) = own_tools(ctx.kind).into_iter().find(|t| t.name == name) else {
        refuse!("There is no tool {name} here.");
    };
    if tool.risk == Risk::Reads {
        return match (tool.run)(args, ctx).await? {
            Answer::Done(r) => Ok(r),
            Answer::Ask(_) => bail!("{name} is marked as only reading, but wants to change something."),
        };
    }
    ask_first(name, args, ctx, tool.run.clone(), ask).await
}

/// The asking above, for a tool that changes something: its `run` checks and answers a Proposal (or an answer, when
/// there's nothing to ask). Also for tools outside this registry that must be asked the same way (Mail's sending): in
/// conversation mode change_confirm carries their proposal out too.
pub async fn ask_first(name: &str, args: Args, ctx: OwnContext, run: Run, ask: Option<AskPerson>) -> Res<OwnResult> {
    let p = match run(args.clone(), ctx.clone()).await? {
        Answer::Done(r) => return Ok(r),
        Answer::Ask(p) => p,
    };
    // (The chat's mode, for the terminals and looking at the screen: they alone say `free`. A code chat's is the
    // harness's own (Edit automatically counts as Auto, Bypass as Bypass; Plan and Keep going never run one unasked).
    // Never in a turn that isn't the person's own. By voice too, as the person set it: they chose Bypass to be left
    // alone, and asking aloud every time made conversation mode useless for working the desktop.)
    let allow = if !ctx.by_person {
        None
    } else if ctx.kind == Kind::Code {
        match read_chat(&ctx.chat_id).and_then(|c| c.code).map(|c| c.allow) {
            Some(CodeAllow::Edits) => Some(ChatAllow::Edits),
            Some(CodeAllow::All) => Some(ChatAllow::All),
            _ => None,
        }
    } else {
        ctx.allow
    };
    if let Some(free) = p.free
        && (allow == Some(ChatAllow::All) || (allow == Some(ChatAllow::Edits) && free == ChatAllow::Edits))
    {
        return (p.go)().await;
    }
    if ctx.kind == Kind::Talk {
        let text = aloud(&p.ask);
        propose(&ctx.chat_id, name, args, p.ask, run);
        return Ok(OwnResult::text(text));
    }
    let Some(ask) = ask else {
        return Err(refused(
            "The user can't be asked for their OK here, so this wasn't done. Tell them to ask for it in a chat.",
        ));
    };
    if !ask(p.ask).await? {
        return Ok(OwnResult::text(
            "The user said no: nothing was done. Don't try to get it done another way; ask them what they'd like instead.",
        ));
    }
    (p.go)().await
}

/// What a step of a tool says (code mode's step, the trail's line): None when it isn't one of these.
pub fn own_label(name: &str, args: Option<&Args>, tense: crate::own::Tense) -> Option<String> {
    let tools = all_tools();
    let t = tools.iter().find(|x| x.name == name)?;
    let about = match (args, t.about) {
        (Some(a), Some(f)) => js::cut(&js::one_line(&f(a)), 60).to_string(),
        _ => String::new(),
    };
    let label = t.label[tense as usize];
    Some(if about.is_empty() { label.to_string() } else { format!("{label}: {about}") })
}
