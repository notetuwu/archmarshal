// What's too private to hand out: the disk the system is on, which is never a drive (store.rs), and the files and
// folders programs keep sign-ins in, which no guest gets whatever is shared (the share group's neverShared).
// It can't know every private folder: the share dialog says so too.
use crate::base::*;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

/// The disk the system is on: "C:\" as a rule on Windows (wherever Windows is), "/" on a Mac and on Linux.
pub static SYSTEM_DISK: LazyLock<String> = LazyLock::new(|| {
    if cfg!(windows) {
        let root = std::env::var("SystemRoot").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| r"C:\Windows".into());
        re!(r"^(?:[A-Za-z]:[\\/]?|[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?|[\\/])")
            .find(&root)
            .map_or_else(String::new, |m| m.as_str().to_string())
    } else {
        "/".into()
    }
});
/// A Mac shows the same disk at these as well.
const ALSO: &[&str] =
    if cfg!(target_os = "macos") { &["/System", "/System/Volumes", "/System/Volumes/Data"] } else { &[] };

/// The disk's number and the file's on it, to tell two names of one thing apart ("" when it can't be said).
fn number(p: &Path) -> Option<(u64, u64)> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let m = std::fs::metadata(p).ok()?;
        (m.ino() != 0).then(|| (m.dev(), m.ino()))
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::Storage::FileSystem::{BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle};
        // (A folder opens only with FILE_FLAG_BACKUP_SEMANTICS.)
        let f = std::fs::OpenOptions::new().read(true).custom_flags(0x0200_0000).open(p).ok()?;
        let mut i = BY_HANDLE_FILE_INFORMATION::default();
        unsafe { GetFileInformationByHandle(HANDLE(f.as_raw_handle()), &mut i) }.ok()?;
        let ino = (u64::from(i.nFileIndexHigh) << 32) | u64::from(i.nFileIndexLow);
        (ino != 0).then_some((u64::from(i.dwVolumeSerialNumber), ino))
    }
}

/// Whether a path is the system's whole disk, by whatever name it's reached (a link to it, "\\?\C:\").
pub fn is_system_disk(p: &str) -> bool {
    let full = files::text(files::resolve(p));
    let same = |a: &str, b: &str| if cfg!(windows) { a.to_lowercase() == b.to_lowercase() } else { a == b };
    let all: Vec<&str> = std::iter::once(SYSTEM_DISK.as_str()).chain(ALSO.iter().copied()).collect();
    if all.iter().any(|d| same(&full, d)) {
        return true;
    }
    let Some(n) = number(&PathBuf::from(&full)) else { return false };
    all.iter().any(|d| number(Path::new(d)) == Some(n))
}

/// Names programs keep keys, passwords and sign-ins under, wherever they are: a drive isn't shared from inside one.
/// (Inside what's shared, is_private goes further.)
fn secret(name: &str) -> bool {
    rx!(
        r"^(\.(ssh|aws|azure|gnupg|kube|docker|claude|codex|gemini|config|local|password-store|mozilla|thunderbird)|\.(npmrc|pypirc|netrc|git-credentials|pgpass)|_netrc|\.\w+_history|\.env(\.(?!example$|sample$|template$).+)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?)$",
        "i"
    )
    .find(name)
    .is_some()
}
fn library() -> Option<PathBuf> {
    cfg!(target_os = "macos").then(|| files::home().join("Library"))
}

/// Files that hold a key, passwords or a sign-in, by their name or ending ("server.key", "prod.env", "id_ed25519_work").
fn key(name: &str) -> bool {
    re!(r"(?i)^(id_(rsa|dsa|ecdsa|ed25519)(_sk)?([._ -].*)?|_netrc|wallet\.dat|credentials(\.(json|ya?ml|toml|ini|csv))?|secrets?\.(json|ya?ml|toml|ini|txt)|(client_secret|service[_-]?account).*\.json|.*\.tfstate(\.backup)?|.*\.(env|pem|ppk|pfx|p12|jks|keystore|bks|kdbx?|ovpn|agekey|keytab|mobileprovision|key))$")
        .is_match(name)
}
/// A presentation of Apple's Keynote ends in ".key" as well: it's a zip (or a folder), which no key is.
fn is_keynote(full: &str) -> bool {
    use std::io::Read;
    if !re!(r"(?i)\.key$").is_match(full) {
        return false;
    }
    let Ok(st) = std::fs::metadata(full) else { return false };
    if st.is_dir() {
        return true;
    }
    let mut b = [0u8; 4];
    std::fs::File::open(full).and_then(|mut f| f.read_exact(&mut b)).is_ok() && u32::from_le_bytes(b) == 0x0403_4b50
}

/// Whether a name on the way to something shared is a private one; `full`: the folder or file itself. Every name that
/// starts with a dot is: that's where programs keep their own things (.ssh, .git with all a project ever held, .env,
/// .cargo, .vault-token…), and no list of them is ever complete.
pub fn is_private(name: &str, full: &str) -> bool {
    name.starts_with('.')
        || secret(name)
        || name.eq_ignore_ascii_case("appdata")
        || (key(name) && !is_keynote(full))
        || library().is_some_and(|l| files::text(l) == full)
}
/// Whether a drive's own folder is, or lies in, a private one. (AppData isn't looked for there: programs keep ordinary
/// folders in it too, and a drive is a folder the owner chose.)
pub fn is_private_root(root: &str) -> bool {
    re!(r"[\\/]+").split(root).any(secret)
}
