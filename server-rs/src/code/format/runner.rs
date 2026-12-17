// The program that runs Prettier (a Node script written into the data folder), and where it is.
use super::common::dir;
use crate::base::*;
use std::path::PathBuf;

// It's written into the data folder and run with the Prettier package's folder; it takes one request a line on its
// input and answers each on a line of its output. (Its line ends are "\n" whatever git checked it out with.)
const RUNNER: &str = include_str!("runner.mjs");
pub fn runner() -> String {
    RUNNER.replace("\r\n", "\n")
}
pub fn runner_file() -> Res<PathBuf> {
    let file = dir().join("runner.mjs");
    let want = runner();
    if std::fs::read_to_string(&file).ok().as_deref() != Some(want.as_str()) {
        std::fs::create_dir_all(dir())?;
        std::fs::write(&file, want)?;
    }
    Ok(file)
}
