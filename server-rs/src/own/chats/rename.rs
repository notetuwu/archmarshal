// Renaming a chat (chat_rename) and bringing one into the project on its folder (chat_to_project).
use super::helpers::*;
use super::pick::{me, named, pick_chat};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::paths::{basename, resolve};
use crate::own::project_pick::known;
use crate::own::tools::*;
use crate::own::wheres::{Around, Wanted, place_of};
use crate::refuse;
use crate::shared::types::{Chat, Made};
use crate::store::{read_chat, write_chat};

/// The chat meant: "this" (or, where `empty_is_this`, nothing) is this chat.
fn which_chat(a: &Args, ctx: &OwnContext, empty_is_this: bool) -> Res<Option<Chat>> {
    let said = text(a.get("chat"), 200);
    let me = me(ctx);
    if said.to_lowercase() == "this" || (empty_is_this && said.is_empty()) {
        return Ok(me);
    }
    pick_chat(me.as_ref(), a.get("chat")).map(Some)
}

pub fn rename() -> OwnTool {
    OwnTool {
        name: "chat_rename",
        label: ["Rename a chat", "Renaming a chat", "Renamed a chat"],
        about: Some(|a| text(a.get("name"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Gives a chat a new name (this chat too). The user is asked first.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "chat": str("The chat's id or title; \"this\" for this chat."), "name": str("Its new name.") },
            "required": ["chat", "name"],
        }),
        run: run(|a, ctx| async move {
            let c = which_chat(&a, &ctx, false)?;
            let name = text(a.get("name"), 80);
            let Some(c) = c else { refuse!("This chat isn't there any more.") };
            if name.is_empty() {
                refuse!("Say the new name (name).");
            }
            if name == c.title {
                return done(format!("The chat is called \"{name}\" already."));
            }
            let ask = if c.id == ctx.chat_id {
                format!("Rename this chat (\"{}\") to \"{name}\"?", c.title)
            } else {
                format!("Rename {} to \"{name}\"?", named(&c))
            };
            Ok(Proposal::new(ask, async move {
                let Some(mut now) = read_chat(&c.id) else { refuse!("That chat isn't there any more.") };
                let was = std::mem::replace(&mut now.title, name.clone());
                write_chat(&now)?;
                crate::runs::projects_changed(&ctx.chat_id, &format!("Renamed the chat {name}"));
                Ok(OwnResult::text(format!("The chat \"{was}\" is called \"{name}\" now.")))
            })
            .into())
        }),
    }
}

pub fn into_project() -> OwnTool {
    OwnTool {
        name: "chat_to_project",
        label: ["Put a chat in a project", "Putting a chat in a project", "Put a chat in a project"],
        about: Some(|a| text(a.get("chat"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Does what the left bar's \"Make it a project\" does: a chat in code mode that isn't in a project becomes a chat of the project on the folder it works in (the one there is, or a new project made on that folder). Only that: a chat can't be moved to a project on another folder, nor out of a project. The user is asked first.".into(),
        parameters: json!({ "type": "object", "properties": { "chat": str("The chat's id or title; \"this\" (default) for this chat.") } }),
        run: run(into_run),
    }
}

async fn into_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let Some(c) = which_chat(&a, &ctx, true)? else { refuse!("This chat isn't there any more.") };
    let who = if c.id == ctx.chat_id { "This chat".to_string() } else { format!("\"{}\"", c.title) };
    if let Some(was) = project_of(&c) {
        refuse!(
            "{who} is in the project \"{}\" already. A chat can't be moved out of a project or into another.",
            was.name
        );
    }
    let Some(folder) = c.code.as_ref().map(|x| x.folder.clone()).filter(|f| !f.is_empty()) else {
        refuse!(
            "{who} doesn't work in a folder, so it can't be a chat of a project. Start a chat in the project instead (chat_start with project)."
        );
    };
    let around = Around { projects: known(), data: files::text(crate::store::data()), home: None, system: None };
    let place = place_of(&Wanted { folder: Value::String(folder), ..Wanted::default() }, &around)?;
    if !place.exists {
        refuse!("The folder {} the chat worked in isn't there any more.", place.folder);
    }
    let which = if c.id == ctx.chat_id { "this chat".to_string() } else { format!("the chat \"{}\"", c.title) };
    let ask = match &place.project {
        Some(p) => format!("Move {which} into the project \"{}\" (it works in its folder, {})?", p.name, place.folder),
        None => format!(
            "Make the folder {} a project \"{}\", with {which} as its first chat?",
            place.folder,
            basename(&place.folder)
        ),
    };
    Ok(Proposal::new(ask, async move {
        let now = read_chat(&c.id);
        let in_one = |n: &Chat| n.project.as_deref().is_some_and(|p| crate::projects::read_project(p).is_some());
        let Some(now) = now.filter(|n| !in_one(n)) else {
            refuse!("That chat is in a project meanwhile: nothing was changed.");
        };
        let f = now.code.as_ref().map(|x| x.folder.clone()).unwrap_or_default();
        if resolve(&f).to_lowercase() != place.folder.to_lowercase() {
            refuse!("That chat works in another folder now: nothing was changed. Ask again.");
        }
        let p = crate::projects::chat_to_project(&now.id).await?;
        crate::runs::projects_changed(&ctx.chat_id, &format!("Put the chat {} in the project {}", now.title, p.name));
        let mut big = which.chars();
        let which = big.next().map(|f| f.to_uppercase().chain(big).collect::<String>()).unwrap_or_default();
        Ok(OwnResult::made(
            format!(
                "{which} is a chat of the project \"{}\" ({}) now. The chat shows a card that opens the project: say so, and don't go there for the user.",
                p.name, p.folder
            ),
            Made::Project { id: p.id, name: p.name, folder: p.folder },
        ))
    })
    .into())
}
