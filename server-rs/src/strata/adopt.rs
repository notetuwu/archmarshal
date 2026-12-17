// A start of Strata's that goes on without this server (it was started again meanwhile): found and taken up as the job.
use super::cli::strata_bin;
use super::download::watch_job;
use super::serving::up;
use super::state::{Job, JobRef, LIVE, Phase, end_job};
use crate::base::*;
use crate::store::write_settings;
use std::cell::RefCell;

/// A start of this Strata's that runs as a program now ("pid|command line"), "" when none: the one in STRATA_DATA_DIR
/// when that's set, so a copy of Archmarshal for trying things out never sees the real one's. Windows only.
pub async fn launch_process() -> String {
    let Some(bin) = strata_bin() else { return String::new() };
    if !cfg!(windows) {
        return String::new();
    }
    let home = bin.parent().and_then(|p| p.parent()).map(files::text).unwrap_or_default().to_lowercase();
    heavy(move || {
        let found = starts();
        found.into_iter().find(|l| l.to_lowercase().contains(&home)).unwrap_or_default()
    })
    .await
    .unwrap_or_default()
}
/// The python.exe programs that are a `strata.py … launch` (not a stop, not a plan), as "pid|command line".
#[cfg(windows)]
fn starts() -> Vec<String> {
    use crate::games::win;
    let like = |c: &str, p: &str| c.to_lowercase().contains(p);
    win::processes()
        .into_iter()
        .filter(|p| p.name.eq_ignore_ascii_case("python"))
        .filter_map(|p| Some((p.pid, command_line(p.pid)?)))
        .filter(|(_, c)| {
            let low = c.to_lowercase();
            low.find("strata.py").is_some_and(|i| low[i..].contains("launch"))
                && !like(c, "--stop")
                && !like(c, "--plan")
        })
        .map(|(pid, c)| format!("{pid}|{c}"))
        .collect()
}
#[cfg(not(windows))]
fn starts() -> Vec<String> {
    vec![]
}
/// Another program's command line (Windows 8.1 and later let it be asked with the least rights).
#[cfg(windows)]
fn command_line(pid: u32) -> Option<String> {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    #[link(name = "ntdll")]
    unsafe extern "system" {
        fn NtQueryInformationProcess(h: HANDLE, class: u32, info: *mut u8, len: u32, ret: *mut u32) -> i32;
    }
    const COMMAND_LINE: u32 = 60;
    // SAFETY: the handle is this call's own; the answer is a UNICODE_STRING whose text lies within the buffer.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = vec![0u8; 8192];
        let mut n = 0u32;
        let mut r = NtQueryInformationProcess(h, COMMAND_LINE, buf.as_mut_ptr(), buf.len() as u32, &raw mut n);
        if r != 0 && n as usize > buf.len() {
            buf = vec![0u8; n as usize];
            r = NtQueryInformationProcess(h, COMMAND_LINE, buf.as_mut_ptr(), buf.len() as u32, &raw mut n);
        }
        let _ = CloseHandle(h);
        if r != 0 {
            return None;
        }
        // (UNICODE_STRING: its length in bytes, then, aligned, the pointer to its text.)
        let len = u16::from_ne_bytes([buf[0], buf[1]]) as usize / 2;
        let at = std::ptr::read_unaligned(buf.as_ptr().add(size_of::<usize>()) as *const *const u16);
        let start = buf.as_ptr() as usize;
        if (at as usize) < start || at as usize + len * 2 > start + buf.len() {
            return None;
        }
        Some(String::from_utf16_lossy(std::slice::from_raw_parts(at, len)))
    }
}

/// A start of Strata's that goes on without this server knowing of it (the server was started again meanwhile, after a
/// crash; Strata's own program keeps downloading and starting): taken up again as the job, so Settings and the chats
/// show how far it is, until that program ends.
pub fn adopt_running() {
    if LIVE.with_borrow(|l| l.job.is_some()) {
        return;
    }
    go(async {
        let ours = launch_process().await;
        let (pid_text, line) = ours.split_once('|').unwrap_or((&ours, ""));
        let pid = pid_text.parse::<u32>().unwrap_or(0);
        let arg = |name: &str| {
            let r = regex::Regex::new(&format!(r"--{name}\s+(\S+)")).ok()?;
            r.captures(line).map(|c| c[1].to_string())
        };
        let (family, model) = (arg("family").unwrap_or_default(), arg("model").unwrap_or_default());
        if pid == 0 || model.is_empty() || LIVE.with_borrow(|l| l.job.is_some()) {
            return;
        }
        let mine: JobRef =
            Rc::new(RefCell::new(Job::new(&family, &model, "Going on with the start that was under way…")));
        LIVE.with_borrow_mut(|l| l.job = Some(mine.clone()));
        watch_job(&mine);
        // (Its program's lines don't reach this server any more: its end is seen by it being gone.)
        loop {
            sleep(3000).await;
            if mine.borrow().phase != Phase::Running {
                return;
            }
            if kill::alive(pid) {
                continue;
            }
            if up().await {
                end_job(&mine, "");
                mine.borrow_mut().line = "Running".into();
                let _ = write_settings(&json!({ "ai": { "strataModel": format!("{family}/{model}") } }));
            } else {
                end_job(
                    &mine,
                    "Strata's start ended without a model running. Look at Settings → Local models → Strata.",
                );
            }
            return;
        }
    });
}
