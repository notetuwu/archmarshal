// An automation as the page or a chat sent it, checked before it's kept or asked about.
use crate::base::*;
use crate::shared::automations::{Automation, AutomationStart, AutomationStep, ScriptLang};

const MAX_STEPS: usize = 20;
const MAX_SCRIPT: usize = 20_000;

/// A line of the thing's: trimmed, there, not too long, nothing in it that wouldn't be seen.
fn line(v: Option<&Value>, what: &str, most: usize) -> Result<String, String> {
    let s = js::trim(v.and_then(Value::as_str).unwrap_or(""));
    if s.is_empty() {
        return Err(format!("Say {what}."));
    }
    if js::len(s) > most || s.chars().any(unseen) {
        return Err(format!("Not valid: {what} is one line of at most {most} characters."));
    }
    Ok(s.to_string())
}
/// Control characters, and those that make a text read otherwise than it is.
fn unseen(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2069}' | '\u{FEFF}')
}

fn start_of(v: &Value) -> Result<AutomationStart, String> {
    Ok(match v["kind"].as_str().unwrap_or("") {
        "hand" => AutomationStart::Hand,
        "turn" => AutomationStart::Turn,
        "command" => {
            let command = line(v.get("command"), "the command it starts after", 500)?;
            AutomationStart::Command { command }
        }
        "files" => AutomationStart::Files { path: line(v.get("path"), "the file or folder to watch", 500)? },
        "daily" => {
            let at = v["at"].as_str().map(js::trim).unwrap_or("");
            if !re!(r"^([01]\d|2[0-3]):[0-5]\d$").is_match(at) {
                return Err("Say the time of day as HH:MM, like 18:00.".into());
            }
            AutomationStart::Daily { at: at.into() }
        }
        "every" => {
            let n = js::number(&v["minutes"]);
            if !(1.0..=10_080.0).contains(&n) {
                return Err("It runs every 1 to 10080 minutes (a week).".into());
            }
            AutomationStart::Every { minutes: n.round() as i64 }
        }
        _ => return Err("Say what starts it.".into()),
    })
}

fn step_of(v: &Value) -> Result<AutomationStep, String> {
    let from = |what: &str| line(v.get("from"), what, 500);
    let to = |what: &str| line(v.get("to"), what, 500);
    Ok(match v["do"].as_str().unwrap_or("") {
        "copy" => AutomationStep::Copy { from: from("what to copy")?, to: to("the folder to copy it into")? },
        "move" => AutomationStep::Move { from: from("what to move")?, to: to("the folder to move it into")? },
        "zip" => {
            let to = to("the zip file to make")?;
            if !to.to_lowercase().ends_with(".zip") {
                return Err("The zip file's name must end in .zip.".into());
            }
            AutomationStep::Zip { from: from("what to zip")?, to }
        }
        "delete" => AutomationStep::Delete { path: line(v.get("path"), "what to delete", 500)? },
        "run" => AutomationStep::Run { command: line(v.get("command"), "the command to run", 1000)? },
        "script" => {
            let lang = v["lang"].as_str().and_then(ScriptLang::parse);
            let lang = lang.ok_or("Say the script's language: powershell, bash, python or node.")?;
            let text = v["text"].as_str().unwrap_or("").replace("\r\n", "\n").replace('\r', "\n");
            if js::trim(&text).is_empty() {
                return Err("Write the script.".into());
            }
            if js::len(&text) > MAX_SCRIPT || text.chars().any(|c| unseen(c) && c != '\n' && c != '\t') {
                return Err(format!("A script is text of at most {MAX_SCRIPT} characters, without hidden ones."));
            }
            AutomationStep::Script { lang, text }
        }
        _ => return Err("Every step says what it does: copy, move, zip, delete, run or script.".into()),
    })
}

/// The automation a request describes, checked; its id, and since when it counts, are the store's to say.
pub fn automation_of(b: &Value) -> Result<Automation, String> {
    let name = line(b.get("name"), "its name", 80)?;
    let start = start_of(&b["start"])?;
    let steps: Vec<_> = b["steps"].as_array().into_iter().flatten().map(step_of).collect::<Result<_, _>>()?;
    if steps.is_empty() || steps.len() > MAX_STEPS {
        return Err(format!("It has 1 to {MAX_STEPS} steps."));
    }
    Ok(Automation { name, start, steps, on: b["on"] != Value::Bool(false), ..Automation::default() })
}
