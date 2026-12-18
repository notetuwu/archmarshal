// Overrides over the shares, set and taken away.
use super::http_error;
use super::shares::override_text;
use crate::base::reply::reply;
use crate::base::*;
use crate::drive::{NewEvent, record_activity};
use crate::share::store::{clean_email, remove_override, set_override};

/// Overrides. None when the request isn't one of these.
pub async fn override_routes(req: &Rc<Req>, p: &str, m: &str) -> Handled {
    // Overrides over the shares (store/): what one address gets at one path, apart from the shares — "view"/"upload"
    // replace the shares' union there, "none" removes access. One per (drive, path, address); the same one again only
    // changes its role, and taking it away is back to the shares alone.
    if p != "/api/drive-shares/overrides" {
        return Ok(None);
    }
    if m == "PUT" || m == "PATCH" {
        let b = req.json().await?;
        let drive = json!(if js::truthy(&b["drive"]) { js::text(&b["drive"]) } else { String::new() });
        let rel = json!(js::text(&b["rel"]));
        let o = set_override(&drive, &rel, &b["email"], &b["role"], &b["may"])?;
        record_activity(NewEvent {
            drive: o.drive.clone(),
            rel: o.rel.clone(),
            who: None,
            what: "override".into(),
            detail: Some(override_text(&o.email, o.role.as_str(), &o.may)),
        });
        return reply(200, &json!({ "override": o }));
    }
    if m == "DELETE" {
        let email = req.query("email").map_or(Value::Null, Value::from);
        if !remove_override(&json!(req.q("drive")), &json!(req.query("rel").unwrap_or_default()), &email)? {
            return Err(http_error(404, "That override isn't here (any more)."));
        }
        record_activity(NewEvent {
            drive: req.q("drive"),
            rel: req.query("rel").unwrap_or_default(),
            who: None,
            what: "override".into(),
            detail: Some(format!("{}: inheritance", clean_email(&email))),
        });
        return reply(200, &json!({ "ok": true })); // (Its guest's next request answers with the shares alone.)
    }
    Ok(None)
}
