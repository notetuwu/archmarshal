// Before Photon starts: a free port for it, and a Photon an earlier run of Archmarshal left behind, ended.
use crate::base::*;

pub fn free_port(want: u16) -> u16 {
    let try_port =
        |p: u16| std::net::TcpListener::bind(("127.0.0.1", p)).ok().and_then(|l| l.local_addr().ok()).map(|a| a.port());
    try_port(want).or_else(|| try_port(0)).unwrap_or(want)
}

/// Ends a Photon an earlier run of Archmarshal left (it was ended hard): only when that process is a Java.
pub fn end_leftover(pid: Option<i64>, ours: Option<u32>) {
    let Some(pid) = pid.filter(|p| *p > 0 && *p <= u32::MAX as i64).map(|p| p as u32) else { return };
    if ours == Some(pid) || !proc::alive(pid) {
        return;
    }
    #[cfg(windows)]
    if exe_of(pid).is_some_and(|n| re!(r"(?i)^javaw?\.exe$").is_match(&n)) {
        proc::kill_tree(pid);
    }
}
#[cfg(windows)]
fn exe_of(pid: u32) -> Option<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::*;
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut found = None;
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        while ok {
            if e.th32ProcessID == pid {
                let n = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
                found = Some(String::from_utf16_lossy(&e.szExeFile[..n]));
                break;
            }
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
        found
    }
}
