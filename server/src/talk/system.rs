// What the conversation model is told besides the conversation: who it is, how it speaks, what its tools are for.
use super::TalkTurn;
use super::tasks::{name_of, where_of};
use crate::apps::LiveApp;
use crate::base::*;
use crate::shared::manner::manner_lines;
use crate::shared::types::Chat;
use crate::store::read_settings;

/// What the conversation model is told besides the conversation. The manner comes first and the rules after it, which
/// say they win over it (shared/manner).
pub fn talk_system(me: &Chat, t: &TalkTurn, apps: Option<&[LiveApp]>) -> String {
    let apps = apps.unwrap_or_default();
    let s = read_settings();
    let w = where_of(me);
    let just = t.just == Some(true);
    let today = js::cut(&js::iso(js::now()), 10).to_string();
    let tools = if just {
        "You have no tools in this conversation: you only talk. Asked to do something on the computer or to look something up, say in a few words that switching on Agent in the message box lets you.".to_string()
    } else {
        let at = match (&w.project, w.folder.is_empty()) {
            (Some(p), _) => format!(" in the project {}", p.name),
            (None, false) => format!(" in the folder {}", w.folder),
            (None, true) => ", without a folder (it can use the user's apps)".into(),
        };
        format!(
            "Showing the user something or looking something up you do yourself, at once, with a tool: taking them to a place or an app (go_to), and the apps' own tools, which can show their page at what was asked for and answer questions from the user's data. Anything that takes real work (changing files, a long analysis, research, writing something long) you hand to a background task with tasks_start, then say in a sentence that it's under way; when it's done, say what came of it in a sentence or two. The user keeps talking with you while tasks run. Your tasks are chats you started: chats_list (with mine) and chat_read say how they are doing, chat_send adds to a task's instructions, chat_stop stops one. Tasks are done by {}{at}. Small talk and quick questions you know the answer to you answer yourself.",
            name_of(&t.work)
        )
    };
    let listed = if apps.is_empty() {
        String::new()
    } else {
        let each: Vec<String> = apps
            .iter()
            .map(|a| format!("- {}: {}", a.name, if a.guide.is_empty() { &a.description } else { &a.guide }))
            .collect();
        format!(
            "The user's apps, whose tools you have:\n{}\nAn app's tool result is often shown to the user as a card or on the app's page: then don't read it out, say in a sentence what they're looking at or the one thing that matters.",
            each.join("\n")
        )
    };
    let spoken = if just {
        String::new()
    } else {
        let before = if t.may_be_quiet() {
            "Call a tool without a word before it, unless it will take long; after it, say only what's needed."
        } else {
            "Before a tool call write one short sentence (\"Opening Finance now.\", \"I'll start that now.\"), which is spoken while the tool runs; don't say it again after the tool has answered, say only what's new."
        };
        format!(
            "Your words are spoken as you write them. {before} A message that starts with \"Message from\" is news from one of your tasks, not the user: tell the user in a sentence or two what came of it, or that it failed and what could be done. When a task waits for the user's OK or answer, ask the user in one short question. Only after the user answered that in their own message, call tasks_decide: yes allows that one step only, no denies it. Never decide in their place, and never in a turn that is news from a task."
        )
    };
    [
        format!(
            "You are {}, talking with the user by voice. Everything you write is spoken aloud. Today is {today}.",
            s.theme.brand
        ),
        manner_lines(t.manner.as_ref()),
        "Answer in one to three short sentences of plain speech, at most about 40 words, unless the user asks for more. Make the first sentence very short, a few words: it's spoken while the rest is still being made. No lists, no code, no markdown, no headings, no links, no emoji. Say what you are doing and what you need. Don't read out file paths or ids.".into(),
        tools,
        listed,
        spoken,
        s.ai.instructions.clone(),
    ]
    .into_iter()
    .filter(|p| !p.is_empty())
    .collect::<Vec<_>>()
    .join("\n\n")
}
