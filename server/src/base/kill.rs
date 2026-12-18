// Ending a program together with everything it started, by process ids (what `taskkill /T /F` did, without starting it).

/// Ends a program and all it started. Nothing happens when it's gone already.
#[cfg(windows)]
pub fn kill_tree(pid: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_TERMINATE, TerminateProcess};
    if pid == 0 {
        return;
    }
    for p in tree(pid) {
        // SAFETY: the handle is this call's own, closed right after.
        unsafe {
            if let Ok(h) = OpenProcess(PROCESS_TERMINATE, false, p) {
                let _ = TerminateProcess(h, 1);
                let _ = CloseHandle(h);
            }
        }
    }
}
/// Every process's id, and that of the one that started it.
#[cfg(windows)]
pub fn parents() -> Vec<(u32, u32)> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    let mut all: Vec<(u32, u32)> = vec![];
    // SAFETY: the structure is sized as asked, the snapshot this call's own.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return all };
        let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snap, &raw mut e).is_ok();
        while more {
            all.push((e.th32ProcessID, e.th32ParentProcessID));
            more = Process32NextW(snap, &raw mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    all
}
/// The program, then those it started, then theirs. (A process id can be given out again: a "child" older than its
/// parent is somebody else's.)
#[cfg(windows)]
fn tree(root: u32) -> Vec<u32> {
    let all = parents();
    let mut out = vec![root];
    let mut i = 0;
    while i < out.len() {
        let parent = out[i];
        let born = started(parent);
        for (p, of) in &all {
            if *of == parent && *p != 0 && !out.contains(p) && started(*p) >= born {
                out.push(*p);
            }
        }
        i += 1;
    }
    out
}
/// When a process started (0: it can't be asked).
#[cfg(windows)]
pub fn started(pid: u32) -> u64 {
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let (mut a, mut b, mut c, mut d) = Default::default();
    // SAFETY: the handle is this call's own, the four times are ours.
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return 0 };
        let _ = GetProcessTimes(h, &raw mut a, &raw mut b, &raw mut c, &raw mut d);
        let _ = CloseHandle(h);
    }
    let a: FILETIME = a;
    (u64::from(a.dwHighDateTime) << 32) | u64::from(a.dwLowDateTime)
}
#[cfg(windows)]
pub fn alive(pid: u32) -> bool {
    use windows::Win32::Foundation::{CloseHandle, WAIT_TIMEOUT};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};
    // SAFETY: the handle is this call's own.
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else { return false };
        let on = WaitForSingleObject(h, 0) == WAIT_TIMEOUT;
        let _ = CloseHandle(h);
        on
    }
}

/// Ends a program's group (`proc::own_group`), or just it when it has none.
#[cfg(unix)]
pub fn kill_tree(pid: u32) {
    if pid == 0 {
        return;
    }
    // SAFETY: plain system calls.
    unsafe {
        if libc::kill(-(pid as i32), libc::SIGKILL) != 0 {
            libc::kill(pid as i32, libc::SIGKILL);
        }
    }
}
#[cfg(unix)]
pub fn alive(pid: u32) -> bool {
    // SAFETY: signal 0 only asks.
    unsafe { libc::kill(pid as i32, 0) == 0 }
}
