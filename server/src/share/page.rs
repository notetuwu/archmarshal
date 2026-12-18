// What the guest's page wears: the owner's theme, handed over by the owner's side (api/'s wire_share_mail), as the share
// server never reads Archmarshal's settings itself. And what's shown when there's no built page (dist/guest.html).
use crate::base::*;
use crate::shared::theme::Theme;
use std::cell::RefCell;

type Source = Rc<dyn Fn() -> Option<Theme>>;
thread_local! {
    static THEME_OF: RefCell<Option<Source>> = const { RefCell::new(None) };
}
pub fn set_theme_source(f: Source) {
    THEME_OF.set(Some(f));
}
/// The theme as anyone may see it: its colours and font. The name and line the owner gave their Archmarshal stay here,
/// and the background picture (it can be a photo of theirs) is only for someone signed in.
pub fn guest_theme(signed_in: bool) -> Option<Theme> {
    let f = THEME_OF.with_borrow(Clone::clone)?;
    let mut t = f()?;
    t.brand.clear();
    t.tagline.clear();
    if !signed_in {
        t.wallpaper.dark.clear();
        t.wallpaper.light.clear();
    }
    Some(t)
}

pub const NO_PAGE: &str = r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Archmarshal</title></head>
<body><p>This page isn't available right now. Try again later.</p></body></html>"#;
