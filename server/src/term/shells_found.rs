// Looking for the shells on this computer: on Windows the two PowerShells, Git Bash, the Command Prompt, each Linux of
// WSL, and what else is installed (MSYS2, Cygwin, Nushell); elsewhere the person's own shell and the system's others.
use super::shells::{Shell, env, git_bash, sys_root};
use crate::base::files;
use std::path::{Path, PathBuf};

fn shell(id: &str, label: &str, file: PathBuf, args: &[&str]) -> Shell {
    Shell { id: id.into(), label: label.into(), file, args: args.iter().map(|a| a.to_string()).collect() }
}
/// Whether a program is there. (One from the Microsoft Store is a link that can't be followed, only seen.)
fn there(p: &Path) -> bool {
    p.is_absolute() && std::fs::symlink_metadata(p).is_ok_and(|m| !m.is_dir())
}
fn on_path(name: &str) -> Option<PathBuf> {
    let path = env("PATH");
    path.split(if cfg!(windows) { ';' } else { ':' })
        .map(|d| Path::new(d.trim_matches('"')).join(name))
        .find(|p| there(p))
}
fn first(all: Vec<PathBuf>) -> Option<PathBuf> {
    all.into_iter().find(|p| there(p))
}

pub fn find() -> Vec<Shell> {
    if cfg!(windows) { on_windows() } else { elsewhere() }
}

fn on_windows() -> Vec<Shell> {
    let mut list = vec![];
    let sys = sys_root().join("System32");
    let ps = sys.join("WindowsPowerShell").join("v1.0").join("powershell.exe");
    if ps.exists() {
        list.push(shell("powershell", "PowerShell", ps, &[]));
    }
    // (PowerShell 7: where its installer puts it, or from the Microsoft Store.)
    let in_programs = |rest: &str| -> Vec<PathBuf> {
        ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].iter().map(|k| Path::new(&env(k)).join(rest)).collect()
    };
    let store = Path::new(&env("LOCALAPPDATA")).join("Microsoft").join("WindowsApps").join("pwsh.exe");
    let pwsh =
        first(in_programs("PowerShell\\7\\pwsh.exe")).or_else(|| on_path("pwsh.exe")).or_else(|| first(vec![store]));
    if let Some(file) = pwsh {
        list.push(shell("pwsh", "PowerShell 7", file, &[]));
    }
    // (Git Bash: where it usually lands, or next to the git that's on the PATH.)
    if let Some(file) = first(in_programs("Git\\bin\\bash.exe")).or_else(git_bash) {
        list.push(shell("gitbash", "Git Bash", file, &["--login"]));
    }
    let cmd = sys.join("cmd.exe");
    if cmd.exists() {
        list.push(shell("cmd", "Command Prompt", cmd, &[]));
    }
    let wsl = sys.join("wsl.exe");
    if wsl.exists() {
        for name in linuxes() {
            list.push(shell(&format!("wsl:{name}"), &format!("{name} (WSL)"), wsl.clone(), &["-d", &name]));
        }
    }
    let drive = |rest: &str| Path::new(&format!("{}\\", env("SystemDrive"))).join(rest);
    if let Some(file) = first(vec![drive("msys64\\usr\\bin\\bash.exe")]) {
        list.push(shell("msys2", "MSYS2", file, &["--login", "-i"]));
    }
    if let Some(file) = first(vec![drive("cygwin64\\bin\\bash.exe"), drive("cygwin\\bin\\bash.exe")]) {
        list.push(shell("cygwin", "Cygwin", file, &["--login", "-i"]));
    }
    let nu = first(in_programs("nu\\bin\\nu.exe")).or_else(|| first(in_programs("Programs\\nu\\bin\\nu.exe")));
    if let Some(file) = nu.or_else(|| on_path("nu.exe")) {
        list.push(shell("nu", "Nushell", file, &[]));
    }
    list
}
/// The Linux distributions of WSL, as Windows keeps them (asking wsl.exe would start it, which takes seconds). Docker's
/// own aren't for working in.
#[cfg(windows)]
fn linuxes() -> Vec<String> {
    const AT: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Lxss";
    let mut all: Vec<String> = crate::games::reg_children(AT)
        .iter()
        .filter_map(|k| crate::games::reg_text(&format!("{AT}\\{k}"), "DistributionName"))
        .filter(|n| !n.is_empty() && !n.starts_with("docker-desktop"))
        .collect();
    all.sort();
    all
}
#[cfg(not(windows))]
fn linuxes() -> Vec<String> {
    vec![]
}

fn elsewhere() -> Vec<Shell> {
    let own = Some(env("SHELL")).filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/bash".into());
    let name = |p: &str| p.rsplit('/').next().filter(|s| !s.is_empty()).unwrap_or("Shell").to_string();
    let mut list = vec![shell("shell", &name(&own), own.clone().into(), &[])];
    // (The others the system lists, one of each name, and PowerShell and Nushell where they're installed.)
    let listed = std::fs::read_to_string("/etc/shells").unwrap_or_default();
    let others = listed.lines().map(str::trim).filter(|l| l.starts_with('/')).map(PathBuf::from);
    for file in others.chain(["pwsh", "nu"].iter().filter_map(|n| on_path(n))) {
        let id = name(&files::text(&file));
        let known = list.iter().any(|s| s.label == id);
        if !known && file.exists() && !matches!(id.as_str(), "sh" | "rbash" | "dash" | "tmux" | "screen") {
            list.push(shell(&id, &id, file, &[]));
        }
    }
    list
}

#[cfg(test)]
mod tests {
    #[test]
    fn each_shell_is_found_once_and_is_there() {
        let all = super::find();
        assert!(!all.is_empty());
        for (i, s) in all.iter().enumerate() {
            assert!(super::there(&s.file), "{} isn't at {:?}", s.label, s.file);
            assert!(all[..i].iter().all(|o| o.id != s.id), "{} twice", s.id);
            assert!(!s.id.contains("docker-desktop"));
        }
    }
}
