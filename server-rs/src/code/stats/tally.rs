// One thread's count of the files it was given, and the counts put together: a file at a time, links and what's
// behind them never opened.
use super::count::{Big, top};
use super::langs::lang_of;
use super::lines::count_lines;
use super::{Progress, Sum};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::Ordering::Relaxed;

/// A text file past this counts as a file only.
const MAX_TEXT: u64 = 5 * 1024 * 1024;
const THREADS: usize = 4;

/// Endings that are never text: not even opened.
const BINARY: &str = " png jpg jpeg gif webp avif bmp ico icns tif tiff psd heic cur pdf zip gz tgz bz2 xz zst 7z rar tar jar war apk ipa dmg iso msi exe dll so dylib a o obj lib bin dat pak class pyc pyo pyd wasm node mp3 wav ogg oga flac m4a opus aac mp4 m4v mov webm mkv avi ogv ttf otf woff woff2 eot db sqlite sqlite3 mdb doc docx xls xlsx ppt pptx odt ods odp parquet onnx gguf safetensors pt pth npy npz pkl blend glb fbx ";
fn binary(name: &str) -> bool {
    match name.rfind('.') {
        Some(dot) if dot > 0 => {
            let ext = name[dot + 1..].to_lowercase();
            BINARY.split(' ').any(|e| !e.is_empty() && e == ext)
        }
        _ => false,
    }
}
/// Files a tool writes, not a person: counted as files only, so they don't drown the code.
fn generated(name: &str) -> bool {
    re!(r"(?i)^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|cargo\.lock|poetry\.lock|uv\.lock|pipfile\.lock|composer\.lock|gemfile\.lock|go\.sum|flake\.lock|packages\.lock\.json|mix\.lock|pubspec\.lock|podfile\.lock)$|\.(min\.(js|css|mjs)|map|snap)$").is_match(name)
}

/// What one thread counted.
#[derive(Default)]
pub struct Tally {
    pub sum: Sum,
    pub binary: u64,
    pub generated: u64,
    pub large: u64,
    pub unread: u64,
    pub langs: HashMap<String, Sum>,
    pub folders: HashMap<String, Sum>,
    pub sizes: Vec<Big>,
}
impl Tally {
    fn merge(&mut self, o: Tally) {
        self.sum.add(&o.sum);
        (self.binary, self.generated) = (self.binary + o.binary, self.generated + o.generated);
        (self.large, self.unread) = (self.large + o.large, self.unread + o.unread);
        for (mine, theirs) in [(&mut self.langs, o.langs), (&mut self.folders, o.folders)] {
            for (k, s) in theirs {
                mine.entry(k).or_default().add(&s);
            }
        }
        self.sizes.extend(o.sizes);
        self.sizes = top(std::mem::take(&mut self.sizes));
    }
}

pub fn count_files(root: &str, files: &[String], p: &Progress) -> Tally {
    let next = std::sync::atomic::AtomicUsize::new(0);
    let work = || {
        let (mut t, mut dirs) = (Tally::default(), HashMap::from([(String::new(), true)]));
        loop {
            let i = next.fetch_add(1, Relaxed);
            if i >= files.len() || p.stop.load(Relaxed) {
                break;
            }
            p.set_at(&files[i]);
            one(root, &files[i], &mut t, &mut dirs);
            p.done.fetch_add(1, Relaxed);
            if t.sizes.len() > 4000 {
                t.sizes = top(std::mem::take(&mut t.sizes));
            }
        }
        t
    };
    let mut all = Tally::default();
    std::thread::scope(|s| {
        let others: Vec<_> = (1..THREADS.min(files.len()).max(1)).map(|_| s.spawn(work)).collect();
        all.merge(work());
        for h in others {
            if let Ok(t) = h.join() {
                all.merge(t);
            }
        }
    });
    all
}

/// Folders seen to be real folders (true) or reached through a link, or gone (false).
fn real(root: &str, dir: &str, dirs: &mut HashMap<String, bool>) -> bool {
    if let Some(&had) = dirs.get(dir) {
        return had;
    }
    let up = dir.rfind('/').map_or("", |k| &dir[..k]);
    let ok = real(root, up, dirs)
        && std::fs::symlink_metadata(Path::new(root).join(dir))
            .is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink());
    dirs.insert(dir.to_string(), ok);
    ok
}

fn one(root: &str, rel: &str, t: &mut Tally, dirs: &mut HashMap<String, bool>) {
    let slash = rel.rfind('/');
    let name = slash.map_or(rel, |k| &rel[k + 1..]);
    let top = rel.find('/').map_or("", |k| &rel[..k]);
    // (Only a plain file in plain folders: a link, or anything behind one, isn't opened.)
    if !real(root, slash.map_or("", |k| &rel[..k]), dirs) {
        return;
    }
    let full = Path::new(root).join(rel);
    let Ok(st) = std::fs::symlink_metadata(&full) else { return }; // (in git's list, gone from the disk)
    if !st.is_file() {
        return;
    }
    t.sum.files += 1;
    t.folders.entry(top.to_string()).or_default().files += 1;
    if binary(name) {
        return t.binary += 1;
    }
    if generated(name) {
        return t.generated += 1;
    }
    if st.len() > MAX_TEXT {
        return t.large += 1;
    }
    let Ok(buf) = std::fs::read(&full) else { return t.unread += 1 };
    if buf[..buf.len().min(8192)].contains(&0) {
        return t.binary += 1;
    }
    let (lang, syntax) = lang_of(name);
    let c = count_lines(buf.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&buf), syntax);
    let s = Sum { files: 0, lines: c.code + c.comment + c.blank, code: c.code, comment: c.comment, blank: c.blank };
    let l = t.langs.entry(lang.clone()).or_default();
    l.files += 1;
    l.add(&s);
    t.sum.add(&s);
    t.folders.entry(top.to_string()).or_default().add(&s);
    t.sizes.push(Big { path: rel.to_string(), lines: s.lines, lang });
}
