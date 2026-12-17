// The mail hook: the share server never sends anything itself. An invite link or a sign-in code goes to whatever
// `send_mail` the mail piece has wired in (Gmail); until then the invite or code is still issued, and the caller gets
// the link or sees that mail wasn't delivered. Only hashes and addresses are kept here — the tokens go to the guest and
// nowhere else.
use crate::base::*;
use crate::shared::drive_share::ShareMail;
use std::cell::RefCell;

/// Delivers one email, or says why it couldn't.
pub type SendMail = Rc<dyn Fn(ShareMail) -> Soon<Res>>;
thread_local! {
    static SEND: RefCell<Option<SendMail>> = const { RefCell::new(None) };
    static PUBLIC_BASE: RefCell<String> = const { RefCell::new(String::new()) };
    static LOCAL_BASE: RefCell<String> = const { RefCell::new(String::new()) };
}
fn clean(url: &str) -> String {
    url.trim().trim_end_matches('/').to_string()
}
/// The mail setup wires itself in here (or None to take itself out).
pub fn set_send_mail(f: Option<SendMail>) {
    SEND.set(f);
}
/// The address the share server is published at (the funnel's), for the links and the Origin check.
pub fn set_public_base(url: &str) {
    PUBLIC_BASE.set(clean(url));
}
/// This computer's own address of the share server, set when it starts (a link opened here works too).
pub fn set_local_base(url: &str) {
    LOCAL_BASE.set(clean(url));
}
pub fn public_base() -> String {
    PUBLIC_BASE.with_borrow(Clone::clone)
}
/// The address an invite link is written with: the public one, or this computer's. "" when neither is known.
pub fn base_for() -> String {
    let p = public_base();
    if p.is_empty() { LOCAL_BASE.with_borrow(Clone::clone) } else { p }
}
/// A link for apps (applinks.rs) as it's handed out: the public address only (a program elsewhere can't reach this
/// computer's), the token in the fragment, so it's never in a request line or a log. "" while there's no public address.
pub fn app_link_url(token: &str) -> String {
    let p = public_base();
    if p.is_empty() { p } else { format!("{p}/app#{token}") }
}

/// Hands one email to the hook: true when it was there to take it.
pub async fn deliver_mail(mail: ShareMail) -> bool {
    let Some(send) = SEND.with_borrow(Clone::clone) else { return false };
    match send(mail).await {
        Ok(()) => true,
        Err(e) => {
            eprintln!("[share] mail {}", e.message);
            false
        }
    }
}
