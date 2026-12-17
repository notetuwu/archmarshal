// What a turn of code mode is given (CodeRun), and the small helpers its parts share.
use crate::base::*;
use crate::shared::code::CodeAllow;

#[derive(Clone)]
pub struct CodeRun {
    /// What the person sends while the turn works (runs): handed to the harness as it comes, which reads it at its
    /// next break between two steps.
    pub inbox: Option<Rc<crate::runs::Inbox>>,
    pub chat: crate::chat::ChatRef,
    pub text: String,
    pub folder: String,
    pub allow: CodeAllow,
    pub found: crate::ai::Found,
    pub signal: Signal,
    pub send: crate::chat::Say,
    pub save: Rc<dyn Fn()>,
    pub parts: crate::chat::Parts,
    pub grow: crate::chat::Grow,
    /// Deep research is on for this message: the model looks at the folder, then has it researched on the web.
    pub research: Option<crate::code::mcp::AskWeb>,
}

/// What's kept of a command's output or an edit's text.
pub const CUT: usize = 20_000;
pub fn cut(s: &str, n: usize) -> String {
    let len = js::len(s);
    if len > n {
        format!("{}\n… ({} more characters)", js::cut(s, n), js::grouped((len - n) as f64))
    } else {
        s.into()
    }
}
/// On one line, at most `n` long (80 is the usual).
pub fn short(s: &str, n: usize) -> String {
    let one = js::one_line(s);
    if js::len(&one) > n { format!("{}…", js::cut(&one, n - 1)) } else { one }
}
/// The tools of code/mcp as the harness names them (the server is given to it as "archmarshal").
pub const OURS: &str = "mcp__archmarshal__";
pub fn is_shell(tool: &str) -> bool {
    tool == "Bash" || tool == "PowerShell"
}
