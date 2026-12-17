// Invites and sign-in codes sent through the owner's Gmail, and the owner's theme handed to the guests' page.
use crate::base::*;
use crate::google::{Outgoing, gmail_accounts, send_mail};
use crate::share::mail::set_send_mail;
use crate::share::page::set_theme_source;

/// The account mail would go through: the first connected that can send (read-only accounts can't). "" for none.
pub fn mail_account() -> String {
    gmail_accounts()
        .into_iter()
        .find(|a| a.expired != Some(true) && a.read_only != Some(true))
        .map(|a| a.email)
        .unwrap_or_default()
}

/// Wires Gmail into the share server's mail hook (called once at start, main.rs): invites and sign-in codes go out
/// through the first account that can send. Checked when the mail is handed over, so an account connected or forgotten
/// since is what counts; with none connected (or one that can only read) the hook says so, the mail isn't delivered,
/// and the invite's link is still answered with (send_invite returns it whatever the mail does).
pub fn wire_share_mail() {
    // (And the look: the guest's page wears the owner's theme — handed over, as the share server reads no settings.)
    set_theme_source(Rc::new(|| Some(crate::store::read_settings().theme.clone())));
    set_send_mail(Some(Rc::new(|mail| {
        Box::pin(async move {
            let from = mail_account();
            if from.is_empty() {
                bail!("No Gmail account is connected that can send mail (Settings → Accounts).");
            }
            let o = Outgoing { to: mail.to, subject: mail.subject, text: mail.text, ..Default::default() };
            send_mail(&from, &o).await?;
            Ok(())
        })
    })));
}
