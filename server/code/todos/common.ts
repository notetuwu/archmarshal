// What the to-dos' parts share: the limits, the folders and files left out, what a line must have to be looked at,
// and the error with a status.

export type Reply = (status: number, body: unknown) => void;
/** A file's lines that may hold a to-do: the line's number (from 1) and its text (the first KEEP characters). */
export type Lines = [number, string][];

export const WIN = process.platform === "win32";
export const MAX_FILES = 30_000,
  MAX_SIZE = 1024 * 1024,
  MAX_LINE = 2000,
  KEEP = 400,
  PER_FILE = 400,
  MAX_HITS = 6000;
/** The same folders the tree shows dimmed (server/code/workspace/): fetched or built, not the project. */
export const HEAVY = new Set([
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
/** Files that are never text worth reading for to-dos: pictures, archives, programs, fonts, what a tool wrote. */
export const SKIP =
  /\.(png|jpe?g|gif|webp|avif|bmp|ico|icns|svg|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|jar|war|exe|dll|so|dylib|bin|dat|db|sqlite3?|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|flac|psd|ai|class|o|obj|a|lib|pyc|pyo|wasm|node|map|lock|snap|onnx|gguf|safetensors|pack|idx|tmp)$|\.min\.(js|css)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json)$/i;
/** What a line must have to be looked at by the page (todo-scan.ts has the same). */
export const MAYBE = /\b(?:TODO|FIXME|BUG|HACK|NOTE|XXX)\b|@(?:todo|fixme|bug|hack|note|xxx)\b|\[[ xX]\]/g;

/** An answer that isn't 200 (extras.ts sends `status` and the words). */
export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
