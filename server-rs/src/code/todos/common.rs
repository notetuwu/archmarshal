// What the to-dos' parts share: the limits, the folders and files left out, and what a line must have to be looked at.
use regex::Regex;

/// A file's lines that may hold a to-do: the line's number (from 1) and its text (the first KEEP characters).
pub type Lines = Vec<(i64, String)>;

pub const WIN: bool = cfg!(windows);
pub const MAX_FILES: usize = 30_000;
pub const MAX_SIZE: u64 = 1024 * 1024;
pub const MAX_LINE: usize = 2000;
pub const KEEP: usize = 400;
pub const PER_FILE: usize = 400;
pub const MAX_HITS: usize = 6000;

/// The same folders the tree shows dimmed (code/workspace): fetched or built, not the project.
pub const HEAVY: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".svelte-kit",
    "target",
    "__pycache__",
    ".venv",
    "venv",
    ".cache",
    ".turbo",
    ".parcel-cache",
    ".gradle",
    ".pytest_cache",
    ".mypy_cache",
    ".tox",
    "bower_components",
    ".hg",
    ".svn",
];
pub fn heavy_dir(name: &str) -> bool {
    HEAVY.contains(&name)
}

/// Files that are never text worth reading for to-dos: pictures, archives, programs, fonts, what a tool wrote.
pub fn skip() -> &'static Regex {
    re!(
        r"(?i)\.(png|jpe?g|gif|webp|avif|bmp|ico|icns|svg|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|jar|war|exe|dll|so|dylib|bin|dat|db|sqlite3?|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|flac|psd|ai|class|o|obj|a|lib|pyc|pyo|wasm|node|map|lock|snap|onnx|gguf|safetensors|pack|idx|tmp)$|\.min\.(js|css)$|(^|/)(package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json)$"
    )
}
/// What a line must have to be looked at by the page (src/code/side/todo-scan.ts has the same).
pub fn maybe() -> &'static Regex {
    re!(r"\b(?:TODO|FIXME|BUG|HACK|NOTE|XXX)\b|@(?:todo|fixme|bug|hack|note|xxx)\b|\[[ xX]\]")
}
