// Finding a server's program: in its kit's folder, in the folder's own node_modules, or on the PATH; and, for a kit of
// old that npm installed, the script and the Node that runs it.
use super::servers::{Old, Server, WIN, kit, lsp_dir};
use crate::base::files;
use std::path::{Path, PathBuf};

/// A Node to run a kit of old with.
#[derive(Clone, Debug, Default)]
pub struct Node {
    pub cmd: String,
    pub env: Vec<(String, String)>,
}

pub fn kit_dir(kit: &str) -> PathBuf {
    lsp_dir().join(kit)
}
/// A program on the PATH (on Windows also its .exe or .cmd).
pub fn on_path(name: &str, exts: Option<&[&str]>) -> Option<String> {
    let exts = exts.unwrap_or(if WIN { &[".exe", ".cmd"] } else { &[""] });
    let path = std::env::var("PATH").unwrap_or_default();
    let delimiter = if WIN { ';' } else { ':' };
    for dir in path.split(delimiter).filter(|d| !d.is_empty()) {
        for ext in exts {
            let p = Path::new(dir).join(format!("{name}{ext}"));
            if is_file(&p) {
                return Some(files::text(p));
            }
        }
    }
    None
}
/// The Node on this computer's PATH (None: there's none; what needs it says so, as installing did without npm).
pub fn node() -> Option<Node> {
    on_path("node", Some(if WIN { &[".exe"] } else { &[""] })).map(|cmd| Node { cmd, env: vec![] })
}
/// What's said when a kit of old wants Node and there's none.
pub const NO_NODE: &str =
    "needs Node.js, which isn't on this computer. Install Node.js from nodejs.org, then try again.";
/// What to do when rust-analyzer only said it isn't there: rustup puts a stand-in for it on the PATH whether the
/// component is installed or not, and that one ends at once with this.
pub fn not_in_rustup(said: &str) -> Option<&'static str> {
    (said.contains("Unknown binary 'rust-analyzer") || said.contains("'rust-analyzer' is not installed")
        || said.contains("'rust-analyzer.exe' is not installed"))
    .then_some("rust-analyzer isn't installed yet. Run this in a terminal, then click here: rustup component add rust-analyzer rust-src")
}

pub fn is_file(p: impl AsRef<Path>) -> bool {
    std::fs::metadata(p).is_ok_and(|m| m.is_file())
}
pub fn is_dir(p: impl AsRef<Path>) -> bool {
    std::fs::metadata(p).is_ok_and(|m| m.is_dir())
}
/// path.isAbsolute, as Node has it (on Windows "\x" is one too).
pub fn absolute(p: &str) -> bool {
    let b = p.as_bytes();
    if WIN {
        matches!(b.first(), Some(b'/' | b'\\'))
            || (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'/' | b'\\'))
    } else {
        b.first() == Some(&b'/')
    }
}
/// fs.realpathSync: the path as the disk has it, links followed (without Windows' "\\?\").
pub fn real(p: impl AsRef<Path>) -> std::io::Result<PathBuf> {
    let r = files::text(std::fs::canonicalize(p)?);
    Ok(PathBuf::from(match r.strip_prefix(r"\\?\UNC\") {
        Some(rest) => format!(r"\\{rest}"),
        None => r.strip_prefix(r"\\?\").map_or(r.clone(), str::to_string),
    }))
}

/// The folder's own copy of a server (its own TypeScript 7), when it has one.
pub fn own_in(s: &Server, root: Option<&Path>) -> Option<PathBuf> {
    let (exe, root) = (s.exe?, root?);
    let p = exe(root);
    is_file(&p).then_some(p)
}
/// The program of a server's kit, when it's downloaded.
pub fn kit_program(s: &Server) -> Option<PathBuf> {
    let k = kit(s.kit?);
    let p = (k.program)(&kit_dir(k.id));
    is_file(&p).then_some(p)
}
/// The kit of old that npm installed for a server, when it's there (whether Node is there or not).
pub fn old_kit(s: &'static Server) -> Option<&'static Old> {
    let old = s.old.as_ref()?;
    is_file(kit_dir(old.kit).join(old.main)).then_some(old)
}
/// How a server is started now.
pub enum Start {
    /// A program of its own: the folder's, the downloaded one, or one on the PATH.
    Program(PathBuf),
    /// A kit of old: its script, run with Node.
    Old(&'static Old, Node),
}
pub fn start_of(s: &'static Server, root: Option<&Path>) -> Option<Start> {
    if s.kit.is_none() {
        return on_path(s.cmd.unwrap_or_default(), None).map(|p| Start::Program(p.into()));
    }
    if let Some(p) = own_in(s, root).or_else(|| kit_program(s)) {
        return Some(Start::Program(p));
    }
    Some(Start::Old(old_kit(s)?, node()?))
}
pub fn ready(s: &'static Server, root: Option<&Path>) -> bool {
    start_of(s, root).is_some()
}

/// process.platform and process.arch, as npm's packages are named.
pub fn platform() -> &'static str {
    match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        o => o,
    }
}
pub fn arch() -> &'static str {
    match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "ia32",
        a => a,
    }
}
/// Linux with musl's C library (Alpine) has packages of its own.
pub fn musl() -> &'static str {
    let has = cfg!(target_os = "linux")
        && std::fs::read_dir("/lib")
            .is_ok_and(|d| d.flatten().any(|e| e.file_name().to_string_lossy().starts_with("ld-musl-")));
    if has { "-musl" } else { "" }
}
pub fn exe(name: &str) -> String {
    if WIN { format!("{name}.exe") } else { name.to_string() }
}
