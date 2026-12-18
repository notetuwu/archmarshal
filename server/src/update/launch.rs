// Starting programs for an update: one that outlives this one (the installer, the swap script), one waited for, and
// a path quoted for a script.
use crate::base::Res;
use crate::base::proc::{self, Opts};
use std::process::{Command, Stdio};

/// Starts a program on its own, so it keeps running when this one exits.
pub fn launch(file: &str, args: &[String]) -> Res {
    #[cfg(windows)]
    let mut c = {
        use std::os::windows::process::CommandExt;
        // On Windows a program started straight from here, detached or not, ended with this one before it got going
        // (seen: the swap script never ran, and the update hung at "Installing"); started by cmd's `start` it keeps
        // going. The command line is written out whole (/s: cmd takes off only the outer quotes), so paths with spaces
        // stay whole.
        let line: Vec<String> =
            std::iter::once(file).chain(args.iter().map(String::as_str)).map(|a| format!("\"{a}\"")).collect();
        let mut c = Command::new("cmd.exe");
        c.raw_arg(format!("/d /s /c \"start \"\" /b {}\"", line.join(" ")));
        // (As Node started it: DETACHED_PROCESS, CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW.)
        c.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0800_0000);
        c
    };
    #[cfg(unix)]
    let mut c = {
        use std::os::unix::process::CommandExt;
        let mut c = Command::new(file);
        c.args(args);
        // SAFETY: setsid is safe to call between fork and exec.
        unsafe {
            c.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        c
    };
    c.current_dir(std::env::temp_dir()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    c.spawn()?;
    Ok(())
}

/// Runs a program to its end: an error when it can't be started or doesn't end well.
pub async fn run(cmd: &str, args: &[String]) -> Res {
    let ran = proc::run(cmd, args, Opts::default()).await?;
    if !ran.ok() {
        let code = ran.code.map_or("null".to_string(), |c| c.to_string());
        bail!("{cmd} ended with {code}");
    }
    Ok(())
}

/// A path quoted for PowerShell (Windows) or sh.
pub fn q(s: &str, win: bool) -> String {
    format!("'{}'", s.replace('\'', if win { "''" } else { r"'\''" }))
}
