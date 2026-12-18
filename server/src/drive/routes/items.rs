// A drive's folders listed and changed: made, renamed, moved, deleted, written, uploaded to, shown in Explorer.
use super::{Ctx, items, ok, string_of, text_or};
use crate::base::*;
use crate::drive::activity::{NewEvent, record_activity, under};
use crate::drive::files::{ListOpts, list, mkdir, move_items, rename, trash};
use crate::drive::files_write::{reveal, save_upload, write_text};
use crate::drive::safe::segments;
use crate::share::{follow_move, shares_changed};

fn event(drive: &str, rel: String, what: &str, detail: Option<String>) -> NewEvent {
    NewEvent { drive: drive.into(), rel, who: None, what: what.into(), detail }
}

/// Listing and changing. None when the request isn't one of these.
pub async fn routes(c: &Ctx<'_>) -> Res<Option<Reply>> {
    let q = |k: &str| c.req.q(k);
    let r = match (c.m, c.route) {
        ("GET", "/list") => {
            let o = ListOpts { q: q("q"), ..ListOpts::default() };
            let entries = list(&c.drive()?.path, &q("dir"), o).await?;
            ok(&json!({ "dir": q("dir"), "entries": entries }))?
        }
        ("GET", "/children") => {
            let all = list(&c.drive()?.path, &q("dir"), ListOpts::default()).await?;
            ok(&json!({ "children": all.into_iter().filter(|e| e.dir).collect::<Vec<_>>() }))?
        }
        ("POST", "/mkdir") => {
            let b = c.req.json().await?;
            ok(&json!({ "name": mkdir(&c.drive()?.path, &text_or(&b["dir"]), &text_or(&b["name"])).await? }))?
        }
        ("POST", "/rename") => {
            let b = c.req.json().await?;
            let d = c.drive()?;
            let (dir, from) = (text_or(&b["dir"]), text_or(&b["from"]));
            let to = rename(&d.path, &dir, &from, &text_or(&b["to"])).await?;
            // (Who it's shared with, and who it's closed to, goes along.)
            follow_move(&d.id, &under(&dir, &from), &under(&dir, &to));
            go(shares_changed());
            // (The event stays with the thing under its new name, saying what it was called before.)
            record_activity(event(&d.id, under(&dir, &to), "rename", Some(from)));
            ok(&json!({ "name": to }))?
        }
        ("POST", "/move") => {
            let b = c.req.json().await?;
            let names = items(&b);
            let d = c.drive()?;
            if names.is_empty() {
                return Err(fail!(400; "Say what to move."));
            }
            let (from, to) = (text_or(&b["from"]), text_or(&b["to"]));
            let moved = move_items(&d.path, &from, &names, &to).await?;
            for (name, now) in &moved {
                follow_move(&d.id, &under(&from, name), &under(&to, now));
            }
            go(shares_changed());
            for (_, now) in &moved {
                record_activity(event(&d.id, under(&to, now), "move", Some(from.clone())));
            }
            ok(&json!({ "moved": moved.iter().map(|m| &m.0).collect::<Vec<_>>() }))?
        }
        ("POST", "/delete") => {
            let names = items(&c.req.json().await?);
            let d = c.drive()?;
            if names.is_empty() {
                return Err(fail!(400; "Say what to delete."));
            }
            let moved = trash(&d.path, &names).await?;
            for rel in &moved {
                record_activity(event(&d.id, rel.clone(), "delete", None));
            }
            ok(&json!({ "moved": moved }))?
        }
        ("POST", "/write") => {
            let b = c.req.json().await?;
            let content = if b["content"].is_null() { String::new() } else { string_of(&b["content"]) };
            let create = b["create"] == json!(true);
            let name =
                write_text(&c.drive()?.path, &text_or(&b["dir"]), &text_or(&b["name"]), &content, create).await?;
            ok(&json!({ "name": name }))?
        }
        ("POST", "/upload") => {
            let d = c.drive()?;
            let dir = q("dir");
            let (name, size) = save_upload(&d.path, &dir, &q("name"), c.req).await?;
            record_activity(event(&d.id, under(&dir, &name), "upload", None));
            ok(&json!({ "name": name, "size": size }))?
        }
        ("POST", "/reveal") => {
            if !c.local {
                return Err(fail!(403; "That opens a window on the computer: only from the computer itself."));
            }
            let b = c.req.json().await?;
            let d = c.drive()?;
            let parts = segments(&b["path"])?;
            reveal(&crate::drive::safe::resolve_parts(&d.path, &parts)?).await;
            ok(&json!({ "ok": true }))?
        }
        _ => None,
    };
    Ok(r)
}
