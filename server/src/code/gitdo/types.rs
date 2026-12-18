// What the Source control tab and gitdo say to each other (src/code/git-types.ts, the page's side).
use serde::Serialize;

/// A changed file, as VS Code's lists show it. `x`: M changed, A added (staged), D deleted, R moved, U new and not in
/// git yet (untracked), ! in conflict.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct GitFile {
    pub path: String,
    pub x: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub repo: bool,
    pub branch: String,
    pub head: String,
    pub detached: bool,
    pub unborn: bool,
    pub upstream: String,
    pub ahead: i64,
    pub behind: i64,
    pub remotes: Vec<String>,
    pub staged: Vec<GitFile>,
    pub changes: Vec<GitFile>,
    pub conflicts: Vec<GitFile>,
    pub doing: &'static str,
    pub stashes: i64,
    pub sig: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gone: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merge_msg: Option<String>,
}
impl GitStatus {
    pub fn gone(&self) -> bool {
        self.gone == Some(true)
    }
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct GitBranch {
    pub name: String,
    pub remote: bool,
    pub current: bool,
    pub at: i64,
    pub short: String,
    pub subject: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gone: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ahead: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub behind: Option<i64>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct GitBranches {
    pub branches: Vec<GitBranch>,
    pub tags: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct GitRef {
    pub name: String,
    /// "head", "branch", "remote" or "tag"
    pub kind: &'static str,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct GraphCommit {
    pub id: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub at: i64,
    pub subject: String,
    pub body: String,
    pub refs: Vec<GitRef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head: Option<bool>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct GitGraph {
    pub commits: Vec<GraphCommit>,
    pub more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outgoing: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub incoming: Option<Vec<String>>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Changed {
    pub path: String,
    /// "M", "A" or "D"
    pub git: &'static str,
}
#[derive(Clone, Debug, Serialize)]
pub struct GitCommitFiles {
    pub id: String,
    pub merge: bool,
    pub changes: Vec<Changed>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct BlameCommit {
    pub id: String,
    pub author: String,
    pub email: String,
    pub at: i64,
    pub subject: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mine: Option<bool>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct GitBlame {
    pub commits: Vec<BlameCommit>,
    pub lines: Vec<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub none: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ReviewFinding {
    pub file: String,
    pub line: i64,
    /// "high", "medium" or "low"
    pub severity: &'static str,
    pub issue: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitReview {
    pub staged: bool,
    pub model: String,
    pub files: Vec<String>,
    pub findings: Option<Vec<ReviewFinding>>,
    pub left: Vec<String>,
    pub cut_chars: i64,
    pub kept_away: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub said: Option<String>,
}

/// Number(s) * 1000 for a time git gives in seconds.
pub fn ms_of(secs: &str) -> i64 {
    secs.trim().parse::<i64>().map_or(0, |s| s * 1000)
}
