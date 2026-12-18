// Who a request is (a guest by their session, or a link for apps) and which of their shares it names.
use super::reply::Ask;
use crate::base::*;
use crate::share::access::{AppVisitor, Guest, app_visitor, guest_of};
use crate::share::tokens::{COOKIE, cookie_in};
use crate::shared::drive_share::*;
use url::Url;

/// The request's address as a URL (its path and query; nothing else of it means anything here).
pub fn url_of(a: &Ask) -> Url {
    let base = Url::parse("http://share/").expect("a plain address");
    base.join(&a.address).unwrap_or(base)
}
/// url.searchParams.get(name)
pub fn param(url: &Url, name: &str) -> Option<String> {
    url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned())
}
/// The share a request names, if it's theirs.
pub fn share_in(g: &Guest, url: &Url) -> Option<ShareRecord> {
    let id = param(url, "drive").unwrap_or_default();
    g.shares.iter().find(|x| x.id == id).cloned()
}
pub const NOTHING: GuestMay = GuestMay { upload: false, delete: false, rename: false, moving: false, mkdir: false };
/// What a link for apps may ask: reading and uploads (upload goes by begin()), nothing that changes the folder.
pub const APP_ROUTES: &[&str] = &["/state", "/list", "/children", "/file", "/thumb", "/preview", "/meta"];
/// A trip file a link for apps may replace (PUT /api/drive/file): at most this large.
pub const UPDATE_MAX: u64 = 25 * 1024 * 1024;
/// The share a request names: one of the guest's, or a link's own (by the link's id, the one drive it shows).
pub fn pick(g: &Guest, app: Option<&AppVisitor>, url: &Url) -> Option<ShareRecord> {
    match app {
        Some(app) => (param(url, "drive").as_deref() == Some(app.link.id.as_str())).then(|| app.share.clone()),
        None => share_in(g, url),
    }
}
/// Who a request is: the link for apps it carries (its cookies then ignored), else the guest its session signs in.
pub fn visitor_of(a: &Ask) -> Res<(Option<Guest>, Option<AppVisitor>)> {
    if let Some(bearer) = &a.bearer {
        let app = app_visitor(bearer)?;
        return Ok((app.as_ref().map(|x| x.g.clone()), app));
    }
    Ok((guest_of(&cookie_in(&a.cookie, COOKIE))?, None))
}

thread_local! {
    /// Thumbnails being made: two at once for all guests together, the rest wait.
    pub(super) static THUMBS: Rc<crate::share::limits::Gate> = Rc::new(crate::share::limits::Gate::new(2, 300));
}
pub(super) fn base_name(p: &str) -> String {
    std::path::Path::new(p).file_name().map(files::text).unwrap_or_default()
}
