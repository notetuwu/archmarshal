// A project's automations (automations/): something small that runs by itself, as the person, in the project's folder.
// What starts one, its steps, its runs; and an automation in words, for its log and for the question a chat's proposal
// is asked with. (shared/automations.ts says who may set one, and the routes.)
use serde::{Deserialize, Serialize};

/// What starts one, besides the person's click on Run (Hand: only that).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AutomationStart {
    #[default]
    Hand,
    /// A chat ran this command in the project's folder and it worked (or another automation did).
    Command {
        command: String,
    },
    /// Something at this path changed, and has been quiet for a moment.
    Files {
        path: String,
    },
    /// A chat in the project's folder finished a turn that changed files.
    Turn,
    /// Every day at "HH:MM", this computer's time.
    Daily {
        at: String,
    },
    Every {
        minutes: i64,
    },
}
str_enum! {
    pub enum ScriptLang { Powershell = "powershell", Bash = "bash", Python = "python", Node = "node" }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
pub enum AutomationStep {
    /// Into the folder `to`, in place of what has the same name there.
    Copy {
        from: String,
        to: String,
    },
    Move {
        from: String,
        to: String,
    },
    /// Into the file `to`.
    Zip {
        from: String,
        to: String,
    },
    Delete {
        path: String,
    },
    Run {
        command: String,
    },
    Script {
        lang: ScriptLang,
        text: String,
    },
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Automation {
    pub id: String,
    pub name: String,
    /// It starts by itself. Off: only by hand.
    pub on: bool,
    pub start: AutomationStart,
    pub steps: Vec<AutomationStep>,
    /// When it was last saved or switched on: what was due before doesn't count.
    #[serde(default)]
    pub since: i64,
    /// A chat wrote it (its id); the person said yes to it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub by_chat: Option<String>,
}

str_enum! {
    pub enum AutomationBy { Hand = "hand", Command = "command", Files = "files", Turn = "turn", Time = "time" }
}
str_enum! {
    pub enum AutomationState {
        Running = "running", Done = "done", Failed = "failed", Stopped = "stopped", Timeout = "timeout",
    }
}
/// One run. `output` only when one run is asked for: its end, when it was long.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRun {
    pub id: String,
    pub automation: String,
    pub by: AutomationBy,
    pub state: AutomationState,
    pub started_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ms: Option<i64>,
    /// What went wrong.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub output: Option<String>,
}
/// What the page asks for: the automations, and each one's latest run (without its output).
#[derive(Clone, Debug, Default, Serialize)]
pub struct AutomationsState {
    pub list: Vec<Automation>,
    pub last: Vec<AutomationRun>,
}

/// More self-started runs than this in RATE_MS switch an automation off: it most likely starts itself over and over.
pub const RATE_MOST: usize = 10;
pub const RATE_MS: i64 = 5 * 60_000;
/// A run is stopped after this many minutes.
pub const RUN_MINUTES: u64 = 30;

impl AutomationStart {
    pub fn words(&self) -> String {
        match self {
            Self::Hand => "Only when you press Run".into(),
            Self::Command { command } => format!("After `{command}` worked, run by a chat or another automation"),
            Self::Files { path } => format!("When {path} changes"),
            Self::Turn => "After a chat's turn that changed files".into(),
            Self::Daily { at } => format!("Every day at {at}, while Archmarshal runs"),
            Self::Every { minutes: 1 } => "Every minute, while Archmarshal runs".into(),
            Self::Every { minutes } => format!("Every {minutes} minutes, while Archmarshal runs"),
        }
    }
}
impl ScriptLang {
    pub fn label(self) -> &'static str {
        match self {
            Self::Powershell => "PowerShell",
            Self::Bash => "Bash",
            Self::Python => "Python",
            Self::Node => "Node",
        }
    }
}
impl AutomationStep {
    /// In a line (a script: only that it is one).
    pub fn words(&self) -> String {
        match self {
            Self::Copy { from, to } => format!("Copy {from} into the folder {to}"),
            Self::Move { from, to } => format!("Move {from} into the folder {to}"),
            Self::Zip { from, to } => format!("Zip {from} as {to}"),
            Self::Delete { path } => format!("Delete {path}"),
            Self::Run { command } => format!("Run `{command}`"),
            Self::Script { lang, .. } => format!("Run a {} script", lang.label()),
        }
    }
}
impl Automation {
    /// All of it, as the person reads it before saying yes: every path, command and script whole.
    pub fn whole(&self) -> String {
        let steps = self.steps.iter().enumerate().map(|(i, s)| match s {
            AutomationStep::Script { text, .. } => format!("{}. {}:\n\n{}\n", i + 1, s.words(), text.trim_end()),
            s => format!("{}. {}", i + 1, s.words()),
        });
        format!("{}\nStarts: {}\n{}", self.name, self.start.words(), steps.collect::<Vec<_>>().join("\n"))
    }
}
