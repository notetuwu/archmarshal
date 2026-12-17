// The code editor's snippets, as far as the server has to do with them: the person's own, kept in the data folder
// as one file in VS Code's format (a name → what's typed, what's put in, what it is, and which languages it's for);
// a folder's own, read from its .vscode/*.code-snippets; which of the built-in ones (src/code/ext/snippets-builtin.ts)
// are switched off; and snippet packs from Open VSX (open-vsx.org, the open registry of VS Code extensions).
// A pack is an extension's .vsix file (a zip), read here with zlib and the zip's own table of contents: only the
// snippet files its package.json names under "contributes.snippets" are kept (in the data folder, one JSON file per
// pack), with their languages. Nothing else of the extension is kept, and nothing of it is run. The only address
// asked is Open VSX's (its downloads come from its own storage, openvsx.eclipsecontent.org).
//   GET    /api/code/x/snippets                       the person's own
//   PUT    /api/code/x/snippets                       {snippets} → written whole
//   GET    /api/code/x/snippets/folder?root=          the folder's .vscode/*.code-snippets, each file as it reads
//   GET    /api/code/x/snippets/extra                 {off: {sets, ones}, packs, snippets: {packId: [{languages, snippets}]}}
//   PUT    /api/code/x/snippets/off {sets, ones}      the built-in sets and single ones ("js:function") that are off → as GET extra
//   GET    /api/code/x/snippets/registry?q=&offset=   Open VSX's extensions in its Snippets category that match
//   GET    /api/code/x/snippets/registry/look?id=     what's in one (downloaded and read, not kept): its languages and snippets
//   POST   /api/code/x/snippets/packs {id}            installs it → as GET extra
//   PUT    /api/code/x/snippets/packs {id, on}        switches it on or off → as GET extra
//   DELETE /api/code/x/snippets/packs?id=             removes it → as GET extra
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DATA } from "../store";

type Reply = (status: number, body: unknown) => void;
interface Snippet {
  prefix: string | string[];
  body: string | string[];
  description?: string;
  scope?: string;
}
type Snippets = Record<string, Snippet>;

const FILE = path.join(DATA, "snippets.json");
const MAX_FILE = 1024 * 1024,
  MAX_COUNT = 2000,
  MAX_FOLDER_FILES = 40;

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** JSON as VS Code writes its settings: with comments, and commas after the last entry. */
function parseJsonc(text: string): unknown {
  let out = "";
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
      out += text.slice(start, i + 1);
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
      out += " ";
    } else if (c === ",") {
      // (A comma with only space and comments before a closing bracket is left out.)
      let j = i + 1;
      for (;;) {
        while (j < text.length && /\s/.test(text[j])) j++;
        if (text[j] === "/" && text[j + 1] === "/") {
          while (j < text.length && text[j] !== "\n") j++;
        } else if (text[j] === "/" && text[j + 1] === "*") {
          const end = text.indexOf("*/", j + 2);
          j = end < 0 ? text.length : end + 2;
        } else break;
      }
      if (text[j] !== "}" && text[j] !== "]") out += c;
    } else out += c;
  }
  return JSON.parse(out);
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
/** What of a snippets file is a snippet as we read them: the rest is left out. */
function clean(raw: unknown, strict: boolean): Snippets {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Bad(400, "Snippets are an object: a name for each, with its prefix and body.");
  const out: Snippets = {};
  let n = 0;
  for (const [name, v] of Object.entries(raw as Record<string, any>)) {
    const ok =
      v &&
      typeof v === "object" &&
      (typeof v.body === "string" || isStrings(v.body)) &&
      (typeof v.prefix === "string" || isStrings(v.prefix) || (!strict && v.prefix == null));
    if (!ok) {
      if (strict)
        throw new Bad(
          400,
          `The snippet "${name.slice(0, 60)}" needs a prefix (what's typed) and a body (what's put in).`,
        );
      continue;
    }
    if (++n > MAX_COUNT) {
      if (strict) throw new Bad(400, `That's more than ${MAX_COUNT} snippets.`);
      break;
    }
    out[name] = {
      prefix: v.prefix ?? "",
      body: v.body,
      ...(typeof v.description === "string" ? { description: v.description } : {}),
      ...(typeof v.scope === "string" && v.scope.trim() ? { scope: v.scope } : {}),
    };
  }
  return out;
}

/** Writes a file beside where it goes and moves it over, so a half-written file is never what's read. */
function writeJson(file: string, data: unknown, max = MAX_FILE * 2) {
  const text = JSON.stringify(data, null, 2) + "\n";
  if (Buffer.byteLength(text) > max) throw new Bad(400, "That's too much to keep.");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function readOwn(): Snippets {
  let text: string;
  try {
    text = fs.readFileSync(FILE, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Bad(500, `The snippets couldn't be read: ${(e as Error).message}`);
  }
  try {
    return clean(parseJsonc(text), false);
  } catch (e) {
    throw new Bad(500, `The snippets file (${FILE}) isn't JSON that can be read: ${(e as Error).message}`);
  }
}

/** A folder's own snippets. Only files that are really in the folder's .vscode are read: not what a link there leads
 *  to outside the folder. */
function readFolder(raw: unknown) {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  let real: string;
  try {
    if (!fs.statSync(root).isDirectory()) throw new Error();
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  const dir = path.join(root, ".vscode");
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { files: [] };
  }
  const files: { file: string; snippets: Snippets; error?: string }[] = [];
  for (const name of names
    .filter((n) => /\.code-snippets$/i.test(n))
    .sort()
    .slice(0, MAX_FOLDER_FILES)) {
    const full = path.join(dir, name),
      file = `.vscode/${name}`;
    try {
      if (!within(real, fs.realpathSync(full))) continue;
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      if (st.size > MAX_FILE) {
        files.push({ file, snippets: {}, error: "It's too big to read (over 1 MB)." });
        continue;
      }
      files.push({ file, snippets: clean(parseJsonc(fs.readFileSync(full, "utf8")), false) });
    } catch (e) {
      files.push({ file, snippets: {}, error: `It can't be read: ${(e as Error).message}` });
    }
  }
  return { files };
}

// ---- What's switched off, and the packs installed ----
const STATE = path.join(DATA, "snippet-packs.json");
const PACKS = path.join(DATA, "snippet-packs");
interface PackFile {
  file: string;
  languages: string[];
  snippets: Snippets;
}
interface PackMeta {
  id: string;
  title: string;
  publisher: string;
  version: string;
  description: string;
  on: boolean;
  installedAt: number;
  files: { languages: string[]; count: number }[];
}
interface State {
  off: { sets: string[]; ones: string[] };
  packs: PackMeta[];
}

function readState(): State {
  const empty: State = { off: { sets: [], ones: [] }, packs: [] };
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return empty;
  }
  const strs = (v: unknown) => (isStrings(v) ? v.slice(0, 5000) : []);
  return {
    off: { sets: strs(raw?.off?.sets), ones: strs(raw?.off?.ones) },
    packs: Array.isArray(raw?.packs)
      ? raw.packs.filter((p: any) => p && typeof p.id === "string" && ID.test(p.id))
      : [],
  };
}
const packPath = (id: string) => path.join(PACKS, `${id}.json`);
/** What the page is told: the state, and the snippets of each pack that's on. */
function extra(state = readState()) {
  const snippets: Record<string, { languages: string[]; snippets: Snippets }[]> = {};
  for (const p of state.packs) {
    if (!p.on) continue;
    try {
      const files = JSON.parse(fs.readFileSync(packPath(p.id), "utf8")) as PackFile[];
      snippets[p.id] = files.map((f) => ({
        languages: isStrings(f.languages) ? f.languages : [],
        snippets: clean(f.snippets, false),
      }));
    } catch {
      /* its file is gone: it's listed, with nothing in it */
    }
  }
  return { ...state, snippets };
}
function setOff(body: any) {
  const pick = (v: unknown) => (isStrings(v) ? [...new Set(v.filter((x) => x.length <= 200))].slice(0, 5000) : null);
  const sets = pick(body?.sets),
    ones = pick(body?.ones);
  if (!sets || !ones) throw new Bad(400, "Say which sets and which snippets are off: two lists of names.");
  const state = readState();
  state.off = { sets, ones };
  writeJson(STATE, state);
  return extra(state);
}

// ---- Open VSX ----
const REGISTRY = "https://open-vsx.org";
/** An extension's id as Open VSX has it: its publisher's namespace and its name, with a dot between. */
const ID = /^[\w\-+$~]{1,100}\.[\w\-+$~]{1,100}$/;
const MAX_VSIX = 25 * 1024 * 1024,
  MAX_ENTRY = 8 * 1024 * 1024,
  MAX_SNIPPET_BYTES = 16 * 1024 * 1024,
  MAX_PACK_FILES = 60,
  MAX_PACK_SNIPPETS = 10000;
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const allowed = (host: string) =>
  host === "open-vsx.org" || host.endsWith(".open-vsx.org") || host === "openvsx.eclipsecontent.org";
const UNREACHABLE = "Open VSX (open-vsx.org) can't be reached. Check the internet connection, or try again in a while.";

/** Something from Open VSX, at most `max` bytes. Redirects are followed only to Open VSX's own addresses. */
async function fetchFrom(url: string, max: number, what: string): Promise<Buffer> {
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(url);
    if (u.protocol !== "https:" || !allowed(u.hostname))
      throw new Bad(
        502,
        `Open VSX sent the ${what} on to ${u.hostname}, which isn't one of its own addresses, so it wasn't fetched.`,
      );
    let res: Response;
    try {
      res = await fetch(u, {
        redirect: "manual",
        signal: AbortSignal.timeout(what === "search" ? 15_000 : 60_000),
        headers: { "User-Agent": "Archmarshal (code editor snippets)" },
      });
    } catch (e) {
      throw new Bad(
        502,
        (e as Error).name === "TimeoutError"
          ? "Open VSX (open-vsx.org) took too long to answer. Try again in a while."
          : UNREACHABLE,
      );
    }
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) {
      url = new URL(to, u).href;
      continue;
    }
    if (res.status === 404) throw new Bad(404, "Open VSX doesn't have that extension (anymore).");
    if (res.status === 429)
      throw new Bad(503, "Open VSX asks to wait a little (too many requests at once). Try again in a minute.");
    if (!res.ok || !res.body)
      throw new Bad(502, `Open VSX answered with an error (${res.status}). Try again in a while.`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > max) {
      void res.body.cancel();
      throw new Bad(413, `The ${what} is ${mb(len)}: more than the ${mb(max)} it may be.`);
    }
    const chunks: Buffer[] = [];
    let got = 0;
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        got += chunk.length;
        if (got > max) throw new Bad(413, `The ${what} is more than the ${mb(max)} it may be.`);
        chunks.push(Buffer.from(chunk));
      }
    } catch (e) {
      if (e instanceof Bad) throw e;
      throw new Bad(502, `The ${what} from Open VSX broke off. Try again.`);
    }
    return Buffer.concat(chunks);
  }
  throw new Bad(502, "Open VSX sent it on too many times. Try again in a while.");
}
async function fetchJson(url: string, what: string): Promise<any> {
  const buf = await fetchFrom(url, 4 * 1024 * 1024, what);
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    throw new Bad(502, "Open VSX answered with something that isn't what it usually sends. Try again in a while.");
  }
}

async function search(q: string, offset: number) {
  const params = new URLSearchParams({
    category: "Snippets",
    query: q.slice(0, 200),
    size: "20",
    offset: String(Math.max(0, Math.min(offset, 2000))),
  });
  const r = await fetchJson(`${REGISTRY}/api/-/search?${params}`, "search");
  const have = new Set(readState().packs.map((p) => p.id));
  const results = (Array.isArray(r?.extensions) ? r.extensions : [])
    .filter((e: any) => typeof e?.namespace === "string" && typeof e?.name === "string")
    .map((e: any) => {
      const id = `${e.namespace}.${e.name}`;
      return {
        id,
        title: String(e.displayName || e.name),
        publisher: String(e.namespace),
        description: String(e.description || ""),
        version: String(e.version || ""),
        downloads: Number(e.downloadCount) || 0,
        rating: typeof e.averageRating === "number" ? e.averageRating : null,
        reviews: Number(e.reviewCount) || 0,
        verified: !!e.verified,
        deprecated: !!e.deprecated,
        installed: have.has(id),
      };
    })
    .filter((e: { id: string }) => ID.test(e.id));
  return { total: Number(r?.totalSize) || results.length, results };
}

// ---- Reading a .vsix: a zip, by its central directory ----
interface ZipEntry {
  name: string;
  method: number;
  size: number;
  packed: number;
  at: number;
  flags: number;
}
function zipEntries(buf: Buffer): Map<string, ZipEntry> {
  // The end record is in the last 64 KB (after it only a comment).
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Bad(502, "The download from Open VSX isn't a whole extension file (no zip directory in it).");
  const count = buf.readUInt16LE(end + 10),
    size = buf.readUInt32LE(end + 12),
    start = buf.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) throw new Bad(413, "The extension file is too big to read here.");
  if (start + size > buf.length) throw new Bad(502, "The download from Open VSX is cut short.");
  const out = new Map<string, ZipEntry>();
  let p = start;
  for (let n = 0; n < count && n < 50_000; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50)
      throw new Bad(502, "The extension file's directory can't be read.");
    const flags = buf.readUInt16LE(p + 8),
      method = buf.readUInt16LE(p + 10),
      packed = buf.readUInt32LE(p + 20),
      unpacked = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28),
      extraLen = buf.readUInt16LE(p + 30),
      commentLen = buf.readUInt16LE(p + 32),
      at = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x800 ? "utf8" : "latin1", p + 46, p + 46 + nameLen);
    out.set(name, { name, method, size: unpacked, packed, at, flags });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
function unzip(buf: Buffer, e: ZipEntry, max: number): Buffer {
  if (e.flags & 1) throw new Bad(400, `${e.name} is locked with a password.`);
  if (e.size > max) throw new Bad(413, `${e.name} is ${mb(e.size)}: too big for a snippet file.`);
  if (e.at + 30 > buf.length || buf.readUInt32LE(e.at) !== 0x04034b50)
    throw new Bad(502, `${e.name} can't be found in the extension file.`);
  const from = e.at + 30 + buf.readUInt16LE(e.at + 26) + buf.readUInt16LE(e.at + 28);
  const data = buf.subarray(from, from + e.packed);
  if (data.length < e.packed) throw new Bad(502, `${e.name} is cut short.`);
  if (e.method === 0) return Buffer.from(data);
  if (e.method !== 8) throw new Bad(400, `${e.name} is packed in a way that isn't read here.`);
  try {
    return zlib.inflateRawSync(data, { maxOutputLength: max });
  } catch {
    throw new Bad(400, `${e.name} can't be unpacked.`);
  }
}

/** Older snippet files group their snippets under a scope (".source.go": {…}), as VS Code still reads them: the
 *  groups are opened up. */
function flatten(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    const group =
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      !("body" in v) &&
      Object.values(v).some((x: any) => x && typeof x === "object" && "body" in x);
    if (group) {
      for (const [n, x] of Object.entries(v)) if (!(n in out)) out[n] = x;
    } else out[k] = v;
  }
  return out;
}

interface Look {
  id: string;
  title: string;
  publisher: string;
  description: string;
  version: string;
  downloads: number;
  rating: number | null;
  reviews: number;
  license: string;
  homepage: string;
  files: { languages: string[]; count: number }[];
  total: number;
  sample: { prefix: string; name: string; languages: string[] }[];
  installed: boolean;
}
/** What was looked at lately, ready to install without downloading it again. */
const looked = new Map<string, { at: number; look: Look; files: PackFile[] }>();
const LOOK_MS = 15 * 60_000;

/** Downloads an extension and reads its snippet files, keeping nothing on disk. */
async function lookAt(id: string): Promise<{ look: Look; files: PackFile[] }> {
  if (!ID.test(id)) throw new Bad(400, "That isn't an extension's id (publisher.name).");
  const hit = looked.get(id);
  if (hit && Date.now() - hit.at < LOOK_MS)
    return { look: { ...hit.look, installed: readState().packs.some((p) => p.id === id) }, files: hit.files };
  const [ns, name] = id.split(".");
  const meta = await fetchJson(
    `${REGISTRY}/api/${encodeURIComponent(ns)}/${encodeURIComponent(name)}`,
    "extension's details",
  );
  if (meta?.error || typeof meta?.files?.download !== "string")
    throw new Bad(404, "Open VSX doesn't have that extension (anymore), or it can't be downloaded.");
  const sizes = Object.values(meta.downloadSizes || {}).filter((n): n is number => typeof n === "number");
  if (sizes.length && Math.min(...sizes) > MAX_VSIX)
    throw new Bad(
      413,
      `${meta.displayName || id} is ${mb(Math.min(...sizes))}: more than the ${mb(MAX_VSIX)} a snippet pack may be. It's likely much more than snippets.`,
    );
  const vsix = await fetchFrom(meta.files.download, MAX_VSIX, "extension file");
  const entries = zipEntries(vsix);
  const manifest = entries.get("extension/package.json");
  if (!manifest) throw new Bad(400, "The extension has no package.json, so what's in it can't be told.");
  let pkg: any;
  try {
    pkg = parseJsonc(unzip(vsix, manifest, MAX_FILE).toString("utf8"));
  } catch (e) {
    throw e instanceof Bad ? e : new Bad(400, "The extension's package.json can't be read.");
  }
  const contributed: any[] = Array.isArray(pkg?.contributes?.snippets) ? pkg.contributes.snippets : [];
  // The files it names, each with the languages it's for (one file may be named for several).
  const byFile = new Map<string, Set<string>>();
  for (const c of contributed) {
    if (typeof c?.path !== "string") continue;
    const rel = path.posix.normalize(path.posix.join("extension", c.path.replace(/\\/g, "/")));
    if (!rel.startsWith("extension/") || rel.includes("..")) continue;
    const langs = byFile.get(rel) || new Set<string>();
    for (const l of Array.isArray(c.language) ? c.language : [c.language])
      if (typeof l === "string" && /^[\w.+-]{1,60}$/.test(l)) langs.add(l.toLowerCase());
    byFile.set(rel, langs);
  }
  const files: PackFile[] = [];
  const counts: number[] = [];
  let bytes = 0,
    total = 0;
  for (const [rel, langs] of [...byFile].slice(0, MAX_PACK_FILES)) {
    const e = entries.get(rel);
    if (!e) continue;
    const text = unzip(vsix, e, MAX_ENTRY);
    bytes += text.length;
    if (bytes > MAX_SNIPPET_BYTES)
      throw new Bad(413, `Its snippet files come to more than ${mb(MAX_SNIPPET_BYTES)}: too much for a snippet pack.`);
    let snippets: Snippets;
    try {
      snippets = clean(flatten(parseJsonc(text.toString("utf8"))), false);
    } catch {
      continue; /* a file that isn't snippets as VS Code reads them is left out */
    }
    const n = Object.values(snippets).filter((s) => (Array.isArray(s.prefix) ? s.prefix.length : s.prefix)).length;
    if (!n) continue;
    total += n;
    if (total > MAX_PACK_SNIPPETS)
      throw new Bad(413, `It has more than ${MAX_PACK_SNIPPETS} snippets: too many to offer as you type.`);
    files.push({ file: rel.slice("extension/".length), languages: [...langs], snippets });
    counts.push(n);
  }
  const sample: Look["sample"] = [];
  for (const f of files)
    for (const [n, s] of Object.entries(f.snippets)) {
      if (sample.length >= 60) break;
      const prefix = Array.isArray(s.prefix) ? s.prefix[0] : s.prefix;
      if (prefix) sample.push({ prefix, name: s.description || n, languages: f.languages });
    }
  const look: Look = {
    id,
    title: String(meta.displayName || name),
    publisher: String(meta.namespaceDisplayName || ns),
    description: String(meta.description || ""),
    version: String(meta.version || ""),
    downloads: Number(meta.downloadCount) || 0,
    rating: typeof meta.averageRating === "number" ? meta.averageRating : null,
    reviews: Number(meta.reviewCount) || 0,
    license: typeof meta.license === "string" ? meta.license : "",
    homepage:
      typeof meta.homepage === "string" ? meta.homepage : typeof meta.repository === "string" ? meta.repository : "",
    files: files.map((f, i) => ({ languages: f.languages, count: counts[i] })),
    total,
    sample,
    installed: readState().packs.some((p) => p.id === id),
  };
  // (Only a few are kept, and not for long.)
  for (const [k, v] of looked) if (Date.now() - v.at > LOOK_MS || looked.size > 6) looked.delete(k);
  looked.set(id, { at: Date.now(), look, files });
  return { look, files };
}

async function install(id: string) {
  const { look, files } = await lookAt(id);
  if (!files.length)
    throw new Bad(
      400,
      `${look.title} has no snippets in it that can be read: it's listed under Snippets, but it's something else. Nothing was installed.`,
    );
  writeJson(packPath(id), files, MAX_SNIPPET_BYTES * 2);
  const state = readState();
  const meta: PackMeta = {
    id,
    title: look.title,
    publisher: look.publisher,
    version: look.version,
    description: look.description,
    on: true,
    installedAt: Date.now(),
    files: look.files,
  };
  state.packs = [...state.packs.filter((p) => p.id !== id), meta];
  writeJson(STATE, state);
  return extra(state);
}
function switchPack(body: any) {
  const state = readState(),
    p = state.packs.find((x) => x.id === body?.id);
  if (!p) throw new Bad(404, "That snippet pack isn't installed.");
  p.on = !!body.on;
  writeJson(STATE, state);
  return extra(state);
}
function remove(id: string | null) {
  const state = readState();
  if (!id || !state.packs.some((p) => p.id === id)) throw new Bad(404, "That snippet pack isn't installed.");
  state.packs = state.packs.filter((p) => p.id !== id);
  writeJson(STATE, state);
  try {
    fs.rmSync(packPath(id), { force: true });
  } catch {
    /* it's no longer listed, which is what counts */
  }
  return extra(state);
}

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "GET") reply(200, { snippets: readOwn() });
    else if (rest === "" && method === "PUT") {
      const list = clean(body?.snippets, true);
      writeJson(FILE, list);
      reply(200, { snippets: list });
    } else if (rest === "/folder" && method === "GET") reply(200, readFolder(query.get("root")));
    else if (rest === "/extra" && method === "GET") reply(200, extra());
    else if (rest === "/off" && method === "PUT") reply(200, setOff(body));
    else if (rest === "/registry" && method === "GET")
      reply(200, await search(query.get("q") || "", Number(query.get("offset")) || 0));
    else if (rest === "/registry/look" && method === "GET") reply(200, (await lookAt(query.get("id") || "")).look);
    else if (rest === "/packs" && method === "POST")
      reply(200, await install(typeof body?.id === "string" ? body.id : ""));
    else if (rest === "/packs" && method === "PUT") reply(200, switchPack(body));
    else if (rest === "/packs" && method === "DELETE") reply(200, remove(query.get("id")));
    else return false;
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
  }
  return true;
}
