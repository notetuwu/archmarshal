// The portal's API: each group of routes is asked in turn, in this order (an earlier one may answer first); what none
// answers is "Not found" (the caller's).
use super::{app_icons, app_routes, chat_routes, code_routes, google_routes, mail_actions, mail_routes};
use super::{service_routes, settings_routes, share_routes};
use crate::base::{Handled, Rc, Req};

pub async fn api(req: &Rc<Req>) -> Handled {
    macro_rules! ask {
        ($($group:path),*) => {
            $(if let Some(r) = $group(req).await? {
                return Ok(Some(r));
            })*
        };
    }
    ask!(
        share_routes::share_routes,
        google_routes::google_routes,
        mail_routes::mail_routes,
        mail_actions::mail_actions,
        service_routes::service_routes,
        code_routes::code_routes,
        settings_routes::settings_routes,
        app_icons::icon_routes,
        app_routes::app_routes,
        chat_routes::chat_routes
    );
    Ok(None)
}
