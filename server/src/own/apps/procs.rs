// The facts about the programs on this computer the app tools need, through the system itself: which listen on a
// port, a program's name, and the process that started this one.
use crate::base::*;

/// The processes that listen on a TCP port of this computer (by id). (On Windows through netstat: the system's own
/// table of connections isn't reachable with the parts of the `windows` crate this server is built with.)
pub async fn listeners(port: u16) -> Vec<u32> {
    let mut out: Vec<u32> = vec![];
    if cfg!(windows) {
        let o = proc::Opts { timeout: 15_000, most: 8 << 20, ..Default::default() };
        let text = proc::run("netstat", &["-ano", "-p", "TCP"], o).await.map(|r| r.out()).unwrap_or_default();
        for l in text.lines() {
            let w: Vec<&str> = l.split_whitespace().collect();
            let listens = w.get(3).is_some_and(|s| s.to_uppercase().contains("LISTEN"));
            if w.first().is_some_and(|s| s.eq_ignore_ascii_case("tcp"))
                && w.get(1).is_some_and(|s| s.ends_with(&format!(":{port}")))
                && listens
                && let Some(p) = w.get(4).and_then(|p| p.parse::<u32>().ok()).filter(|p| *p > 0)
                && !out.contains(&p)
            {
                out.push(p);
            }
        }
        return out;
    }
    let o = proc::Opts { timeout: 15_000, most: 8 << 20, ..Default::default() };
    let args = ["-nP".to_string(), format!("-iTCP:{port}"), "-sTCP:LISTEN".into(), "-t".into()];
    let text = proc::run("lsof", &args, o).await.map(|r| r.out()).unwrap_or_default();
    for p in text.split_whitespace().filter_map(|p| p.parse::<u32>().ok()).filter(|p| *p > 0) {
        if !out.contains(&p) {
            out.push(p);
        }
    }
    out
}

/// Each process's id, its parent's and its program ("node.exe").
#[cfg(windows)]
fn processes() -> Vec<(u32, u32, String)> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    let mut all = vec![];
    // SAFETY: the structure is sized as asked, the snapshot this call's own.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return all };
        let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snap, &raw mut e).is_ok();
        while more {
            let n = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
            all.push((e.th32ProcessID, e.th32ParentProcessID, String::from_utf16_lossy(&e.szExeFile[..n])));
            more = Process32NextW(snap, &raw mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    all
}

/// A process's program ("node.exe"), or "" when it can't be told.
pub async fn name_of(pid: u32) -> String {
    #[cfg(windows)]
    {
        processes().into_iter().find(|p| p.0 == pid).map(|p| p.2).unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        let o = proc::Opts { timeout: 15_000, ..Default::default() };
        let r = proc::run("ps", &["-p".to_string(), pid.to_string(), "-o".into(), "comm=".into()], o).await;
        r.map(|r| js::trim(&r.out()).to_string()).unwrap_or_default()
    }
}

/// The process that started this one (0: it can't be told).
pub fn parent_id() -> u32 {
    #[cfg(windows)]
    {
        let me = std::process::id();
        processes().into_iter().find(|p| p.0 == me).map_or(0, |p| p.1)
    }
    #[cfg(unix)]
    {
        std::os::unix::process::parent_id()
    }
}

/// Ends a process and what it started, by its id (elsewhere than Windows: asked to end, as `kill` does).
pub async fn end(pid: u32) -> Res {
    #[cfg(windows)]
    {
        if !proc::alive(pid) {
            bail!("The process \"{pid}\" not found.");
        }
        proc::kill_tree(pid);
    }
    #[cfg(unix)]
    // SAFETY: a plain system call.
    unsafe {
        if libc::kill(pid as i32, libc::SIGTERM) != 0 {
            bail!("{}", std::io::Error::last_os_error());
        }
    }
    Ok(())
}
