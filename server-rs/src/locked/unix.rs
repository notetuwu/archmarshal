// Starting a locked program on Linux and macOS, and the locks it puts on itself as it starts (before it has a second
// thread, so they hold for all of them).
use crate::base::*;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};

fn limit(what: libc::c_int, n: u64) {
    let l = libc::rlimit { rlim_cur: n as libc::rlim_t, rlim_max: n as libc::rlim_t };
    // SAFETY: a plain system call.
    unsafe {
        libc::setrlimit(what as _, &l);
    }
}
/// Starts it: nothing of the environment, the root as its folder, its memory limited, no file written, few open.
pub fn spawn(exe: &Path, args: &[&str], memory: u64) -> Res<(Child, bool)> {
    let mut c = Command::new(exe);
    c.args(args).env_clear().current_dir("/").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    // SAFETY: only async-signal-safe calls between fork and exec.
    unsafe {
        c.pre_exec(move || {
            #[cfg(target_os = "linux")]
            limit(libc::RLIMIT_AS as _, (memory + 1024) << 20); // (address space: threads' stacks count too)
            limit(libc::RLIMIT_FSIZE as _, 0);
            limit(libc::RLIMIT_CORE as _, 0);
            limit(libc::RLIMIT_NOFILE as _, 64);
            Ok(())
        });
    }
    let _ = memory;
    Ok((c.spawn()?, cfg!(target_os = "linux")))
}

/// What the program does to itself first, in `archmarshal --locked`.
pub fn lock_self() {
    // (A file grown past 0 bytes would end it: refused instead.)
    // SAFETY: plain system calls.
    unsafe {
        libc::signal(libc::SIGXFSZ, libc::SIG_IGN);
    }
    #[cfg(target_os = "linux")]
    linux::lock();
    #[cfg(target_os = "macos")]
    mac::lock();
}

#[cfg(target_os = "macos")]
mod mac {
    // (The sandbox profile is the system's own; macOS still honours it though it calls it old.)
    unsafe extern "C" {
        fn sandbox_init(profile: *const libc::c_char, flags: u64, err: *mut *mut libc::c_char) -> libc::c_int;
    }
    pub fn lock() {
        let mut err = std::ptr::null_mut();
        // SAFETY: a profile name ending in 0; SANDBOX_NAMED.
        if unsafe { sandbox_init(c"pure-computation".as_ptr(), 1, &mut err) } != 0 {
            eprintln!("[locked] macOS's sandbox couldn't be used.");
        }
    }
}

#[cfg(target_os = "linux")]
mod linux {
    #[repr(C)]
    struct Ruleset {
        fs: u64,
        net: u64,
    }
    /// Landlock: no file or folder opened, read, written or run at all, and (from its 4th version) no TCP.
    fn landlock() -> bool {
        // SAFETY: Landlock's system calls, by their numbers (the same on x86-64 and arm64).
        unsafe {
            let abi = libc::syscall(444, std::ptr::null::<Ruleset>(), 0usize, 1u32);
            if abi < 1 {
                return false;
            }
            let mut fs: u64 = (1 << 13) - 1;
            if abi >= 2 {
                fs |= 1 << 13;
            }
            if abi >= 3 {
                fs |= 1 << 14;
            }
            if abi >= 5 {
                fs |= 1 << 15;
            }
            let r = Ruleset { fs, net: if abi >= 4 { 3 } else { 0 } };
            let size = if abi >= 4 { 16usize } else { 8 };
            let fd = libc::syscall(444, &r as *const Ruleset, size, 0u32);
            if fd < 0 {
                return false;
            }
            let ok = libc::syscall(446, fd as libc::c_int, 0u32) == 0;
            libc::close(fd as libc::c_int);
            ok
        }
    }
    /// seccomp: no program started, no socket made or used, nothing of another process's.
    fn seccomp() -> bool {
        #[cfg(target_arch = "x86_64")]
        const ARCH: u32 = 0xC000_003E;
        #[cfg(target_arch = "aarch64")]
        const ARCH: u32 = 0xC000_00B7;
        #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64")))]
        return false;
        let banned = [
            libc::SYS_execve,
            libc::SYS_execveat,
            libc::SYS_socket,
            libc::SYS_socketpair,
            libc::SYS_connect,
            libc::SYS_bind,
            libc::SYS_listen,
            libc::SYS_ptrace,
            libc::SYS_process_vm_writev,
            libc::SYS_process_vm_readv,
        ];
        let f = |code: u16, jt: u8, jf: u8, k: u32| libc::sock_filter { code, jt, jf, k };
        let mut prog = vec![
            f(0x20, 0, 0, 4), // the architecture
            f(0x15, 1, 0, ARCH),
            f(0x06, 0, 0, 0x8000_0000), // another: ended
            f(0x20, 0, 0, 0),           // the call's number
            f(0x35, 0, 1, 0x4000_0000), // x32's numbers: ended
            f(0x06, 0, 0, 0x8000_0000),
        ];
        for nr in banned {
            prog.push(f(0x15, 0, 1, nr as u32));
            prog.push(f(0x06, 0, 0, 0x0005_0000 | libc::EPERM as u32));
        }
        prog.push(f(0x06, 0, 0, 0x7FFF_0000));
        let p = libc::sock_fprog { len: prog.len() as u16, filter: prog.as_mut_ptr() };
        // SAFETY: a filter that lives until the call returns (the kernel copies it).
        unsafe { libc::prctl(libc::PR_SET_SECCOMP, 2, &p as *const libc::sock_fprog) == 0 }
    }
    pub fn lock() {
        // SAFETY: a plain system call.
        unsafe {
            libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
        }
        if !landlock() {
            eprintln!("[locked] This kernel has no Landlock: files aren't closed to it.");
        }
        if !seccomp() {
            eprintln!("[locked] seccomp couldn't be used.");
        }
    }
}
