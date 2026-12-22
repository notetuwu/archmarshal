// For a plain chat's and the conductor's system prompt: when to use Archmarshal's own tools.
use crate::own::Kind;
use crate::own::{apps, automations, chats, git, screen, skills, terminals, websearch};
use crate::uia;

/// For a plain chat's and the conductor's system prompt: when to use them.
pub fn own_guide(kind: Kind) -> String {
    let mut rest = vec![
        apps::apps_guide(kind),
        terminals::terminals_guide(kind),
        websearch::web_search_guide(kind),
        skills::skills_guide(kind),
    ];
    if kind != Kind::Code {
        rest.push(screen::screen_guide());
        if uia::ready() {
            rest.push(uia::desktop_guide());
        }
    }
    let base = format!(
        "Archmarshal itself: its projects (a folder with chats that work in it). List them and where new ones would go (projects_list), make one on a new or existing folder (project_make), rename one (project_rename), list a project's chats (project_chats). When the user speaks of \"my code folder\" or the like, it's where their projects already sit: look with projects_list first. {} {} {} Its models: which there are and what each is doing (models_list), this chat's model (model_switch), the one a new chat starts with (model_default), Strata's model started, stopped or started again with its context and thinking (strata_start, strata_stop, strata_restart), Ollama started (ollama_start). Its settings: read them (settings_read), change one (setting_change), download or remove a part such as a language server or a voice (download_part). Keys, sign-ins, accounts, servers' addresses, what apps may use, approvals and what's kept from the model are never yours: settings_read with its name says where in Settings the user does that. {}",
        chats::chats_guide(kind),
        git::git_guide(kind),
        automations::automations_guide(kind),
        rest.join(" ")
    );
    if kind == Kind::Talk {
        format!(
            "{base} These you use yourself, without a task. A change (making or renaming a project) is never done at once: the tool answers with the question to ask the user; ask it aloud, and call change_confirm only once they answered in their own message. When something was made, say so and that it's in the left bar; don't open it for them."
        )
    } else {
        format!(
            "{base} A change is asked of the user in the chat before it's done; after it, say in a sentence what was made and that the card in the chat opens it (don't open it for them)."
        )
    }
}
