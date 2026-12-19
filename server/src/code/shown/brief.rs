// build_brief: before the model builds something new, its brief goes to someone at the top of that craft: the chat's
// own model asked anew, knowing only the user's request and the brief, for what the best version of it would have and
// this brief lacks. Left to itself a small model plans the least that fits the words ("no walk mode, no panels: this
// is a scene to look at"); asked afresh what would make it excellent, it names just what it left out.
use super::build::BUILT;
use super::files::sort_of;
use super::state::Shown;
use crate::ai::{Ask, ask_model};
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole};

const MASTER: &str = "You are among the best designers and engineers there are for the kind of thing a user asked for. A builder is about to make it from the user's short request, and shows you its brief first. You know only the request and the brief.\n\nPicture what someone at the top of this craft would deliver for this request in one long working session: the version the user shows to friends. Then say what this brief lacks to get there.\n\nAnswer in under 450 words, in this shape:\nAim: one line, whether the brief aims at that version or at a demo.\nFirst view: what the user sees in the first second (what fills the frame, seen from where, in what layout or light), and what they can do from there.\nRaise: up to 6 additions or upgrades, the most valuable first. The main thing the request names, made excellent, comes before more things beside it: start with what deepens it (finer detail, a richer look, a smoother main action), then what's new. Each is specific to this request: name the feature, view, behaviour or level of detail, with numbers where size or amount matters. Each can be built in this session with ordinary means, and is something this user would notice and want. Think of what the thing is for (what they do with it every day, what they'd miss on the second day), of how it looks and feels (a look of its own, depth, light, movement, feedback), of how the user moves through it and acts on it, and of how much there is to see or do.\nAmount: how much there must be for it to feel rich and not sparse: how many distinct things of each kind (kinds of objects and places in a scene, levels and foes in a game, records of believable sample data in an app, sections of a page), with the main ones named.\nAvoid: the 3 ways this kind of thing most often ends up looking amateur or unfinished, each with what to do instead.\nKeep small: what in the brief isn't worth its work, if anything.\nOrder: the order to build in, so that it runs early and the main thing comes first.\n\nNo accounts, sign-ins, settings pages, or anything that needs a service the user didn't ask for. Say nothing about code style.";

pub fn brief_tool() -> Value {
    json!({
        "name": "build_brief",
        "description": "Before you build something new (an app, a page, a game, a scene, a tool): shows your brief to a master of that craft, who knows only what the user asked for, and says what the best version of it would have that your brief lacks, and in what order to build. Call it once, with the brief you wrote, before you write code; then take what it says into your to-do list. It takes a minute. Example: {\"brief\": \"A plant tracker for the phone: a list of plants with when each needs water next, …\"}.",
        "inputSchema": {
            "type": "object",
            "properties": { "brief": { "type": "string", "description": "Your brief, as you wrote it for the user." } },
            "required": ["brief"],
        },
    })
}

/// The call, and what the builder is told.
pub async fn brief(shown: &Shown, a: &Value, stop: &Signal) -> Res<String> {
    let brief = if js::truthy(&a["brief"]) { js::trim(&js::text(&a["brief"])).to_string() } else { String::new() };
    if js::len(&brief) < 40 {
        return Ok("Give your brief (brief): who uses it and where, the main thing they do, what they'd miss on the second day, what makes it feel finished, what you leave out.".into());
    }
    if std::mem::replace(&mut shown.s.borrow_mut().briefed, true) {
        return Ok("Your brief was looked at already this turn. Build now.".into());
    }
    let Some(found) = shown.found.clone() else {
        return Ok("Nobody is there to look at it. Build from your brief.".into());
    };
    let msg = |role, content: String| ModelMessage { role, content, ..Default::default() };
    let text =
        format!("The user asked:\n{}\n\nThe builder's brief:\n{}", js::cut(&shown.asked, 4000), js::cut(&brief, 6000));
    let messages = vec![msg(ModelRole::System, MASTER.into()), msg(ModelRole::User, text)];
    let said = ask_model(Ask::plain(found.provider, &found.model, messages, stop.within(300_000))).await;
    Ok(match said.map(|a| js::trim(&a.text).to_string()) {
        Ok(said) if !said.is_empty() => format!(
            "A master of this craft, who knows only the user's request and your brief, says:\n\n{}\n\nTake this into your brief: put the base and then each thing it raises on your to-do list (TodoWrite), one item each, in its order, and build all of it, in the amounts it names, unless something truly can't be done here; keep to its first view and what to avoid throughout: the main thing made excellent before anything beside it. Build a base that runs first and look at it, then one part at a time.",
            js::cut(&said, 5000)
        ),
        _ => "Nobody could look at it just now. Build from your brief, and aim at the version the user would show to friends.".into(),
    })
}

impl Shown {
    /// What unbriefed() found before the call that just ended, to be said now.
    pub fn brief_now(&self) -> Option<String> {
        self.s.borrow_mut().late.take()
    }
    /// Before a call: the first big new file that a person will see starts something new. Without a brief that was
    /// looked at, the model is told once (after the call: brief_now) what comes first; and once without a list of
    /// its parts. The answer: what it will be told.
    pub fn unbriefed(&self, tool: &str, input: &Value) -> Option<String> {
        let say = self.unbriefed_words(tool, input);
        self.s.borrow_mut().late = say.clone();
        say
    }
    fn unbriefed_words(&self, tool: &str, input: &Value) -> Option<String> {
        let file = input["file_path"].as_str().unwrap_or("");
        let big = input["content"].as_str().is_some_and(|c| c.lines().count() >= BUILT);
        if tool != "Write" || !big || self.found.is_none() || std::path::Path::new(file).exists() {
            return None;
        }
        sort_of(file, &self.folder)?;
        let mut s = self.s.borrow_mut();
        // (Briefed, and no list of its parts yet: a build without one is written in one go and then only polished.)
        if s.briefed && !s.listed && !std::mem::replace(&mut s.list_asked, true) {
            return Some("(From the app, not from the user.) That file is written. Before the next one, put the parts on your to-do list (TodoWrite), one item each: the base that runs, then every part your brief and the master named, in the order to build them, and at the end using it as the user would and browser_review. Then get the base running, look at it, and build the parts one at a time, marking each done when you have seen it work.".into());
        }
        if s.briefed || s.made >= BUILT || std::mem::replace(&mut s.brief_asked, true) {
            return None;
        }
        Some("(From the app, not from the user.) That file is written, but it starts something new, and its brief should have come first. Before you write more: write the brief (who uses it and where, the main thing they do, what they'd miss on the second day, what makes it feel finished, what you leave out), call build_brief with it, and put what comes back on your to-do list (TodoWrite). Then set right in this file what the brief changes, get it running, and build the rest one part at a time.".into())
    }
}
