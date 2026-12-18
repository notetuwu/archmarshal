// The language servers there are: what's downloaded for them (the kits, each a program of its own, fetched from npm's
// or PyPI's registry without npm), how each server is started, and the kits of old (Node scripts installed with npm),
// which still run while Node is on the PATH; with the limits the other parts use.
use crate::base::*;
use std::path::{Path, PathBuf};

pub const WIN: bool = cfg!(windows);
pub fn lsp_dir() -> PathBuf {
    crate::store::data().join("lsp")
}
/// How many language servers may run at once (each is a program, some of them big).
pub const MOST: usize = 12;

/// Where a kit's program is published: a package of npm's registry for each system (named by `of`, at the version
/// `latest` has), or a wheel on PyPI.
pub enum Get {
    Npm { latest: &'static str, of: fn() -> String },
    PyPi { name: &'static str },
}
/// What's downloaded: one folder each under data/lsp, which may serve several servers (Biome serves three, and
/// formats too). `keep` says where an entry of the package goes in the folder (None: it's left out); `program` is
/// what must be there for the kit to be ready.
pub struct Kit {
    pub id: &'static str,
    pub get: Get,
    pub keep: fn(&str) -> Option<String>,
    pub program: fn(&Path) -> PathBuf,
    /// The download, roughly, in MB.
    pub size: f64,
}
pub const KITS: &[Kit] = &[
    Kit {
        id: "typescript",
        get: Get::Npm { latest: "typescript", of: || format!("@typescript/typescript-{}-{}", platform(), arch()) },
        keep: |e| {
            let rest = e.strip_prefix("package/")?;
            (rest == "package.json" || rest.starts_with("lib/")).then(|| format!("{}/{rest}", ts_pkg()))
        },
        program: tsc,
        size: 10.0,
    },
    Kit {
        id: "pyrefly",
        get: Get::PyPi { name: "pyrefly" },
        keep: |e| {
            let (dir, name) = e.rsplit_once('/')?;
            (dir.ends_with(".data/scripts") && name == exe("pyrefly")).then(|| name.to_string())
        },
        program: |d| d.join(exe("pyrefly")),
        size: 16.0,
    },
    Kit {
        id: "biome",
        get: Get::Npm { latest: "@biomejs/biome", of: || format!("@biomejs/cli-{}-{}{}", platform(), arch(), musl()) },
        keep: |e| {
            let rest = e.strip_prefix("package/")?;
            (rest == exe("biome") || rest == "package.json").then(|| rest.to_string())
        },
        program: biome,
        size: 37.0,
    },
];
pub fn kit(id: &str) -> &'static Kit {
    KITS.iter().find(|k| k.id == id).expect("a kit of SERVERS")
}
/// Biome's program in a folder (its kit's; the formatter runs it too).
pub fn biome(dir: &Path) -> PathBuf {
    dir.join(exe("biome"))
}

/// What stood for a server before: a folder under data/lsp that npm filled, the script Node runs from it, the
/// package that says its version, and what it was told as it started.
pub struct Old {
    pub kit: &'static str,
    pub main: &'static str,
    pub pkg: &'static str,
    pub init: Option<fn() -> Value>,
}
pub struct Server {
    pub id: &'static str,
    pub name: &'static str,
    pub exts: &'static [&'static str],
    /// A downloaded one: its kit (the program is the kit's, or the folder's own copy by `exe`).
    pub kit: Option<&'static str>,
    pub exe: Option<fn(&Path) -> PathBuf>,
    pub init: Option<fn() -> Value>,
    /// The one of old (it needs Node), used while the kit isn't there.
    pub old: Option<Old>,
    /// One on the PATH: the program's name.
    pub cmd: Option<&'static str>,
    pub args: &'static [&'static str],
}
pub fn server(id: &str) -> Option<&'static Server> {
    SERVERS.iter().find(|s| s.id == id)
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
fn ts_pkg() -> String {
    format!("node_modules/@typescript/typescript-{}-{}", platform(), arch())
}
/// TypeScript 7's program (where npm put it too, so a kit npm installed still counts, and a folder's own).
pub fn tsc(dir: &Path) -> PathBuf {
    dir.join(ts_pkg()).join("lib").join(exe("tsc"))
}
const SERVER: Server =
    Server { id: "", name: "", exts: &[], kit: None, exe: None, init: None, old: None, cmd: None, args: &["--stdio"] };
const WEB: &str = "vscode-langservers-extracted";
const BIOME: &[&str] = &["lsp-proxy"];
pub static SERVERS: [Server; 8] = [
    Server {
        id: "typescript",
        name: "TypeScript and JavaScript",
        exts: &["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"],
        kit: Some("typescript"),
        args: &["--lsp", "--stdio"],
        exe: Some(tsc),
        ..SERVER
    },
    // (Pyrefly shows type errors only in folders with a config of its own, unless it's told to.)
    Server {
        id: "python",
        name: "Python (Pyrefly)",
        exts: &["py", "pyi"],
        kit: Some("pyrefly"),
        args: &["lsp"],
        init: Some(|| json!({ "pyrefly": { "displayTypeErrors": "force-on" } })),
        old: Some(Old { kit: "pyright", main: "node_modules/pyright/langserver.index.js", pkg: "pyright", init: None }),
        ..SERVER
    },
    Server {
        id: "css",
        name: "CSS and SCSS (Biome)",
        exts: &["css", "scss", "less"],
        kit: Some("biome"),
        args: BIOME,
        old: Some(Old {
            kit: "web",
            main: "node_modules/vscode-langservers-extracted/bin/vscode-css-language-server",
            pkg: WEB,
            init: None,
        }),
        ..SERVER
    },
    Server {
        id: "html",
        name: "HTML (Biome)",
        exts: &["html", "htm"],
        kit: Some("biome"),
        args: BIOME,
        old: Some(Old {
            kit: "web",
            main: "node_modules/vscode-langservers-extracted/bin/vscode-html-language-server",
            pkg: WEB,
            init: Some(
                || json!({ "provideFormatter": true, "embeddedLanguages": { "css": true, "javascript": true } }),
            ),
        }),
        ..SERVER
    },
    Server {
        id: "json",
        name: "JSON (Biome)",
        exts: &["json", "jsonc"],
        kit: Some("biome"),
        args: BIOME,
        old: Some(Old {
            kit: "web",
            main: "node_modules/vscode-langservers-extracted/bin/vscode-json-language-server",
            pkg: WEB,
            init: Some(|| json!({ "provideFormatter": true })),
        }),
        ..SERVER
    },
    Server { id: "rust", name: "Rust (rust-analyzer)", exts: &["rs"], cmd: Some("rust-analyzer"), args: &[], ..SERVER },
    Server { id: "go", name: "Go (gopls)", exts: &["go"], cmd: Some("gopls"), args: &[], ..SERVER },
    Server {
        id: "c",
        name: "C and C++ (clangd)",
        exts: &["c", "h", "cpp", "cc", "cxx", "hpp", "hh", "hxx"],
        cmd: Some("clangd"),
        args: &[],
        ..SERVER
    },
];
