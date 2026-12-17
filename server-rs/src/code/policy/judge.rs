// The policy's answers to the harness: whether a tool call may go ahead unasked (judge), whether a command may run
// (judge_command), and plan mode's look (judge_look).
use super::judge_text::judge_text;
use super::npath;
use super::paths::{Mode, check_path, inside, is_local_url, temp_of, to_path};
use super::types::{OK, PolicyCtx, Shell, St, Verdict, ask, short, unsure};
use super::words::HARMLESS_TOOLS;
use crate::base::js;
use serde_json::Value;

/// A shell command, as the Bash tool (Bash) or the PowerShell tool (Ps) would run it. `start`: the folder it starts
/// in, when that isn't the chat's own (own/terminals.ts).
pub fn judge_command(command: &str, shell: Shell, ctx: &PolicyCtx, start: Option<&str>) -> Verdict {
    if super::types::trim(command).is_empty() {
        return OK;
    }
    let cwd = npath::resolve(&[start.unwrap_or(&ctx.cwd)]);
    judge_text(command, &St { ctx, cwd, shell, depth: 0, loose: false, nums: None })
}

fn shell_of(tool: &str) -> Shell {
    if tool == "PowerShell" { Shell::Ps } else { Shell::Bash }
}

/// Plan mode: whether a command (the Bash or PowerShell tool) only reads, so it may run while the plan is made. None:
/// it may; else the words that refuse it, for the model. What the policy can't tell is refused too, never asked: the
/// plan is the place to ask for it.
pub fn judge_look(tool: &str, input: &Value, ctx: &PolicyCtx) -> Option<String> {
    let v = match input.get("command").and_then(Value::as_str) {
        Some(command) => {
            let look = PolicyCtx { attended: Some(true), read_only: true, trusted: Vec::new(), ..ctx.clone() };
            judge_command(command, shell_of(tool), &look, None)
        }
        None => unsure("the command can't be read"),
    };
    let Verdict::Ask { why: said, .. } = v else { return None };
    let why = said.strip_prefix("CHANGES: ").or_else(|| said.strip_prefix("UNSURE: ")).unwrap_or(&said);
    let why = why.strip_suffix('.').unwrap_or(why);
    // (Unmarked: the paths' own checks, the same in every mode: what's kept from the model, where keys are kept.)
    let head = if said.starts_with("CHANGES: ") {
        "this command changes things"
    } else if said.starts_with("UNSURE: ") {
        "this command can't be checked to only read"
    } else {
        "this command reaches what's guarded"
    };
    let mut c = why.chars();
    // (JavaScript lowers the first unit: half of a character beyond the first 65536 stays as it is.)
    let why = c.next().map_or(String::new(), |f| {
        let f: String = if (f as u32) < 0x10000 { f.to_lowercase().collect() } else { f.to_string() };
        f + c.as_str()
    });
    Some(format!(
        "Not in Plan mode: {head} ({why}). It can run once the plan is approved: put it in the plan. While planning, only commands that read run (ls/dir, cat/Get-Content, rg/grep/Select-String, Get-ChildItem, git status/log/diff/show)."
    ))
}

/// A tool call's file: `file_path ?? notebook_path ?? path` (None: undefined).
fn file_of(i: &Value) -> Option<&Value> {
    ["file_path", "notebook_path"].iter().filter_map(|k| i.get(*k)).find(|v| !v.is_null()).or_else(|| i.get("path"))
}

/// Whether a tool call may go ahead unasked: in "Keep going", or (`ctx.attended`) in "Edit automatically".
pub fn judge(tool: &str, input: &Value, ctx: &PolicyCtx) -> Verdict {
    let i = if input.is_object() { input } else { &Value::Null };
    let st = St { ctx, cwd: npath::resolve(&[&ctx.cwd]), shell: Shell::Bash, depth: 0, loose: false, nums: None };
    if tool == "Bash" || tool == "PowerShell" {
        return match i.get("command").and_then(Value::as_str) {
            Some(c) => judge_command(c, shell_of(tool), ctx, None),
            None => ask("It runs a command that can't be read."),
        };
    }
    let file = file_of(i);
    if matches!(tool, "Read" | "Glob" | "Grep" | "LS" | "NotebookRead") {
        let file = match file {
            Some(Value::String(f)) => f.as_str(),
            Some(_) => return ask("It reads something that can't be placed."),
            None => "",
        };
        if !file.is_empty()
            && let Some(bad) = check_path(file, Mode::Read, &st)
        {
            return bad;
        }
        // (A pattern can name a place by itself: "C:/Users/**", "../**".)
        if tool == "Glob"
            && let Some(pattern) = i.get("pattern").and_then(Value::as_str)
            && (npath::is_absolute(pattern)
                || crate::re!(r"(^|[\\/])\.\.([\\/]|$)").is_match(pattern)
                || pattern.starts_with('~'))
        {
            let parts: Vec<&str> = pattern.split(['\\', '/']).collect();
            let glob = |x: &str| x.contains(['*', '?', '[', '{']);
            let cut = parts.iter().position(|p| glob(p)).unwrap_or(parts.len());
            let fixed = parts[..cut].join("/");
            let fixed = if fixed.is_empty() { ".".to_string() } else { fixed };
            let fixed = if pattern.starts_with('/') && !fixed.starts_with('/') { format!("/{fixed}") } else { fixed };
            let cwd =
                if file.is_empty() { st.cwd.clone() } else { to_path(file, &st).unwrap_or_else(|| st.cwd.clone()) };
            return check_path(&fixed, Mode::Read, &St { cwd, ..st.clone() }).unwrap_or(OK);
        }
        return OK;
    }
    if matches!(tool, "Edit" | "Write" | "MultiEdit" | "NotebookEdit") {
        let Some(file) = file.and_then(Value::as_str).filter(|f| !f.is_empty()) else {
            return ask("It changes a file that isn't named.");
        };
        let bad = check_path(file, Mode::Write, &st);
        // (Attended: the harness changes files in the chat's folders by itself. One it asks about there is one it
        // guards: git's own files, the editor's and its own settings, a shell's start-up file.)
        if bad.is_none() && ctx.loose() && !inside(&temp_of(ctx), &to_path(file, &st).unwrap_or_default()) {
            return ask("It changes a file that's guarded: settings of git, the editor or the harness itself.");
        }
        return bad.unwrap_or(OK);
    }
    if ctx.loose() && (tool == "WebFetch" || tool == "WebSearch") {
        return OK;
    }
    if tool == "WebFetch" {
        let url = i.get("url").unwrap_or(&Value::Null);
        if let Some(u) = url.as_str()
            && is_local_url(u)
        {
            return OK;
        }
        let shown = if js::truthy(url) { js::text(url) } else { "?".into() };
        return ask(format!("It reads a page on the internet: {}", short(&shown, 60)));
    }
    if tool == "WebSearch" {
        return ask("It searches the web.");
    }
    if HARMLESS_TOOLS.contains(tool) || tool.starts_with("mcp__archmarshal__") {
        return OK;
    }
    if let Some(rest) = tool.strip_prefix("mcp__") {
        return ask(format!("It uses a tool of another server ({}).", short(rest, 50)));
    }
    ask(format!("It uses a tool this mode doesn't know ({}).", short(tool, 40)))
}
