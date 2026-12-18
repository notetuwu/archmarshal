// The policy's shared shapes: what it's given (PolicyCtx), what it answers (Verdict), and a command as it reads it
// (words and parts), with the small helpers every part uses.
use crate::base::js;
use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Shell {
    #[default]
    Bash,
    Ps,
    Cmd,
}

#[derive(Clone, Default)]
pub struct PolicyCtx {
    /// The chat's copy (where commands start, and the only place it may change).
    pub cwd: String,
    /// Every folder the chat may read: the copy, the project's folder, the project's other folders.
    pub roots: Vec<String>,
    /// Whether a path is one of the files kept from the model (scope.ts).
    pub hidden: Option<Rc<dyn Fn(&str) -> bool>>,
    /// Programs the person allowed for good in this chat ("Always allow" on a program this didn't know).
    pub trusted: Vec<String>,
    pub home: Option<String>,
    /// The computer's folder for temporary files (the harness keeps the output of its background commands there).
    pub temp: Option<String>,
    /// "Edit automatically": the person is at the chat, so only what's risky is asked. None: not said.
    pub attended: Option<bool>,
    /// The folders it may change (empty: only `cwd`).
    pub writable: Vec<String>,
    /// Plan mode (judge_look): only what reads goes, read as loosely as `attended`; what changes things, installs,
    /// runs the project's tools or reaches the network, and what can't be told, is refused.
    pub read_only: bool,
}

impl PolicyCtx {
    pub(super) fn loose(&self) -> bool {
        self.attended == Some(true)
    }
    pub(super) fn hides(&self, f: &str) -> bool {
        self.hidden.as_ref().is_some_and(|h| h(f))
    }
}

/// `why`: in plain words (shown where the person is asked). `program`: it was asked only because this program isn't
/// known here, so an "always" can let the program through from then on.
#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    Allow,
    Ask { why: String, program: Option<String> },
}
pub use Verdict::Allow as OK;

impl Verdict {
    pub(super) fn asks(&self) -> bool {
        matches!(self, Verdict::Ask { .. })
    }
    pub(super) fn why(&self) -> &str {
        match self {
            Verdict::Ask { why, .. } => why,
            Verdict::Allow => "",
        }
    }
}

pub(super) fn ask(why: impl Into<String>) -> Verdict {
    Verdict::Ask { why: why.into(), program: None }
}
pub(super) fn ask_program(why: impl Into<String>, program: Option<String>) -> Verdict {
    Verdict::Ask { why: why.into(), program: program.filter(|p| !p.is_empty()) }
}
/// Refusals in plan mode, by what they are (judge_look words them for the model).
pub(super) fn changes(what: &str) -> Verdict {
    ask(format!("CHANGES: {what}"))
}
pub(super) fn unsure(what: &str) -> Verdict {
    ask(format!("UNSURE: {what}"))
}
pub(super) fn short(s: &str, n: usize) -> String {
    if js::len(s) > n { format!("{}…", js::cut(s, n - 1)) } else { s.to_string() }
}
pub(super) fn short70(s: &str) -> String {
    short(s, 70)
}

/// Where the reading of a command stands.
#[derive(Clone)]
pub(super) struct St<'a> {
    pub ctx: &'a PolicyCtx,
    pub cwd: String,
    pub shell: Shell,
    pub depth: u32,
    pub loose: bool,
    /// Variables that only ever hold a number (a loop's counter).
    pub nums: Option<Rc<RefCell<HashSet<String>>>>,
}

impl<'a> St<'a> {
    pub fn deeper(&self) -> St<'a> {
        St { depth: self.depth + 1, ..self.clone() }
    }
    pub fn in_shell(&self, shell: Shell) -> St<'a> {
        St { shell, ..self.clone() }
    }
    pub fn num(&self, v: &str) -> bool {
        self.nums.as_ref().is_some_and(|n| n.borrow().contains(v))
    }
    pub fn add_num(&self, v: &str) {
        if let Some(n) = &self.nums {
            n.borrow_mut().insert(v.to_string());
        }
    }
}

#[derive(Clone, Debug, Default)]
pub(super) struct Word {
    pub text: String,
    pub raw: String,
    /// Some of it stood in quotes (or behind a backslash): never a keyword or an operator.
    pub quoted: bool,
    /// The variables in it ($NAME, %NAME%), which the shell fills in: their values aren't known here.
    pub vars: Vec<String>,
    /// (Attended.) The commands that stand inside it ($(…), backticks): each is judged as the command it is.
    pub subs: Vec<String>,
    /// PowerShell: a script block { … } (its inside), or a table @{ … } (`data`).
    pub block: bool,
    pub data: bool,
}

impl Word {
    pub fn plain(text: &str) -> Word {
        Word { text: text.into(), raw: text.into(), ..Default::default() }
    }
    pub fn with_text(&self, text: impl Into<String>) -> Word {
        Word { text: text.into(), ..self.clone() }
    }
}

#[derive(Clone, Debug, Default)]
pub(super) struct Redirect {
    pub op: String,
    pub target: Word,
}

#[derive(Clone, Debug, Default)]
pub(super) struct Heredoc {
    /// Taken as it is, nothing in it filled in by the shell.
    pub quoted: bool,
    pub body: String,
}

#[derive(Clone, Debug, Default)]
pub(super) struct Seg {
    pub words: Vec<Word>,
    pub redirects: Vec<Redirect>,
    /// What stands before it: "" (the start), "&&", "||", ";", "|", "&", "(" or ")".
    pub before: &'static str,
    /// Text given to it as its input (<<EOF … EOF).
    pub heredoc: Option<Heredoc>,
}

/// Lower case as JavaScript's toLowerCase.
pub(super) fn lower(s: &str) -> String {
    s.to_lowercase()
}

/// s.trim(), with JavaScript's spaces.
pub(super) fn trim(s: &str) -> &str {
    s.trim_matches(|c: char| (c as u32) < 0x10000 && super::parse::space(c as u16))
}
