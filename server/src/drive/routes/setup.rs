// The drives themselves, the pinned folders, and the colours folders wear (folder_colours.rs).
use super::{Ctx, ok, text_or};
use crate::base::*;
use crate::drive::folder_colours::{clear_folder_colour, folder_colour, folder_colours_json, set_folder_colour};
use crate::drive::private::SYSTEM_DISK;
use crate::drive::safe::{segments, segments_of};
use crate::drive::store::*;

/// Drives, pins and folder colours. None when the request isn't one of these.
pub async fn routes(c: &Ctx<'_>) -> Res<Option<Reply>> {
    let (m, route, q) = (c.m, c.route, |k: &str| c.req.q(k));
    let r = match (m, route) {
        ("GET", "/state") => ok(&*settings())?,
        ("GET", "/available") => ok(&json!({ "available": available_drives(), "system": *SYSTEM_DISK }))?,
        ("POST", "/drives") => {
            let b = c.req.json().await?;
            ok(&add_drive(&text_or(&b["name"]), &text_or(&b["path"]))?)?
        }
        ("DELETE", "/drives") => {
            remove_drive(&q("id"))?;
            ok(&*settings())?
        }
        ("POST", "/drives/rename") => {
            let b = c.req.json().await?;
            rename_drive(&text_or(&b["id"]), &text_or(&b["name"]))?;
            ok(&*settings())?
        }
        ("POST", "/drives/color") => {
            let b = c.req.json().await?;
            set_color(&text_or(&b["id"]), &b["color"])?;
            ok(&*settings())?
        }
        ("POST", "/pin") => {
            let b = c.req.json().await?;
            ok(&add_pin(&text_or(&b["drive"]), &text_or(&b["rel"]))?)?
        }
        ("POST", "/unpin") => {
            remove_pin(&q("id"))?;
            ok(&*settings())?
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
