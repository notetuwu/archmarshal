// Starting a locked program on Windows: its token and job (win_token.rs), the mitigations Windows has for a process that
// reads what strangers send (no child processes, no code made at run time, no extension points, no fonts, no images of
// other computers or marked low), only its three pipes inherited, nothing of the environment but SystemRoot, and a
// working folder it can't write. Started detached, with no console: one made for it couldn't start under its token.
use super::win_box::{container_sid, open_to_locked};
use super::win_pipes::{handed, pipe};
use super::win_token::{Owned, locked_job, locked_token};
use crate::base::*;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::{FromRawHandle, OwnedHandle};
use std::path::Path;
use windows::Win32::Foundation::*;
use windows::Win32::Security::{SECURITY_ATTRIBUTES, SECURITY_CAPABILITIES};
use windows::Win32::System::Pipes::CreatePipe;
use windows::Win32::System::Threading::*;
use windows::core::{PCWSTR, PWSTR};

pub struct Spawned {
    pub pid: u32,
    pub process: Owned,
    pub job: Owned,
    pub stdin: std::process::ChildStdin,
    pub stdout: std::process::ChildStdout,
    pub stderr: std::process::ChildStderr,
    /// Whether it got the restricted, low token (else it runs with the person's own, in its job, mitigated).
    pub low: bool,
}

/// The mitigations, always on (PROCESS_CREATION_MITIGATION_POLICY_*_ALWAYS_ON).
const MITIGATIONS: u64 = (1 << 12) // the heap ends the process when it's damaged
    | (1 << 16) | (1 << 20) // addresses laid out at random, all over
    | (1 << 24) // a wrong handle ends it
    | (1 << 32) // no extension points (AppInit DLLs, IMEs and the like)
    | (1 << 36) // no code made at run time
    | (1 << 44) // only Microsoft's DLLs
    | (1 << 48) // no fonts but the system's
    | (1 << 52) | (1 << 56) // no images from another computer, or marked low
    | (1 << 60); // System32's DLLs before any beside it

fn wide(s: &std::ffi::OsStr) -> Vec<u16> {
    s.encode_wide().chain([0]).collect()
}
/// Starts `exe` with `args`, locked, its memory at most `memory` MB.
pub fn spawn(exe: &Path, args: &[&str], memory: u64) -> Res<Spawned> {
    let (in_mine, in_theirs) = pipe(true)?;
    let (out_mine, out_theirs) = pipe(false)?;
    let (err_mine, err_theirs) = pipe(false)?;
    let job = locked_job(memory)?;
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    let mut env: Vec<u16> = "SystemRoot=".encode_utf16().chain(root.encode_wide()).collect();
    // (A box's process is started only with LOCALAPPDATA there, which Windows sets to the box's own folder, with TEMP
    // and TMP: so the person's isn't handed on.)
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        env.push(0);
        env.extend("LOCALAPPDATA=".encode_utf16().chain(local.encode_wide()));
    }
    env.extend([0, 0]);
    let app = wide(exe.as_os_str());
    let mut line: Vec<u16> = format!("\"{}\"", exe.display()).encode_utf16().collect();
    for a in args {
        line.extend(format!(" {a}").encode_utf16());
    }
    line.push(0);
    let cwd = wide(&root);
    let handles = [in_theirs.0, out_theirs.0, err_theirs.0];
    let mitigations = [MITIGATIONS, 0u64];
    let child_policy: u32 = 1; // PROCESS_CREATION_CHILD_PROCESS_RESTRICTED
    let jobs = [job.0];
    let token = locked_token();
    // (No network: the box. Without it, as on a Windows too old for one, the other locks still hold.)
    let mut container = container_sid().inspect_err(|e| eprintln!("[locked] No AppContainer: {}", e.message)).ok();
    if let Some(c) = &container
        && let Err(e) = open_to_locked(exe, c)
    {
        eprintln!("[locked] {}", e.message);
    }
    let caps = container.as_mut().map(|c| SECURITY_CAPABILITIES {
        AppContainerSid: windows::Win32::Security::PSID(c.as_mut_ptr().cast()),
        ..Default::default()
    });
    if let Err(e) = &token {
        eprintln!("[locked] Windows didn't make the restricted token: {}", e.message);
    }
    // SAFETY: every buffer handed to Windows lives until the process is made; the list is deleted after.
    unsafe {
        let mut size = 0usize;
        let _ = InitializeProcThreadAttributeList(None, 5, None, &mut size);
        let mut buf = vec![0u64; size.div_ceil(8)];
        let list = LPPROC_THREAD_ATTRIBUTE_LIST(buf.as_mut_ptr().cast());
        InitializeProcThreadAttributeList(Some(list), 5, None, &mut size)?;
        let put = |attr: u32, v: *const std::ffi::c_void, n: usize| {
            UpdateProcThreadAttribute(list, 0, attr as usize, Some(v), n, None, None)
        };
        let set = put(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles.as_ptr().cast(), size_of_val(&handles))
            .and_then(|_| {
                put(PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY, mitigations.as_ptr().cast(), size_of_val(&mitigations))
            })
            .and_then(|_| put(PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY, (&raw const child_policy).cast(), 4))
            .and_then(|_| put(PROC_THREAD_ATTRIBUTE_JOB_LIST, jobs.as_ptr().cast(), size_of_val(&jobs)))
            .and_then(|_| match &caps {
                Some(c) => put(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, (&raw const *c).cast(), size_of_val(c)),
                None => Ok(()),
            });
        if let Err(e) = set {
            DeleteProcThreadAttributeList(list);
            return Err(e.into());
        }
        let mut si = STARTUPINFOEXW::default();
        si.StartupInfo.cb = std::mem::size_of::<STARTUPINFOEXW>() as u32;
        si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        si.StartupInfo.hStdInput = in_theirs.0;
        si.StartupInfo.hStdOutput = out_theirs.0;
        si.StartupInfo.hStdError = err_theirs.0;
        si.lpAttributeList = list;
        let flags = EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | DETACHED_PROCESS;
        let mut pi = PROCESS_INFORMATION::default();
        let make = |token: Option<HANDLE>, pi: &mut PROCESS_INFORMATION| {
            let mut line = line.clone();
            match token {
                Some(t) => CreateProcessAsUserW(
                    Some(t),
                    PCWSTR(app.as_ptr()),
                    Some(PWSTR(line.as_mut_ptr())),
                    None,
                    None,
                    true,
                    flags,
                    Some(env.as_ptr().cast()),
                    PCWSTR(cwd.as_ptr()),
                    &si.StartupInfo,
                    pi,
                ),
                None => CreateProcessW(
                    PCWSTR(app.as_ptr()),
                    Some(PWSTR(line.as_mut_ptr())),
                    None,
                    None,
                    true,
                    flags,
                    Some(env.as_ptr().cast()),
                    PCWSTR(cwd.as_ptr()),
                    &si.StartupInfo,
                    pi,
                ),
            }
        };
        let mut low = false;
        let made = match &token {
            Ok(t) => match make(Some(t.0), &mut pi) {
                Ok(()) => {
                    low = true;
                    Ok(())
                }
                Err(e) => {
                    eprintln!("[locked] Windows didn't start it with the restricted token: {e}");
                    make(None, &mut pi)
                }
            },
            Err(_) => make(None, &mut pi),
        };
        DeleteProcThreadAttributeList(list);
        made?;
        let _ = CloseHandle(pi.hThread);
        drop((in_theirs, out_theirs, err_theirs));
        Ok(Spawned {
            pid: pi.dwProcessId,
            process: Owned(pi.hProcess),
            job,
            stdin: handed(in_mine).into(),
            stdout: handed(out_mine).into(),
            stderr: handed(err_mine).into(),
            low,
        })
    }
}

/// Ends it at once.
pub fn kill(process: &Owned) {
    // SAFETY: the process's own handle.
    unsafe {
        let _ = TerminateProcess(process.0, 1);
    }
}
/// Waits (blocking) until it has ended: its exit code.
pub fn wait(process: &Owned) -> i64 {
    // SAFETY: the process's own handle, kept open while this waits.
    unsafe {
        WaitForSingleObject(process.0, INFINITE);
        let mut code = 0u32;
        let _ = GetExitCodeProcess(process.0, &mut code);
        i64::from(code)
    }
}
