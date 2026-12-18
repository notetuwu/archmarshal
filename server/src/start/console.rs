// Where the program writes: the Windows program has no console of its own (it would open a window), so one started from
// a terminal with --prod writes to that terminal's; the installed one writes to its log, data/logs/app.log.

/// Writes to the console of the terminal it was started from, when it has none (Windows' program without a window).
pub fn attach() {
    #[cfg(windows)]
    {
        use std::os::windows::io::IntoRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Console::{
            ATTACH_PARENT_PROCESS, AttachConsole, GetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE, SetStdHandle,
        };
        // SAFETY: plain system calls on this process's own standard handles, before any other thread runs.
        unsafe {
            // (Written to a file or a pipe already: that stays.)
            if GetStdHandle(STD_OUTPUT_HANDLE).is_ok() || AttachConsole(ATTACH_PARENT_PROCESS).is_err() {
                return;
            }
            for which in [STD_OUTPUT_HANDLE, STD_ERROR_HANDLE] {
                if let Ok(f) = std::fs::OpenOptions::new().read(true).write(true).open("CONOUT$") {
                    let _ = SetStdHandle(which, HANDLE(f.into_raw_handle()));
                }
            }
        }
    }
}

/// What the program writes goes to this file from now on (appended to).
pub fn log_to(file: &std::path::Path) {
    let Ok(f) = std::fs::OpenOptions::new().create(true).append(true).open(file) else { return };
    #[cfg(windows)]
    {
        use std::os::windows::io::IntoRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Console::{STD_ERROR_HANDLE, STD_OUTPUT_HANDLE, SetStdHandle};
        let Ok(g) = f.try_clone() else { return };
        // SAFETY: the handles are this process's own, kept open for as long as it runs.
        unsafe {
            let _ = SetStdHandle(STD_OUTPUT_HANDLE, HANDLE(f.into_raw_handle()));
            let _ = SetStdHandle(STD_ERROR_HANDLE, HANDLE(g.into_raw_handle()));
        }
    }
    #[cfg(unix)]
    {
        use std::os::fd::IntoRawFd;
        let fd = f.into_raw_fd();
        // SAFETY: the file is this process's own; 1 and 2 become copies of it.
        unsafe {
            libc::dup2(fd, 1);
            libc::dup2(fd, 2);
        }
    }
}
