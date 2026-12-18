// A program and everything it ever started, known together even when the programs between them are gone (a Windows
// job): a walk down from parent to child loses what Git Bash starts, as its own go-betweens end at once. Nothing is
// limited by it, and nothing ends with it.
// Used to end what a stopped command leaves: its shell is ended, and the server "npm run dev" started goes on.

/// A process of a job: its id, when it started, and its parent while that ran.
pub type Member = (u32, u64, u32);

#[cfg(windows)]
pub use win::Job;

#[cfg(windows)]
mod win {
    use super::Member;
    use crate::base::kill::{alive, kill_tree, parents, started};
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::*;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

    pub struct Job(HANDLE);
    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: the handle is this job's own.
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
    impl Job {
        /// A job with this program in it, and all it starts from here on. None: it couldn't be made.
        pub fn of(pid: u32) -> Option<Job> {
            // SAFETY: both handles are this call's own; the job's is kept, the process's closed.
            unsafe {
                let job = Job(CreateJobObjectW(None, None).ok()?);
                let h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid).ok()?;
                let put = AssignProcessToJobObject(job.0, h);
                let _ = CloseHandle(h);
                put.ok().map(|()| job)
            }
        }
        fn ids(&self) -> Vec<u32> {
            // (The list's head is two 32-bit counts, then come the ids, each as wide as a pointer.)
            let mut buf = vec![0usize; 2048];
            // SAFETY: the buffer is as long as said, and the system fills in no more than that.
            unsafe {
                let (at, len) = (buf.as_mut_ptr().cast(), size_of_val(&buf[..]) as u32);
                if QueryInformationJobObject(Some(self.0), JobObjectBasicProcessIdList, at, len, None).is_err() {
                    return vec![];
                }
                let n = (*buf.as_ptr().cast::<JOBOBJECT_BASIC_PROCESS_ID_LIST>()).NumberOfProcessIdsInList as usize;
                let head = std::mem::offset_of!(JOBOBJECT_BASIC_PROCESS_ID_LIST, ProcessIdList) / size_of::<usize>();
                buf.iter().skip(head).take(n).map(|p| *p as u32).collect()
            }
        }
        /// Its processes whose parent still runs.
        pub fn members(&self) -> Vec<Member> {
            let of = parents();
            let parent = |p: u32| of.iter().find(|x| x.0 == p).map(|x| x.1);
            let all = self.ids().into_iter().filter_map(|p| Some((p, started(p), parent(p)?)));
            all.filter(|(_, born, up)| *born != 0 && alive(*up) && started(*up) <= *born).collect()
        }
        /// Ends those of `was` (earlier `members`) that go on though their parent has ended since.
        pub fn end_lost(&self, was: &[Member]) {
            let now = self.ids();
            for (p, born, up) in was {
                if now.contains(p) && started(*p) == *born && !alive(*up) {
                    kill_tree(*p);
                }
            }
        }
    }
}

/// (Elsewhere a command is ended with its whole group.)
#[cfg(unix)]
pub struct Job;
#[cfg(unix)]
impl Job {
    pub fn of(_: u32) -> Option<Job> {
        None
    }
    pub fn members(&self) -> Vec<Member> {
        vec![]
    }
    pub fn end_lost(&self, _: &[Member]) {}
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use crate::base::kill::{alive, kill_tree};
    use std::process::Command;

    #[test]
    fn what_a_stopped_shell_leaves() {
        let wait = || std::thread::sleep(std::time::Duration::from_millis(900));
        // (The first shell waits a moment, so that it's in the job before it starts anything.)
        let line = "ping -n 2 127.0.0.1 >nul & cmd /c ping -n 60 127.0.0.1 >nul & ping -n 61 127.0.0.1 >nul";
        let mut c = Command::new("cmd.exe");
        let mut top = c.args(["/d", "/s", "/c", line]).spawn().unwrap();
        let job = Job::of(top.id()).unwrap();
        wait();
        wait();
        let was = job.members();
        let shell = was.iter().find(|m| m.2 == top.id() && was.iter().any(|x| x.2 == m.0)).unwrap().0;
        let ping = was.iter().find(|m| m.2 == shell).unwrap().0;
        job.end_lost(&was);
        assert!(alive(ping), "nothing is lost yet");
        Command::new("taskkill").args(["/PID", &shell.to_string(), "/F"]).output().unwrap();
        wait();
        assert!(alive(ping), "a shell ended alone leaves it");
        job.end_lost(&was);
        wait();
        assert!(!alive(ping));
        assert!(alive(top.id()) && job.members().iter().any(|m| m.2 == top.id()), "the rest goes on");
        kill_tree(top.id());
        let _ = top.wait();
    }
}
