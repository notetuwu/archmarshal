// The languages the Stats tab knows: their names (the page has a colour per name, src/code/side/stats-langs.ts), their
// endings or whole file names, and how each writes comments.
use std::collections::HashMap;
use std::sync::LazyLock;

/// How a language writes comments: what starts one that ends with its line, the pairs around a longer one, and
/// (`tri`) Python's triple quotes, a comment at the start of a line and a string anywhere else.
pub struct Syntax {
    pub line: &'static [&'static str],
    pub block: &'static [(&'static str, &'static str)],
    pub tri: bool,
}
const fn s(line: &'static [&'static str], block: &'static [(&'static str, &'static str)]) -> Syntax {
    Syntax { line, block, tri: false }
}
const C: Syntax = s(&["//"], &[("/*", "*/")]);
const HASH: Syntax = s(&["#"], &[]);
const HTML: Syntax = s(&[], &[("<!--", "-->")]);
pub const NONE: Syntax = s(&[], &[]);
const MIXED: Syntax = s(&["//"], &[("<!--", "-->"), ("/*", "*/")]);
const PYTHON: Syntax = Syntax { line: &["#"], block: &[], tri: true };

/// Name, endings, comments.
static LANGS: &[(&str, &str, Syntax)] = &[
    ("TypeScript", "ts mts cts", C),
    ("TSX", "tsx", C),
    ("JavaScript", "js mjs cjs", C),
    ("JSX", "jsx", C),
    ("JSON", "json webmanifest", NONE),
    ("JSON with comments", "jsonc json5", C),
    ("HTML", "html htm xhtml", HTML),
    ("CSS", "css", s(&[], &[("/*", "*/")])),
    ("SCSS", "scss", C),
    ("Sass", "sass", C),
    ("Less", "less", C),
    ("Stylus", "styl", C),
    ("Vue", "vue", MIXED),
    ("Svelte", "svelte", MIXED),
    ("Astro", "astro", MIXED),
    ("Markdown", "md markdown", HTML),
    ("MDX", "mdx", s(&[], &[("<!--", "-->"), ("{/*", "*/}")])),
    ("Python", "py pyi pyw", PYTHON),
    ("Jupyter notebook", "ipynb", NONE),
    ("Rust", "rs", C),
    ("Go", "go", C),
    ("C", "c h", C),
    ("C++", "cc cpp cxx hpp hh hxx ino", C),
    ("C#", "cs csx", C),
    ("Objective-C", "m mm", C),
    ("Java", "java", C),
    ("Kotlin", "kt kts", C),
    ("Swift", "swift", C),
    ("Dart", "dart", C),
    ("Scala", "scala sc", C),
    ("Groovy", "groovy gradle", C),
    ("Zig", "zig", s(&["//"], &[])),
    ("PHP", "php phtml", s(&["//", "#"], &[("/*", "*/")])),
    ("Ruby", "rb rake gemspec", s(&["#"], &[("=begin", "=end")])),
    ("Perl", "pl pm", s(&["#"], &[("=pod", "=cut")])),
    ("Shell", "sh bash zsh fish ksh", HASH),
    ("PowerShell", "ps1 psm1 psd1", s(&["#"], &[("<#", "#>")])),
    ("Batch", "bat cmd", s(&["rem ", "REM ", "Rem ", "::", "@rem ", "@REM "], &[])),
    ("YAML", "yml yaml", HASH),
    ("TOML", "toml", HASH),
    ("INI", "ini cfg conf properties editorconfig", s(&["#", ";"], &[])),
    ("XML", "xml xsd xsl xslt plist csproj vcxproj props targets resx xaml", HTML),
    ("SVG", "svg", HTML),
    ("SQL", "sql", s(&["--"], &[("/*", "*/")])),
    ("GraphQL", "graphql gql", HASH),
    ("Protocol Buffers", "proto", C),
    ("Lua", "lua", s(&["--"], &[("--[[", "]]")])),
    ("Haskell", "hs lhs", s(&["--"], &[("{-", "-}")])),
    ("Elm", "elm", s(&["--"], &[("{-", "-}")])),
    ("Elixir", "ex exs", HASH),
    ("Erlang", "erl hrl", s(&["%"], &[])),
    ("Clojure", "clj cljs cljc edn", s(&[";"], &[])),
    ("Lisp", "lisp lsp el scm rkt", s(&[";"], &[("#|", "|#")])),
    ("F#", "fs fsx fsi", s(&["//"], &[("(*", "*)")])),
    ("OCaml", "ml mli", s(&[], &[("(*", "*)")])),
    ("Visual Basic", "vb vbs bas", s(&["'"], &[])),
    ("R", "r rmd", HASH),
    ("Julia", "jl", s(&["#"], &[("#=", "=#")])),
    ("Nix", "nix", s(&["#"], &[("/*", "*/")])),
    ("Terraform", "tf tfvars hcl", s(&["#", "//"], &[("/*", "*/")])),
    ("Solidity", "sol", C),
    ("GLSL", "glsl vert frag wgsl", C),
    ("Assembly", "asm s", s(&[";", "#"], &[])),
    ("LaTeX", "tex sty bib", s(&["%"], &[])),
    ("Handlebars", "hbs handlebars mustache", s(&[], &[("{{!--", "--}}"), ("<!--", "-->")])),
    ("Pug", "pug jade", s(&["//"], &[])),
    ("Inno Setup", "iss", s(&[";", "//"], &[])),
    ("AutoHotkey", "ahk", s(&[";"], &[("/*", "*/")])),
    ("Nim", "nim nims", HASH),
    ("GDScript", "gd", HASH),
    ("Crystal", "cr", HASH),
    ("CoffeeScript", "coffee", HASH),
    ("Starlark", "bzl bazel star", HASH),
    ("Tcl", "tcl", HASH),
    ("Awk", "awk", HASH),
    ("Haxe", "hx", C),
    ("D", "d", C),
    ("Odin", "odin", C),
    ("Bicep", "bicep", C),
    ("HLSL", "hlsl shader cginc", C),
    ("Verilog", "v sv svh vh", C),
    ("Typst", "typ", C),
    ("Gleam", "gleam", s(&["//"], &[])),
    ("Prisma", "prisma", s(&["//"], &[])),
    ("AsciiDoc", "adoc asciidoc", s(&["//"], &[])),
    ("VHDL", "vhd vhdl", s(&["--"], &[])),
    ("Ada", "adb ads", s(&["--"], &[])),
    ("Fortran", "f90 f95 f03 f08 f for", s(&["!"], &[])),
    ("Pascal", "pas pp dpr lpr", s(&["//"], &[("{", "}"), ("(*", "*)")])),
    ("Vim script", "vim", s(&["\""], &[])),
    ("ERB", "erb", s(&[], &[("<%#", "%>"), ("<!--", "-->")])),
    ("EJS", "ejs", s(&[], &[("<%#", "%>"), ("<!--", "-->")])),
    ("Twig", "twig", s(&[], &[("{#", "#}")])),
    ("Jinja", "jinja jinja2 j2", s(&[], &[("{#", "#}")])),
    ("Razor", "cshtml razor", s(&[], &[("@*", "*@"), ("<!--", "-->")])),
    ("reStructuredText", "rst", NONE),
    ("Text", "txt text log", NONE),
    ("CSV", "csv tsv", NONE),
    ("Diff", "diff patch", NONE),
];
static BY_EXT: LazyLock<HashMap<&'static str, (&'static str, &'static Syntax)>> = LazyLock::new(|| {
    let mut m = HashMap::new();
    for (name, exts, syntax) in LANGS {
        for e in exts.split(' ') {
            m.insert(e, (*name, syntax));
        }
    }
    m
});

/// Files known by their whole name.
fn by_name(name: &str) -> Option<(&'static str, &'static Syntax)> {
    let tests: [(&regex::Regex, &str, &'static Syntax); 8] = [
        (re!(r"(?i)^(dockerfile|containerfile)(\..+)?$|\.dockerfile$"), "Dockerfile", &HASH),
        (re!(r"(?i)^(gnu)?makefile$|\.mk$"), "Makefile", &HASH),
        (re!(r"(?i)^cmakelists\.txt$|\.cmake$"), "CMake", &HASH),
        (re!(r"(?i)^(gemfile|rakefile|vagrantfile|podfile|brewfile)$"), "Ruby", &HASH),
        (re!(r"(?i)^jenkinsfile$"), "Groovy", &C),
        (re!(r"(?i)^\.?justfile$"), "Just", &HASH),
        (
            re!(
                r"(?i)^\.(gitignore|gitattributes|dockerignore|npmignore|prettierignore|eslintignore|npmrc|env(\..+)?|editorconfig)$"
            ),
            "Config",
            &HASH,
        ),
        (re!(r"(?i)^(license|licence|notice|authors|readme|changelog|copying)$"), "Text", &NONE),
    ];
    tests.into_iter().find(|(r, _, _)| r.is_match(name)).map(|(_, n, s)| (n, s))
}

/// A file's language: its name (an ending nobody listed is named by the ending itself, so its files still stand
/// together) and how it writes comments.
pub fn lang_of(name: &str) -> (String, &'static Syntax) {
    if let Some((n, s)) = by_name(name) {
        return (n.to_string(), s);
    }
    let ext = match name.rfind('.') {
        Some(dot) if dot > 0 => name[dot + 1..].to_lowercase(),
        _ => String::new(),
    };
    if let Some((n, s)) = BY_EXT.get(ext.as_str()) {
        return (n.to_string(), s);
    }
    let named = !ext.is_empty() && re!(r"^[a-z0-9_+-]{1,12}$").is_match(&ext);
    (if named { format!(".{ext}") } else { "Other".into() }, &NONE)
}
