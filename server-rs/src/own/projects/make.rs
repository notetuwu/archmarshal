// project_make: a project on a folder that exists, or on a new, empty one it makes; where is checked (wheres.rs)
// before the person is asked and again before it's made.
use crate::base::*;
use crate::own::paths::basename;
use crate::own::project_pick::{changed, known, made_of, str, text};
use crate::own::tools::*;
use crate::own::wheres::{Around, Place, Wanted, place_of};
use crate::projects::{make_project, project_list};
use crate::refuse;
use crate::shared::projects::Project;

fn around() -> Around {
    Around { projects: known(), data: files::text(crate::store::data()), home: None, system: None }
}
fn project_of(place: &Place) -> Option<Project> {
    let id = &place.project.as_ref()?.id;
    project_list().into_iter().find(|x| &x.id == id)
}

pub fn make() -> OwnTool {
    OwnTool {
        name: "project_make",
        label: ["Make a project", "Making a project", "Made a project"],
        about: Some(|a| {
            let n = text(a.get("name"), 200);
            if !n.is_empty() {
                return n;
            }
            let n = text(a.get("folder_name"), 200);
            if !n.is_empty() {
                return n;
            }
            basename(&text(a.get("folder"), 500))
        }),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Makes a project in Archmarshal: on a folder that exists, or on a new, empty folder it makes (in a parent folder, or at a full path). The user is asked first, with the exact folder and name; nothing is deleted or overwritten. A folder that already is a project answers with that project. Use projects_list first to find where the user's projects sit when they speak of \"my code folder\". Afterwards say what was made; the chat shows a card that opens the project.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "name": str("The project's name, as the user will see it in the left bar. Left out: the folder's name."),
                "folder": str("The folder's full path (C:\\Users\\…\\code\\invoices): one that exists, or a new one to make (its parent must exist). Or give parent instead."),
                "parent": str("The full path of the folder to make the new folder in (often where the user's projects sit, from projects_list)."),
                "folder_name": str("With parent: the new folder's name. Left out: the project's name."),
            },
        }),
        run: run(make_run),
    }
}

async fn make_run(a: Args, ctx: crate::own::OwnContext) -> Res<Answer> {
    let name = text(a.get("name"), 80);
    let folder_name = text(a.get("folder_name"), 120);
    let wanted = Wanted {
        folder: a.get("folder").cloned().unwrap_or(Value::Null),
        parent: a.get("parent").cloned().unwrap_or(Value::Null),
        name: Value::String(if folder_name.is_empty() { name.clone() } else { folder_name }),
    };
    let place = place_of(&wanted, &around())?;
    if place.project.is_some() {
        let Some(p) = project_of(&place) else { bail!("The project is gone.") };
        return Ok(OwnResult::made(
            format!(
                "{} already is the project \"{}\" (id {}): nothing was made. The chat shows a card that opens it.",
                p.folder, p.name, p.id
            ),
            made_of(&p),
        )
        .into());
    }
    let named = if name.is_empty() { basename(&place.folder) } else { name };
    let ask = if place.exists {
        format!("Make a project \"{named}\" on the folder {}?", place.folder)
    } else {
        format!("Make the folder {} and a project \"{named}\" on it?", place.folder)
    };
    Ok(Proposal::new(ask, async move {
        // (Checked again: things may have changed while the user was asked.)
        let now = place_of(&wanted, &around())?;
        if now.project.is_some() {
            let Some(p) = project_of(&now) else { bail!("The project is gone.") };
            return Ok(OwnResult::made(
                format!("{} became the project \"{}\" meanwhile: nothing was made.", p.folder, p.name),
                made_of(&p),
            ));
        }
        if now.folder.to_lowercase() != place.folder.to_lowercase() {
            refuse!("The folder isn't the one the user was asked about any more: nothing was made. Ask again.");
        }
        if !now.exists {
            if let Err(e) = std::fs::create_dir(&now.folder) {
                let code = err::code(&e);
                if code == "EEXIST" {
                    refuse!(
                        "Something named {} appeared there meanwhile: nothing was made. Ask the user again.",
                        basename(&now.folder)
                    );
                }
                refuse!("The folder couldn't be made ({code}): nothing was made.");
            }
        } else if !place.exists {
            refuse!("{} appeared meanwhile: nothing was made. Ask the user again.", now.folder);
        }
        let p = make_project(&now.folder, &named)?;
        changed(&ctx, &format!("Made the project {}", p.name));
        let text = if now.exists {
            format!(
                "Made the project \"{}\" (id {}) on the folder {}. It's in the left bar under Projects, and the chat shows a card that opens it: tell the user in a sentence, and don't go there for them.",
                p.name, p.id, p.folder
            )
        } else {
            format!(
                "Made the folder {} (empty) and the project \"{}\" (id {}) on it. It's in the left bar under Projects, and the chat shows a card that opens it: tell the user in a sentence, and don't go there for them.",
                p.folder, p.name, p.id
            )
        };
        Ok(OwnResult::made(text, made_of(&p)))
    })
    .into())
}
