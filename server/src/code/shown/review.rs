// browser_review: what the model made is shown to a reviewer with fresh eyes, the chat's own model asked anew with only
// the user's request, pictures of the page and what was measured on it. A builder that looks at its own work finds it
// good; one that has just spent a hundred steps on it more so. What the reviewer names goes back to the builder.
use super::build::REVIEWS;
use super::state::Shown;
use crate::ai::{Ask, ask_model};
use crate::base::*;
use crate::code::browser;
use crate::shared::types::{ModelMessage, ModelRole, Picture};
use base64::Engine;

const REVIEWER: &str = "You review what a builder made for a user, from pictures of it and from what was measured on its page. You see it as the user will: you know only what they asked for.\n\nJudge it against what a skilled designer and engineer would have delivered for this request, not against the least that fits its words. A short request still means a finished thing: it works, it looks like someone cared, it has what the user would miss on the second day, and where they asked for detail or richness there is plenty of it.\n\nYour first line is `Ready` if such a maker would hand it over as it is, else `Not ready`, with a few words on how far it is. Then at most 5 faults, the most important first. Each fault is concrete and can be seen in the pictures or the measurements: what, where, and what it should be instead.\n\nLook first at the first view, as the user meets it: is the thing they asked for there at once, large and whole, or is it small, far off, cropped or lost in empty space? Can they tell what they can do with it (controls, a hint) without guessing? Then look for: something broken, cut off, overlapping or unreadable; a view that's empty, flat or sparse; parts that look unfinished, mechanically repeated or like a default; something the request names that isn't there; something the user would need at once and can't do; what the best thing of this kind you know has and this plainly lacks. No praise, no general advice, nothing about the code. Don't ask for accounts, settings or features beyond what the request is after.";
const EARLY: &str = "\n\nThis time you see an early state: the base, before most of the detail. Judge what is costly to change later: what the first view shows and from where, sizes and proportions, how the views are laid out, the direction of its look (colours, light, type), how it is used. Don't list detail that just isn't built yet. No `Ready` line: at most 4 points, each with what to do instead.";

pub fn review_tool() -> Value {
    json!({
        "name": "browser_review",
        "description": "For something new you made (an app, a page, a game, a scene): shows it to a reviewer with fresh eyes, who sees only what the user asked for and pictures of the open page (the last ones you took, and one taken now), and says what is still weak or missing. Call it once early, with early: true, when the base runs and you have looked at it: for its first view and direction. Call it again when all is built: it says whether it's ready, and after your fixes it checks them. Just before each call, take a picture of each main view or state (browser_screenshot), with nothing changed in between: those pictures are all the reviewer sees. It takes a minute. Example: {} or {\"early\": true}.",
        "inputSchema": {
            "type": "object",
            "properties": { "early": { "type": "boolean", "description": "true: the base, before the detail." } },
        },
    })
}

/// The call, and what the builder is told.
pub async fn review(shown: &Shown, chat: &str, a: &Value, stop: &Signal) -> Res<String> {
    if shown.changed().is_empty() {
        return Ok("There is nothing to review yet: build it first, open it and look at it yourself.".into());
    }
    let (reviews, opened, was_early, before) = {
        let s = shown.s.borrow();
        (s.reviews, s.opened || s.looked, s.early, s.faults.clone())
    };
    let early = a["early"] == Value::Bool(true) && reviews == 0;
    if early && was_early {
        return Ok("The base was reviewed already. Build on; call this again without early when all is built.".into());
    }
    if reviews >= REVIEWS {
        return Ok(
            "It was reviewed as often as there is this turn. Finish what you are at, look once more, then answer."
                .into(),
        );
    }
    let open = shown.s.borrow().open.len();
    if !early && open > 0 && reviews == 0 && shown.s.borrow().wraps == 0 {
        return Ok(format!(
            "Not yet: {open} of the parts on your to-do list {} still open. Build them first (or strike what truly can't be done here), then call this again. For a look at the base before the parts, call it with early: true.",
            if open == 1 { "is" } else { "are" }
        ));
    }
    if !opened {
        return Ok(
            "Open it first with browser_open (since your last change), and look at it yourself: then call this again."
                .into(),
        );
    }
    let shot = browser::screenshot(chat, false).await?;
    let console = browser::console_of(chat).await.unwrap_or_default();
    let now = Picture { kind: shot.mime.into(), data: base64::engine::general_purpose::STANDARD.encode(&shot.image) };
    let mut pictures = shown.s.borrow().looks.clone();
    pictures.retain(|p| p.data != now.data);
    let over = pictures.len().saturating_sub(3);
    pictures.drain(..over);
    pictures.push(now);
    let n = pictures.len();
    let again = if early || before.is_empty() {
        String::new()
    } else {
        format!(
            "\n\nYou saw an earlier state of it and said:\n{}\n\nThe builder worked on it since. After your first line, say in one line each which of those faults the pictures show fixed and which not; then what is wrong now.",
            js::cut(&before, 2500)
        )
    };
    let text = format!(
        "The user asked:\n{}\n\n{n} picture{} of what was built {} attached{}.\n\nMeasured on the page as it shows now ({}):\n{}\n\nIts console: {console}{again}",
        js::cut(&shown.asked, 4000),
        if n == 1 { "" } else { "s" },
        if n == 1 { "is" } else { "are" },
        if n == 1 { "" } else { ", the last one as it shows now" },
        shot.url,
        if shot.look.is_empty() { "(nothing)" } else { &shot.look },
    );
    let system = format!("{REVIEWER}{}", if early { EARLY } else { "" });
    let said = match &shown.found {
        Some(found) => {
            let ask = |pictures: Option<Vec<Picture>>| {
                let msg = |role, content: &str| ModelMessage { role, content: content.into(), ..Default::default() };
                let user = ModelMessage { images: pictures, ..msg(ModelRole::User, &text) };
                let messages = vec![msg(ModelRole::System, &system), user];
                ask_model(Ask::plain(found.provider.clone(), &found.model, messages, stop.within(300_000)))
            };
            // (A model that can't read pictures refuses them: asked again with the measurements alone.)
            match ask(Some(pictures)).await {
                Ok(a) => Ok(a),
                Err(_) => ask(None).await,
            }
        }
        None => Err(fail!("no model")),
    };
    let said = said.map(|a| js::cut(js::trim(&a.text), 3000).to_string()).unwrap_or_default();
    let mut s = shown.s.borrow_mut();
    s.looked = true;
    let saw = format!(
        "A reviewer who knows only the user's request and saw {n} picture{} of it",
        if n == 1 { "" } else { "s" }
    );
    if early {
        s.early = true;
        return Ok(if said.is_empty() {
            "The reviewer couldn't be asked just now. Build on.".into()
        } else {
            format!(
                "{saw} at this early state says:\n\n{said}\n\nSet right what it names about the first view and the direction now, look again, then build the other parts. Call browser_review again when all is built."
            )
        });
    }
    s.reviews += 1;
    if said.is_empty() {
        s.ready = true;
        return Ok("The reviewer couldn't be asked just now. Look once more yourself, as the user would: name the three weakest things you see, fix them, then answer.".into());
    }
    s.ready = re!(r"(?i)^\W*ready\b").is_match(&said);
    s.faults = said.clone();
    let then = if s.ready {
        "Fix what it still names, if anything, look once more, then answer."
    } else if s.reviews >= REVIEWS {
        "This was the last review. Fix each fault, the most important first, and take a picture of each thing you fixed. Then answer, and say what you left."
    } else {
        "Fix each fault, the most important first: don't argue with it, the reviewer sees what the user will see. Leave only what would go beyond the request. Take a picture of each thing you fixed, then call browser_review again: it checks whether they are fixed."
    };
    Ok(format!("{saw} says:\n\n{said}\n\n{then}"))
}
