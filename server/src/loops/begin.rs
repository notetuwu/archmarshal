// Starting a loop (POST /api/loop/start): a new chat of the project in a copy of its own, and its limits checked.
use super::base::{Entry, Mine, cut_to};
use super::drive::start;
use super::state::{ENTRIES, save};
use crate::ai::find_model;
use crate::base::{Value, js, json};
use crate::code::harness::can_code;
use crate::projects::{NewChat, new_project_chat, read_project};
use crate::shared::code::CodeAllow;
use crate::shared::loops::{LOOP_DEFAULTS, LoopState, LoopStatus};
use crate::shared::types::{ChatMessage, Picture, Role};
use crate::store::{read_chat, read_settings, write_chat};

/// A number given, rounded into its limits; `or` when none was.
fn num(v: Option<&Value>, min: f64, max: f64, or: f64) -> f64 {
    let Some(v) = v.filter(|v| !v.is_null() && v.as_str() != Some("")) else { return or };
    let n = js::number(v);
    if n.is_finite() { (n + 0.5).floor().clamp(min, max) } else { or }
}

/// The limits and the judges, as a start or a change gives them; else what's wrong.
pub fn settings(b: &Value, l: &mut LoopState) -> String {
    for k in ["judge", "finalJudge"] {
        let Some(v) = b.get(k) else { continue };
        match v.as_str() {
            Some(m) if m.is_empty() || find_model(m).is_some() => {
                if k == "judge" {
                    l.judge = m.into();
                } else {
                    l.final_judge = m.into();
                }
            }
            _ => {
                let of = if k == "judge" { "the judge" } else { "the final verdict" };
                return format!("The model for {of} isn't one that's set up.");
            }
        }
    }
    l.max_rounds = num(b.get("maxRounds"), 1.0, 200.0, l.max_rounds as f64) as i64;
    l.max_minutes = num(b.get("maxMinutes"), 1.0, (7 * 24 * 60) as f64, l.max_minutes);
    l.judge_every = num(b.get("judgeEvery"), 1.0, 20.0, l.judge_every as f64) as i64;
    if let Some(q) = b.get("quiet").and_then(Value::as_bool) {
        l.quiet = q;
    }
    String::new()
}

fn text_of(b: &Value, k: &str) -> String {
    b.get(k).filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}
fn refused(status: u16, error: &str) -> (u16, Value) {
    (status, json!({ "error": error }))
}

/// The pictures sent with the ask that can be kept: a few, of the usual kinds, not too big.
fn pictures(b: &Value) -> Vec<Picture> {
    let all = b.get("images").and_then(Value::as_array).cloned().unwrap_or_default();
    all.iter()
        .filter_map(|i| {
            let kind = i.get("type").and_then(Value::as_str)?;
            let data = i.get("data").and_then(Value::as_str)?;
            let ok = re!(r"^image/(jpeg|png|webp|gif)$").is_match(kind) && js::len(data) < 8_000_000;
            ok.then(|| Picture { kind: kind.into(), data: data.into() })
        })
        .take(6)
        .collect()
}

/// POST /api/loop/start.
pub async fn begin(b: &Value) -> (u16, Value) {
    let goal = js::cut(js::trim(&text_of(b, "text")), 40_000).to_string();
    if goal.is_empty() {
        return refused(400, "Say what it should build first.");
    }
    let Some(project) = read_project(&text_of(b, "project")) else {
        return refused(404, "That project isn't there (anymore).");
    };
    let mut model = text_of(b, "model");
    if model.is_empty() {
        model = project.defaults.model.clone();
    }
    if model.is_empty() {
        model = read_settings().ai.default_model.clone();
    }
    let Some(found) = find_model(&model) else { return refused(400, "Pick a model first.") };
    if !can_code(&found.provider) {
        return refused(
            400,
            &format!(
                "{} can't work in a folder: Keep going needs a model from your Claude plan, Strata, Ollama (on this computer or another), an Anthropic key or OpenRouter.",
                found.provider.name
            ),
        );
    }
    let mut l = LoopState {
        goal: goal.clone(),
        status: LoopStatus::Planning,
        max_rounds: LOOP_DEFAULTS.max_rounds,
        max_minutes: LOOP_DEFAULTS.max_minutes,
        judge_every: LOOP_DEFAULTS.judge_every,
        quiet: LOOP_DEFAULTS.quiet,
        started_at: js::now(),
        ..LoopState::default()
    };
    let wrong = settings(b, &mut l);
    if !wrong.is_empty() {
        return refused(400, &wrong);
    }
    // (Refused in plain words when the folder isn't a git repository with a commit: there is nothing to copy, and
    // nowhere to commit the rounds to.)
    let asked = NewChat {
        model: Some(model.clone()),
        allow: Some(CodeAllow::Loop),
        worktree: true,
        title: Some(cut_to(&goal, 60)),
        started_by: None,
    };
    let chat_id = match new_project_chat(&project.id, asked).await {
        Ok(id) => id,
        Err(err) => {
            let said = err.message.replace(
                "so a chat can't get a copy of its own. Start it in the folder itself, or run",
                "and Keep going works in a copy of its own, committing every round. Run",
            );
            return refused(err.status.unwrap_or(500), &said);
        }
    };
    let Some(mut chat) = read_chat(&chat_id) else { return refused(500, "The chat couldn't be made.") };
    let images = pictures(b);
    chat.r#loop = Some(l.clone());
    if l.quiet {
        chat.quiet = Some(true);
    }
    // The ask stands in the chat as the person's own first message. (Only for the page: the model reads it in every
    // round's message, so it isn't in what the model is sent of the conversation.)
    chat.messages.push(ChatMessage {
        role: Role::User,
        text: Some(goal),
        images: (!images.is_empty()).then(|| images.clone()),
        at: js::now(),
        ..ChatMessage::default()
    });
    let _ = write_chat(&chat);
    drop(chat);
    let given = b.get("maxRounds").is_some_and(|v| !v.is_null());
    let mine = Mine {
        model,
        images: (!images.is_empty()).then_some(images),
        rounds_given: given.then_some(true),
        ..Mine::default()
    };
    let e = Entry::new(&chat_id, l, mine);
    ENTRIES.with_borrow_mut(|m| m.insert(chat_id.clone(), e.clone()));
    save(&e);
    start(&e);
    (200, json!({ "chatId": chat_id }))
}
