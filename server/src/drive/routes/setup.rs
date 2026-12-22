// The drives themselves, the pinned folders, and the colours folders wear (folder_colours.rs).
use super::{Ctx, ok, text_or};
use crate::base::*;
use crate::drive::folder_colours::{clear_folder_colour, folder_colour, folder_colours_json, set_folder_colour};
use crate::drive::private::SYSTEM_DISK;
use crate::drive::remote::{add_remote, change_remote, remotes, remove_remote};
use crate::drive::safe::{segments, segments_of};
use crate::drive::store::*;
use crate::shared::drive::DriveState;

/// The drives of this computer, then those shared with the person, and the pins.
fn state() -> DriveState {
    let mut s = (*settings()).clone();
    s.drives.extend(remotes().iter().map(|r| r.info()));
    s
}

/// Drives, pins and folder colours. None when the request isn't one of these.
pub async fn routes(c: &Ctx<'_>) -> Res<Option<Reply>> {
    let (m, route, q) = (c.m, c.route, |k: &str| c.req.q(k));
    let r = match (m, route) {
        ("GET", "/state") => ok(&state())?,
        ("GET", "/available") => ok(&json!({ "available": available_drives(), "system": *SYSTEM_DISK }))?,
        ("POST", "/drives") => {
            let b = c.req.json().await?;
            ok(&add_drive(&text_or(&b["name"]), &text_or(&b["path"]))?)?
        }
        ("POST", "/drives/shared") => ok(&add_remote(&text_or(&c.req.json().await?["link"])).await?)?,
        ("DELETE", "/drives") => {
            if !remove_remote(&q("id"))? {
                remove_drive(&q("id"))?;
            }
            ok(&state())?
        }
        ("POST", "/drives/rename") => {
            let b = c.req.json().await?;
            let (id, name) = (text_or(&b["id"]), text_or(&b["name"]));
            if !change_remote(&id, Some(&name), None)? {
                rename_drive(&id, &name)?;
            }
            ok(&state())?
        }
        ("POST", "/drives/color") => {
            let b = c.req.json().await?;
            let id = text_or(&b["id"]);
            if !change_remote(&id, None, b["color"].as_str())? {
                set_color(&id, &b["color"])?;
            }
            ok(&state())?
        }
        ("POST", "/pin") => {
            let b = c.req.json().await?;
            ok(&add_pin(&text_or(&b["drive"]), &text_or(&b["rel"]))?)?
        }
        ("POST", "/unpin") => {
            remove_pin(&q("id"))?;
            ok(&state())?
        }
        // The colours folders wear: every colour of one drive, or one folder's; giving one and taking one away. The
        // colour is a hex string; the path goes through segments like every other path here.
        ("GET", "/folder-colours") => {
            let d = c.drive()?;
            match c.req.query("rel").filter(|r| !r.is_empty()) {
                None => ok(&json!({ "colours": folder_colours_json(&d.id) }))?,
                Some(rel) => ok(&json!({ "colour": folder_colour(&d.id, &segments_of(&rel)?.join("/")) }))?,
            }
        }
        ("PUT", "/folder-colours") => {
            let b = c.req.json().await?;
            let d = drive_of(&text_or(&b["drive"]))?;
            let rel = segments(&b["rel"])?.join("/");
            let Some(color) = b["color"].as_str().filter(|c| is_hex(c)) else {
                return Err(fail!(400; "A colour is #rrggbb."));
            };
            set_folder_colour(&d.id, &rel, &color.to_lowercase())?;
            ok(&json!({ "ok": true }))?
        }
        ("DELETE", "/folder-colours") => {
            let d = c.drive()?;
            clear_folder_colour(&d.id, &segments_of(&q("rel"))?.join("/"))?;
            ok(&json!({ "ok": true }))?
        }
        _ => None,
    };
    Ok(r)
}
