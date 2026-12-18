// Formatting a text with Biome: `biome format` given the text on its input, in the file's folder (so a biome.json
// there counts), with the folder's style as options; what it says is turned into the answer the page expects.
use super::common::LIMIT_MS;
use super::style::options_for;
use crate::base::proc::{Opts, cmd, finish};
use crate::base::*;
use std::path::Path;

/// The kinds of file Biome formats (by extension). Prettier also did Less, JSON5, Vue, MDX and Handlebars.
pub const KNOWS: &[&str] = &[
    "js", "cjs", "mjs", "jsx", "ts", "cts", "mts", "tsx", "json", "jsonc", "css", "scss", "html", "htm", "md",
    "markdown", "yaml", "yml", "graphql", "gql",
];
pub fn knows(file: &Path) -> bool {
    let ext = file.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    KNOWS.contains(&ext.as_str())
}

/// What Biome made of it.
#[derive(Debug, PartialEq)]
pub enum Made {
    Text(String),
    /// "unknown" (its formatter for that kind is off) or "ignored" (the folder's biome.json leaves it out).
    Skip(&'static str),
    Error {
        error: String,
        line: Option<i64>,
        col: Option<i64>,
    },
}
pub async fn run(exe: &Path, file: &Path, text: &str) -> Res<Made> {
    let dir = file.parent().unwrap_or(Path::new("."));
    let mut c = cmd(exe);
    c.arg("format").arg("--colors=off").args(options_for(dir, file));
    c.arg(format!("--stdin-file-path={}", files::text(file)));
    let o = Opts {
        cwd: Some(dir.to_path_buf()),
        input: Some(text.as_bytes().to_vec()),
        timeout: LIMIT_MS,
        ..Default::default()
    };
    let ran = finish(c, o).await?;
    let err = ran.err();
    if ran.code.is_none() {
        return Ok(Made::Error { error: "Biome took too long, so it was stopped.".into(), line: None, col: None });
    }
    if err.contains("formatter is currently disabled") {
        return Ok(Made::Skip("unknown"));
    }
    if ran.ok() && err.contains("is ignored") {
        return Ok(Made::Skip("ignored"));
    }
    if ran.ok() {
        return Ok(Made::Text(ran.out()));
    }
    if err.trim().is_empty() {
        let code = ran.code.map_or("null".into(), |c| c.to_string());
        return Ok(Made::Error { error: format!("Biome stopped with code {code}."), line: None, col: None });
    }
    Ok(said(&err))
}
/// Biome's complaint: where ("file:3:7 parse") and the first thing it says ("× Expected …").
pub fn said(err: &str) -> Made {
    let at = re!(r"(?m):(\d+):(\d+) [a-z/]+").captures(err);
    let n = |i: usize| at.as_ref().and_then(|c| c[i].parse::<i64>().ok());
    let first = err.lines().map(str::trim).find_map(|l| l.strip_prefix("× ").or_else(|| l.strip_prefix("✖ ")));
    let error = first.map(str::to_string).unwrap_or_else(|| {
        let lines: Vec<&str> = err.trim().lines().filter(|l| !l.trim().is_empty()).collect();
        js::cut(&lines[lines.len().saturating_sub(3)..].join(" "), 600).to_string()
    });
    Made::Error { error, line: n(1), col: n(2) }
}
