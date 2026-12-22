// The pictures picked as icons, an app's (Settings.side.icons, "pic:<file>") or a project's (Project.icon): kept in data/app-icons, made small by the
// page before they're sent (src/appIcon.ts).
use super::respond::{error, json};
use crate::base::{Handled, Rc, Req, files, js, json, reply};
use base64::Engine;

const SIZE_MAX: usize = 400_000;

/// POST /api/app-icons { data: "data:image/png;base64,…" } → { icon }; GET /api/app-icons/<file>.
pub async fn icon_routes(req: &Rc<Req>) -> Handled {
    let dir = crate::store::data().join("app-icons");
    if req.path() == "/api/app-icons" && req.method() == "POST" {
        let b = req.json().await?;
        let text = b["data"].as_str().and_then(|d| d.strip_prefix("data:image/png;base64,")).unwrap_or("");
        let bytes = base64::engine::general_purpose::STANDARD.decode(text).unwrap_or_default();
        if !bytes.starts_with(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) || bytes.len() > SIZE_MAX {
            return error(400, "An icon is a small PNG picture.");
        }
        let name = format!("{}.png", hex::encode(js::random(8)));
        std::fs::create_dir_all(&dir)?;
        files::write_whole(&dir.join(&name), &bytes)?;
        // (Those nothing wears any more go; the one just made is worn in a moment.)
        let mut worn = crate::store::read_settings().side.icons.values().cloned().collect::<Vec<_>>();
        worn.extend(crate::projects::project_list().into_iter().filter_map(|p| p.icon));
        for e in std::fs::read_dir(&dir)?.flatten() {
            let file = files::text(e.file_name());
            if file != name && !worn.contains(&format!("pic:{file}")) {
                let _ = std::fs::remove_file(e.path());
            }
        }
        return json(200, &json!({ "icon": format!("pic:{name}") }));
    }
    if req.method() == "GET"
        && let Some(m) = re!(r"^/api/app-icons/([0-9a-f]{16}\.png)$").captures(req.path())
    {
        let Ok(bytes) = std::fs::read(dir.join(&m[1])) else { return error(404, "No such icon.") };
        let h = [
            ("content-type", "image/png"),
            ("x-content-type-options", "nosniff"),
            ("cache-control", "private, max-age=31536000, immutable"),
        ];
        return Ok(Some(reply::whole(200, &h, bytes)));
    }
    Ok(None)
}
