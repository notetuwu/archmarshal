// What a turn tells the model: the instructions, the history it's sent, and the limits of a turn.
use crate::apps::LiveApp;
use crate::base::*;
use crate::own::{Kind, own_guide};
use crate::shared::types::{Chat, ModelMessage, StrataEffort};
use crate::store::read_settings;
use crate::talk::{TalkTurn, talk_system};

/// Rounds of tool calls in one turn. The last one is asked without tools, so the turn always ends with an answer
/// (at 6, with no last answer, a chat that searched or waited on a command just went quiet).
pub const MAX_ROUNDS: usize = 30;
pub const LAST_ROUND_NOTE: &str = "\n\nYou have used all the steps this turn allows: no more tools now. Answer the user: say what you did, what you found, and what is left to do, so they can tell you to go on.";
/// How many looks at the screen the model keeps in mind before the earlier ones are taken out.
pub const MOST_SCREENS: usize = 6;
/// After this long without a word from a model on another computer, the trail says it is loading there.
pub const LOADING_AFTER_MS: u64 = 3000;

const SHOWN: &str = "Code goes in fenced blocks with the language. When a block is a whole file, put the file's name after the language on the fence line (```html index.html), and write the complete file, not an excerpt. For something made of several files (a website with several pages, a page with its stylesheet and script), write one block per file and link them by their relative names (href=\"menu.html\", href=\"style.css\"): the user can open each beside the chat and click through the pages in a preview. Make one file when that's all the request needs.";
const EDITS: &str = "To change a file you wrote earlier in this chat, don't write it all again: write an edit block. Its fence line is ```edit and the file's name, and it holds one or more sections, each exactly:\n<<<<<<< SEARCH\n(a few lines exactly as they are in the file now, enough to be found only once)\n=======\n(the lines to put in their place)\n>>>>>>> REPLACE\nThe change shows in the user's preview at once. Copy the SEARCH lines character for character from the file's latest state. Write the whole file again (a normal block with its name) only when most of it changes.";

pub fn system_prompt(apps: &[LiveApp]) -> String {
    let s = read_settings();
    let today = js::cut(&js::iso(js::now()), 10).to_string();
    let tools = if apps.is_empty() {
        "No app tools are available in this conversation: answer from what you know, and say so when something would need an app.".to_string()
    } else {
        let list: Vec<String> = apps
            .iter()
            .map(|a| format!("- {}: {}", a.name, if a.guide.is_empty() { &a.description } else { &a.guide }))
            .collect();
        format!(
            "You can use tools from these apps:\n{}\nUse a tool when the request is about an app's data or needs it to do something; answer directly otherwise. A tool's result is often shown to the user as a card: then don't repeat its contents, add a short comment and what they can do next. Never invent what a tool would have returned. When the user asks to see something (\"open finance and show October\"), do it directly: go_to opens an app, and an app's own tool can show its page at what was asked for.",
            list.join("\n")
        )
    };
    [
        format!(
            "You are {}, a personal assistant that runs on the user's own computer and works with their apps. Today is {today}.",
            s.theme.brand
        ),
        tools,
        "Be brief and plain. Use Markdown where it helps.".into(),
        // How code is shown: a block is drawn with its language and line numbers; a long one, or one with a file name,
        // opens beside the chat, where an HTML page can be previewed and files that link to each other work together.
        SHOWN.into(),
        // Changing a file written earlier in the chat: an edit block, which the page applies to the file (and to its
        // preview).
        EDITS.into(),
        s.ai.instructions.clone(),
    ]
    .into_iter()
    .filter(|p| !p.is_empty())
    .collect::<Vec<_>>()
    .join("\n\n")
}

/// The apps of a turn, as its instructions need them.
pub struct Offered<'a> {
    pub apps: &'a [LiveApp],
    pub usable: &'a [LiveApp],
    pub kept: &'a str,
}
/// The instructions of a turn. They stay the same from turn to turn (what changes goes with the message, `note`): a
/// model on this computer reads everything again from the first place that changed.
pub fn system_for(chat: &Chat, talk: Option<&TalkTurn>, o: &Offered, about: &str) -> String {
    let just = talk.is_some_and(|t| t.just == Some(true));
    let mut s = match talk {
        Some(t) if just => talk_system(chat, t, Some(&[])),
        Some(t) => format!(
            "{}\n\n{} Tools named here or by an app that you don't have directly are in the list of tools_show.",
            talk_system(chat, t, Some(o.usable)),
            own_guide(Kind::Talk)
        ),
        None => system_prompt(o.apps) + about,
    };
    if !just {
        s.push_str(o.kept);
    }
    if let Some(sum) = chat.summary.as_deref().filter(|s| !s.is_empty()) {
        s.push_str(&format!(
            "\n\nEarlier in this conversation (summarized, the messages themselves are no longer shown to you):\n{sum}"
        ));
    }
    s
}

pub fn history_for(chat: &Chat) -> Vec<ModelMessage> {
    let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(chat.history.len());
    chat.history[from..].iter().map(sent_of).collect()
}
/// An entry of the history as the model is sent it: with what Archmarshal noted beside the person's message.
pub fn sent_of(m: &ModelMessage) -> ModelMessage {
    match m.note.as_deref().filter(|n| !n.is_empty()) {
        Some(note) => ModelMessage { content: format!("{}\n\n{note}", m.content), note: None, ..m.clone() },
        None => ModelMessage { note: None, ..m.clone() },
    }
}

/// A conversation has its own switch: on, it thinks a little even where chats don't.
pub fn talk_level(talk: Option<&TalkTurn>) -> Option<StrataEffort> {
    (talk.is_some_and(|t| t.think != Some(false)) && read_settings().ai.strata_effort == StrataEffort::Off)
        .then_some(StrataEffort::Low)
}
