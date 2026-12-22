// The programs of an app that came from a drive, found by where they lie: every one that runs out of its own folder,
// and none else.
use crate::base::*;
use std::path::{Path, PathBuf};

fn inside(image: &Path, dir: &Path) -> bool {
    let plain = |p: &Path| files::text(p).trim_start_matches(r"\\?\").replace('\\', "/").to_lowercase();
    plain(image).starts_with(&format!("{}/", plain(dir)))
}
/// Every process's id.
fn all() -> Vec<u32> {
    #[cfg(windows)]
    return kill::parents().into_iter().map(|p| p.0).collect();
    #[cfg(not(windows))]
    return std::fs::read_dir("/proc")
        .map(|d| d.flatten().filter_map(|e| files::text(e.file_name()).parse().ok()).collect())
        .unwrap_or_default();
}
fn ours(dir: &Path) -> Vec<u32> {
    all().into_iter().filter(|p| *p != std::process::id() && kill::image(*p).is_some_and(|i| inside(&i, dir))).collect()
}
/// Ends them, and waits until they're gone (their files can be replaced then); whether any ran.
pub async fn end_ours(dir: &Path) -> bool {
    let dir: PathBuf = dir.into();
    let mut had = false;
    for _ in 0..50 {
        let d = dir.clone();
        let now = heavy(move || ours(&d)).await.unwrap_or_default();
        if now.is_empty() {
            break;
        }
        had = true;
        now.into_iter().for_each(kill::kill_tree);
        sleep(100).await;
    }
    had
}
/// Whether an app being started has ended again, so nobody waits minutes for it. Only one that came from a drive: its
/// programs are known by where they lie.
pub struct Watch {
    dir: PathBuf,
    /// When one of its programs was last seen (at first: when this began), and whether any was.
    last: i64,
    seen: bool,
    looked: i64,
}
impl Watch {
    pub fn of(cwd: &str) -> Option<Watch> {
        let (dir, now) = (PathBuf::from(cwd), js::now());
        inside(&dir, &super::known::root()).then_some(Watch { dir, last: now, seen: false, looked: now })
    }
    /// Asked again and again; looks once a second.
    pub async fn ended(&mut self) -> bool {
        if js::now() - self.looked < 1000 {
            return false;
        }
        let d = self.dir.clone();
        let here = heavy(move || !ours(&d).is_empty()).await.unwrap_or(true);
        self.looked = js::now();
        if here {
            (self.seen, self.last) = (true, self.looked);
        }
        // (One that starts another and ends has a moment; one never seen may still be held up by a virus scan.)
        self.looked - self.last > if self.seen { 3000 } else { 30_000 }
    }
}
/// The program that has the app's port, when it isn't one of the app's own: its name.
pub async fn stranger_at(port: u16, dir: &Path) -> Option<String> {
    for pid in crate::own::apps::listeners(port).await {
        let image = kill::image(pid);
        if !image.as_ref().is_some_and(|i| inside(i, dir)) {
            return Some(
                image.and_then(|i| i.file_name().map(files::text)).unwrap_or_else(|| "another program".into()),
            );
        }
    }
    None
}
