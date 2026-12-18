// What a call of a model on this computer is, for the watcher (watch.rs): a search, a read, a change; the same call
// again; what program failed; and the detours of proving a change works that the person rarely asked for.
use crate::base::*;

/// The command a shell call runs, after a leading "cd … &&".
pub fn command_of(input: &Value) -> String {
    let c = js::text(&input["command"]);
    let c = if js::truthy(&input["command"]) { c } else { String::new() };
    js::trim(&re!(r#"^\s*cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*"#).replace(&c, "")).to_string()
}
/// Writes nothing: no redirect into a file, no -delete or -exec, no sed -i, nothing chained after it.
fn only_looks(c: &str) -> bool {
    rx!(r"(^|[^2])>(?!&)|\s-delete\b|\s-exec\b|\bsed\s+-i|&&|;|\|\s*(xargs|tee|sh|bash)\b|Set-Content|Out-File|Remove-Item", "i")
        .find(c)
        .is_none()
}
pub fn is_shell(tool: &str) -> bool {
    tool == "Bash" || tool == "PowerShell"
}
pub fn is_edit(tool: &str) -> bool {
    matches!(tool, "Edit" | "Write" | "MultiEdit" | "NotebookEdit")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Search,
    Read,
    Change,
    Other,
}
pub fn kind_of(tool: &str, input: &Value) -> Kind {
    if tool == "Grep" || tool == "Glob" {
        return Kind::Search;
    }
    if tool == "Read" {
        return Kind::Read;
    }
    if is_edit(tool) {
        return Kind::Change;
    }
    if is_shell(tool) {
        let c = command_of(input);
        if !only_looks(&c) {
            return Kind::Change;
        }
        // (A command that only looks: lists, finds or searches; or one that only reads a file.)
        if re!(r"(?i)^(ls|dir|find|grep|egrep|rg|tree|get-childitem|gci|select-string|sls)\b").is_match(&c) {
            return Kind::Search;
        }
        if re!(r"(?i)^(cat|head|tail|type|get-content|gc|wc|less|more|sed\s+-n)\b").is_match(&c) {
            return Kind::Read;
        }
        return Kind::Change;
    }
    Kind::Other
}

/// The same call: the tool and what it was given, paths written alike.
pub fn key_of(tool: &str, input: &Value) -> String {
    fn norm(v: &Value) -> Value {
        match v {
            Value::String(s) if s.contains(['\\', '/']) => Value::String(s.replace('\\', "/").to_lowercase()),
            Value::Object(o) => {
                let mut keys: Vec<&String> = o.keys().collect();
                keys.sort();
                Value::Object(keys.into_iter().map(|k| (k.clone(), norm(&o[k]))).collect())
            }
            v => v.clone(),
        }
    }
    let input = if input.is_null() { json!({}) } else { norm(input) };
    format!("{tool}\n{}", js::json(&input))
}

/// What a call is, to count its failures together: a tool by its name, a command by its program and first word after
/// that ("npm run", "npx tsc", "powershell").
pub fn head_of(tool: &str, input: &Value) -> String {
    if !is_shell(tool) {
        return tool.to_string();
    }
    let c = command_of(input);
    let words: Vec<&str> =
        re!(r"\s+").split(&c).filter(|w| !w.is_empty() && !re!(r"^[A-Za-z_]\w*=").is_match(w)).collect();
    let first = re!(r#"^["']|["']$"#).replace_all(words.first().copied().unwrap_or(""), "");
    let last = first.rsplit(['\\', '/']).next().unwrap_or("").to_lowercase();
    let program = last.strip_suffix(".exe").unwrap_or(&last);
    let next = words.iter().skip(1).find(|w| !w.starts_with('-') && !w.starts_with('/'));
    let known = re!(r"^(npm|pnpm|yarn|bun|npx|pnpx|bunx|git|cargo|go|dotnet|python|py|node|uv|pip)$").is_match(program);
    match next {
        Some(n) if known => format!("{tool}\n{program} {}", n.to_lowercase()),
        _ => format!("{tool}\n{program}"),
    }
}

/// The ways a model proves its change works that the person rarely asked for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Detour {
    Install,
    Serve,
    Browser,
}
impl Detour {
    /// What it is, in words.
    pub fn what(self) -> &'static str {
        match self {
            Detour::Install => "install packages",
            Detour::Serve => "start a server or the app",
            Detour::Browser => "open the browser",
        }
    }
    /// Whether the person's message says they did ask for it.
    pub fn asked(self, text: &str) -> bool {
        match self {
            Detour::Install => re!(r"(?i)\b(install|reinstall|dependenc(y|ies)|packages?|node_modules|npm (i|ci)|set (it )?up)\b"),
            Detour::Serve => re!(r"(?i)\b(run|start|launch|serve|open|try)\s+(it|this|that|the (app|server|site|page|project|program|game))\b|\b(dev|local) server\b|\bnpm (run |start)|\brun the\b|\bin the browser\b|\bscreenshot\b|\bcheck (that )?it (works|runs)\b"),
            Detour::Browser => re!(r"(?i)\bbrowser\b|\bscreenshot\b|\b(look at|show me|see) (it|the page|the site|how it looks)\b|\bopen (it|the page|the site)\b|\bcheck (it|that it works) in\b"),
        }
        .is_match(text)
    }
}
/// Whether the person's message tells of something that goes wrong (seen on the page first, it's mended surer).
pub fn a_fault(asked: &str) -> bool {
    re!(r"(?i)\b(bugs?|broken|fix|wrong(ly)?|(does|is|do|are|was|ca|wo|did)n['’]?t|not working|cannot|fails?|crash(es)?|errors?|glitch(es)?|flickers?|overlaps?|cut off)\b").is_match(asked)
}
pub fn detour_of(tool: &str, input: &Value) -> Option<Detour> {
    if tool.starts_with("mcp__archmarshal__browser_") {
        return Some(Detour::Browser);
    }
    if !is_shell(tool) {
        return None;
    }
    let c = command_of(input);
    if re!(r"(?i)(^|[;&|(]\s*|\bcall\s+)(npm|pnpm|yarn|bun)\s+(i|install|ci|add|update|upgrade)\b|(^|[;&|(]\s*)yarn\s*($|[;&|])|\b(pip3?|uv pip|poetry|bundle|composer)\s+install\b|\bplaywright\s+install\b").is_match(&c) {
        return Some(Detour::Install);
    }
    if input["run_in_background"] == Value::Bool(true) {
        return Some(Detour::Serve);
    }
    if re!(r"(?i)(^|[;&|(]\s*)(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|preview|watch)\b|(^|[;&|(]\s*)npm\s+start\b|(^|[;&|(]\s*)(npx\s+)?(vite|next|nuxt|astro)(\s+(dev|preview|serve))?\s*($|[;&|])|\b(http-server|live-server|serve)\s+\S|\bpython3?\s+-m\s+http\.server\b|\bstart-process\b|(^|[;&|]\s*)start\s+").is_match(&c) {
        return Some(Detour::Serve);
    }
    if re!(r#"(?i)\b(msedge|chrome|firefox)(\.exe)?["']?\s+--"#).is_match(&c) {
        return Some(Detour::Browser);
    }
    None
}
