// Where there's no Windows UI Automation (macOS, Linux): the desktop tools aren't there, and nothing asks for them.
use crate::own::tools::OwnTool;
use crate::shared::types::StrataEffort;

pub fn ready() -> bool {
    false
}
pub fn tools() -> Vec<OwnTool> {
    vec![]
}
pub fn desktop_guide() -> String {
    String::new()
}
pub fn take_effort(_chat: &str) -> Option<StrataEffort> {
    None
}
/// The speech bubble on the screen (uia/overlay), which isn't there either.
pub mod overlay {
    pub fn begin(_chat: &str) {}
    pub fn leave(_chat: &str) {}
    pub fn finish(_chat: &str) {}
    pub fn status(_chat: &str, _doing: &str) {}
    pub fn talk_said(_v: &crate::base::Value) {}
    pub fn round(_chat: &str) {}
    pub fn write(_chat: &str, _words: &str) {}
}
