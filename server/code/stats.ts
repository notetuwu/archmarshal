// The code view's Stats tab: a folder's files and lines of code, counted.
//
//   GET /api/code/x/stats?root=[&exclude=]  counts the folder (a count already under way for it is joined)
//   GET /api/code/x/stats/progress?root=[&exclude=]   how far that count is: {state: "idle"} or {state, done, total, at}
//
// What's counted: every file git doesn't ignore (tracked ones, and new ones that no .gitignore leaves out); in a
// folder that isn't a repository, every file. The heavy folders (node_modules, dist… as workspace.ts has them) are
// left out either way, and so is what `exclude` names (globs separated by commas, as in Search: search.ts's globsOf). A binary file, a very big one and a generated one (lock files, minified code, source maps)
// counts as a file only. A text file's lines are split into code, comments and blank by its language's comment
// syntax, read from the start of each line: a comment after code on a line is code.
//
// Like workspace.ts, a request names a `root` (an absolute path to a folder that exists), and nothing outside it is
// read: paths come from git or from walking the folder, are refused with ".." in them, and neither a link nor
// anything reached through one is opened.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { globsOf } from "./search";

type Reply = (status: number, body: unknown) => void;

const WIN = process.platform === "win32";
/** A text file past this counts as a file only; the walk of a folder without git stops at MAX_FILES. */
const MAX_TEXT = 5 * 1024 * 1024,
  MAX_FILES = 300_000,
  MAX_GIT_OUT = 96e6,
  AT_ONCE = 24,
  BIGGEST = 25;
/** Folders that hold what was fetched or built, not the project (workspace.ts's list). */
const HEAVY = new Set([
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
]);
/** Endings that are never text: not even opened. */
const BINARY = new Set(
  (
    "png jpg jpeg gif webp avif bmp ico icns tif tiff psd heic cur pdf zip gz tgz bz2 xz zst 7z rar tar jar war apk ipa dmg iso msi exe dll so dylib a o obj lib bin dat pak class pyc pyo pyd wasm node " +
    "mp3 wav ogg oga flac m4a opus aac mp4 m4v mov webm mkv avi ogv ttf otf woff woff2 eot db sqlite sqlite3 mdb doc docx xls xlsx ppt pptx odt ods odp parquet onnx gguf safetensors pt pth npy npz pkl blend glb fbx"
  ).split(" "),
);
/** Files a tool writes, not a person: counted as files only, so they don't drown the code. */
const GENERATED =
  /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|cargo\.lock|poetry\.lock|uv\.lock|pipfile\.lock|composer\.lock|gemfile\.lock|go\.sum|flake\.lock|packages\.lock\.json|mix\.lock|pubspec\.lock|podfile\.lock)$|\.(min\.(js|css|mjs)|map|snap)$/i;

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const fold = (p: string) => (WIN ? p.toLowerCase() : p);

/** The folder a request is about: an absolute path to one that exists (as workspace.ts checks it). */
function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  let dir = false;
  try {
    dir = fs.statSync(root).isDirectory();
  } catch {
    /* not there */
  }
  if (!dir) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

// ---- Languages ---------------------------------------------------------------------------------------------------------

/** How a language writes comments: what starts one that ends with its line, the pairs around a longer one, and
 *  (`tri`) Python's triple quotes, a comment at the start of a line and a string anywhere else. */
interface Syntax {
  line: string[];
  block: [string, string][];
  tri?: boolean;
}
const C: Syntax = { line: ["//"], block: [["/*", "*/"]] };
const HASH: Syntax = { line: ["#"], block: [] };
const HTML: Syntax = { line: [], block: [["<!--", "-->"]] };
const NONE: Syntax = { line: [], block: [] };
const MIXED: Syntax = {
  line: ["//"],
  block: [
    ["<!--", "-->"],
    ["/*", "*/"],
  ],
};

/** Name, endings, comments. The page has a colour per name (src/code/side/stats-langs.ts). */
const LANGS: [string, string, Syntax][] = [
  ["TypeScript", "ts mts cts", C],
  ["TSX", "tsx", C],
  ["JavaScript", "js mjs cjs", C],
  ["JSX", "jsx", C],
  ["JSON", "json webmanifest", NONE],
  ["JSON with comments", "jsonc json5", C],
  ["HTML", "html htm xhtml", HTML],
  ["CSS", "css", { line: [], block: [["/*", "*/"]] }],
  ["SCSS", "scss", C],
  ["Sass", "sass", C],
  ["Less", "less", C],
  ["Stylus", "styl", C],
  ["Vue", "vue", MIXED],
  ["Svelte", "svelte", MIXED],
  ["Astro", "astro", MIXED],
  ["Markdown", "md markdown", HTML],
  [
    "MDX",
    "mdx",
    {
      line: [],
      block: [
        ["<!--", "-->"],
        ["{/*", "*/}"],
      ],
    },
  ],
  ["Python", "py pyi pyw", { line: ["#"], block: [], tri: true }],
  ["Jupyter notebook", "ipynb", NONE],
  ["Rust", "rs", C],
  ["Go", "go", C],
  ["C", "c h", C],
  ["C++", "cc cpp cxx hpp hh hxx ino", C],
  ["C#", "cs csx", C],
  ["Objective-C", "m mm", C],
  ["Java", "java", C],
  ["Kotlin", "kt kts", C],
  ["Swift", "swift", C],
  ["Dart", "dart", C],
  ["Scala", "scala sc", C],
  ["Groovy", "groovy gradle", C],
  ["Zig", "zig", { line: ["//"], block: [] }],
  ["PHP", "php phtml", { line: ["//", "#"], block: [["/*", "*/"]] }],
  ["Ruby", "rb rake gemspec", { line: ["#"], block: [["=begin", "=end"]] }],
  ["Perl", "pl pm", { line: ["#"], block: [["=pod", "=cut"]] }],
  ["Shell", "sh bash zsh fish ksh", HASH],
  ["PowerShell", "ps1 psm1 psd1", { line: ["#"], block: [["<#", "#>"]] }],
  ["Batch", "bat cmd", { line: ["rem ", "REM ", "Rem ", "::", "@rem ", "@REM "], block: [] }],
  ["YAML", "yml yaml", HASH],
  ["TOML", "toml", HASH],
  ["INI", "ini cfg conf properties editorconfig", { line: ["#", ";"], block: [] }],
  ["XML", "xml xsd xsl xslt plist csproj vcxproj props targets resx xaml", HTML],
  ["SVG", "svg", HTML],
  ["SQL", "sql", { line: ["--"], block: [["/*", "*/"]] }],
  ["GraphQL", "graphql gql", HASH],
  ["Protocol Buffers", "proto", C],
  ["Lua", "lua", { line: ["--"], block: [["--[[", "]]"]] }],
  ["Haskell", "hs lhs", { line: ["--"], block: [["{-", "-}"]] }],
  ["Elm", "elm", { line: ["--"], block: [["{-", "-}"]] }],
  ["Elixir", "ex exs", HASH],
  ["Erlang", "erl hrl", { line: ["%"], block: [] }],
  ["Clojure", "clj cljs cljc edn", { line: [";"], block: [] }],
  ["Lisp", "lisp lsp el scm rkt", { line: [";"], block: [["#|", "|#"]] }],
  ["F#", "fs fsx fsi", { line: ["//"], block: [["(*", "*)"]] }],
  ["OCaml", "ml mli", { line: [], block: [["(*", "*)"]] }],
  ["Visual Basic", "vb vbs bas", { line: ["'"], block: [] }],
  ["R", "r rmd", HASH],
  ["Julia", "jl", { line: ["#"], block: [["#=", "=#"]] }],
  ["Nix", "nix", { line: ["#"], block: [["/*", "*/"]] }],
  ["Terraform", "tf tfvars hcl", { line: ["#", "//"], block: [["/*", "*/"]] }],
  ["Solidity", "sol", C],
  ["GLSL", "glsl vert frag wgsl", C],
  ["Assembly", "asm s", { line: [";", "#"], block: [] }],
  ["LaTeX", "tex sty bib", { line: ["%"], block: [] }],
  [
    "Handlebars",
    "hbs handlebars mustache",
    {
      line: [],
      block: [
        ["{{!--", "--}}"],
        ["<!--", "-->"],
      ],
    },
  ],
  ["Pug", "pug jade", { line: ["//"], block: [] }],
  ["Inno Setup", "iss", { line: [";", "//"], block: [] }],
  ["AutoHotkey", "ahk", { line: [";"], block: [["/*", "*/"]] }],
  ["Nim", "nim nims", HASH],
  ["GDScript", "gd", HASH],
  ["Crystal", "cr", HASH],
  ["CoffeeScript", "coffee", HASH],
  ["Starlark", "bzl bazel star", HASH],
  ["Tcl", "tcl", HASH],
  ["Awk", "awk", HASH],
  ["Haxe", "hx", C],
  ["D", "d", C],
  ["Odin", "odin", C],
  ["Bicep", "bicep", C],
  ["HLSL", "hlsl shader cginc", C],
  ["Verilog", "v sv svh vh", C],
  ["Typst", "typ", C],
  ["Gleam", "gleam", { line: ["//"], block: [] }],
  ["Prisma", "prisma", { line: ["//"], block: [] }],
  ["AsciiDoc", "adoc asciidoc", { line: ["//"], block: [] }],
  ["VHDL", "vhd vhdl", { line: ["--"], block: [] }],
  ["Ada", "adb ads", { line: ["--"], block: [] }],
  ["Fortran", "f90 f95 f03 f08 f for", { line: ["!"], block: [] }],
  [
    "Pascal",
    "pas pp dpr lpr",
    {
      line: ["//"],
      block: [
        ["{", "}"],
        ["(*", "*)"],
      ],
    },
  ],
  ["Vim script", "vim", { line: ['"'], block: [] }],
  [
    "ERB",
    "erb",
    {
      line: [],
      block: [
        ["<%#", "%>"],
        ["<!--", "-->"],
      ],
    },
  ],
  [
    "EJS",
    "ejs",
    {
      line: [],
      block: [
        ["<%#", "%>"],
        ["<!--", "-->"],
      ],
    },
  ],
  ["Twig", "twig", { line: [], block: [["{#", "#}"]] }],
  ["Jinja", "jinja jinja2 j2", { line: [], block: [["{#", "#}"]] }],
  [
    "Razor",
    "cshtml razor",
    {
      line: [],
      block: [
        ["@*", "*@"],
        ["<!--", "-->"],
      ],
    },
  ],
  ["reStructuredText", "rst", NONE],
  ["Text", "txt text log", NONE],
  ["CSV", "csv tsv", NONE],
  ["Diff", "diff patch", NONE],
];
const BY_EXT = new Map<string, { name: string; syntax: Syntax }>();
for (const [name, exts, syntax] of LANGS) for (const e of exts.split(" ")) BY_EXT.set(e, { name, syntax });
/** Files known by their whole name. */
const BY_NAME: [RegExp, string, Syntax][] = [
  [/^(dockerfile|containerfile)(\..+)?$|\.dockerfile$/i, "Dockerfile", HASH],
  [/^(gnu)?makefile$|\.mk$/i, "Makefile", HASH],
  [/^cmakelists\.txt$|\.cmake$/i, "CMake", HASH],
  [/^(gemfile|rakefile|vagrantfile|podfile|brewfile)$/i, "Ruby", HASH],
  [/^jenkinsfile$/i, "Groovy", C],
  [/^\.?justfile$/i, "Just", HASH],
  [
    /^\.(gitignore|gitattributes|dockerignore|npmignore|prettierignore|eslintignore|npmrc|env(\..+)?|editorconfig)$/i,
    "Config",
    HASH,
  ],
  [/^(license|licence|notice|authors|readme|changelog|copying)$/i, "Text", NONE],
];

function langOf(name: string): { name: string; syntax: Syntax } {
  for (const [re, lang, syntax] of BY_NAME) if (re.test(name)) return { name: lang, syntax };
  const dot = name.lastIndexOf("."),
    ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const known = BY_EXT.get(ext);
  if (known) return known;
  // (An ending nobody listed: named by the ending itself, so its files still stand together.)
  return { name: ext && /^[a-z0-9_+-]{1,12}$/.test(ext) ? `.${ext}` : "Other", syntax: NONE };
}

// ---- Counting one file -------------------------------------------------------------------------------------------------

const times = (line: string, token: string) => {
  let n = 0;
  for (let i = line.indexOf(token); i >= 0; i = line.indexOf(token, i + token.length)) n++;
  return n;
};

/** A file's lines: code, comments, blank. A line counts as a comment when it starts one or lies within a longer one. */
function countLines(text: string, syntax: Syntax): { code: number; comment: number; blank: number } {
  let code = 0,
    comment = 0,
    blank = 0;
  /** Inside something that runs over lines: where it ends, and what its lines count as. */
  let open: { end: string; code: boolean } | null = null;
  const n = text.length;
  for (let s = 0; s < n;) {
    let e = text.indexOf("\n", s);
    if (e < 0) e = n;
    const line = text.slice(s, e).trim();
    s = e + 1;
    if (!line) {
      blank++;
      continue;
    }
    if (open) {
      if (open.code) code++;
      else comment++;
      if (line.includes(open.end)) open = null;
      continue;
    }
    if (syntax.tri) {
      const q = line.startsWith('"""') ? '"""' : line.startsWith("'''") ? "'''" : "";
      if (q) {
        comment++;
        if (line.indexOf(q, 3) < 0) open = { end: q, code: false };
        continue;
      }
    }
    if (syntax.line.some((t) => line.startsWith(t))) {
      comment++;
      continue;
    }
    const pair = syntax.block.find(([a]) => line.startsWith(a));
    if (pair) {
      const close = line.indexOf(pair[1], pair[0].length);
      if (close < 0) {
        comment++;
        open = { end: pair[1], code: false };
      } else if (close + pair[1].length >= line.length) comment++;
      else code++; // (something follows the comment on its line)
      continue;
    }
    code++;
    // (A string in triple quotes that starts on this line and doesn't end on it: its lines are code.)
    if (syntax.tri)
      for (const q of ['"""', "'''"])
        if (times(line, q) % 2) {
          open = { end: q, code: true };
          break;
        }
  }
  return { code, comment, blank };
}

// ---- Which files -------------------------------------------------------------------------------------------------------

/** Runs git in the folder, hidden, taking none of its locks; what it printed, or null when it failed. */
function git(root: string, args: string[], timeout: number): Promise<string | null> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0,
      over = false;
    const child = spawn("git", ["--no-optional-locks", "-C", root, "-c", "core.quotepath=off", ...args], {
      windowsHide: true,
      timeout,
      stdio: ["ignore", "pipe", "ignore"],
    });
    child.on("error", () => done(null));
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_GIT_OUT) {
        over = true;
        child.kill();
      } else chunks.push(c);
    });
    child.on("close", (code) => done(code === 0 && !over ? Buffer.concat(chunks).toString("utf8") : null));
  });
}

const heavy = (rel: string) => {
  for (const s of rel.split("/")) if (HEAVY.has(s)) return true;
  return false;
};

/** What the person leaves out: whether a path is (null: nothing). */
type Out = ReturnType<typeof globsOf>;

/** The folder's files as git has them: tracked, and new ones no .gitignore leaves out. Null: not a repository. */
async function gitFiles(root: string, leave: Out): Promise<string[] | null> {
  if ((await git(root, ["rev-parse", "--is-inside-work-tree"], 8000))?.trim() !== "true") return null;
  const out = await git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], 60_000);
  if (out === null)
    throw new Bad(500, "git couldn't list this folder's files (it stopped, or took more than a minute). Try again.");
  const seen = new Set<string>();
  for (const p of out.split("\0")) {
    // (Only plain paths below the folder: nothing absolute, nothing that climbs out.)
    if (!p || p.startsWith("/") || /^[a-zA-Z]:/.test(p) || p.includes("\\") || p.split("/").includes("..")) continue;
    if (!heavy(p) && !leave?.(p)) seen.add(p);
  }
  return [...seen];
}

/** Every file below the folder, without git: links aren't followed, the heavy folders aren't entered. */
async function walkFiles(root: string, job: Job, out: Out): Promise<{ files: string[]; cut: boolean }> {
  const files: string[] = [],
    dirs = [""];
  while (dirs.length) {
    const dir = dirs.pop()!;
    let names: fs.Dirent[];
    try {
      names = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) {
      const rel = dir ? `${dir}/${d.name}` : d.name;
      if (d.isSymbolicLink() || out?.(rel)) continue; // (A folder left out isn't entered.)
      if (d.isDirectory()) {
        if (!HEAVY.has(d.name)) dirs.push(rel);
      } else if (d.isFile()) {
        files.push(rel);
        if (files.length >= MAX_FILES) return { files, cut: true };
      }
    }
    job.total = files.length;
    job.at = dir;
  }
  return { files, cut: false };
}

// ---- Counting a folder -------------------------------------------------------------------------------------------------

interface Sum {
  files: number;
  lines: number;
  code: number;
  comment: number;
  blank: number;
}
interface Counted extends Sum {
  root: string;
  /** When it was counted, and how long that took (ms). */
  at: number;
  took: number;
  /** Whether git said which files count (false: not a repository, everything but the heavy folders). */
  git: boolean;
  /** Files counted as files only: not text, written by a tool (lock files, minified code), too big, or unreadable. */
  binary: number;
  generated: number;
  large: number;
  unread: number;
  /** The walk stopped at its limit: there are more files than were counted. */
  cut?: boolean;
  langs: (Sum & { name: string })[];
  /** By the first folder of the path ("": files at the top). */
  folders: (Sum & { name: string })[];
  biggest: { path: string; lines: number; lang: string }[];
}
interface Job {
  state: "listing" | "counting";
  done: number;
  total: number;
  at: string;
  result: Promise<Counted>;
}

const zero = (): Sum => ({ files: 0, lines: 0, code: 0, comment: 0, blank: 0 });
const jobs = new Map<string, Job>();

async function count(root: string, job: Job, leave: Out): Promise<Counted> {
  const began = Date.now();
  let listed = await gitFiles(root, leave);
  // (Git has no files for a folder that a repository above it ignores: that one is counted whole, like one without git.)
  if (
    listed &&
    !listed.length &&
    !(leave && (await gitFiles(root, null))?.length) &&
    (await git(root, ["rev-parse", "--show-prefix"], 8000))?.trim()
  )
    listed = null;
  const walked = listed ? null : await walkFiles(root, job, leave);
  const files = listed || walked!.files;
  job.state = "counting";
  job.total = files.length;
  job.done = 0;

  const out: Counted = {
    root,
    at: 0,
    took: 0,
    git: !!listed,
    ...zero(),
    binary: 0,
    generated: 0,
    large: 0,
    unread: 0,
    langs: [],
    folders: [],
    biggest: [],
  };
  if (walked?.cut) out.cut = true;
  const langs = new Map<string, Sum>(),
    folders = new Map<string, Sum>();
  const sizes: { path: string; lines: number; lang: string }[] = [];
  /** Folders seen to be real folders (true) or reached through a link, or gone (false). */
  const dirs = new Map<string, boolean>([["", true]]);
  const real = async (dir: string): Promise<boolean> => {
    const had = dirs.get(dir);
    if (had !== undefined) return had;
    const up = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
    let ok = await real(up);
    if (ok) {
      try {
        const st = await fs.promises.lstat(path.join(root, dir));
        ok = st.isDirectory() && !st.isSymbolicLink();
      } catch {
        ok = false;
      }
    }
    dirs.set(dir, ok);
    return ok;
  };
  const sumOf = (map: Map<string, Sum>, key: string) => {
    let s = map.get(key);
    if (!s) map.set(key, (s = zero()));
    return s;
  };

  const one = async (rel: string) => {
    const slash = rel.lastIndexOf("/"),
      name = rel.slice(slash + 1),
      top = rel.includes("/") ? rel.slice(0, rel.indexOf("/")) : "";
    // (Only a plain file in plain folders: a link, or anything behind one, isn't opened.)
    if (!(await real(slash < 0 ? "" : rel.slice(0, slash)))) return;
    const full = path.join(root, rel);
    let st: fs.Stats;
    try {
      st = await fs.promises.lstat(full);
    } catch {
      return;
    } // (in git's list, gone from the disk)
    if (!st.isFile()) return;
    const folder = sumOf(folders, top);
    out.files++;
    folder.files++;
    const dot = name.lastIndexOf(".");
    if (dot > 0 && BINARY.has(name.slice(dot + 1).toLowerCase())) {
      out.binary++;
      return;
    }
    if (GENERATED.test(name)) {
      out.generated++;
      return;
    }
    if (st.size > MAX_TEXT) {
      out.large++;
      return;
    }
    let buf: Buffer;
    try {
      buf = await fs.promises.readFile(full);
    } catch {
      out.unread++;
      return;
    }
    if (buf.subarray(0, 8192).includes(0)) {
      out.binary++;
      return;
    }
    const lang = langOf(name);
    // (Read byte for byte: only line ends, spaces and the comment marks matter, and those are the same in UTF-8.)
    const bom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 3 : 0;
    const c = countLines(buf.toString("latin1", bom), lang.syntax),
      lines = c.code + c.comment + c.blank;
    const l = sumOf(langs, lang.name);
    l.files++;
    for (const s of [out, folder, l]) {
      s.lines += lines;
      s.code += c.code;
      s.comment += c.comment;
      s.blank += c.blank;
    }
    sizes.push({ path: rel, lines, lang: lang.name });
  };

  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, files.length) }, async () => {
      while (next < files.length) {
        const rel = files[next++];
        job.at = rel;
        await one(rel);
        job.done++;
      }
    }),
  );

  const list = (map: Map<string, Sum>) =>
    [...map]
      .map(([name, s]) => ({ name, ...s }))
      .sort((a, b) => b.lines - a.lines || b.files - a.files || a.name.localeCompare(b.name));
  out.langs = list(langs);
  out.folders = list(folders);
  out.biggest = sizes.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path)).slice(0, BIGGEST);
  out.at = Date.now();
  out.took = out.at - began;
  return out;
}

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  _body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "GET" || (rest !== "" && rest !== "/" && rest !== "/progress")) return false;
  const root = rootOf(query.get("root")),
    exclude = String(query.get("exclude") || "")
      .trim()
      .slice(0, 2000),
    key = `${fold(root)}\n${exclude}`;
  if (rest === "/progress") {
    const job = jobs.get(key);
    reply(200, job ? { state: job.state, done: job.done, total: job.total, at: job.at } : { state: "idle" });
    return true;
  }
  let job = jobs.get(key);
  if (!job) {
    job = { state: "listing", done: 0, total: 0, at: "", result: null as unknown as Promise<Counted> };
    const mine = job;
    job.result = count(root, mine, globsOf(exclude)).finally(() => {
      if (jobs.get(key) === mine) jobs.delete(key);
    });
    jobs.set(key, job);
  }
  reply(200, await job.result);
  return true;
}
