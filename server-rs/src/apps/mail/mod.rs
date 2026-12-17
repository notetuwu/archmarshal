// Mail in the chat (being ported).
use super::LiveApp;
pub fn mail_app(_kind: crate::own::Kind) -> LiveApp {
    super::built_in("mail", "Mail", "", "mail", vec![])
}
