// A step's command or script: run as the person, without a window, in the project's folder, what it prints passed on
// as it comes. A script is a file of its own for as long as it runs.
use super::kept::{Run, print};
use crate::base::proc::{cmd, kill_tree, own_group, shell};
use crate::base::*;
use crate::shared::automations::ScriptLang;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

pub struct Of<'a> {
    pub project: &'a str,
    pub folder: &'a str,
    pub run: &'a Run,
    /// The run is stopped, or its time is up.
    pub signal: &'a Signal,
}

pub async fn command(o: &Of<'_>, line: &str) -> Res {
    run(o, shell(line)).await
}

/// The program a script's language is run by, with what comes before the script's file.
fn program(lang: ScriptLang) -> Res<(PathBuf, Vec<&'static str>)> {
    let all = crate::term::shells();
    let find = |ids: &[&str]| ids.iter().find_map(|id| all.iter().find(|s| s.id == *id)).map(|s| s.file.clone());
    Ok(match lang {
        ScriptLang::Powershell => match find(&["pwsh", "powershell"]) {
            Some(p) => (p, vec![]),
            None if cfg!(windows) => bail!("PowerShell wasn't found on this computer."),
            None => ("pwsh".into(), vec![]),
        },
        // (-e: it stops at the first command that fails, instead of going on with half a result.)
        ScriptLang::Bash => match find(&["gitbash", "msys2", "cygwin"]) {
            Some(p) => (p, vec!["-e"]),
            None if cfg!(windows) => bail!("Bash wasn't found on this computer (Git for Windows brings it)."),
            None => ("bash".into(), vec!["-e"]),
        },
        ScriptLang::Python => {
            // (On Windows its launcher: a bare "python" may be the Microsoft Store's stand-in.)
            let py = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_default()).join("py.exe");
            if cfg!(windows) && py.exists() {
                (py, vec!["-3"])
            } else {
                (if cfg!(windows) { "python" } else { "python3" }.into(), vec![])
            }
        }
        ScriptLang::Node => ("node".into(), vec![]),
    })
}

pub async fn script(o: &Of<'_>, lang: ScriptLang, text: &str) -> Res {
    let (exe, before) = program(lang)?;
    let end = match lang {
        ScriptLang::Powershell => "ps1",
        ScriptLang::Bash => "sh",
        ScriptLang::Python => "py",
        ScriptLang::Node => "mjs",
    };
    let file = std::env::temp_dir().join(format!("archmarshal-{}.{end}", hex::encode(js::random(8))));
    // (Windows PowerShell reads a file as UTF-8 only with its mark.)
    let mark = if lang == ScriptLang::Powershell { "\u{FEFF}" } else { "" };
    files::write_private(&file, &format!("{mark}{text}"))?;
    let mut c = cmd(exe);
    if lang == ScriptLang::Powershell {
        // (It stops at the first thing that fails, and its last program's failure is its own.)
        let how = format!(
            "$ErrorActionPreference='Stop'; try {{ [Console]::OutputEncoding=[Text.Encoding]::UTF8 }} catch {{}}; & '{}'; exit $LASTEXITCODE",
            files::text(&file).replace('\'', "''")
        );
        c.args(["-NoProfile", "-NonInteractive"]);
        if cfg!(windows) {
            c.args(["-ExecutionPolicy", "Bypass"]);
        }
        c.args(["-Command", &how]);
    } else {
        let name = files::text(&file);
        c.args(before).arg(if lang == ScriptLang::Bash { name.replace('\\', "/") } else { name });
    }
    c.envs([("PYTHONUTF8", "1"), ("PYTHONUNBUFFERED", "1")]);
    let r = run(o, c).await;
    let _ = std::fs::remove_file(&file);
    r
}

/// To its end; an error when it couldn't be started, was stopped, or says it failed.
async fn run(o: &Of<'_>, mut c: Command) -> Res {
    own_group(&mut c);
    c.current_dir(Path::new(o.folder)).envs([("FORCE_COLOR", "0"), ("NO_COLOR", "1")]);
    // (Without what only tells this server where it runs.)
    for k in ["PORT", "APP_PORT", "PORTAL_DATA", "PORTAL_DIST"] {
        c.env_remove(k);
    }
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(false);
    let mut child = c.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => fail!("The program for it wasn't found on this computer."),
        _ => fail!("It couldn't be started: {e}"),
    })?;
    let pid = child.id().unwrap_or(0);
    let mut reading = Box::pin(futures_util::future::join(
        read(child.stdout.take(), o.project, o.run),
        read(child.stderr.take(), o.project, o.run),
    ));
    let mut read_all = false;
    let status = loop {
        tokio::select! {
            s = child.wait() => break s?,
            () = o.signal.wait() => {
                if pid != 0 {
                    kill_tree(pid);
                }
                let _ = child.wait().await;
                return o.signal.check();
            }
            _ = &mut reading, if !read_all => read_all = true,
        }
    };
    // (What it printed last; not for ever: something it started may live on and hold on to its output.)
    if !read_all {
        let _ = tokio::time::timeout(std::time::Duration::from_secs(2), reading).await;
    }
    match status.code() {
        Some(0) => Ok(()),
        Some(n) => Err(fail!("It ended with exit code {n}.")),
        None => Err(fail!("It was ended from outside.")),
    }
}

async fn read(from: Option<impl AsyncRead + Unpin>, project: &str, run: &Run) {
    let Some(mut from) = from else { return };
    let mut buf = vec![0u8; 64 << 10];
    while let Ok(n) = from.read(&mut buf).await {
        if n == 0 {
            return;
        }
        print(project, run, &String::from_utf8_lossy(&buf[..n]));
    }
}
