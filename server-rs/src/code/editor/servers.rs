// The language servers there are: what npm installs for the downloaded ones (the kits), and how each server is
// started; with the limits the other parts use.
use crate::base::*;
use std::path::{Path, PathBuf};

pub const WIN: bool = cfg!(windows);
pub fn lsp_dir() -> PathBuf {
    crate::store::data().join("lsp")
}
/// How many language servers may run at once (each is a program, some of them big).
pub const MOST: usize = 12;

/// What npm installs: one folder each under data/lsp, which may hold several servers (the web one has three).
pub struct Kit {
    pub id: &'static str,
    pub pkgs: &'static [&'static str],
    pub size: f64,
}
pub const KITS: &[Kit] = &[
    Kit { id: "typescript", pkgs: &["typescript"], size: 30.0 },
    Kit { id: "pyright", pkgs: &["pyright"], size: 20.0 },
    Kit { id: "web", pkgs: &["vscode-langservers-extracted"], size: 12.0 },
];
pub fn kit(id: &str) -> &'static Kit {
    KITS.iter().find(|k| k.id == id).expect("a kit of SERVERS")
}

pub struct Server {
    pub id: &'static str,
    pub name: &'static str,
    pub exts: &'static [&'static str],
    /// A downloaded one: its kit, and the script run with Node from the kit's folder, or a program of its own in it
    /// (`exe`, given the kit's folder, or a folder with its own copy); and what it's told as it starts.
    pub kit: Option<&'static str>,
    pub main: Option<&'static str>,
    pub exe: Option<fn(&Path) -> PathBuf>,
    pub init: Option<fn() -> Value>,
    /// One on the PATH: the program's name.
    pub cmd: Option<&'static str>,
    pub args: &'static [&'static str],
}
pub fn server(id: &str) -> Option<&'static Server> {
    SERVERS.iter().find(|s| s.id == id)
}

/// process.platform and process.arch, as npm names TypeScript 7's packages.
fn platform() -> &'static str {
    match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        o => o,
    }
}
fn arch() -> &'static str {
    match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "ia32",
        a => a,
    }
}
fn tsc(dir: &Path) -> PathBuf {
    dir.join("node_modules")
        .join("@typescript")
        .join(format!("typescript-{}-{}", platform(), arch()))
        .join("lib")
        .join(if WIN { "tsc.exe" } else { "tsc" })
}
const SERVER: Server = Server {
    id: "",
    name: "",
    exts: &[],
    kit: None,
    main: None,
    exe: None,
    init: None,
    cmd: None,
    args: &["--stdio"],
};
pub static SERVERS: [Server; 8] = [
    // (TypeScript 7 is a program of its own, in a package for each system, which npm picks.)
    Server {
        id: "typescript",
        name: "TypeScript and JavaScript",
        exts: &["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"],
        kit: Some("typescript"),
        args: &["--lsp", "--stdio"],
        exe: Some(tsc),
        ..SERVER
    },
    Server {
        id: "python",
        name: "Python (Pyright)",
        exts: &["py", "pyi"],
        kit: Some("pyright"),
        main: Some("node_modules/pyright/langserver.index.js"),
        ..SERVER
    },
    Server {
        id: "css",
        name: "CSS, SCSS and Less",
        exts: &["css", "scss", "less"],
        kit: Some("web"),
        main: Some("node_modules/vscode-langservers-extracted/bin/vscode-css-language-server"),
        ..SERVER
    },
    Server {
        id: "html",
        name: "HTML",
        exts: &["html", "htm"],
        kit: Some("web"),
        main: Some("node_modules/vscode-langservers-extracted/bin/vscode-html-language-server"),
        init: Some(|| json!({ "provideFormatter": true, "embeddedLanguages": { "css": true, "javascript": true } })),
        ..SERVER
    },
    Server {
        id: "json",
        name: "JSON",
        exts: &["json", "jsonc"],
        kit: Some("web"),
        main: Some("node_modules/vscode-langservers-extracted/bin/vscode-json-language-server"),
        init: Some(|| json!({ "provideFormatter": true })),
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
