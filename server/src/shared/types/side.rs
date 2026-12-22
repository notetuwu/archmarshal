// What the person sees of Archmarshal (Settings.side): whether AI is used at all, which parts the left bar shows, and
// the icons they picked for apps.
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

str_enum! {
    /// A part of the left bar that can be hidden.
    pub enum SidePart {
        NewChat = "newChat", Search = "search", Projects = "projects", Chats = "chats", Terminals = "terminals",
        Apps = "apps", Games = "games",
    }
}
/// Settings → Look and parts, and what the first start asked.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SideSettings {
    /// Off: no chats, projects, models or voice anywhere on the page, and no model is started by itself.
    pub ai: bool,
    /// The parts of the left bar that aren't shown.
    pub hide: Vec<SidePart>,
    /// The first start's questions were answered.
    pub asked: bool,
    /// The icons picked for apps, by the app's id: a name of the page's own icons, or "pic:<file>" for a picture.
    pub icons: IndexMap<String, String>,
}
impl Default for SideSettings {
    fn default() -> SideSettings {
        SideSettings { ai: true, hide: vec![], asked: false, icons: IndexMap::new() }
    }
}
